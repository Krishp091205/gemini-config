/**
 * ============================================================================
 * CLI REGISTRY — Central Management for AI CLI Backends
 *
 * Manages detection, registration, and lifecycle of all CLI backends.
 * Integrates with ProviderRegistry so MainBrain can route tasks to CLIs
 * through the same interface used for API-based providers.
 *
 * Design rules:
 *   • Never fabricate support.
 *   • Never assume installation.
 *   • Never hard-code executable paths.
 *   • All CLI detection is dynamic.
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');
const { CLIDetector } = require('./CLIDetector');
const { CLIAdapter } = require('./CLIAdapter');
const { NativeCLI, CLIStatus } = require('./NativeCLI');

/**
 * CLIRegistry — Central hub for all CLI backends.
 * Detects CLIs, creates CLIAdapters, and registers them with ProviderRegistry.
 */
class CLIRegistry extends EventEmitter {
  constructor(config = {}) {
    super();

    /** @type {CLIDetector} */
    this._detector = config.detector || new CLIDetector();

    /** @type {Map<string, CLIAdapter>} CLI id → CLIAdapter instance */
    this._adapters = new Map();

    /** @type {import('./ProviderRegistry').ProviderRegistry|null} */
    this._providerRegistry = config.providerRegistry || null;

    /** @type {boolean} */
    this._initialized = false;

    /** @type {number} Detection timestamp */
    this._detectedAt = null;
  }

  // ========================================================================
  // LIFECYCLE
  // ========================================================================

  /**
   * Initialize the CLI registry: detect all CLIs and create adapters.
   * @param {Object} [options]
   * @param {boolean} [options.registerWithProvider=true] - Register adapters with ProviderRegistry
   * @returns {Promise<Object>} Detection summary
   */
  async initialize(options = {}) {
    if (this._initialized) return this.getSummary();

    console.log('[CLIRegistry] Initializing...');

    // 1. Detect all CLIs
    await this._detector.detectAll();

    // 2. Create adapters for available CLIs
    const available = this._detector.getAvailable();
    for (const cliInfo of available) {
      const detector = this._detector.getDetector(cliInfo.id);
      if (detector) {
        const adapter = new CLIAdapter(detector);
        await adapter.detect(); // Run adapter's detection
        this._adapters.set(cliInfo.id, adapter);

        // Register with ProviderRegistry if requested
        if (options.registerWithProvider !== false && this._providerRegistry) {
          this._providerRegistry.registerProvider(adapter);
        }

        this.emit('cli:registered', { id: cliInfo.id, name: cliInfo.name });
      }
    }

    this._initialized = true;
    this._detectedAt = Date.now();

    const summary = this.getSummary();
    console.log(`[CLIRegistry] Initialized: ${summary.available} CLIs available out of ${summary.totalDetected}`);

    this.emit('registry:initialized', summary);
    return summary;
  }

  /**
   * Set the ProviderRegistry for integration.
   * @param {import('./ProviderRegistry').ProviderRegistry} registry
   */
  setProviderRegistry(registry) {
    this._providerRegistry = registry;
  }

  // ========================================================================
  // QUERY APIs
  // ========================================================================

  /**
   * Get all detected CLIs (available and unavailable).
   * @returns {Object[]}
   */
  getAll() {
    return this._detector.getAll();
  }

  /**
   * Get only available (installed) CLIs.
   * @returns {Object[]}
   */
  getAvailable() {
    return this._detector.getAvailable();
  }

  /**
   * Get a specific CLI adapter.
   * @param {string} cliId
   * @returns {CLIAdapter|null}
   */
  getAdapter(cliId) {
    return this._adapters.get(cliId) || null;
  }

  /**
   * Get a specific CLI detection result.
   * @param {string} cliId
   * @returns {Object|null}
   */
  getCLI(cliId) {
    return this._detector.get(cliId);
  }

  /**
   * Get all adapter instances.
   * @returns {CLIAdapter[]}
   */
  getAllAdapters() {
    return Array.from(this._adapters.values());
  }

  /**
   * Get available adapters.
   * @returns {CLIAdapter[]}
   */
  getAvailableAdapters() {
    return this.getAllAdapters().filter((a) => a._cli.isAvailable());
  }

  // ========================================================================
  // SELECTION APIs
  // ========================================================================

  /**
   * Select the best CLI adapter for a given task.
   * @param {Object} requirements
   * @param {string} [requirements.capability] - Required capability
   * @param {boolean} [requirements.needsStreaming] - Needs streaming support
   * @param {boolean} [requirements.needsInteractive] - Needs interactive mode
   * @param {boolean} [requirements.needsMCP] - Needs MCP support
   * @param {boolean} [requirements.needsACP] - Needs ACP support
   * @returns {CLIAdapter|null}
   */
  selectCLI(requirements = {}) {
    const candidates = this.getAvailableAdapters();

    if (candidates.length === 0) return null;

    // Filter by requirements
    let filtered = candidates;

    if (requirements.capability) {
      filtered = filtered.filter((a) => a._cli.hasCapability(requirements.capability));
    }
    if (requirements.needsStreaming) {
      filtered = filtered.filter((a) => a._cli.supportsStreaming);
    }
    if (requirements.needsInteractive) {
      filtered = filtered.filter((a) => a._cli.supportsInteractive);
    }
    if (requirements.needsMCP) {
      filtered = filtered.filter((a) => a._cli.supportsMCP);
    }
    if (requirements.needsACP) {
      filtered = filtered.filter((a) => a._cli.supportsACP);
    }

    // Return first available (could be enhanced with scoring)
    return filtered[0] || null;
  }

  /**
   * Find CLIs that have a specific capability.
   * @param {string} capability
   * @returns {CLIAdapter[]}
   */
  findByCapability(capability) {
    return this.getAvailableAdapters().filter((a) => a._cli.hasCapability(capability));
  }

  /**
   * Find CLIs that support a specific model.
   * @param {string} modelId
   * @returns {CLIAdapter[]}
   */
  findByModel(modelId) {
    // Most CLIs don't expose models — check if the model matches any adapter's synthetic model
    return this.getAvailableAdapters().filter((a) => a.models.has(modelId));
  }

  // ========================================================================
  // DETECTION REFRESH
  // ========================================================================

  /**
   * Re-detect all CLIs (e.g. after installing a new one).
   * @returns {Promise<Object>}
   */
  async refresh() {
    this._initialized = false;
    this._adapters.clear();
    this._detectedAt = null;
    return this.initialize({ registerWithProvider: !!this._providerRegistry });
  }

  /**
   * Re-detect a specific CLI.
   * @param {string} cliId
   * @returns {Promise<Object|null>}
   */
  async refreshOne(cliId) {
    const result = await this._detector.detectOne(cliId);
    if (!result) return null;

    // Recreate adapter if available
    if (result.available) {
      const detector = this._detector.getDetector(cliId);
      if (detector) {
        const adapter = new CLIAdapter(detector);
        await adapter.detect();
        this._adapters.set(cliId, adapter);

        if (this._providerRegistry) {
          // Unregister old adapter if exists, then register new one
          this._providerRegistry.unregisterProvider(cliId);
          this._providerRegistry.registerProvider(adapter);
        }

        this.emit('cli:refreshed', { id: cliId });
      }
    } else {
      // CLI no longer available — remove adapter
      this._adapters.delete(cliId);
      if (this._providerRegistry) {
        this._providerRegistry.unregisterProvider(cliId);
      }
      this.emit('cli:removed', { id: cliId });
    }

    return result;
  }

  // ========================================================================
  // STATUS
  // ========================================================================

  /**
   * Get registry summary.
   * @returns {Object}
   */
  getSummary() {
    const all = this._detector.getAll();
    const adapters = this.getAllAdapters();

    return {
      initialized: this._initialized,
      detectedAt: this._detectedAt,
      totalDetected: all.length,
      available: all.filter((c) => c.available).length,
      unavailable: all.filter((c) => !c.available).length,
      adapterCount: adapters.length,
      cliIds: all.map((c) => ({
        id: c.id,
        name: c.name,
        available: c.available,
        installed: c.installed || false,
        version: c.version || null,
        authenticated: c.authenticated || false,
      })),
    };
  }

  /**
   * Get detailed status for all CLIs.
   * @returns {Object[]}
   */
  getDetailedStatus() {
    return this.getAllAdapters().map((adapter) => adapter.getStatus());
  }

  // ========================================================================
  // CLEANUP
  // ========================================================================

  /**
   * Clear all registered CLIs and adapters.
   */
  clear() {
    this._adapters.clear();
    this._initialized = false;
    this._detectedAt = null;
    this.emit('registry:cleared');
  }
}

module.exports = { CLIRegistry };
