/**
 * ============================================================================
 * KIMI ADAPTER — First-Class Native Backend (Moonshot AI)
 *
 * Full native integration with Moonshot Kimi.
 * Detects available interfaces: API, CLI, ACP.
 * Only reports capabilities that are actually available.
 *
 * Design rules:
 *   • Never expose API keys in logs, errors, or return values.
 *   • Never assume a particular model exists.
 *   • Support cancellation via AbortController.
 *   • Register with ProviderRegistry.
 * ============================================================================
 */

'use strict';

const { execSync } = require('child_process');
const os = require('os');
const { NativeAIProvider, ProviderStatus, ModelCapability } = require('./NativeAIProvider');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const DEFAULT_BASE_URL = 'https://api.moonshot.cn/v1';
const HEALTH_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------------------
// Interface types
// ---------------------------------------------------------------------------
const InterfaceType = {
  API: 'api',
  CLI: 'cli',
  ACP: 'acp',
};

// ---------------------------------------------------------------------------
// KimiAdapter
// ---------------------------------------------------------------------------
class KimiAdapter extends NativeAIProvider {
  constructor(config = {}) {
    super({
      id: 'kimi',
      name: 'Moonshot Kimi',
      version: '2.0.0',
      baseUrl: config.baseUrl || process.env.MOONSHOT_BASE_URL || DEFAULT_BASE_URL,
      ...config,
    });

    /** @type {string} Base URL for the Moonshot API */
    this.baseUrl = this.config.baseUrl;

    /** @type {string|null} API key (stored securely, never exposed) */
    this._apiKey = null;

    /** @type {string[]} Detected interfaces */
    this._interfaces = [];

    /** @type {string|null} CLI binary path */
    this._cliPath = null;

    /** @type {Map<string, AbortController>} requestId → controller */
    this._activeRequests = new Map();

    /** @type {{healthy: boolean, latency?: number, error?: string}|null} */
    this._lastHealth = null;

    /** @type {Map<string, object>} modelId → raw model record */
    this._modelCache = new Map();
  }

  // ========================================================================
  // 1. DETECT — interfaces + API key + service + models
  // ========================================================================

  async detect() {
    const details = {
      apiKeyConfigured: false,
      interfaces: [],
      serviceReachable: false,
      models: [],
      cliAvailable: false,
    };

    // --- 1a. API key detection -----------------------------------------
    this._apiKey = this._resolveApiKey();
    details.apiKeyConfigured = !!this._apiKey;

    // --- 1b. Interface detection ---------------------------------------
    this._interfaces = [];

    // API interface
    if (this._apiKey) {
      this._interfaces.push(InterfaceType.API);
      details.interfaces.push(InterfaceType.API);
    }

    // CLI interface (check if kimi CLI is installed)
    const cliDetected = this._detectCLI();
    if (cliDetected) {
      this._interfaces.push(InterfaceType.CLI);
      details.interfaces.push(InterfaceType.CLI);
      details.cliAvailable = true;
    }

    // ACP (Agent Communication Protocol) — check for local agent
    const acpDetected = await this._detectACP();
    if (acpDetected) {
      this._interfaces.push(InterfaceType.ACP);
      details.interfaces.push(InterfaceType.ACP);
    }

    if (this._interfaces.length === 0) {
      return {
        available: false,
        details,
        reason: 'No Kimi interfaces available (no API key, CLI, or ACP)',
      };
    }

    // --- 1c. Service reachability (API) --------------------------------
    if (this._interfaces.includes(InterfaceType.API)) {
      try {
        const data = await this._apiFetch('/models', { method: 'GET' });
        if (data && data.data) {
          details.serviceReachable = true;
          this.authenticated = true;

          // --- 1d. Dynamic model discovery -----------------------------
          this._modelCache.clear();
          for (const raw of data.data) {
            const normalised = this._normaliseModelRecord(raw);
            this.addModel(normalised);
            this._modelCache.set(normalised.id, { raw, normalised });
          }
          details.models = [...this._modelCache.keys()];
        }
      } catch (_e) {
        /* API unreachable */
      }
    }

    return {
      available: this._interfaces.length > 0 && (details.serviceReachable || details.cliAvailable),
      details,
    };
  }

  // ========================================================================
  // 2. AUTHENTICATE — verify API key
  // ========================================================================

  async authenticate(credentials) {
    const apiKey = credentials?.apiKey || this._resolveApiKey();
    if (!apiKey) {
      return { success: false, error: 'No API key provided or configured' };
    }

    try {
      const res = await this._rawFetch('/models', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });

      if (res && res.ok) {
        this._apiKey = apiKey;
        this.authenticated = true;
        return { success: true };
      }

      return { success: false, error: `Authentication failed: HTTP ${res?.status || 'no response'}` };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // ========================================================================
  // 3. HEALTH CHECK
  // ========================================================================

  async healthCheck() {
    const start = Date.now();
    try {
      const data = await this._apiFetch('/models', { method: 'GET' });
      const latency = Date.now() - start;
      const healthy = !!(data && data.data);
      this._lastHealth = { healthy, latency };
      return this._lastHealth;
    } catch (err) {
      const latency = Date.now() - start;
      this._lastHealth = { healthy: false, latency, error: err.message };
      return this._lastHealth;
    }
  }

  // ========================================================================
  // 4. LIST MODELS
  // ========================================================================

  async listModels() {
    if (!this._apiKey) return [];

    try {
      const data = await this._apiFetch('/models', { method: 'GET' });
      if (!data || !data.data) return [];

      return data.data.map((m) => this._normaliseModelRecord(m));
    } catch (err) {
      console.error('[KimiAdapter] listModels failed:', err.message);
      return [];
    }
  }

  // ========================================================================
  // 5. GET MODEL INFO
  // ========================================================================

  async getModelInfo(modelId) {
    if (!modelId || !this._apiKey) return null;

    // Fast path: cache
    if (this._modelCache.has(modelId)) {
      return this._modelCache.get(modelId).normalised;
    }

    // Slow path: list all and find
    try {
      const models = await this.listModels();
      return models.find((m) => m.id === modelId) || null;
    } catch (err) {
      console.error(`[KimiAdapter] getModelInfo(${modelId}) failed:`, err.message);
      return null;
    }
  }

  // ========================================================================
  // 6. EXECUTE — synchronous chat completion
  // ========================================================================

  async execute(request) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, tools } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (!this._apiKey) throw new Error('Kimi API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens };
    if (tools) body.tools = tools;

    const requestId = `kimi-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const data = await this._apiFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!data) throw new Error('Empty response from Kimi API');
      if (data.error) throw new Error(`Kimi API error: ${data.error.message || JSON.stringify(data.error)}`);

      return {
        id: data.id || requestId,
        model: data.model || model,
        choice: data.choices?.[0] || { message: { role: 'assistant', content: '' } },
        usage: data.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    } catch (err) {
      throw new Error(`Kimi execution failed: ${err.message}`);
    } finally {
      this._activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 7. STREAM — streaming chat completion
  // ========================================================================

  async stream(request, onChunk) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, tools } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (typeof onChunk !== 'function') throw new Error('onChunk callback is required');
    if (!this._apiKey) throw new Error('Kimi API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens, stream: true };
    if (tools) body.tools = tools;

    const requestId = `kimi-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const response = await this._rawFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        throw new Error(`Kimi stream HTTP ${response?.status || 'unknown'}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullContent = '';
      let usage = { promptTokens: 0, completionTokens: 0 };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n').filter((l) => l.startsWith('data: '));

        for (const line of lines) {
          const data = line.slice(6);
          if (data === '[DONE]') {
            onChunk({ content: '', done: true, usage });
            break;
          }
          try {
            const parsed = JSON.parse(data);
            const content = parsed.choices?.[0]?.delta?.content || '';
            if (content) {
              fullContent += content;
              onChunk({ content, done: false });
            }
            if (parsed.usage) {
              usage = {
                promptTokens: parsed.usage.prompt_tokens || 0,
                completionTokens: parsed.usage.completion_tokens || 0,
              };
            }
          } catch (_e) {
            /* skip malformed lines */
          }
        }
      }

      return {
        id: requestId,
        model,
        content: fullContent,
        usage: { ...usage, totalTokens: usage.promptTokens + usage.completionTokens },
      };
    } catch (err) {
      throw new Error(`Kimi streaming failed: ${err.message}`);
    } finally {
      this._activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 8. CANCEL — abort an in-flight request
  // ========================================================================

  async cancel(requestId) {
    const controller = this._activeRequests.get(requestId);
    if (controller) {
      controller.abort();
      this._activeRequests.delete(requestId);
      return true;
    }
    return false;
  }

  // ========================================================================
  // 9. CAPABILITIES — only report what's actually available
  // ========================================================================

  async getCapabilities() {
    const caps = [ModelCapability.COMPLETION, ModelCapability.STREAMING, ModelCapability.SYSTEM_PROMPT];

    // Check if any models support vision or tools
    for (const [, { raw }] of this._modelCache) {
      if (raw的能力?.includes('vision') || raw.id?.includes('vision')) {
        if (!caps.includes(ModelCapability.VISION)) caps.push(ModelCapability.VISION);
      }
    }

    return {
      supported: caps,
      interfaces: [...this._interfaces],
      limits: {
        maxConcurrentRequests: 5,
        maxTokensPerRequest: 131072,
        supportsBatching: false,
        supportsCancellation: true,
      },
    };
  }

  // ========================================================================
  // 10. USAGE
  // ========================================================================

  async usage() {
    return {
      apiKeyConfigured: !!this._apiKey,
      interfaces: [...this._interfaces],
      modelCount: this._modelCache.size,
      activeRequests: this._activeRequests.size,
      lastHealth: this._lastHealth,
    };
  }

  // ========================================================================
  // 11. STATUS — extended with Kimi-specific info
  // ========================================================================

  async status() {
    const base = await super.status();
    return {
      ...base,
      apiKeyConfigured: !!this._apiKey,
      interfaces: [...this._interfaces],
      cliPath: this._cliPath,
      modelCount: this._modelCache.size,
      activeRequests: this._activeRequests.size,
      lastHealth: this._lastHealth,
    };
  }

  // ========================================================================
  // PRIVATE — Interface Detection
  // ========================================================================

  /**
   * Detect if Kimi CLI is installed.
   */
  _detectCLI() {
    try {
      const out = execSync('kimi --version', {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
      });
      this._cliPath = 'kimi';
      return true;
    } catch (_e) {
      // Not installed
    }

    // Check common install paths on Windows
    const winPaths = [
      'C:\\Users\\' + os.userInfo().username + '\\AppData\\Roaming\\npm\\kimi.cmd',
      'C:\\Users\\' + os.userInfo().username + '\\AppData\\Roaming\\npm\\kimi',
    ];
    for (const p of winPaths) {
      try {
        execSync(`"${p}" --version`, {
          encoding: 'utf8',
          timeout: 5000,
          windowsHide: true,
        });
        this._cliPath = p;
        return true;
      } catch (_e) {
        /* continue */
      }
    }

    return false;
  }

  /**
   * Detect if Kimi ACP (Agent Communication Protocol) is available.
   * ACP is a local agent server — check common ports.
   */
  async _detectACP() {
    const ports = [7860, 7861, 8080, 9090];
    for (const port of ports) {
      try {
        const res = await fetch(`http://localhost:${port}/health`, {
          method: 'GET',
          signal: AbortSignal.timeout(1000),
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data.agent === 'kimi' || data.provider === 'moonshot') {
            return true;
          }
        }
      } catch (_e) {
        /* port not responding */
      }
    }
    return false;
  }

  // ========================================================================
  // PRIVATE — API key resolution (never expose)
  // ========================================================================

  _resolveApiKey() {
    const candidates = [
      process.env.MOONSHOT_API_KEY,
      process.env.KIMI_API_KEY,
      process.env.MOONSHOT_SECRET_KEY,
    ];
    return candidates.find((k) => typeof k === 'string' && k.length > 0) || null;
  }

  // ========================================================================
  // PRIVATE — Model record normalisation
  // ========================================================================

  _normaliseModelRecord(raw) {
    const modelId = raw.id || raw.name || 'unknown';
    const caps = [ModelCapability.COMPLETION, ModelCapability.STREAMING, ModelCapability.SYSTEM_PROMPT];

    // Detect capabilities from model metadata
    if (raw.能力 && Array.isArray(raw.能力)) {
      if (raw.能力.includes('vision') || raw.能力.includes('图像理解')) {
        caps.push(ModelCapability.VISION);
      }
    }

    return {
      id: modelId,
      name: raw.display_name || raw.name || modelId,
      provider: this.id,
      contextLength: raw.context_length || 4096,
      maxOutput: raw.max_output || 4096,
      capabilities: caps,
      pricing: this._getPricing(modelId),
      metadata: {
        ownedBy: raw.owned_by,
        createdAt: raw.created_at,
        permissions: raw.permissions,
      },
    };
  }

  _getPricing(modelId) {
    const pricing = {
      'moonshot-v1-8k': { prompt: 0.012, completion: 0.012 },
      'moonshot-v1-32k': { prompt: 0.024, completion: 0.024 },
      'moonshot-v1-128k': { prompt: 0.06, completion: 0.06 },
    };
    return pricing[modelId] || { prompt: 0.012, completion: 0.012 };
  }

  // ========================================================================
  // PRIVATE — HTTP helpers
  // ========================================================================

  async _apiFetch(path, { method = 'GET', body = null, signal = null } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

    try {
      const url = `${this.baseUrl}${path}`;
      const opts = {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this._apiKey}`,
        },
        signal: controller.signal,
      };
      if (body) opts.body = JSON.stringify(body);
      const res = await fetch(url, opts);
      if (!res.ok) return null;
      return await res.json();
    } catch (_e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async _rawFetch(path, { method = 'GET', body = null, headers = {}, signal = null } = {}) {
    const url = `${this.baseUrl}${path}`;
    const opts = {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this._apiKey}`,
        ...headers,
      },
    };
    if (body) opts.body = JSON.stringify(body);
    if (signal) opts.signal = signal;
    return fetch(url, opts);
  }
}

module.exports = KimiAdapter;
module.exports.InterfaceType = InterfaceType;
