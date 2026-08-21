/**
 * ============================================================================
 * CAPABILITY REGISTRY - Capability Management
 * Tracks and manages capabilities across all providers
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');
const { ModelCapability } = require('./NativeAIProvider');

/**
 * CapabilityRegistry - Manages capability information across all providers
 */
class CapabilityRegistry extends EventEmitter {
  constructor() {
    super();
    this.capabilities = new Map();
    this.providersByCapability = new Map();
    this.capabilityHistory = new Map();
  }

  /**
   * Register a capability for a provider
   */
  registerCapability(providerId, capability, details = {}) {
    if (!capability) {
      throw new Error('Capability must be specified');
    }

    const capKey = `${providerId}:${capability}`;
    
    const capInfo = {
      provider: providerId,
      name: capability,
      details,
      registeredAt: new Date(),
      lastSeen: new Date(),
      enabled: true
    };

    this.capabilities.set(capKey, capInfo);

    // Index by capability name
    if (!this.providersByCapability.has(capability)) {
      this.providersByCapability.set(capability, new Map());
    }
    this.providersByCapability.get(capability).set(providerId, capInfo);

    // Track history
    if (!this.capabilityHistory.has(capKey)) {
      this.capabilityHistory.set(capKey, []);
    }
    this.capabilityHistory.get(capKey).push({
      timestamp: new Date(),
      event: 'registered',
      details
    });

    this.emit('capability:registered', capInfo);
    return capInfo;
  }

  /**
   * Unregister a capability for a provider
   */
  unregisterCapability(providerId, capability) {
    const capKey = `${providerId}:${capability}`;
    const capInfo = this.capabilities.get(capKey);
    
    if (!capInfo) return false;

    this.capabilities.delete(capKey);

    // Remove from provider index
    const providers = this.providersByCapability.get(capability);
    if (providers) {
      providers.delete(providerId);
      if (providers.size === 0) {
        this.providersByCapability.delete(capability);
      }
    }

    this.emit('capability:unregistered', capKey);
    return true;
  }

  /**
   * Enable a capability for a provider
   */
  enableCapability(providerId, capability) {
    const capKey = `${providerId}:${capability}`;
    const capInfo = this.capabilities.get(capKey);
    
    if (!capInfo) return false;

    capInfo.enabled = true;
    capInfo.lastSeen = new Date();
    this.capabilities.set(capKey, capInfo);

    this.emit('capability:enabled', capInfo);
    return true;
  }

  /**
   * Disable a capability for a provider
   */
  disableCapability(providerId, capability) {
    const capKey = `${providerId}:${capability}`;
    const capInfo = this.capabilities.get(capKey);
    
    if (!capInfo) return false;

    capInfo.enabled = false;
    capInfo.lastSeen = new Date();
    this.capabilities.set(capKey, capInfo);

    this.emit('capability:disabled', capInfo);
    return true;
  }

  /**
   * Get all capabilities for a provider
   */
  getProviderCapabilities(providerId) {
    const caps = [];
    for (const [key, capInfo] of this.capabilities) {
      if (capInfo.provider === providerId) {
        caps.push(capInfo);
      }
    }
    return caps;
  }

  /**
   * Get all providers for a capability
   */
  getCapabilityProviders(capability, enabledOnly = true) {
    const providers = this.providersByCapability.get(capability);
    if (!providers) return [];

    const result = [];
    for (const [providerId, capInfo] of providers) {
      if (!enabledOnly || capInfo.enabled) {
        result.push({ providerId, ...capInfo });
      }
    }
    return result;
  }

  /**
   * Check if a provider has a capability
   */
  hasCapability(providerId, capability) {
    const capKey = `${providerId}:${capability}`;
    const capInfo = this.capabilities.get(capKey);
    return !!(capInfo && capInfo.enabled);
  }

  /**
   * Check if a capability is available across any provider
   */
  isCapabilityAvailable(capability, enabledOnly = true) {
    const providers = this.getCapabilityProviders(capability, enabledOnly);
    return providers.length > 0;
  }

  /**
   * Get all available capabilities
   */
  getAllCapabilities() {
    return Array.from(this.providersByCapability.keys());
  }

  /**
   * Get capability statistics
   */
  getStats() {
    const capabilities = this.getAllCapabilities();
    const providers = new Set();

    for (const capInfo of this.capabilities.values()) {
      providers.add(capInfo.provider);
    }

    return {
      totalCapabilities: this.capabilities.size,
      uniqueCapabilities: capabilities.length,
      providerCount: providers.size,
      capabilities: capabilities.map(cap => ({
        name: cap,
        providerCount: this.providersByCapability.get(cap).size,
        enabledCount: this.getCapabilityProviders(cap, true).length
      }))
    };
  }

  /**
   * Get capability history
   */
  getCapabilityHistory(providerId, capability) {
    const capKey = `${providerId}:${capability}`;
    return this.capabilityHistory.get(capKey) || [];
  }

  /**
   * Clear all capabilities
   */
  clear() {
    this.capabilities.clear();
    this.providersByCapability.clear();
    this.capabilityHistory.clear();
    this.emit('registry:cleared');
  }
}

// Singleton instance
let instance = null;

function getCapabilityRegistry() {
  if (!instance) {
    instance = new CapabilityRegistry();
  }
  return instance;
}

module.exports = { CapabilityRegistry, getCapabilityRegistry, ModelCapability };
