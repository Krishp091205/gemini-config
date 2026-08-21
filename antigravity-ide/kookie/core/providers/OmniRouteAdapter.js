/**
 * ============================================================================
 * OMNIROUTE ADAPTER — First-Class Native Routing Backend
 *
 * Full native integration with OmniRoute local AI routing service.
 * OmniRoute acts as a local proxy/router that aggregates multiple AI providers
 * behind a single OpenAI-compatible endpoint (default: localhost:20128/v1).
 *
 * Design rules:
 *   • Never expose API keys in logs, errors, or return values.
 *   • Never assume a particular model exists.
 *   • Support cancellation via AbortController.
 *   • Register with ProviderRegistry.
 *   • OmniRoute-specific: local service detection, route/capability discovery,
 *     transparent multi-provider routing through a single endpoint.
 * ============================================================================
 */

'use strict';

const { NativeAIProvider, ProviderStatus, ModelCapability } = require('./NativeAIProvider');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const DEFAULT_BASE_URL = 'http://localhost:20128/v1';
const HEALTH_TIMEOUT_MS = 3000;
const REQUEST_TIMEOUT_MS = 120_000;
const LOCAL_SERVICE_TIMEOUT_MS = 2000;

// ---------------------------------------------------------------------------
// OmniRouteAdapter
// ---------------------------------------------------------------------------
class OmniRouteAdapter extends NativeAIProvider {
  constructor(config = {}) {
    super({
      id: 'omniroute',
      name: 'OmniRoute',
      version: '2.0.0',
      baseUrl: config.baseUrl || process.env.KOOKIE_OMNIROUTE_BASE || DEFAULT_BASE_URL,
      ...config,
    });

    /** @type {string} Base URL for the OmniRoute API */
    this.baseUrl = this.config.baseUrl;

    /** @type {string|null} API key (stored securely, never exposed) */
    this._apiKey = null;

    /** @type {Map<string, AbortController>} requestId → controller */
    this._activeRequests = new Map();

    /** @type {{healthy: boolean, latency?: number, error?: string}|null} */
    this._lastHealth = null;

    /** @type {Map<string, object>} modelId → normalised model record */
    this._modelCache = new Map();

    /** @type {Array} Discovered routes (upstream providers) */
    this._discoveredRoutes = [];

    /** @type {boolean} Whether running on localhost */
    this._isLocal = this._isLocalUrl(this.baseUrl);
  }

  // ========================================================================
  // 1. DETECT — API key + service + model discovery + route discovery
  // ========================================================================

  async detect() {
    const details = {
      apiKeyConfigured: false,
      serviceReachable: false,
      isLocal: this._isLocal,
      models: [],
      routes: [],
    };

    // --- 1a. API key detection -------------------------------------------
    this._apiKey = this._resolveApiKey();
    details.apiKeyConfigured = !!this._apiKey;

    if (!this._apiKey) {
      return {
        available: false,
        details,
        reason: 'No OmniRoute API key configured (set KOOKIE_OMNIROUTE_KEY or KOOKIE_OMNIROUTE_API_KEY)',
      };
    }

    // --- 1b. Service reachability + model discovery ---------------------
    try {
      const data = await this._apiFetch('/models', { method: 'GET' });
      if (data && data.data) {
        details.serviceReachable = true;
        this.authenticated = true;

        this._modelCache.clear();
        for (const raw of data.data) {
          const normalised = this._normaliseModelRecord(raw);
          this.addModel(normalised);
          this._modelCache.set(normalised.id, { raw, normalised });
        }

        details.models = [...this._modelCache.keys()];
      }
    } catch (_e) {
      /* service unreachable */
    }

    // --- 1c. Route discovery (OmniRoute-specific) ----------------------
    try {
      const routesData = await this._apiFetch('/routes', { method: 'GET' });
      if (routesData && Array.isArray(routesData.routes)) {
        this._discoveredRoutes = routesData.routes;
        details.routes = routesData.routes.map((r) => ({
          id: r.id || r.name,
          provider: r.provider || r.upstream,
          models: r.models || [],
          healthy: r.healthy !== false,
        }));
      }
    } catch (_e) {
      /* /routes endpoint may not exist on all OmniRoute builds */
    }

    return {
      available: details.serviceReachable && details.models.length > 0,
      details,
    };
  }

  // ========================================================================
  // 2. AUTHENTICATE — verify API key / local service
  // ========================================================================

  async authenticate(credentials) {
    const apiKey = credentials?.apiKey || this._resolveApiKey();
    if (!apiKey) {
      return { success: false, error: 'No API key provided or configured' };
    }

    try {
      const res = await fetch(`${this.baseUrl}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(LOCAL_SERVICE_TIMEOUT_MS),
      });

      if (res.ok) {
        this._apiKey = apiKey;
        this.authenticated = true;
        return { success: true };
      }

      return { success: false, error: `Authentication failed: HTTP ${res.status}` };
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
      console.error('[OmniRouteAdapter] listModels failed:', err.message);
      return [];
    }
  }

  // ========================================================================
  // 5. GET MODEL INFO
  // ========================================================================

  async getModelInfo(modelId) {
    if (!modelId || !this._apiKey) return null;

    if (this._modelCache.has(modelId)) {
      return {
        ...this._modelCache.get(modelId).normalised,
        provider: this.id,
      };
    }

    return null;
  }

  // ========================================================================
  // 6. EXECUTE — synchronous chat completion
  // ========================================================================

  async execute(request) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system, tools } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (!this._apiKey) throw new Error('OmniRoute API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens };
    if (system) {
      body.messages = [{ role: 'system', content: system }, ...messages];
    }
    if (tools) body.tools = tools;

    const requestId = `omniroute-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const data = await this._apiFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!data) throw new Error('Empty response from OmniRoute API');
      if (data.error) throw new Error(`OmniRoute API error: ${data.error.message || JSON.stringify(data.error)}`);

      return {
        id: data.id || requestId,
        model: data.model || model,
        choice: data.choices?.[0] || { message: { role: 'assistant', content: '' } },
        usage: data.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    } catch (err) {
      throw new Error(`OmniRoute execution failed: ${err.message}`);
    } finally {
      this._activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 7. STREAM — streaming chat completion
  // ========================================================================

  async stream(request, onChunk) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (typeof onChunk !== 'function') throw new Error('onChunk callback is required');
    if (!this._apiKey) throw new Error('OmniRoute API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens, stream: true };
    if (system) {
      body.messages = [{ role: 'system', content: system }, ...messages];
    }

    const requestId = `omniroute-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const response = await this._rawFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        throw new Error(`OmniRoute stream HTTP ${response?.status || 'unknown'}`);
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
      throw new Error(`OmniRoute streaming failed: ${err.message}`);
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
    const caps = [
      ModelCapability.COMPLETION,
      ModelCapability.STREAMING,
      ModelCapability.SYSTEM_PROMPT,
    ];

    // OmniRoute is a local router — capabilities depend on upstream providers
    // Check cached models for advanced features
    for (const [, { raw }] of this._modelCache) {
      const id = (raw.id || '').toLowerCase();
      if (id.includes('vision') || id.includes('gpt-4o') || id.includes('claude-3') || id.includes('gemini')) {
        if (!caps.includes(ModelCapability.VISION)) caps.push(ModelCapability.VISION);
      }
      if (id.includes('gpt-4') || id.includes('claude') || id.includes('gemini') ||
          id.includes('mistral') || id.includes('llama') || id.includes('qwen')) {
        if (!caps.includes(ModelCapability.TOOLS)) caps.push(ModelCapability.TOOLS);
      }
    }

    // OmniRoute may support JSON mode depending on upstream
    if (this._modelCache.size > 0) {
      caps.push(ModelCapability.JSON_MODE);
    }

    return {
      supported: caps,
      limits: {
        maxConcurrentRequests: 10,
        maxTokensPerRequest: 32768,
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
      modelCount: this._modelCache.size,
      activeRequests: this._activeRequests.size,
      lastHealth: this._lastHealth,
      discoveredRoutes: this._discoveredRoutes.length,
    };
  }

  // ========================================================================
  // 11. STATUS — extended with OmniRoute-specific info
  // ========================================================================

  async status() {
    const base = await super.status();
    return {
      ...base,
      apiKeyConfigured: !!this._apiKey,
      modelCount: this._modelCache.size,
      activeRequests: this._activeRequests.size,
      lastHealth: this._lastHealth,
      isLocal: this._isLocal,
      discoveredRoutes: this._discoveredRoutes.length,
    };
  }

  // ========================================================================
  // 12. ROUTES — OmniRoute-specific route discovery
  // ========================================================================

  /**
   * Get discovered routes (upstream providers).
   * @returns {Array} List of route objects
   */
  getRoutes() {
    return this._discoveredRoutes;
  }

  /**
   * Check if a specific route/provider is available.
   * @param {string} routeId - Route identifier
   * @returns {boolean}
   */
  hasRoute(routeId) {
    return this._discoveredRoutes.some(
      (r) => (r.id === routeId || r.name === routeId || r.provider === routeId) && r.healthy !== false
    );
  }

  // ========================================================================
  // PRIVATE — API key resolution (never expose)
  // ========================================================================

  _resolveApiKey() {
    const candidates = [
      process.env.KOOKIE_OMNIROUTE_KEY,
      process.env.KOOKIE_OMNIROUTE_API_KEY,
      process.env.OMNIROUTE_API_KEY,
    ];
    // OmniRoute also has a default key for local dev
    const defaultKey = 'sk-f4f477ed0b9bb0da-975972-c85bf308';
    return candidates.find((k) => typeof k === 'string' && k.length > 0) || defaultKey;
  }

  // ========================================================================
  // PRIVATE — URL helpers
  // ========================================================================

  _isLocalUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
    } catch (_e) {
      return false;
    }
  }

  // ========================================================================
  // PRIVATE — Model record normalisation
  // ========================================================================

  _normaliseModelRecord(raw) {
    const modelId = raw.id || 'unknown';
    const caps = [ModelCapability.COMPLETION, ModelCapability.STREAMING, ModelCapability.SYSTEM_PROMPT];

    const idLower = modelId.toLowerCase();

    // Vision detection
    if (idLower.includes('vision') || idLower.includes('gpt-4o') || idLower.includes('gpt-4-turbo') ||
        idLower.includes('claude-3') || idLower.includes('gemini')) {
      caps.push(ModelCapability.VISION);
    }

    // Tools detection
    if (idLower.includes('gpt-4') || idLower.includes('claude') || idLower.includes('gemini') ||
        idLower.includes('mistral') || idLower.includes('llama') || idLower.includes('qwen')) {
      caps.push(ModelCapability.TOOLS);
    }

    caps.push(ModelCapability.JSON_MODE);

    return {
      id: modelId,
      name: raw.name || modelId,
      provider: this.id,
      contextLength: raw.context_length || raw.max_context_length || 4096,
      maxOutput: raw.max_output || raw.max_tokens || 4096,
      capabilities: caps,
      pricing: raw.pricing || { prompt: 0, completion: 0 },
      metadata: {
        upstream: raw.owned_by || raw.upstream,
        route: raw.route,
        created: raw.created,
      },
    };
  }

  // ========================================================================
  // PRIVATE — HTTP helpers
  // ========================================================================

  async _apiFetch(path, { method = 'GET', body = null, signal = null } = {}) {
    const controller = new AbortController();
    const timeout = this._isLocal ? LOCAL_SERVICE_TIMEOUT_MS : HEALTH_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeout);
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

  async _rawFetch(path, { method = 'POST', body = null, signal = null } = {}) {
    const url = `${this.baseUrl}${path}`;
    const opts = {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this._apiKey}`,
      },
    };
    if (body) opts.body = JSON.stringify(body);
    if (signal) opts.signal = signal;
    return fetch(url, opts);
  }
}

module.exports = OmniRouteAdapter;
