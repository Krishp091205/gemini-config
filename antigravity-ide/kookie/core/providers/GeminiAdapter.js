/**
 * ============================================================================
 * GEMINI ADAPTER — First-Class Native Backend
 *
 * Full native integration with Google Gemini (Generative Language API).
 * Detects API key availability, discovers models dynamically, and only
 * reports capabilities that are actually available for each model.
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
const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const HEALTH_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------------------
// GeminiAdapter
// ---------------------------------------------------------------------------
class GeminiAdapter extends NativeAIProvider {
  constructor(config = {}) {
    super({
      id: 'gemini',
      name: 'Google Gemini',
      version: '2.0.0',
      baseUrl: config.baseUrl || process.env.GEMINI_BASE_URL || DEFAULT_BASE_URL,
      ...config,
    });

    /** @type {string} Base URL for the Gemini API */
    this.baseUrl = this.config.baseUrl;

    /** @type {string|null} API key (stored securely, never exposed) */
    this._apiKey = null;

    /** @type {Map<string, AbortController>} requestId → controller */
    this._activeRequests = new Map();

    /** @type {{healthy: boolean, latency?: number, error?: string}|null} */
    this._lastHealth = null;

    /** @type {Map<string, object>} modelId → raw model record */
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
      interfaces: [],
    };

    // --- 1a. API key detection (multiple env var sources) ---------------
    this._apiKey = this._resolveApiKey();
    details.apiKeyConfigured = !!this._apiKey;

    if (!this._apiKey) {
      return {
        available: false,
        details,
        reason: 'No GEMINI_API_KEY or GOOGLE_API_KEY configured',
      };
    }

    // --- 1b. Service reachability --------------------------------------
    try {
      const data = await this._apiFetch('/models', { method: 'GET' });
      if (data && data.models) {
        details.serviceReachable = true;
        this.authenticated = true;

        // --- 1c. Dynamic model discovery -------------------------------
        this._modelCache.clear();
        for (const raw of data.models) {
          const modelId = raw.name.replace('models/', '');
          if (!modelId.includes('gemini')) continue;

          const normalised = this._normaliseModelRecord(raw, modelId);
          this.addModel(normalised);
          this._modelCache.set(modelId, { raw, normalised });
        }

        details.models = [...this._modelCache.keys()];
        details.interfaces = ['api'];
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
      const res = await fetch(`${this.baseUrl}/models?key=${apiKey}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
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
      const healthy = !!(data && data.models);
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
      if (!data || !data.models) return [];

      const models = data.models
        .filter((m) => m.name.includes('gemini'))
        .map((m) => {
          const modelId = m.name.replace('models/', '');
          return this._normaliseModelRecord(m, modelId);
        });

      return models;
    } catch (err) {
      console.error('[GeminiAdapter] listModels failed:', err.message);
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

    // Slow path: API call
    try {
      const data = await this._apiFetch(`/models/${modelId}`, { method: 'GET' });
      if (!data) return null;
      return this._normaliseModelRecord(data, modelId);
    } catch (err) {
      console.error(`[GeminiAdapter] getModelInfo(${modelId}) failed:`, err.message);
      return null;
    }
  }

  // ========================================================================
  // 6. EXECUTE — synchronous generation
  // ========================================================================

  async execute(request) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (!this._apiKey) throw new Error('Gemini API key not configured');

    const contents = this._convertMessages(messages, system);
    const body = {
      contents,
      generationConfig: { temperature, maxOutputTokens: maxTokens },
    };

    const requestId = `gemini-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const data = await this._apiFetch(`/models/${model}:generateContent`, {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!data) throw new Error('Empty response from Gemini API');

      // Check for API errors in response
      if (data.error) {
        throw new Error(`Gemini API error: ${data.error.message || JSON.stringify(data.error)}`);
      }

      const content = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const finishReason = data.candidates?.[0]?.finishReason || 'UNKNOWN';

      return {
        id: requestId,
        model,
        choice: {
          message: { role: 'assistant', content },
          finishReason,
        },
        usage: {
          promptTokens: data.usageMetadata?.promptTokenCount || 0,
          completionTokens: data.usageMetadata?.candidatesTokenCount || 0,
          totalTokens: data.usageMetadata?.totalTokenCount || 0,
        },
        raw: data,
      };
    } catch (err) {
      throw new Error(`Gemini execution failed: ${err.message}`);
    } finally {
      this._activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 7. STREAM — streaming generation
  // ========================================================================

  async stream(request, onChunk) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (typeof onChunk !== 'function') throw new Error('onChunk callback is required');
    if (!this._apiKey) throw new Error('Gemini API key not configured');

    const contents = this._convertMessages(messages, system);
    const body = {
      contents,
      generationConfig: { temperature, maxOutputTokens: maxTokens },
    };

    const requestId = `gemini-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const response = await this._rawFetch(`/models/${model}:streamGenerateContent`, {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        const errorText = response ? await response.text().catch(() => '') : 'no response';
        throw new Error(`Gemini stream HTTP ${response?.status || 'unknown'}: ${errorText.slice(0, 200)}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullContent = '';
      let usage = { promptTokens: 0, completionTokens: 0 };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n').filter((l) => l.trim());

        for (const line of lines) {
          try {
            const data = JSON.parse(line);
            const content = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
            if (content) {
              fullContent += content;
              onChunk({ content, done: false, model: data.modelVersion });
            }
            if (data.usageMetadata) {
              usage = {
                promptTokens: data.usageMetadata.promptTokenCount || 0,
                completionTokens: data.usageMetadata.candidatesTokenCount || 0,
              };
            }
          } catch (_e) {
            /* skip malformed lines */
          }
        }
      }

      onChunk({ content: '', done: true, usage });

      return {
        id: requestId,
        model,
        content: fullContent,
        usage: { ...usage, totalTokens: usage.promptTokens + usage.completionTokens },
      };
    } catch (err) {
      throw new Error(`Gemini streaming failed: ${err.message}`);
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

    // Dynamically detect what models support
    if (this._modelCache.size > 0) {
      for (const [, { raw }] of this._modelCache) {
        const name = raw.name || '';
        if (name.includes('gemini-1.5') || name.includes('gemini-2')) {
          if (!caps.includes(ModelCapability.VISION)) caps.push(ModelCapability.VISION);
          if (!caps.includes(ModelCapability.TOOLS)) caps.push(ModelCapability.TOOLS);
        }
      }
    }

    return {
      supported: caps,
      limits: {
        maxConcurrentRequests: 10,
        maxTokensPerRequest: 8192,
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
  // 11. STATUS — extended with Gemini-specific info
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
      process.env.GEMINI_API_KEY,
      process.env.GOOGLE_API_KEY,
      process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    ];
    return candidates.find((k) => typeof k === 'string' && k.length > 0) || null;
  }

  // ========================================================================
  // PRIVATE — Message conversion
  // ========================================================================

  _convertMessages(messages, system) {
    const contents = [];

    // System prompt → user/model pair
    if (system) {
      contents.push({ role: 'user', parts: [{ text: system }] });
      contents.push({ role: 'model', parts: [{ text: 'Understood. I will follow these instructions.' }] });
    }

    for (const msg of messages) {
      if (msg.role === 'system') continue;
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      });
    }

    return contents;
  }

  // ========================================================================
  // PRIVATE — Model record normalisation
  // ========================================================================

  _normaliseModelRecord(raw, modelId) {
    const name = raw.name || modelId;
    const caps = [ModelCapability.COMPLETION, ModelCapability.STREAMING, ModelCapability.SYSTEM_PROMPT];

    // Detect capabilities from model name
    if (name.includes('gemini-1.5') || name.includes('gemini-2')) {
      caps.push(ModelCapability.VISION);
      caps.push(ModelCapability.TOOLS);
    }

    return {
      id: modelId,
      name: raw.displayName || raw.description || modelId,
      provider: this.id,
      contextLength: raw.inputTokenLimit || 32768,
      maxOutput: raw.outputTokenLimit || 4096,
      capabilities: caps,
      pricing: this._getPricing(name),
      metadata: {
        displayName: raw.displayName,
        description: raw.description,
        inputTokenLimit: raw.inputTokenLimit,
        outputTokenLimit: raw.outputTokenLimit,
        supportedGenerationMethods: raw.supportedGenerationMethods,
      },
    };
  }

  _getPricing(modelName) {
    const pricing = {
      'gemini-2.0-flash': { prompt: 0.1, completion: 0.4 },
      'gemini-1.5-pro': { prompt: 1.25, completion: 5 },
      'gemini-1.5-flash': { prompt: 0.075, completion: 0.3 },
      'gemini-1.0-pro': { prompt: 0.5, completion: 1.5 },
    };
    const key = Object.keys(pricing).find((k) => modelName.includes(k));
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
      const sep = path.includes('?') ? '&' : '?';
      const url = `${this.baseUrl}${path}${sep}key=${this._apiKey}`;
      const opts = {
        method,
        headers: { 'Content-Type': 'application/json' },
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
    const sep = path.includes('?') ? '&' : '?';
    const url = `${this.baseUrl}${path}${sep}key=${this._apiKey}`;
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (body) opts.body = JSON.stringify(body);
    if (signal) opts.signal = signal;
    return fetch(url, opts);
  }
}

module.exports = GeminiAdapter;
