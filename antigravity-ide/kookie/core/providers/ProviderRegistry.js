/**
 * ============================================================================
 * PROVIDER REGISTRY - Central Provider Management
 * Manages detection, registration, and routing to AI providers.
 *
 * Integrates with ProviderHealthManager for periodic health monitoring
 * of all registered providers (Gemini, Kimi, OpenAI, Claude, etc.).
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');
const { ProviderStatus } = require('./NativeAIProvider');

/**
 * ProviderRegistry - Central hub that manages all AI providers
 * MainBrain communicates with ProviderRegistry, not directly with adapters
 */
class ProviderRegistry extends EventEmitter {
  constructor() {
    super();
    this.providers = new Map();
    this.providersByCapability = new Map();
    this.healthCheckInterval = null;
    this.healthCheckFrequency = 300000; // 5 minutes
    this.initialized = false;

    /** @type {import('./ProviderHealthManager').ProviderHealthManager|null} */
    this._healthManager = null;
  }

  // ========================================================================
  // HEALTH MANAGER INTEGRATION
  // ========================================================================

  /**
   * Attach a ProviderHealthManager for automatic health monitoring.
   * When set, the registry delegates health checks to the manager instead
   * of running its own interval.
   *
   * @param {import('./ProviderHealthManager').ProviderHealthManager} healthManager
   * @param {Object} [options]
   * @param {number} [options.interval] - Monitoring interval in ms (default: 60s)
   * @param {boolean} [options.updateStatus=true] - Update provider status on health change
   */
  setHealthManager(healthManager, options = {}) {
    if (this._healthManager) {
      this._healthManager.disconnect();
    }

    this._healthManager = healthManager;

    // Stop the registry's own health check interval if health manager is attached
    if (healthManager) {
      this.stopHealthChecks();
      console.log('[ProviderRegistry] Health manager attached — own health checks stopped');
    }
  }

  /**
   * Get the attached health manager (if any).
   */
  getHealthManager() {
    return this._healthManager;
  }

  /**
   * Connect the health manager to this registry.
   * This starts automatic periodic health monitoring of all providers.
   *
   * @param {Object} [options]
   * @param {number} [options.interval] - Monitoring interval in ms
   * @param {boolean} [options.updateStatus] - Update provider status
   * @returns {Promise<void>}
   */
  async connectHealthManager(options = {}) {
    if (!this._healthManager) {
      throw new Error('No health manager attached. Call setHealthManager() first.');
    }

    await this._healthManager.connect(this, options);
  }

  // ========================================================================
  // LIFECYCLE
  // ========================================================================

  /**
   * Initialize the registry and detect all available providers.
   * If a health manager is attached, it will be connected automatically.
   */
  async initialize() {
    if (this.initialized) return;

    console.log('[ProviderRegistry] Initializing...');

    // Register built-in adapters
    await this.registerBuiltInAdapters();

    // Detect all providers
    await this.detectAllProviders();

    // Connect health manager if attached
    if (this._healthManager) {
      await this._healthManager.connect(this);
      console.log('[ProviderRegistry] Health manager connected during initialization');
    } else {
      // Fall back to built-in health checks
      this.startHealthChecks();
    }

    this.initialized = true;
    this.emit('initialized');
    console.log(`[ProviderRegistry] Initialized with ${this.providers.size} providers`);
  }

  /**
   * Register all built-in provider adapters
   */
  async registerBuiltInAdapters() {
    const adapterPaths = [
      './OllamaAdapter',
      './OpenAIAdapter',
      './ClaudeAdapter',
      './GeminiAdapter',
      './DeepSeekAdapter',
      './QwenAdapter',
      './KimiAdapter',
      './OpenRouterAdapter',
      './OmniRouteAdapter'
    ];

    for (const adapterPath of adapterPaths) {
      try {
        const AdapterClass = require(adapterPath);
        const adapter = new AdapterClass();
        this.registerProvider(adapter);
      } catch (error) {
        console.error(`[ProviderRegistry] Failed to load adapter ${adapterPath}:`, error.message);
      }
    }
  }

  /**
   * Register a provider adapter
   */
  registerProvider(provider) {
    if (!provider || !provider.id) {
      throw new Error('Invalid provider: must have an id');
    }

    if (this.providers.has(provider.id)) {
      console.warn(`[ProviderRegistry] Provider ${provider.id} already registered, updating...`);
    }

    this.providers.set(provider.id, provider);

    // Index by capabilities
    if (provider.supportedCapabilities) {
      for (const cap of provider.supportedCapabilities) {
        if (!this.providersByCapability.has(cap)) {
          this.providersByCapability.set(cap, new Set());
        }
        this.providersByCapability.get(cap).add(provider.id);
      }
    }

    this.emit('provider:registered', provider);
    console.log(`[ProviderRegistry] Registered provider: ${provider.name} (${provider.id})`);
  }

  /**
   * Unregister a provider
   */
  unregisterProvider(providerId) {
    const provider = this.providers.get(providerId);
    if (!provider) return false;

    // Remove from capability index
    if (provider.supportedCapabilities) {
      for (const cap of provider.supportedCapabilities) {
        const providers = this.providersByCapability.get(cap);
        if (providers) {
          providers.delete(providerId);
          if (providers.size === 0) {
            this.providersByCapability.delete(cap);
          }
        }
      }
    }

    this.providers.delete(providerId);
    this.emit('provider:unregistered', providerId);
    console.log(`[ProviderRegistry] Unregistered provider: ${providerId}`);
    return true;
  }

  /**
   * Detect all registered providers
   */
  async detectAllProviders() {
    console.log('[ProviderRegistry] Detecting all providers...');

    const detectionPromises = Array.from(this.providers.values()).map(async (provider) => {
      try {
        provider.setStatus(ProviderStatus.DETECTING);
        const result = await provider.detect();

        if (result.available) {
          provider.setStatus(ProviderStatus.READY);
          this.emit('provider:detected', provider, result);
          console.log(`[ProviderRegistry] Detected: ${provider.name} - ${JSON.stringify(result.details || {})}`);
        } else {
          provider.setStatus(ProviderStatus.UNAVAILABLE);
          this.emit('provider:unavailable', provider);
        }

        return { provider, available: result.available };
      } catch (error) {
        provider.setStatus(ProviderStatus.ERROR);
        this.emit('provider:error', provider, error);
        console.error(`[ProviderRegistry] Detection failed for ${provider.name}:`, error.message);
        return { provider, available: false, error };
      }
    });

    await Promise.allSettled(detectionPromises);
  }

  // ========================================================================
  // PROVIDER QUERIES
  // ========================================================================

  /**
   * Get a specific provider
   */
  getProvider(providerId) {
    return this.providers.get(providerId);
  }

  /**
   * Get all registered providers
   */
  getAllProviders() {
    return Array.from(this.providers.values());
  }

  /**
   * Get available providers (status = READY)
   */
  getAvailableProviders() {
    return this.getAllProviders().filter(p => p._status === ProviderStatus.READY);
  }

  /**
   * Get providers by capability
   */
  getProvidersByCapability(capability) {
    const providerIds = this.providersByCapability.get(capability) || new Set();
    return Array.from(providerIds)
      .map(id => this.providers.get(id))
      .filter(p => p && p._status === ProviderStatus.READY);
  }

  /**
   * Select the best provider for a given model/request
   */
  selectProvider(modelId, requiredCapabilities = []) {
    // If specific model requested, find provider that has it
    if (modelId) {
      for (const provider of this.getAvailableProviders()) {
        if (provider.models.has(modelId)) {
          return provider;
        }
      }
    }

    // Filter by required capabilities
    let candidates = this.getAvailableProviders();
    if (requiredCapabilities.length > 0) {
      candidates = candidates.filter(provider =>
        requiredCapabilities.every(cap => provider.supportedCapabilities.has(cap))
      );
    }

    // Return first available (could be enhanced with scoring/load balancing)
    return candidates[0] || null;
  }

  // ========================================================================
  // EXECUTION
  // ========================================================================

  /**
   * Execute a request through the appropriate provider
   */
  async execute(request) {
    const { model, ...rest } = request;
    const provider = this.selectProvider(model);

    if (!provider) {
      throw new Error(`No available provider for model: ${model}`);
    }

    this.emit('request:start', { provider, request });

    try {
      const result = await provider.execute({ model, ...rest });
      this.emit('request:complete', { provider, request, result });
      return result;
    } catch (error) {
      this.emit('request:error', { provider, request, error });
      throw error;
    }
  }

  /**
   * Stream a request through the appropriate provider
   */
  async stream(request, onChunk) {
    const { model, ...rest } = request;
    const provider = this.selectProvider(model);

    if (!provider) {
      throw new Error(`No available provider for model: ${model}`);
    }

    this.emit('stream:start', { provider, request });

    try {
      const result = await provider.stream({ model, ...rest }, onChunk);
      this.emit('stream:complete', { provider, request, result });
      return result;
    } catch (error) {
      this.emit('stream:error', { provider, request, error });
      throw error;
    }
  }

  /**
   * Cancel a request
   */
  async cancel(requestId) {
    for (const provider of this.getAvailableProviders()) {
      try {
        const result = await provider.cancel(requestId);
        if (result) return true;
      } catch (error) {
        console.error(`[ProviderRegistry] Cancel failed for ${provider.id}:`, error.message);
      }
    }
    return false;
  }

  // ========================================================================
  // HEALTH CHECKS (built-in fallback when no health manager attached)
  // ========================================================================

  /**
   * Start health check interval (only used when no health manager is attached)
   */
  startHealthChecks() {
    if (this.healthCheckInterval) return;
    if (this._healthManager) return; // Health manager handles this

    this.healthCheckInterval = setInterval(async () => {
      await this.performHealthChecks();
    }, this.healthCheckFrequency);

    console.log(`[ProviderRegistry] Built-in health checks started (every ${this.healthCheckFrequency / 1000}s)`);
  }

  /**
   * Stop health check interval
   */
  stopHealthChecks() {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = null;
      console.log('[ProviderRegistry] Health checks stopped');
    }
  }

  /**
   * Perform health checks on all providers (built-in fallback)
   */
  async performHealthChecks() {
    console.log('[ProviderRegistry] Performing health checks...');

    const checks = Array.from(this.providers.values()).map(async (provider) => {
      if (provider.status === ProviderStatus.UNAVAILABLE) return;

      try {
        provider.lastHealthCheck = new Date();
        provider.healthStatus = await provider.healthCheck();

        if (provider.healthStatus.healthy) {
          provider.setStatus(ProviderStatus.READY);
        } else {
          provider.setStatus(ProviderStatus.DEGRADED);
        }

        this.emit('health:check', provider, provider.healthStatus);
      } catch (error) {
        provider.setStatus(ProviderStatus.ERROR);
        provider.healthStatus = { healthy: false, error: error.message };
        this.emit('health:error', provider, error);
      }
    });

    await Promise.allSettled(checks);
  }

  // ========================================================================
  // STATUS
  // ========================================================================

  /**
   * Get registry status
   */
  async getStatus() {
    const providers = [];
    for (const provider of this.providers.values()) {
      providers.push(await provider.status());
    }

    return {
      initialized: this.initialized,
      providerCount: this.providers.size,
      availableCount: this.getAvailableProviders().length,
      healthManagerConnected: this._healthManager ? this._healthManager.isConnected() : false,
      providers,
      capabilities: Array.from(this.providersByCapability.keys())
    };
  }

  /**
   * Get all available models across all providers
   */
  async getAllModels() {
    const models = [];

    for (const provider of this.getAvailableProviders()) {
      try {
        const providerModels = await provider.listModels();
        models.push(...providerModels);
      } catch (error) {
        console.error(`[ProviderRegistry] Failed to list models for ${provider.id}:`, error.message);
      }
    }

    return models;
  }

  /**
   * Search for models by name or capability
   */
  searchModels(query) {
    const results = [];
    const queryLower = query.toLowerCase();

    for (const provider of this.getAvailableProviders()) {
      for (const [modelId, model] of provider.models) {
        if (modelId.toLowerCase().includes(queryLower) ||
            (model.name && model.name.toLowerCase().includes(queryLower))) {
          results.push({ ...model, provider: provider.id });
        }
      }
    }

    return results;
  }
}

// Singleton instance
let instance = null;

function getRegistry() {
  if (!instance) {
    instance = new ProviderRegistry();
  }
  return instance;
}

module.exports = { ProviderRegistry, getRegistry };
