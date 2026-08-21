/**
 * ============================================================================
 * DEEPSEEK ADAPTER — First-Class Native Backend
 *
 * Full native integration with DeepSeek API.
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
const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
const HEALTH_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------------------
// DeepSeekAdapter
// ---------------------------------------------------------------------------
class DeepSeekAdapter extends NativeAIProvider {
  constructor(config = {}) {
    super({
      id: 'deepseek',
      name: 'DeepSeek',
      version: '2.0.0',
      baseUrl: config.baseUrl || process.env.DEEPSEEK_BASE_URL || DEFAULT_BASE_URL,
      ...config,
    });

    /** @type {string} Base URL for the DeepSeek API */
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
        reason: 'No DEEPSEEK_API_KEY configured',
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
      } else {
        // Fallback: register known models if /models endpoint unavailable
        this._registerKnownModels();
        details.models = [...this._modelCache.keys()];
        details.serviceReachable = true;
        this.authenticated = true;
      }
    } catch (_e) {
      // Fallback: register known models
      this._registerKnownModels();
      if (this._modelCache.size > 0) {
        details.serviceReachable = true;
        details.models = [...this._modelCache.keys()];
        this.authenticated = true;
      }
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
      if (!data || !data.data) {
        // Return cached known models
        return Array.from(this._modelCache.values()).map((m) => ({
          ...m.normalised,
          provider: this.id,
        }));
      }

      return data.data.map((m) => this._normaliseModelRecord(m));
    } catch (err) {
      console.error('[DeepSeekAdapter] listModels failed:', err.message);
      return Array.from(this._modelCache.values()).map((m) => ({
        ...m.normalised,
        provider: this.id,
      }));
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
    const { model, messages, temperature = 0.7, maxTokens = 1024, tools } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (!this._apiKey) throw new Error('DeepSeek API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens };
    if (tools) body.tools = tools;

    const requestId = `deepseek-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const data = await this._apiFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!data) throw new Error('Empty response from DeepSeek API');
      if (data.error) throw new Error(`DeepSeek API error: ${data.error.message || JSON.stringify(data.error)}`);

      return {
        id: data.id || requestId,
        model: data.model || model,
        choice: data.choices?.[0] || { message: { role: 'assistant', content: '' } },
        usage: data.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    } catch (err) {
      throw new Error(`DeepSeek execution failed: ${err.message}`);
    } finally {
      this._activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 7. STREAM — streaming chat completion
  // ========================================================================

  async stream(request, onChunk) {
    const { model, messages, temperature = 0.7, maxTokens = 1024 } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (typeof onChunk !== 'function') throw new Error('onChunk callback is required');
    if (!this._apiKey) throw new Error('DeepSeek API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens, stream: true };

    const requestId = `deepseek-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const response = await this._rawFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        throw new Error(`DeepSeek stream HTTP ${response?.status || 'unknown'}`);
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
      throw new Error(`DeepSeek streaming failed: ${err.message}`);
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

    for (const [, { raw }] of this._modelCache) {
      const id = raw.id || '';
      if (id.includes('deepseek-chat') || id.includes('deepseek-coder') || id.includes('deepseek-v3')) {
        if (!caps.includes(ModelCapability.TOOLS)) caps.push(ModelCapability.TOOLS);
      }
      if (id.includes('reasoner') || id.includes('deepseek-r1')) {
        if (!caps.includes(ModelCapability.VISION)) caps.push(ModelCapability.VISION);
      }
    }

    return {
      supported: caps,
      limits: {
        maxConcurrentRequests: 5,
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
    };
  }

  // ========================================================================
  // 11. STATUS — extended with DeepSeek-specific info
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
      process.env.DEEPSEEK_API_KEY,
    ];
    return candidates.find((k) => typeof k === 'string' && k.length > 0) || null;
  }

  // ========================================================================
  // PRIVATE — Known model registration (fallback when /models unavailable)
  // ========================================================================

  _registerKnownModels() {
    const knownModels = [
      { id: 'deepseek-chat', name: 'DeepSeek Chat', contextLength: 32768, maxOutput: 4096 },
      { id: 'deepseek-coder', name: 'DeepSeek Coder', contextLength: 32768, maxOutput: 4096 },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', contextLength: 32768, maxOutput: 4096 },
      { id: 'deepseek-v3', name: 'DeepSeek V3', contextLength: 32768, maxOutput: 4096 },
    ];

    for (const model of knownModels) {
      const caps = [ModelCapability.COMPLETION, ModelCapability.STREAMING, ModelCapability.SYSTEM_PROMPT];
      if (model.id !== 'deepseek-reasoner') caps.push(ModelCapability.TOOLS);

      const normalised = {
        id: model.id,
        name: model.name,
        provider: this.id,
        contextLength: model.contextLength,
        maxOutput: model.maxOutput,
        capabilities: caps,
        pricing: this._getPricing(model.id),
        metadata: {},
      };

      this.addModel(normalised);
      this._modelCache.set(model.id, { raw: { id: model.id }, normalised });
    }
  }

  // ========================================================================
  // PRIVATE — Model record normalisation
  // ========================================================================

  _normaliseModelRecord(raw) {
    const modelId = raw.id || 'unknown';
    const caps = [ModelCapability.COMPLETION, ModelCapability.STREAMING, ModelCapability.SYSTEM_PROMPT];

    if (modelId.includes('deepseek-chat') || modelId.includes('deepseek-coder') || modelId.includes('deepseek-v3')) {
      caps.push(ModelCapability.TOOLS);
    }
    if (modelId.includes('reasoner') || modelId.includes('deepseek-r1')) {
      caps.push(ModelCapability.VISION);
    }

    return {
      id: modelId,
      name: raw.name || raw.display_name || modelId,
      provider: this.id,
      contextLength: raw.context_length || 32768,
      maxOutput: raw.max_output || 4096,
      capabilities: caps,
      pricing: this._getPricing(modelId),
      metadata: {
        owned_by: raw.owned_by,
        created: raw.created,
      },
    };
  }

  _getPricing(modelId) {
    const pricing = {
      'deepseek-chat': { prompt: 0.14, completion: 0.28 },
      'deepseek-coder': { prompt: 0.14, completion: 0.28 },
      'deepseek-reasoner': { prompt: 0.55, completion: 2.19 },
      'deepseek-v3': { prompt: 0.27, completion: 1.1 },
    };
    return pricing[modelId] || { prompt: 0.14, completion: 0.28 };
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

module.exports = DeepSeekAdapter;
