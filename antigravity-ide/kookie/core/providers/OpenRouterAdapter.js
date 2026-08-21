/**
 * ============================================================================
 * OPENROUTER ADAPTER — First-Class Native Routing Backend
 *
 * Full native integration with OpenRouter API (multi-provider router).
 * Access 200+ models from OpenAI, Anthropic, Google, Meta, Mistral and more
 * via a single OpenAI-compatible API.
 *
 * Design rules:
 *   • Never expose API keys in logs, errors, or return values.
 *   • Never assume a particular model exists.
 *   • Support cancellation via AbortController.
 *   • Register with ProviderRegistry.
 *   • OpenRouter-specific: HTTP-Referer + X-Title headers for attribution.
 * ============================================================================
 */

'use strict';

const { NativeAIProvider, ProviderStatus, ModelCapability } = require('./NativeAIProvider');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const HEALTH_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------------------
// OpenRouterAdapter
// ---------------------------------------------------------------------------
class OpenRouterAdapter extends NativeAIProvider {
  constructor(config = {}) {
    super({
      id: 'openrouter',
      name: 'OpenRouter',
      version: '2.0.0',
      baseUrl: config.baseUrl || process.env.OPENROUTER_BASE_URL || DEFAULT_BASE_URL,
      ...config,
    });

    /** @type {string} Base URL for the OpenRouter API */
    this.baseUrl = this.config.baseUrl;

    /** @type {string|null} API key (stored securely, never exposed) */
    this._apiKey = null;

    /** @type {Map<string, AbortController>} requestId → controller */
    this._activeRequests = new Map();

    /** @type {{healthy: boolean, latency?: number, error?: string}|null} */
    this._lastHealth = null;

    /** @type {Map<string, object>} modelId → normalised model record */
    this._modelCache = new Map();

    /** @type {string} Attribution header for OpenRouter */
    this._httpReferer = config.httpReferer || process.env.OPENROUTER_HTTP_REFERER || 'https://kookie-ai.com';

    /** @type {string} App title for OpenRouter */
    this._xTitle = config.xTitle || process.env.OPENROUTER_X_TITLE || 'Kookie AI';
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
        reason: 'No OPENROUTER_API_KEY configured',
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
          'HTTP-Referer': this._httpReferer,
          'X-Title': this._xTitle,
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

      return data.data.map((m) => this._normaliseModelRecord(m));
    } catch (err) {
      console.error('[OpenRouterAdapter] listModels failed:', err.message);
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

    // OpenRouter uses the same /models endpoint; try to find it
    try {
      const data = await this._apiFetch('/models', { method: 'GET' });
      if (!data || !data.data) return null;

      const raw = data.data.find((m) => m.id === modelId);
      if (!raw) return null;
      return this._normaliseModelRecord(raw);
    } catch (err) {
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
    if (!this._apiKey) throw new Error('OpenRouter API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens };
    if (system) {
      body.messages = [{ role: 'system', content: system }, ...messages];
    }
    if (tools) body.tools = tools;

    const requestId = `openrouter-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const data = await this._apiFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!data) throw new Error('Empty response from OpenRouter API');
      if (data.error) throw new Error(`OpenRouter API error: ${data.error.message || JSON.stringify(data.error)}`);

      return {
        id: data.id || requestId,
        model: data.model || model,
        choice: data.choices?.[0] || { message: { role: 'assistant', content: '' } },
        usage: data.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    } catch (err) {
      throw new Error(`OpenRouter execution failed: ${err.message}`);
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
    if (!this._apiKey) throw new Error('OpenRouter API key not configured');

    const body = { model, messages, temperature, max_tokens: maxTokens, stream: true };
    if (system) {
      body.messages = [{ role: 'system', content: system }, ...messages];
    }

    const requestId = `openrouter-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const response = await this._rawFetch('/chat/completions', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        throw new Error(`OpenRouter stream HTTP ${response?.status || 'unknown'}`);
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
      throw new Error(`OpenRouter streaming failed: ${err.message}`);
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
      ModelCapability.TOOLS,
      ModelCapability.JSON_MODE,
    ];

    // OpenRouter aggregates many providers — check cached models for vision
    for (const [, { raw }] of this._modelCache) {
      const id = (raw.id || '').toLowerCase();
      if (id.includes('vision') || id.includes('gpt-4o') || id.includes('claude-3') || id.includes('gemini')) {
        if (!caps.includes(ModelCapability.VISION)) caps.push(ModelCapability.VISION);
      }
    }

    return {
      supported: caps,
      limits: {
        maxConcurrentRequests: 20,
        maxTokensPerRequest: 200000,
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
  // 11. STATUS — extended with OpenRouter-specific info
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
      process.env.OPENROUTER_API_KEY,
    ];
    return candidates.find((k) => typeof k === 'string' && k.length > 0) || null;
  }

  // ========================================================================
  // PRIVATE — Model record normalisation
  // ========================================================================

  _normaliseModelRecord(raw) {
    const modelId = raw.id || 'unknown';
    const caps = [ModelCapability.COMPLETION, ModelCapability.STREAMING, ModelCapability.SYSTEM_PROMPT];

    // OpenRouter models can be from any provider — detect by naming patterns
    const idLower = modelId.toLowerCase();

    // Vision detection
    if (idLower.includes('vision') || idLower.includes('gpt-4o') || idLower.includes('gpt-4-turbo') ||
        idLower.includes('claude-3') || idLower.includes('gemini')) {
      caps.push(ModelCapability.VISION);
    }

    // Tools detection (most modern models support this)
    if (idLower.includes('gpt-4') || idLower.includes('claude') || idLower.includes('gemini') ||
        idLower.includes('mistral') || idLower.includes('llama') || idLower.includes('qwen')) {
      caps.push(ModelCapability.TOOLS);
    }

    caps.push(ModelCapability.JSON_MODE);

    // Extract provider info from model ID (OpenRouter uses "provider/model" format)
    const slashIdx = modelId.indexOf('/');
    const providerPrefix = slashIdx > 0 ? modelId.slice(0, slashIdx) : null;

    return {
      id: modelId,
      name: raw.name || modelId,
      provider: this.id,
      providerPrefix,
      contextLength: raw.context_length || 4096,
      maxOutput: raw.top_provider?.max_completion_tokens || raw.max_output || 4096,
      capabilities: caps,
      pricing: this._parsePricing(raw.pricing),
      metadata: {
        owned_by: raw.owned_by || providerPrefix,
        created: raw.created,
        description: raw.description,
        architecture: raw.architecture,
      },
    };
  }

  /**
   * Parse OpenRouter pricing format (prompt/completion per token in dollars).
   * OpenRouter returns pricing as strings per token.
   */
  _parsePricing(rawPricing) {
    if (!rawPricing) return { prompt: 0, completion: 0 };
    return {
      prompt: parseFloat(rawPricing.prompt) || 0,
      completion: parseFloat(rawPricing.completion) || 0,
    };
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
          'HTTP-Referer': this._httpReferer,
          'X-Title': this._xTitle,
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
        'HTTP-Referer': this._httpReferer,
        'X-Title': this._xTitle,
      },
    };
    if (body) opts.body = JSON.stringify(body);
    if (signal) opts.signal = signal;
    return fetch(url, opts);
  }
}

module.exports = OpenRouterAdapter;
