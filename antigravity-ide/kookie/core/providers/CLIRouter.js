/**
 * ============================================================================
 * CLI ROUTER — Routes Tasks to Compatible Native CLIs
 *
 * Integrates with MainBrain to route tasks to the best available CLI backend.
 * Supports capability-based selection, fallback chains, and automatic
 * degradation when CLIs become unavailable.
 *
 * Design rules:
 *   • Never fabricate support.
 *   • Never assume installation.
 *   • Never hard-code executable paths.
 *   • MainBrain routes tasks here → CLIRouter selects the best CLI → CLI executes.
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');
const { CLICapability } = require('./NativeCLI');

/**
 * CLIRouter — Routes tasks to compatible native CLIs.
 */
class CLIRouter extends EventEmitter {
  /**
   * @param {Object} config
   * @param {import('./CLIRegistry').CLIRegistry} config.registry
   */
  constructor(config = {}) {
    super();

    if (!config.registry) {
      throw new Error('CLIRouter requires a CLIRegistry instance');
    }

    /** @type {import('./CLIRegistry').CLIRegistry} */
    this._registry = config.registry;

    /** @type {string[]} Preferred CLI order (by id) */
    this._preferenceOrder = config.preferenceOrder || [];

    /** @type {Map<string, {calls: number, errors: number, avgLatency: number, lastUsed: Date}>} */
    this._stats = new Map();

    /** @type {number} Max errors before marking CLI degraded */
    this._maxErrors = config.maxErrors || 3;
  }

  // ========================================================================
  // ROUTING
  // ========================================================================

  /**
   * Route a task to the best available CLI.
   *
   * @param {Object} task
   * @param {string} task.request - User request text
   * @param {string} [task.taskType] - Task type (e.g. 'code_generation', 'chat')
   * @param {string} [task.preferredCLI] - Explicitly prefer a specific CLI id
   * @param {Object} [task.requirements] - Capability requirements
   * @returns {{adapter: import('./CLIAdapter').CLIAdapter, cliId: string}|null}
   */
  route(task = {}) {
    // 1. Explicit preference
    if (task.preferredCLI) {
      const adapter = this._registry.getAdapter(task.preferredCLI);
      if (adapter && adapter._cli.isAvailable()) {
        return { adapter, cliId: task.preferredCLI };
      }
    }

    // 2. Build requirements from task type
    const requirements = this._buildRequirements(task);

    // 3. Select by preference order first
    if (this._preferenceOrder.length > 0) {
      for (const cliId of this._preferenceOrder) {
        const adapter = this._registry.getAdapter(cliId);
        if (adapter && adapter._cli.isAvailable() && this._matchesRequirements(adapter, requirements)) {
          return { adapter, cliId };
        }
      }
    }

    // 4. Select best available by requirements
    const adapters = this._registry.getAvailableAdapters();
    const candidates = adapters.filter((a) => this._matchesRequirements(a, requirements));

    if (candidates.length === 0) {
      // Fallback: any available CLI
      const any = adapters[0];
      if (any) {
        return { adapter: any, cliId: any._cli.id };
      }
      return null;
    }

    // 5. Score candidates and pick the best
    candidates.sort((a, b) => this._scoreCandidate(b, requirements) - this._scoreCandidate(a, requirements));
    const best = candidates[0];
    return { adapter: best, cliId: best._cli.id };
  }

  /**
   * Execute a task through the routed CLI.
   * @param {Object} task - Task object (same format as route())
   * @param {Object} options - Execution options
   * @returns {Promise<Object>}
   */
  async execute(task = {}, options = {}) {
    const route = this.route(task);
    if (!route) {
      throw new Error('No compatible CLI found for this task');
    }

    const { adapter, cliId } = route;
    const start = Date.now();

    try {
      const result = await adapter.execute({
        model: `${cliId}-model`,
        messages: [{ role: 'user', content: task.request || '' }],
        temperature: options.temperature || 0.7,
        maxTokens: options.maxTokens || 1024,
        system: options.systemPrompt,
      });

      this._recordSuccess(cliId, Date.now() - start);
      return result;
    } catch (err) {
      this._recordError(cliId, err);
      throw err;
    }
  }

  /**
   * Stream a task through the routed CLI.
   * @param {Object} task
   * @param {Function} onChunk
   * @returns {Promise<Object>}
   */
  async stream(task = {}, onChunk) {
    const route = this.route(task);
    if (!route) {
      throw new Error('No compatible CLI found for this task');
    }

    const { adapter, cliId } = route;
    const start = Date.now();

    try {
      const result = await adapter.stream(
        {
          model: `${cliId}-model`,
          messages: [{ role: 'user', content: task.request || '' }],
          temperature: 0.7,
          maxTokens: 1024,
        },
        onChunk
      );

      this._recordSuccess(cliId, Date.now() - start);
      return result;
    } catch (err) {
      this._recordError(cliId, err);
      throw err;
    }
  }

  // ========================================================================
  // REQUIREMENTS BUILDING
  // ========================================================================

  /**
   * Build requirements object from task properties.
   * @param {Object} task
   * @returns {Object}
   */
  _buildRequirements(task) {
    const requirements = {};

    // Map task types to capabilities
    const taskTypeMap = {
      code_generation: CLICapability.CODE_GENERATION,
      file_editing: CLICapability.FILE_EDITING,
      chat: CLICapability.CHAT,
      completion: CLICapability.COMPLETION,
      vision: CLICapability.VISION,
    };

    if (task.taskType && taskTypeMap[task.taskType]) {
      requirements.capability = taskTypeMap[task.taskType];
    }

    // Merge explicit requirements
    if (task.requirements) {
      Object.assign(requirements, task.requirements);
    }

    return requirements;
  }

  /**
   * Check if an adapter matches the given requirements.
   * @param {import('./CLIAdapter').CLIAdapter} adapter
   * @param {Object} requirements
   * @returns {boolean}
   */
  _matchesRequirements(adapter, requirements) {
    const cli = adapter._cli;

    if (requirements.capability && !cli.hasCapability(requirements.capability)) {
      return false;
    }
    if (requirements.needsStreaming && !cli.supportsStreaming) {
      return false;
    }
    if (requirements.needsInteractive && !cli.supportsInteractive) {
      return false;
    }
    if (requirements.needsMCP && !cli.supportsMCP) {
      return false;
    }
    if (requirements.needsACP && !cli.supportsACP) {
      return false;
    }

    return true;
  }

  /**
   * Score a candidate adapter for selection priority.
   * @param {import('./CLIAdapter').CLIAdapter} adapter
   * @param {Object} requirements
   * @returns {number}
   */
  _scoreCandidate(adapter, requirements) {
    let score = 0;
    const cli = adapter._cli;

    // Authenticated CLIs score higher
    if (cli.authenticated) score += 10;

    // More capabilities = higher score
    score += cli.capabilities.size;

    // Streaming support is valuable
    if (cli.supportsStreaming) score += 5;

    // MCP/ACP support adds value
    if (cli.supportsMCP) score += 3;
    if (cli.supportsACP) score += 3;

    // Prefer CLIs with fewer errors
    const stats = this._stats.get(cli.id);
    if (stats) {
      score -= stats.errors * 2;
      score += Math.min(stats.calls, 10); // Reward successful usage
    }

    return score;
  }

  // ========================================================================
  // STATISTICS
  // ========================================================================

  _recordSuccess(cliId, latency) {
    if (!this._stats.has(cliId)) {
      this._stats.set(cliId, { calls: 0, errors: 0, avgLatency: 0, lastUsed: null });
    }
    const s = this._stats.get(cliId);
    s.calls++;
    s.avgLatency = (s.avgLatency * (s.calls - 1) + latency) / s.calls;
    s.lastUsed = new Date();
    this.emit('route:success', { cliId, latency });
  }

  _recordError(cliId, error) {
    if (!this._stats.has(cliId)) {
      this._stats.set(cliId, { calls: 0, errors: 0, avgLatency: 0, lastUsed: null });
    }
    const s = this._stats.get(cliId);
    s.errors++;
    s.lastUsed = new Date();

    // Auto-degrade if too many errors
    if (s.errors >= this._maxErrors) {
      const adapter = this._registry.getAdapter(cliId);
      if (adapter) {
        adapter.setStatus('degraded');
        this.emit('cli:degraded', { cliId, errors: s.errors });
      }
    }

    this.emit('route:error', { cliId, error: error?.message || String(error) });
  }

  /**
   * Get routing statistics.
   * @returns {Object}
   */
  getStats() {
    const stats = {};
    for (const [cliId, s] of this._stats) {
      stats[cliId] = { ...s };
    }
    return {
      preferenceOrder: [...this._preferenceOrder],
      cliStats: stats,
    };
  }

  /**
   * Set preferred CLI order.
   * @param {string[]} order - Array of CLI ids in preference order
   */
  setPreferenceOrder(order) {
    this._preferenceOrder = [...order];
    this.emit('preferences:changed', { order: this._preferenceOrder });
  }
}

module.exports = { CLIRouter };
