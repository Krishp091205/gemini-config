/**
 * ============================================================================
 * CLI ADAPTER — Wraps NativeCLI as NativeAIProvider-Compatible Backend
 *
 * Bridges the gap between CLI backends and the ProviderRegistry by wrapping
 * a detected NativeCLI instance as a NativeAIProvider-compatible adapter.
 * This allows MainBrain to route tasks to CLIs through the same registry
 * used for API-based providers.
 *
 * Design rules:
 *   • Never fabricate support.
 *   • Never assume installation.
 *   • Never hard-code executable paths.
 *   • Delegate actual CLI invocation to the underlying NativeCLI.
 * ============================================================================
 */

'use strict';

const { execSync, spawn } = require('child_process');
const { NativeAIProvider, ProviderStatus, ModelCapability } = require('./NativeAIProvider');
const { CLIStatus, CLICapability } = require('./NativeCLI');

// ---------------------------------------------------------------------------
// CLIAdapter
// ---------------------------------------------------------------------------
class CLIAdapter extends NativeAIProvider {
  /**
   * @param {import('./NativeCLI').NativeCLI} cli - Detected CLI instance
   * @param {Object} [config] - Additional config overrides
   */
  constructor(cli, config = {}) {
    if (!cli || !cli.id) {
      throw new Error('CLIAdapter requires a valid NativeCLI instance');
    }

    super({
      id: cli.id,
      name: cli.name,
      version: cli.version || '1.0.0',
      ...config,
    });

    /** @type {import('./NativeCLI').NativeCLI} The underlying CLI */
    this._cli = cli;

    /** @type {Map<string, AbortController>} requestId → controller */
    this._activeRequests = new Map();

    /** @type {{healthy: boolean, latency?: number, error?: string}|null} */
    this._lastHealth = null;

    /** @type {Map<string, object>} modelId → normalised model record */
    this._modelCache = new Map();

    // Map CLI capabilities to ModelCapabilities
    this._mapCapabilities();
  }

  // ========================================================================
  // CAPABILITY MAPPING
  // ========================================================================

  _mapCapabilities() {
    if (this._cli.hasCapability(CLICapability.COMPLETION)) {
      this.supportedCapabilities.add(ModelCapability.COMPLETION);
    }
    if (this._cli.hasCapability(CLICapability.STREAMING)) {
      this.supportedCapabilities.add(ModelCapability.STREAMING);
    }
    if (this._cli.hasCapability(CLICapability.VISION)) {
      this.supportedCapabilities.add(ModelCapability.VISION);
    }
    if (this._cli.hasCapability(CLICapability.TOOLS)) {
      this.supportedCapabilities.add(ModelCapability.TOOLS);
    }
    if (this._cli.hasCapability(CLICapability.SYSTEM_PROMPT)) {
      this.supportedCapabilities.add(ModelCapability.SYSTEM_PROMPT);
    }
    if (this._cli.hasCapability(CLICapability.JSON_MODE)) {
      this.supportedCapabilities.add(ModelCapability.JSON_MODE);
    }
  }

  // ========================================================================
  // 1. DETECT — delegate to underlying CLI
  // ========================================================================

  async detect() {
    const result = await this._cli.detect();

    if (result.available) {
      this.setStatus(ProviderStatus.READY);
      this.authenticated = this._cli.authenticated;

      // Register a synthetic "cli" model
      this.addModel({
        id: `${this._cli.id}-model`,
        name: `${this._cli.name} (CLI)`,
        provider: this.id,
        contextLength: 32768,
        maxOutput: 4096,
        capabilities: [...this.supportedCapabilities],
        pricing: { prompt: 0, completion: 0 },
        metadata: {
          type: 'cli',
          binaryPath: this._cli.binaryPath,
          cliVersion: this._cli.cliVersion,
        },
      });
      this._modelCache.set(`${this._cli.id}-model`, {
        raw: { id: `${this._cli.id}-model` },
        normalised: {
          id: `${this._cli.id}-model`,
          name: `${this._cli.name} (CLI)`,
          provider: this.id,
        },
      });
    } else {
      this.setStatus(ProviderStatus.UNAVAILABLE);
    }

    return {
      available: result.available,
      details: {
        ...result.details,
        type: 'cli',
        adapterId: this.id,
      },
    };
  }

  // ========================================================================
  // 2. AUTHENTICATE — check CLI auth
  // ========================================================================

  async authenticate(credentials) {
    if (this._cli.authenticated) {
      this.authenticated = true;
      return { success: true, method: this._cli.authMethod };
    }
    return { success: false, error: `${this.name} not authenticated` };
  }

  // ========================================================================
  // 3. HEALTH CHECK — delegate to CLI
  // ========================================================================

  async healthCheck() {
    const health = await this._cli.healthCheck();
    this._lastHealth = health;
    return health;
  }

  // ========================================================================
  // 4. LIST MODELS — return the synthetic CLI model
  // ========================================================================

  async listModels() {
    if (!this._cli.isAvailable()) return [];
    return Array.from(this.models.values());
  }

  // ========================================================================
  // 5. GET MODEL INFO
  // ========================================================================

  async getModelInfo(modelId) {
    if (!modelId) return null;
    const model = this.models.get(modelId);
    return model ? { ...model, provider: this.id } : null;
  }

  // ========================================================================
  // 6. EXECUTE — invoke CLI non-interactively
  // ========================================================================

  async execute(request) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (!this._cli.isAvailable()) throw new Error(`${this.name} is not installed or available`);

    // Build prompt from messages
    const prompt = this._buildPrompt(messages, system);

    const requestId = `${this.id}-exec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const result = await this._executeCLI(prompt, {
        temperature,
        maxTokens,
        signal: controller.signal,
      });

      return {
        id: requestId,
        model: model,
        choice: { message: { role: 'assistant', content: result.content || '' } },
        usage: result.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    } catch (err) {
      throw new Error(`${this.name} execution failed: ${err.message}`);
    } finally {
      this._activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 7. STREAM — invoke CLI with streaming
  // ========================================================================

  async stream(request, onChunk) {
    const { model, messages, temperature = 0.7, maxTokens = 1024, system } = request;

    if (!model) throw new Error('model is required');
    if (!messages || !messages.length) throw new Error('messages array is required');
    if (typeof onChunk !== 'function') throw new Error('onChunk callback is required');
    if (!this._cli.isAvailable()) throw new Error(`${this.name} is not installed or available`);

    if (!this._cli.supportsStreaming) {
      // Fallback: execute non-streaming and emit as single chunk
      const result = await this.execute({ model, messages, temperature, maxTokens, system });
      onChunk({ content: result.choice?.message?.content || '', done: false });
      onChunk({ content: '', done: true });
      return result;
    }

    const prompt = this._buildPrompt(messages, system);

    const requestId = `${this.id}-stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this._activeRequests.set(requestId, controller);

    try {
      const result = await this._executeCLIStreaming(prompt, {
        temperature,
        maxTokens,
        signal: controller.signal,
        onChunk,
      });

      return {
        id: requestId,
        model,
        content: result.content || '',
        usage: result.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    } catch (err) {
      throw new Error(`${this.name} streaming failed: ${err.message}`);
    } finally {
      this._activeRequests.delete(requestId);
    }
  }

  // ========================================================================
  // 8. CANCEL — abort in-flight CLI process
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
  // 9. CAPABILITIES — from underlying CLI
  // ========================================================================

  async getCapabilities() {
    const caps = [...this.supportedCapabilities];

    return {
      supported: caps,
      limits: {
        maxConcurrentRequests: 3,
        maxTokensPerRequest: 32768,
        supportsBatching: false,
        supportsCancellation: true,
        type: 'cli',
        interactive: this._cli.supportsInteractive,
        nonInteractive: this._cli.supportsNonInteractive,
        acp: this._cli.supportsACP,
        mcp: this._cli.supportsMCP,
      },
    };
  }

  // ========================================================================
  // 10. USAGE
  // ========================================================================

  async usage() {
    return {
      installed: this._cli.installed,
      authenticated: this._cli.authenticated,
      modelCount: this.models.size,
      activeRequests: this._activeRequests.size,
      lastHealth: this._lastHealth,
      cliVersion: this._cli.cliVersion,
      binaryPath: this._cli.binaryPath,
    };
  }

  // ========================================================================
  // 11. STATUS
  // ========================================================================

  async status() {
    const base = await super.status();
    return {
      ...base,
      installed: this._cli.installed,
      authenticated: this._cli.authenticated,
      authMethod: this._cli.authMethod,
      modelCount: this.models.size,
      activeRequests: this._activeRequests.size,
      lastHealth: this._lastHealth,
      cliVersion: this._cli.cliVersion,
      binaryPath: this._cli.binaryPath,
      supportsInteractive: this._cli.supportsInteractive,
      supportsNonInteractive: this._cli.supportsNonInteractive,
      supportsStreaming: this._cli.supportsStreaming,
      supportsACP: this._cli.supportsACP,
      supportsMCP: this._cli.supportsMCP,
    };
  }

  // ========================================================================
  // PRIVATE — CLI Invocation
  // ========================================================================

  /**
   * Build a prompt string from messages array.
   * @param {Array} messages
   * @param {string} [system]
   * @returns {string}
   */
  _buildPrompt(messages, system) {
    const parts = [];
    if (system) parts.push(`System: ${system}`);
    for (const msg of messages) {
      if (msg.role === 'system') {
        parts.push(`System: ${msg.content}`);
      } else if (msg.role === 'assistant') {
        parts.push(`Assistant: ${msg.content}`);
      } else {
        parts.push(msg.content);
      }
    }
    return parts.join('\n\n');
  }

  /**
   * Execute CLI non-interactively.
   * @param {string} prompt
   * @param {Object} options
   * @returns {Promise<Object>}
   */
  async _executeCLI(prompt, options = {}) {
    const { signal } = options;

    return new Promise((resolve, reject) => {
      const binaryPath = this._cli.binaryPath;
      if (!binaryPath) {
        reject(new Error(`${this.name}: binary path not resolved`));
        return;
      }

      // Try common non-interactive invocation patterns
      const args = [prompt];

      const child = spawn(binaryPath, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 60000,
        windowsHide: true,
      });

      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (data) => { stdout += data.toString(); });
      child.stderr.on('data', (data) => { stderr += data.toString(); });

      if (signal) {
        signal.addEventListener('abort', () => {
          child.kill('SIGTERM');
          reject(new Error('Request cancelled'));
        }, { once: true });
      }

      child.on('close', (code) => {
        if (code === 0 || stdout.length > 0) {
          resolve({
            content: stdout.trim(),
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          });
        } else {
          reject(new Error(stderr || `Process exited with code ${code}`));
        }
      });

      child.on('error', (err) => {
        reject(err);
      });
    });
  }

  /**
   * Execute CLI with streaming output.
   * @param {string} prompt
   * @param {Object} options
   * @returns {Promise<Object>}
   */
  async _executeCLIStreaming(prompt, options = {}) {
    const { signal, onChunk } = options;

    return new Promise((resolve, reject) => {
      const binaryPath = this._cli.binaryPath;
      if (!binaryPath) {
        reject(new Error(`${this.name}: binary path not resolved`));
        return;
      }

      const args = [prompt];
      let fullContent = '';

      const child = spawn(binaryPath, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 60000,
        windowsHide: true,
      });

      let stderr = '';

      child.stdout.on('data', (data) => {
        const chunk = data.toString();
        fullContent += chunk;
        onChunk({ content: chunk, done: false });
      });

      child.stderr.on('data', (data) => { stderr += data.toString(); });

      if (signal) {
        signal.addEventListener('abort', () => {
          child.kill('SIGTERM');
          reject(new Error('Request cancelled'));
        }, { once: true });
      }

      child.on('close', (code) => {
        onChunk({ content: '', done: true });
        if (code === 0 || fullContent.length > 0) {
          resolve({
            content: fullContent,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          });
        } else {
          reject(new Error(stderr || `Process exited with code ${code}`));
        }
      });

      child.on('error', (err) => {
        reject(err);
      });
    });
  }
}

module.exports = CLIAdapter;
