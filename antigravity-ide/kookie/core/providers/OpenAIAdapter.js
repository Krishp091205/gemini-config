/**
 * ============================================================================
 * OPENAI ADAPTER — First-Class Native Backend
 *
 * Full native integration with OpenAI API.
 * Detects API key, discovers models dynamically, only reports available caps.
 *
 * Design rules:
 *   • Never expose API keys in logs, errors, or return values.
 *   • Never assume a particular model exists.
 *   • Support cancellation via AbortController.
 *   • Register with ProviderRegistry.
 * ============================================================================
 */

'use strict';

const { NativeAIProvider, ProviderStatus, ModelCapability } = require('./NativeAIProvider');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const HEALTH_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------------------
// OpenAIAdapter
// ---------------------------------------------------------------------------
class OpenAIAdapter extends NativeAIProvider {
  constructor(config = {}) {
    super({
      id: 'openai',
      name: 'OpenAI',
      version: '2.0.0',
      baseUrl: config.baseUrl || process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL,
      ...config,
    });

    /** @type {string} Base URL for the OpenAI API */
    this.baseUrl = this.config.baseUrl;

    /** @type {string|null} API key (stored securely, never exposed) */
    this._apiKey = null;

    /** @type {Map<string, AbortController>} requestId → controller */
    this._activeRequests = new Map();

    /** @type {{healthy: boolean, latency?: number, error?: string}|null} */
    this._lastHealth = null;

    /** @type {Map<string, object>} modelId → normalised model record */
    this._modelCache = new Map();
  }

  // ========================================================================
  // 1. DETECT — API key + service + model discovery
  // ========================================================================

  async detect() {
    const details = {
      apiKeyConfigured: false,
      serviceReachable: false,
      models: [],
    };

    // --- 1a. API key detection -------------------------------------------
    this._apiKey = this._resolveApiKey();
    details.apiKeyConfigured = !!this._apiKey;

    if (!this._apiKey) {
      return {
        available: false,
        details,
        reason: 'No OPENAI_API_KEY configured',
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
          if (!raw.id.startsWith('gpt-') && !raw.id.startsWith('o1') && !raw.id.startsWith('o3')) continue;
          const normalised = this._normaliseModelRecord(raw);
          this.addModel(normalised);
          this._modelCache.set(normalised.id, { raw, normalised });
        }

        details.models = [...this._modelCache.keys()];
      }
    } catch (_e) {
      /* service unreachable */
    }

    return {
      available: details.serviceReachable && details.models.length > 0,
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
      const res = await fetch(`${this.baseUrl}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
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

      return data.data
        .filter((m) => m.id.startsWith('gpt-') || m.id.startsWith('o1') || m.id.startsWith('o3'))
        .map((m) => this._normaliseModelRecord(m));
    } catch (err) {
      console.error('[OpenAIAdapter] listModels failed:', err.message);
      return [];
    }
  }

  // ========================================================================
  // 5. GET MODEL INFO
  // ========================================================================

  async getModelInfo(modelId) {
    if (!modelId || !this._apiKey) return null;

    if (this._modelCache.has(modelId)) {
      return this._modelCache.get(modelId).normalised;
    }

    try {
      const data = await this._apiFetch(`/models/${modelId}`, { method: 'GET' });
      if (!data) return null;
      return this._normaliseModelRecord(data);
    } catch (err) {
      console.error(`[OpenAIAdapter] getModelInfo(${modelId}) failed:`, err.message);
      return null;
    }
  }

  // ========================================================================
  // 6. EXECUTE — synchronous chat completion
  // ========================================================================

  async execute(request) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system, tools } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (!this._apiKey) throw new Error('OpenAI API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens };
    if (system) {
      body.messages = [{ role: 'system', content: system }, ...messages];
    }
    if (tools) body.tools = tools;

    const requestId = `openai-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const data = await this._apiFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!data) throw new Error('Empty response from OpenAI API');
      if (data.error) throw new Error(`OpenAI API error: ${data.error.message || JSON.stringify(data.error)}`);

      return {
        id: data.id || requestId,
        model: data.model || model,
        choice: data.choices?.[0] || { message: { role: 'assistant', content: '' } },
        usage: data.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    } catch (err) {
      throw new Error(`OpenAI execution failed: ${err.message}`);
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
    if (!this._apiKey) throw new Error('OpenAI API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens, stream: true };
    if (system) {
      body.messages = [{ role: 'system', content: system }, ...messages];
    }

    const requestId = `openai-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const response = await this._rawFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        throw new Error(`OpenAI stream HTTP ${response?.status || 'unknown'}`);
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
      throw new Error(`OpenAI streaming failed: ${err.message}`);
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
      ModelCapability.JSON_MODE,
      ModelCapability.TOOLS,
    ];

    for (const [, { raw }] of this._modelCache) {
      const id = raw.id || '';
      if (id.includes('vision') || id.includes('gpt-4o') || id.includes('gpt-4-turbo')) {
        if (!caps.includes(ModelCapability.VISION)) caps.push(ModelCapability.VISION);
      }
    }

    return {
      supported: caps,
      limits: {
        maxConcurrentRequests: 10,
        maxTokensPerRequest: 128000,
        supportsBatching: true,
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
    };
  }

  // ========================================================================
  // 11. STATUS — extended with OpenAI-specific info
  // ========================================================================

  async status() {
    const base = await super.status();
    return {
      ...base,
      apiKeyConfigured: !!this._apiKey,
      modelCount: this._modelCache.size,
      activeRequests: this._activeRequests.size,
      lastHealth: this._lastHealth,
    };
  }

  // ========================================================================
  // PRIVATE — API key resolution (never expose)
  // ========================================================================

  _resolveApiKey() {
    const candidates = [
      process.env.OPENAI_API_KEY,
    ];
    return candidates.find((k) => typeof k === 'string' && k.length > 0) || null;
  }

  // ========================================================================
  // PRIVATE — Model record normalisation
  // ========================================================================

  _normaliseModelRecord(raw) {
    const modelId = raw.id || 'unknown';
    const caps = [ModelCapability.COMPLETION, ModelCapability.STREAMING, ModelCapability.SYSTEM_PROMPT];

    if (modelId.startsWith('gpt-4') || modelId.startsWith('o1') || modelId.startsWith('o3')) {
      caps.push(ModelCapability.TOOLS);
    }
    if (modelId.includes('vision') || modelId.includes('gpt-4o') || modelId.includes('gpt-4-turbo')) {
      caps.push(ModelCapability.VISION);
    }
    caps.push(ModelCapability.JSON_MODE);

    return {
      id: modelId,
      name: raw.id || modelId,
      provider: this.id,
      contextLength: this._getContextLength(modelId),
      maxOutput: 4096,
      capabilities: caps,
      pricing: this._getPricing(modelId),
      metadata: {
        owned_by: raw.owned_by,
        created: raw.created,
      },
    };
  }

  _getContextLength(modelId) {
    if (modelId.includes('128k') || modelId.includes('gpt-4o')) return 128000;
    if (modelId.includes('turbo')) return 128000;
    if (modelId.startsWith('gpt-4')) return 8192;
    if (modelId.startsWith('gpt-3.5')) return 16385;
    if (modelId.startsWith('o1') || modelId.startsWith('o3')) return 200000;
    return 4096;
  }

  _getPricing(modelId) {
    const pricing = {
      'gpt-4o': { prompt: 2.5, completion: 10 },
      'gpt-4o-mini': { prompt: 0.15, completion: 0.6 },
      'gpt-4-turbo': { prompt: 10, completion: 30 },
      'gpt-4': { prompt: 30, completion: 60 },
      'gpt-3.5-turbo': { prompt: 0.5, completion: 1.5 },
      'o1': { prompt: 15, completion: 60 },
      'o1-mini': { prompt: 3, completion: 12 },
      'o3-mini': { prompt: 1.1, completion: 4.4 },
    };
    const key = Object.keys(pricing).find((k) => modelId.startsWith(k));
    return pricing[key] || { prompt: 0, completion: 0 };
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

module.exports = OpenAIAdapter;
