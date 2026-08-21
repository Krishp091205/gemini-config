/**
 * ============================================================================
 * OLLAMA ADAPTER — First-Class Native Backend
 *
 * Full native integration with the Ollama local inference server.
 * Detects installation, service, models, GPU, VRAM, RAM, CPU.
 * Supports model discovery, information, inference, streaming, cancellation,
 * health monitoring, and graceful offline operation.
 *
 * Design rules:
 *   • Never auto-download huge models.
 *   • Never assume a particular model exists.
 *   • Always register with ProviderRegistry.
 * ============================================================================
 */

'use strict';

const os = require('os');
const EventEmitter = require('events');
const { execSync, spawn } = require('child_process');
const { NativeAIProvider, ProviderStatus, ModelCapability } = require('./NativeAIProvider');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const DEFAULT_PORT = 11434;
const HEALTH_TIMEOUT_MS = 3000;
const REQUEST_TIMEOUT_MS = 120_000;
const MODEL_SHOW_TIMEOUT_MS = 5000;

// ---------------------------------------------------------------------------
// OllamaAdapter
// ---------------------------------------------------------------------------
class OllamaAdapter extends NativeAIProvider {
  constructor(config = {}) {
    super({
      id: 'ollama',
      name: 'Ollama (Local)',
      version: '2.1.0',
      baseUrl: config.baseUrl || process.env.OLLAMA_BASE_URL || `http://localhost:${DEFAULT_PORT}`,
      ...config,
    });

    /** @type {EventEmitter} Event bus for download confirmation */
    this._events = new EventEmitter();

    /**
     * Synchronous confirmation callback.  Set this to intercept download requests.
     * @type {function|null} (request: {model, sizeBytes, sizeFormatted}) => boolean
     */
    this.onDownloadRequest = config.onDownloadRequest || null;

    /** @type {boolean} If true, auto-allow downloads without prompting */
    this.autoDownload = config.autoDownload || false;

    /** @type {number} Max model size (bytes) to auto-allow (default 4 GB) */
    this.maxAutoDownloadBytes = config.maxAutoDownloadBytes || 4 * 1024 * 1024 * 1024;

    /** @type {Set<string>} Models currently being downloaded */
    this._downloading = new Set();

    /** @type {Map<string, Promise>} model → pull promise (dedup concurrent pulls) */
    this._pullPromises = new Map();

    /** @type {string} Base URL for the Ollama HTTP API */
    this.baseUrl = this.config.baseUrl;

    // --- Runtime state ---------------------------------------------------
    /** @type {boolean} True after detect() confirms the binary exists */
    this.installed = false;

    /** @type {string|null} Ollama binary path */
    this.binaryPath = null;

    /** @type {string|null} Ollama version string */
    this.ollamaVersion = null;

    /** @type {boolean} True when the HTTP service is reachable */
    this.serviceRunning = false;

    /** @type {{nvidia?: object, amd?: object, cpu: object}} Hardware info */
    this.hardware = { cpu: this._detectCPU() };

    /** @type {{totalBytes: number, freeBytes: number}} */
    this.memory = this._detectMemory();

    /** @type {Map<string, object>} model name → raw model record */
    this.modelCache = new Map();

    /** @type {Map<string, AbortController>} requestId → controller */
    this.activeRequests = new Map();

    /** @type {{healthy: boolean, latency?: number, error?: string}|null} */
    this.lastHealth = null;
  }

  // ========================================================================
  // 1. DETECT — installation · service · models · GPU · VRAM · RAM · CPU
  // ========================================================================

  /**
   * Full detection pass. Returns `{ available, details }`.
   * `available` is true only when the Ollama HTTP service is reachable.
   */
  async detect() {
    const details = {
      installed: false,
      binaryPath: null,
      version: null,
      serviceRunning: false,
      hardware: null,
      models: [],
    };

    // --- 1a. Binary detection -------------------------------------------
    this.installed = this._detectInstallation();
    details.installed = this.installed;
    details.binaryPath = this.binaryPath;
    details.version = this.ollamaVersion;

    if (!this.installed) {
      return { available: false, details, reason: 'Ollama binary not found' };
    }

    // --- 1b. Service detection -----------------------------------------
    this.serviceRunning = await this._detectService();
    details.serviceRunning = this.serviceRunning;

    if (!this.serviceRunning) {
      return { available: false, details, reason: 'Ollama service not running' };
    }

    // --- 1c. Hardware detection ----------------------------------------
    this.hardware = await this._detectHardware();
    details.hardware = this.hardware;

    // --- 1d. Memory snapshot -------------------------------------------
    this.memory = this._detectMemory();

    // --- 1e. Model discovery -------------------------------------------
    try {
      const models = await this._fetchModelList();
      details.models = models.map((m) => m.name);
      this.modelCache.clear();
      for (const m of models) {
        this.addModel(this._normaliseModelRecord(m));
        this.modelCache.set(m.name, m);
      }
    } catch (_e) {
      // Service reachable but /api/tags failed — still consider available
      details.models = [];
    }

    this.authenticated = true;
    return { available: true, details };
  }

  // ========================================================================
  // 2. AUTHENTICATE — no-op for local server
  // ========================================================================

  async authenticate(_credentials) {
    this.authenticated = true;
    return { success: true };
  }

  // ========================================================================
  // 3. HEALTH CHECK
  // ========================================================================

  async healthCheck() {
    const start = Date.now();
    try {
      const res = await this._apiFetch('/api/tags', { method: 'GET', timeout: HEALTH_TIMEOUT_MS });
      const latency = Date.now() - start;
      const healthy = res !== null;
      this.lastHealth = { healthy, latency };
      return this.lastHealth;
    } catch (err) {
      const latency = Date.now() - start;
      this.lastHealth = { healthy: false, latency, error: err.message };
      return this.lastHealth;
    }
  }

  // ========================================================================
  // 4. LIST MODELS
  // ========================================================================

  async listModels() {
    try {
      const raw = await this._fetchModelList();
      const models = raw.map((m) => this._normaliseModelRecord(m));
      return models;
    } catch (err) {
      console.error('[OllamaAdapter] listModels failed:', err.message);
      return [];
    }
  }

  // ========================================================================
  // 5. GET MODEL INFO — uses /api/show (never auto-downloads)
  // ========================================================================

  async getModelInfo(modelId) {
    if (!modelId) return null;

    // Fast path: check local cache first
    if (this.modelCache.has(modelId)) {
      const cached = this.modelCache.get(modelId);
      return this._normaliseModelRecord(cached);
    }

    // Slow path: ask Ollama (will NOT download — only works for local models)
    try {
      const data = await this._apiFetch('/api/show', {
        method: 'POST',
        body: { name: modelId },
        timeout: MODEL_SHOW_TIMEOUT_MS,
      });
      if (!data) return null;
      return {
        id: modelId,
        name: modelId,
        provider: this.id,
        family: data.details?.family || 'unknown',
        parameterSize: data.details?.parameter_size || 'unknown',
        quantization: data.details?.quantization_level || 'unknown',
        contextLength: data.details?.context_length || 4096,
        capabilities: this._inferCapabilities(data),
        template: data.template || null,
        systemPrompt: data.system || null,
        details: data.details || null,
      };
    } catch (err) {
      console.error(`[OllamaAdapter] getModelInfo(${modelId}) failed:`, err.message);
      return null;
    }
  }

  // ========================================================================
  // 6. EXECUTE — synchronous chat completion
  // ========================================================================

  async execute(request) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, tools, format } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');

    // --- Ensure model is available (download if needed) -----------------
    await this._ensureModel(model);

    const body = {
      model,
      messages,
      stream: false,
      options: { temperature, num_predict: maxTokens },
    };
    if (tools) body.tools = tools;
    if (format) body.format = format;

    const requestId = `ollama-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this.activeRequests.set(requestId, controller);

    try {
      const data = await this._apiFetch('/api/chat', {
        method: 'POST',
        body,
        timeout: REQUEST_TIMEOUT_MS,
        signal: controller.signal,
      });

      return {
        id: requestId,
        model: data?.model || model,
        choice: {
          message: {
            role: 'assistant',
            content: data?.message?.content || '',
          },
          finishReason: data?.done ? 'stop' : 'length',
        },
        usage: {
          promptTokens: data?.prompt_eval_count || 0,
          completionTokens: data?.eval_count || 0,
          totalTokens: (data?.prompt_eval_count || 0) + (data?.eval_count || 0),
        },
        raw: data,
      };
    } catch (err) {
      throw new Error(`Ollama execution failed: ${err.message}`);
    } finally {
      this.activeRequests.delete(requestId);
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

    // --- Ensure model is available (download if needed) -----------------
    await this._ensureModel(model);

    const body = {
      model,
      messages,
      stream: true,
      options: { temperature, num_predict: maxTokens },
    };
    if (tools) body.tools = tools;

    const requestId = `ollama-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this.activeRequests.set(requestId, controller);

    try {
      const response = await this._rawFetch('/api/chat', {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        throw new Error(`Ollama stream HTTP ${response?.status || 'no response'}`);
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

            if (data.message?.content) {
              fullContent += data.message.content;
              onChunk({ content: data.message.content, done: false, model: data.model });
            }

            if (data.done) {
              usage = {
                promptTokens: data.prompt_eval_count || 0,
                completionTokens: data.eval_count || 0,
              };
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
        usage: {
          ...usage,
          totalTokens: usage.promptTokens + usage.completionTokens,
        },
      };
    } catch (err) {
      throw new Error(`Ollama streaming failed: ${err.message}`);
    } finally {
      this.activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 8. CANCEL — abort an in-flight request
  // ========================================================================

  async cancel(requestId) {
    const controller = this.activeRequests.get(requestId);
    if (controller) {
      controller.abort();
      this.activeRequests.delete(requestId);
      return true;
    }
    return false;
  }

  // ========================================================================
  // 9. CAPABILITIES
  // ========================================================================

  async getCapabilities() {
    return {
      supported: [
        ModelCapability.COMPLETION,
        ModelCapability.STREAMING,
        ModelCapability.TOOLS,
        ModelCapability.SYSTEM_PROMPT,
      ],
      limits: {
        maxConcurrentRequests: 1,
        maxTokensPerRequest: 32768,
        supportsBatching: false,
        supportsCancellation: true,
      },
      offlineCapable: true,
    };
  }

  // ========================================================================
  // 10. USAGE — loaded models and memory
  // ========================================================================

  async usage() {
    try {
      const data = await this._apiFetch('/api/ps', { method: 'GET', timeout: HEALTH_TIMEOUT_MS });
      if (!data) return { loadedModels: [], memoryUsage: 0, system: this.memory };

      const loaded = (data.models || []).map((m) => ({
        name: m.name,
        size: m.size,
        sizeFormatted: this._formatBytes(m.size),
        vram: m.details?.vram || null,
        processor: m.details?.processor || 'unknown',
      }));

      const totalVram = loaded.reduce((sum, m) => sum + (m.size || 0), 0);

      return {
        loadedModels: loaded,
        loadedCount: loaded.length,
        memoryUsage: totalVram,
        memoryUsageFormatted: this._formatBytes(totalVram),
        system: this.memory,
      };
    } catch (err) {
      return { loadedModels: [], memoryUsage: 0, error: err.message };
    }
  }

  // ========================================================================
  // 11. STATUS — extended with Ollama-specific info
  // ========================================================================

  async status() {
    const base = await super.status();
    return {
      ...base,
      installed: this.installed,
      binaryPath: this.binaryPath,
      ollamaVersion: this.ollamaVersion,
      serviceRunning: this.serviceRunning,
      hardware: this.hardware,
      memory: this.memory,
      lastHealth: this.lastHealth,
      activeRequests: this.activeRequests.size,
    };
  }

  // ========================================================================
  // 12. SYSTEM RESOURCES — GPU, VRAM, RAM, CPU
  // ========================================================================

  async getResources() {
    const cpu = this._detectCPU();
    const memory = this._detectMemory();
    const gpu = await this._detectGPU();

    return { cpu, memory, gpu, timestamp: new Date().toISOString() };
  }

  // ========================================================================
  // 13. DOWNLOAD CONFIRMATION — event-based model pull with confirmation
  // ========================================================================

  /**
   * Check if a model exists locally (in cache or loaded).
   * @param {string} modelId
   * @returns {Promise<boolean>}
   */
  async isModelAvailable(modelId) {
    // Fast path: check in-memory cache
    if (this.modelCache.has(modelId)) return true;

    // Slow path: ask Ollama /api/show (does NOT download)
    try {
      const data = await this._apiFetch('/api/show', {
        method: 'POST',
        body: { name: modelId },
        timeout: MODEL_SHOW_TIMEOUT_MS,
      });
      return data !== null;
    } catch (_e) {
      return false;
    }
  }

  /**
   * Ensure a model is available. If not, request download confirmation.
   * This is called automatically before execute() and stream().
   * @param {string} modelId
   * @throws {Error} if model not available and download denied
   */
  async _ensureModel(modelId) {
    if (await this.isModelAvailable(modelId)) return;

    // Model not found locally — need to download
    console.log(`[OllamaAdapter] Model '${modelId}' not found locally.`);

    // Get model size estimate
    const sizeInfo = await this._estimateModelSize(modelId);

    // Check auto-download settings
    if (this.autoDownload && sizeInfo.sizeBytes <= this.maxAutoDownloadBytes) {
      console.log(`[OllamaAdapter] Auto-downloading '${modelId}' (${sizeInfo.sizeFormatted})...`);
      await this._pullModel(modelId);
      return;
    }

    // Request confirmation via callback
    const allowed = await this._requestDownloadConfirmation(modelId, sizeInfo);

    if (allowed) {
      await this._pullModel(modelId);
    } else {
      throw new Error(
        `Model '${modelId}' is not available locally and download was denied. ` +
        `Download it manually with: ollama pull ${modelId}`
      );
    }
  }

  /**
   * Request download confirmation via callback or event.
   * @returns {Promise<boolean>}
   */
  async _requestDownloadConfirmation(modelId, sizeInfo) {
    const request = {
      model: modelId,
      sizeBytes: sizeInfo.sizeBytes,
      sizeFormatted: sizeInfo.sizeFormatted,
      provider: this.id,
      timestamp: new Date().toISOString(),
    };

    // 1. Try synchronous callback first
    if (typeof this.onDownloadRequest === 'function') {
      try {
        const result = this.onDownloadRequest(request);
        // Support both sync and async callbacks
        return typeof result === 'object' && result && typeof result.then === 'function'
          ? await result
          : Boolean(result);
      } catch (_e) {
        return false;
      }
    }

    // 2. Try event-based confirmation (async)
    return new Promise((resolve) => {
      this._events.emit('model:download:request', {
        ...request,
        respond: (allowed) => resolve(Boolean(allowed)),
      });

      // Timeout: deny after 30 seconds if no response
      const timer = setTimeout(() => {
        console.log(`[OllamaAdapter] Download confirmation timed out for '${modelId}' — denying.`);
        resolve(false);
      }, 30000);

      // Allow the event listener to clear the timeout
      this._events.once('model:download:response', (data) => {
        if (data.model === modelId) {
          clearTimeout(timer);
          resolve(Boolean(data.allowed));
        }
      });
    });
  }

  /**
   * Estimate model size before downloading.
   * Returns size info from Ollama manifest or defaults.
   */
  async _estimateModelSize(modelId) {
    try {
      const data = await this._apiFetch('/api/show', {
        method: 'POST',
        body: { name: modelId },
        timeout: MODEL_SHOW_TIMEOUT_MS,
      });
      if (data && data.details) {
        const size = data.details.parameter_size || 'unknown';
        return {
          sizeBytes: this._parseParameterSize(size),
          sizeFormatted: size,
          family: data.details.family || 'unknown',
          quantization: data.details.quantization_level || 'unknown',
        };
      }
    } catch (_e) {
      /* model not available via show */
    }

    // Default estimate for unknown models
    return {
      sizeBytes: 4 * 1024 * 1024 * 1024, // 4 GB default
      sizeFormatted: '~4 GB (estimated)',
      family: 'unknown',
      quantization: 'unknown',
    };
  }

  /**
   * Parse parameter size string to bytes.
   * e.g., '8.2B' → 8200000000, '700M' → 700000000
   */
  _parseParameterSize(sizeStr) {
    if (typeof sizeStr !== 'string') return 4 * 1024 * 1024 * 1024;
    const match = sizeStr.match(/([\d.]+)\s*([BbMmGgTt])/);
    if (!match) return 4 * 1024 * 1024 * 1024;
    const num = parseFloat(match[1]);
    const unit = match[2].toUpperCase();
    const multipliers = { B: 1e9, M: 1e6, G: 1e9, T: 1e12 };
    // Use the right multiplier based on unit
    if (unit === 'B') return Math.round(num * 1e9);
    if (unit === 'M') return Math.round(num * 1e6);
    if (unit === 'G') return Math.round(num * 1e9);
    if (unit === 'T') return Math.round(num * 1e12);
    return 4 * 1024 * 1024 * 1024;
  }

  /**
   * Pull a model from the Ollama registry.
   * Deduplicates concurrent pulls of the same model.
   */
  async _pullModel(modelId) {
    // Dedup: if already pulling, wait for existing promise
    if (this._pullPromises.has(modelId)) {
      return this._pullPromises.get(modelId);
    }

    const pullPromise = this._doPullModel(modelId);
    this._pullPromises.set(modelId, pullPromise);

    try {
      await pullPromise;
    } finally {
      this._pullPromises.delete(modelId);
    }
  }

  /**
   * Execute the actual model pull.
   */
  async _doPullModel(modelId) {
    this._downloading.add(modelId);
    this._events.emit('model:download:start', { model: modelId });

    console.log(`[OllamaAdapter] Pulling model '${modelId}'...`);
    const startTime = Date.now();

    try {
      const response = await this._rawFetch('/api/pull', {
        method: 'POST',
        body: { name: modelId, stream: true },
      });

      if (!response || !response.ok) {
        throw new Error(`Pull request failed: HTTP ${response?.status || 'no response'}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let lastStatus = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n').filter((l) => l.trim());

        for (const line of lines) {
          try {
            const data = JSON.parse(line);
            if (data.status) {
              lastStatus = data.status;
              this._events.emit('model:download:progress', {
                model: modelId,
                status: data.status,
                completed: data.completed || 0,
                total: data.total || 0,
              });
            }
          } catch (_e) {
            /* skip */
          }
        }
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`[OllamaAdapter] Model '${modelId}' pulled successfully (${elapsed}s).`);

      // Refresh model cache
      await this._refreshModelCache(modelId);

      this._events.emit('model:download:complete', { model: modelId, elapsed: parseFloat(elapsed) });
    } catch (err) {
      console.error(`[OllamaAdapter] Failed to pull '${modelId}':`, err.message);
      this._events.emit('model:download:error', { model: modelId, error: err.message });
      throw new Error(`Failed to download model '${modelId}': ${err.message}`);
    } finally {
      this._downloading.delete(modelId);
    }
  }

  /**
   * Refresh the model cache after a pull.
   */
  async _refreshModelCache(modelId) {
    try {
      const data = await this._apiFetch('/api/show', {
        method: 'POST',
        body: { name: modelId },
        timeout: MODEL_SHOW_TIMEOUT_MS,
      });
      if (data) {
        this.modelCache.set(modelId, {
          name: modelId,
          size: data.details?.parameter_size || 0,
          details: data.details,
        });
        this.addModel(this._normaliseModelRecord({
          name: modelId,
          size: 0,
          details: data.details,
          modified_at: new Date().toISOString(),
        }));
      }
    } catch (_e) {
      /* ignore */
    }
  }

  /**
   * Get download status.
   */
  getDownloadStatus() {
    return {
      downloading: [...this._downloading],
      autoDownload: this.autoDownload,
      maxAutoDownloadBytes: this.maxAutoDownloadBytes,
      maxAutoDownloadFormatted: this._formatBytes(this.maxAutoDownloadBytes),
    };
  }

  /**
   * Listen for download events.
   * @param {string} event - 'request', 'start', 'progress', 'complete', 'error'
   * @param {function} listener
   */
  onDownload(event, listener) {
    const eventMap = {
      request: 'model:download:request',
      start: 'model:download:start',
      progress: 'model:download:progress',
      complete: 'model:download:complete',
      error: 'model:download:error',
      response: 'model:download:response',
    };
    this._events.on(eventMap[event] || event, listener);
    return this; // for chaining
  }

  /**
   * Respond to a download request event.
   * @param {string} modelId
   * @param {boolean} allowed
   */
  respondToDownload(modelId, allowed) {
    this._events.emit('model:download:response', { model: modelId, allowed });
  }

  // ========================================================================
  // PRIVATE — Installation & Service Detection
  // ========================================================================

  /**
   * Detect whether the Ollama binary is installed.
   * Sets `this.binaryPath` and `this.ollamaVersion` on success.
   */
  _detectInstallation() {
    // 1. Try `ollama --version` to get version and confirm it exists
    try {
      const out = execSync('ollama --version', {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
      });
      this.ollamaVersion = out.trim().replace(/^ollama\s+version\s*/i, '') || out.trim();
      // Resolve binary path
      try {
        this.binaryPath = execSync('where ollama', {
          encoding: 'utf8',
          timeout: 3000,
          windowsHide: true,
        }).trim().split('\n')[0];
      } catch (_e) {
        // `where` may not exist; try `which` (Git Bash)
        try {
          this.binaryPath = execSync('which ollama', {
            encoding: 'utf8',
            timeout: 3000,
            windowsHide: true,
          }).trim();
        } catch (_e2) {
          this.binaryPath = 'ollama'; // name only
        }
      }
      this.installed = true;
      return true;
    } catch (_e) {
      // Not on PATH
    }

    // 2. Probe well-known Windows install paths
    const winPaths = [
      'C:\\Users\\' + os.userInfo().username + '\\AppData\\Local\\Programs\\Ollama\\ollama.exe',
      'C:\\Program Files\\Ollama\\ollama.exe',
    ];
    for (const p of winPaths) {
      try {
        const out = execSync(`"${p}" --version`, {
          encoding: 'utf8',
          timeout: 5000,
          windowsHide: true,
        });
        this.binaryPath = p;
        this.ollamaVersion = out.trim().replace(/^ollama\s+version\s*/i, '') || out.trim();
        this.installed = true;
        return true;
      } catch (_e) {
        /* continue */
      }
    }

    this.installed = false;
    this.binaryPath = null;
    this.ollamaVersion = null;
    return false;
  }

  /**
   * Probe the Ollama HTTP service.
   */
  async _detectService() {
    try {
      const data = await this._apiFetch('/api/tags', { method: 'GET', timeout: HEALTH_TIMEOUT_MS });
      if (data && (data.models !== undefined || typeof data === 'object')) {
        this.serviceRunning = true;
        return true;
      }
    } catch (_e) {
      /* not running */
    }
    this.serviceRunning = false;
    return false;
  }

  // ========================================================================
  // PRIVATE — Hardware Detection
  // ========================================================================

  async _detectHardware() {
    const cpu = this._detectCPU();
    const memory = this._detectMemory();
    const gpu = await this._detectGPU();
    return { cpu, memory, gpu };
  }

  _detectCPU() {
    const cpus = os.cpus();
    return {
      model: cpus[0]?.model || 'unknown',
      cores: cpus.length,
      speed: cpus[0]?.speed || 0,
      arch: os.arch(),
      platform: os.platform(),
    };
  }

  _detectMemory() {
    const total = os.totalmem();
    const free = os.freemem();
    return {
      totalBytes: total,
      freeBytes: free,
      usedBytes: total - free,
      totalFormatted: this._formatBytes(total),
      freeFormatted: this._formatBytes(free),
      usedFormatted: this._formatBytes(total - free),
      usedPercent: total > 0 ? ((total - free) / total * 100).toFixed(1) : '0',
    };
  }

  /**
   * Detect GPU(s) via nvidia-smi (NVIDIA) or rocm-smi (AMD).
   * Falls back to empty array if neither is available.
   */
  async _detectGPU() {
    // --- NVIDIA --------------------------------------------------------
    try {
      const raw = execSync(
        'nvidia-smi --query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu --format=csv,noheader,nounits',
        { encoding: 'utf8', timeout: 5000, windowsHide: true }
      );
      const gpus = raw
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [name, memTotal, memFree, temp, util] = line.split(',').map((s) => s.trim());
          return {
            vendor: 'nvidia',
            name,
            vramTotalMB: parseInt(memTotal, 10) || 0,
            vramFreeMB: parseInt(memFree, 10) || 0,
            temperatureC: parseInt(temp, 10) || 0,
            utilizationPercent: parseInt(util, 10) || 0,
          };
        });
      if (gpus.length > 0) return gpus;
    } catch (_e) {
      /* nvidia-smi not available */
    }

    // --- AMD ROCm ------------------------------------------------------
    try {
      const raw = execSync('rocm-smi --showmeminfo vram --csv', {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
      });
      // Basic parse — AMD output varies by driver version
      const lines = raw.trim().split('\n').slice(1); // skip header
      if (lines.length > 0) {
        return [{ vendor: 'amd', name: 'AMD GPU (ROCM)', raw: lines.join('\n') }];
      }
    } catch (_e) {
      /* rocm-smi not available */
    }

    // --- No GPU detected -----------------------------------------------
    return [];
  }

  // ========================================================================
  // PRIVATE — Model helpers
  // ========================================================================

  async _fetchModelList() {
    const data = await this._apiFetch('/api/tags', { method: 'GET', timeout: HEALTH_TIMEOUT_MS });
    return data?.models || [];
  }

  /**
   * Normalise a raw Ollama /api/tags model record into our standard format.
   */
  _normaliseModelRecord(raw) {
    const caps = [ModelCapability.COMPLETION, ModelCapability.SYSTEM_PROMPT];
    if (raw.details?.supports_tools) caps.push(ModelCapability.TOOLS);
    if (raw.details?.supports_vision) caps.push(ModelCapability.VISION);

    return {
      id: raw.name,
      name: raw.name,
      provider: this.id,
      family: raw.details?.family || 'unknown',
      parameterSize: raw.details?.parameter_size || 'unknown',
      quantization: raw.details?.quantization_level || 'unknown',
      contextLength: raw.details?.context_length || 4096,
      sizeBytes: raw.size || 0,
      sizeFormatted: this._formatBytes(raw.size || 0),
      modifiedAt: raw.modified_at || null,
      capabilities: caps,
      pricing: { prompt: 0, completion: 0 }, // always free locally
    };
  }

  /**
   * Infer model capabilities from /api/show response.
   */
  _inferCapabilities(data) {
    const caps = [ModelCapability.COMPLETION, ModelCapability.SYSTEM_PROMPT];
    if (data.details?.supports_tools) caps.push(ModelCapability.TOOLS);
    if (data.details?.supports_vision) caps.push(ModelCapability.VISION);
    if (data.template && data.template.includes('messages')) {
      caps.push(ModelCapability.STREAMING);
    }
    return caps;
  }

  // ========================================================================
  // PRIVATE — HTTP helpers
  // ========================================================================

  /**
   * JSON-fetch helper with timeout and optional abort signal.
   * Returns parsed JSON or null on failure.
   */
  async _apiFetch(path, { method = 'GET', body = null, timeout = HEALTH_TIMEOUT_MS, signal = null } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    // Chain external signal if provided
    if (signal) {
      signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    try {
      const url = `${this.baseUrl}${path}`;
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

  /**
   * Raw fetch — returns the Response object (for streaming).
   */
  async _rawFetch(path, { method = 'GET', body = null, signal = null } = {}) {
    const url = `${this.baseUrl}${path}`;
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (body) opts.body = JSON.stringify(body);
    if (signal) opts.signal = signal;
    return fetch(url, opts);
  }

  // ========================================================================
  // PRIVATE — Utilities
  // ========================================================================

  _formatBytes(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0) + ' ' + units[i];
  }
}

module.exports = OllamaAdapter;
