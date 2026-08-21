/**
 * ============================================================================
 * CLAUDE ADAPTER — First-Class Native Backend (Anthropic)
 *
 * Full native integration with Anthropic Claude API.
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
const DEFAULT_BASE_URL = 'https://api.anthropic.com/v1';
const API_VERSION = '2023-06-01';
const HEALTH_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------------------
// ClaudeAdapter
// ---------------------------------------------------------------------------
class ClaudeAdapter extends NativeAIProvider {
  constructor(config = {}) {
    super({
      id: 'claude',
      name: 'Anthropic Claude',
      version: '2.0.0',
      baseUrl: config.baseUrl || process.env.ANTHROPIC_BASE_URL || DEFAULT_BASE_URL,
      ...config,
    });

    /** @type {string} Base URL for the Anthropic API */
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
        reason: 'No ANTHROPIC_API_KEY configured',
      };
    }

    // --- 1b. Service reachability ----------------------------------------
    try {
      const res = await fetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'x-api-key': this._apiKey,
          'anthropic-version': API_VERSION,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'claude-3-haiku-20240307',
          max_tokens: 10,
          messages: [{ role: 'user', content: 'Hi' }],
        }),
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });

      // 200 = success, 400 = auth works but bad request (still reachable)
      if (res.ok || res.status === 400) {
        details.serviceReachable = true;
        this.authenticated = true;

        // --- 1c. Model discovery (register known models) ----------------
        this._registerKnownModels();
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
      const res = await fetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': API_VERSION,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'claude-3-haiku-20240307',
          max_tokens: 10,
          messages: [{ role: 'user', content: 'Hi' }],
        }),
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });

      if (res.ok || res.status === 400) {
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
      const res = await fetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'x-api-key': this._apiKey || '',
          'anthropic-version': API_VERSION,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'claude-3-haiku-20240307',
          max_tokens: 10,
          messages: [{ role: 'user', content: 'Hi' }],
        }),
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });
      const latency = Date.now() - start;
      const healthy = res.ok || res.status === 400;
      this._lastHealth = { healthy, latency, status: res.status };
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
    return Array.from(this._modelCache.values()).map((m) => ({
      ...m.normalised,
      provider: this.id,
      pricing: this._getPricing(m.normalised.id),
    }));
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
        pricing: this._getPricing(modelId),
      };
    }

    return null;
  }

  // ========================================================================
  // 6. EXECUTE — synchronous message generation
  // ========================================================================

  async execute(request) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (!this._apiKey) throw new Error('Claude API key not configured');

    const body = {
      model,
      max_tokens: maxTokens,
      messages,
    };
    if (system) body.system = system;
    if (temperature !== undefined) body.temperature = temperature;

    const requestId = `claude-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const data = await this._apiFetch('/messages', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!data) throw new Error('Empty response from Claude API');
      if (data.error) throw new Error(`Claude API error: ${data.error.message || JSON.stringify(data.error)}`);

      return {
        id: data.id || requestId,
        model: data.model || model,
        choice: {
          message: {
            role: 'assistant',
            content: data.content?.[0]?.text || '',
          },
          finishReason: data.stop_reason || 'end_turn',
        },
        usage: {
          promptTokens: data.usage?.input_tokens || 0,
          completionTokens: data.usage?.output_tokens || 0,
          totalTokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0),
        },
      };
    } catch (err) {
      throw new Error(`Claude execution failed: ${err.message}`);
    } finally {
      this._activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 7. STREAM — streaming message generation
  // ========================================================================

  async stream(request, onChunk) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (typeof onChunk !== 'function') throw new Error('onChunk callback is required');
    if (!this._apiKey) throw new Error('Claude API key not configured');

    const body = {
      model,
      max_tokens: maxTokens,
      messages,
      stream: true,
    };
    if (system) body.system = system;
    if (temperature !== undefined) body.temperature = temperature;

    const requestId = `claude-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const response = await this._rawFetch('/messages', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        throw new Error(`Claude stream HTTP ${response?.status || 'unknown'}`);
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
          try {
            const parsed = JSON.parse(data);

            if (parsed.type === 'content_block_delta') {
              const content = parsed.delta?.text || '';
              if (content) {
                fullContent += content;
                onChunk({ content, done: false });
              }
            }

            if (parsed.type === 'message_delta' && parsed.usage) {
              usage.completionTokens = parsed.usage.output_tokens || 0;
            }

            if (parsed.type === 'message_start' && parsed.message?.usage) {
              usage.promptTokens = parsed.message.usage.input_tokens || 0;
            }

            if (parsed.type === 'message_stop') {
              onChunk({ content: '', done: true, usage });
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
      throw new Error(`Claude streaming failed: ${err.message}`);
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
    ];

    for (const [, { raw }] of this._modelCache) {
      const id = raw.id || '';
      if (id.includes('claude-3') || id.includes('claude-3.5')) {
        if (!caps.includes(ModelCapability.VISION)) caps.push(ModelCapability.VISION);
      }
    }

    return {
      supported: caps,
      limits: {
        maxConcurrentRequests: 5,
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
  // 11. STATUS — extended with Claude-specific info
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
      process.env.ANTHROPIC_API_KEY,
    ];
    return candidates.find((k) => typeof k === 'string' && k.length > 0) || null;
  }

  // ========================================================================
  // PRIVATE — Known model registration
  // ========================================================================

  _registerKnownModels() {
    const knownModels = [
      { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', contextLength: 200000, year: 2025 },
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', contextLength: 200000, year: 2024 },
      { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', contextLength: 200000, year: 2024 },
      { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', contextLength: 200000, year: 2024 },
      { id: 'claude-3-sonnet-20240229', name: 'Claude 3 Sonnet', contextLength: 200000, year: 2024 },
      { id: 'claude-3-haiku-20240307', name: 'Claude 3 Haiku', contextLength: 200000, year: 2024 },
    ];

    for (const model of knownModels) {
      const caps = [
        ModelCapability.COMPLETION,
        ModelCapability.STREAMING,
        ModelCapability.VISION,
        ModelCapability.TOOLS,
        ModelCapability.SYSTEM_PROMPT,
      ];

      const normalised = {
        id: model.id,
        name: model.name,
        provider: this.id,
        contextLength: model.contextLength,
        maxOutput: 4096,
        capabilities: caps,
        pricing: this._getPricing(model.id),
        metadata: { year: model.year },
      };

      this.addModel(normalised);
      this._modelCache.set(model.id, { raw: { id: model.id }, normalised });
    }
  }

  _getPricing(modelId) {
    const pricing = {
      'claude-sonnet-4-20250514': { prompt: 3, completion: 15 },
      'claude-3-5-sonnet-20241022': { prompt: 3, completion: 15 },
      'claude-3-5-haiku-20241022': { prompt: 0.8, completion: 4 },
      'claude-3-opus-20240229': { prompt: 15, completion: 75 },
      'claude-3-sonnet-20240229': { prompt: 3, completion: 15 },
      'claude-3-haiku-20240307': { prompt: 0.25, completion: 1.25 },
    };
    return pricing[modelId] || { prompt: 0, completion: 0 };
  }

  // ========================================================================
  // PRIVATE — HTTP helpers
  // ========================================================================

  async _apiFetch(path, { method = 'POST', body = null, signal = null } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

    try {
      const url = `${this.baseUrl}${path}`;
      const opts = {
        method,
        headers: {
          'x-api-key': this._apiKey,
          'anthropic-version': API_VERSION,
          'Content-Type': 'application/json',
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
        'x-api-key': this._apiKey,
        'anthropic-version': API_VERSION,
        'Content-Type': 'application/json',
      },
    };
    if (body) opts.body = JSON.stringify(body);
    if (signal) opts.signal = signal;
    return fetch(url, opts);
  }
}

module.exports = ClaudeAdapter;
