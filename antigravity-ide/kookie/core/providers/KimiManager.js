/**
 * ============================================================================
 * KIMI MANAGER — Interface Selection, Capability Tracking, Fallback
 *
 * Higher-level manager that wraps KimiAdapter with:
 *   • Interface selection (API → CLI → ACP fallback chain)
 *   • Capability tracking per interface
 *   • Usage monitoring
 *   • Graceful degradation
 *
 * Never exposes API keys in any output.
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');
const { InterfaceType } = require('./KimiAdapter');

class KimiManager extends EventEmitter {
  constructor(config = {}) {
    super();

    /** @type {string} Active interface type */
    this._activeInterface = null;

    /** @type {string[]} Fallback chain order */
    this._fallbackChain = config.fallbackChain || [InterfaceType.API, InterfaceType.CLI, InterfaceType.ACP];

    /** @type {Map<string, {available: boolean, capabilities: string[], lastChecked: Date}>} */
    this._interfaceStatus = new Map();

    /** @type {Map<string, {calls: number, tokens: number, errors: number, lastCall: Date}>} */
    this._usage = new Map();

    /** @type {string|null} API key (never exposed) */
    this._apiKey = null;

    // Initialize interface status
    for (const iface of this._fallbackChain) {
      this._interfaceStatus.set(iface, {
        available: false,
        capabilities: [],
        lastChecked: null,
      });
    }
  }

  // ========================================================================
  // INTERFACE DETECTION
  // ========================================================================

  /**
   * Detect all available interfaces and select the best one.
   */
  async detect(adapter) {
    if (!adapter) throw new Error('adapter is required');

    const results = await adapter.detect();
    const details = results.details || {};

    // Update interface status
    this._interfaceStatus.set(InterfaceType.API, {
      available: details.serviceReachable || false,
      capabilities: details.serviceReachable ? ['completion', 'streaming'] : [],
      lastChecked: new Date(),
    });

    this._interfaceStatus.set(InterfaceType.CLI, {
      available: details.cliAvailable || false,
      capabilities: details.cliAvailable ? ['completion'] : [],
      lastChecked: new Date(),
    });

    this._interfaceStatus.set(InterfaceType.ACP, {
      available: (details.interfaces || []).includes(InterfaceType.ACP),
      capabilities: (details.interfaces || []).includes(InterfaceType.ACP) ? ['completion', 'streaming'] : [],
      lastChecked: new Date(),
    });

    // Select best interface
    this._activeInterface = this._selectBestInterface();

    this.emit('interfaces:detected', {
      active: this._activeInterface,
      status: this.getInterfaceStatus(),
    });

    return {
      activeInterface: this._activeInterface,
      interfaces: this.getInterfaceStatus(),
    };
  }

  /**
   * Select the best available interface from the fallback chain.
   */
  _selectBestInterface() {
    for (const iface of this._fallbackChain) {
      const status = this._interfaceStatus.get(iface);
      if (status && status.available) {
        return iface;
      }
    }
    return null;
  }

  // ========================================================================
  // INTERFACE MANAGEMENT
  // ========================================================================

  /**
   * Get the currently active interface.
   */
  getActiveInterface() {
    return this._activeInterface;
  }

  /**
   * Get status of all interfaces.
   */
  getInterfaceStatus() {
    const status = {};
    for (const [iface, info] of this._interfaceStatus) {
      status[iface] = { ...info };
    }
    return status;
  }

  /**
   * Manually set the active interface.
   */
  setActiveInterface(iface) {
    const status = this._interfaceStatus.get(iface);
    if (!status || !status.available) {
      throw new Error(`Interface ${iface} is not available`);
    }
    this._activeInterface = iface;
    this.emit('interface:changed', { active: iface });
  }

  /**
   * Fallback to the next available interface.
   */
  fallback() {
    const currentIdx = this._fallbackChain.indexOf(this._activeInterface);
    for (let i = currentIdx + 1; i < this._fallbackChain.length; i++) {
      const iface = this._fallbackChain[i];
      const status = this._interfaceStatus.get(iface);
      if (status && status.available) {
        this._activeInterface = iface;
        this.emit('interface:fallback', { from: this._fallbackChain[currentIdx], to: iface });
        return iface;
      }
    }
    return null;
  }

  // ========================================================================
  // CAPABILITY TRACKING
  // ========================================================================

  /**
   * Get capabilities for a specific interface.
   */
  getInterfaceCapabilities(iface) {
    const status = this._interfaceStatus.get(iface);
    return status ? status.capabilities : [];
  }

  /**
   * Get combined capabilities across all available interfaces.
   */
  getAllCapabilities() {
    const caps = new Set();
    for (const [, status] of this._interfaceStatus) {
      if (status.available) {
        for (const cap of status.capabilities) {
          caps.add(cap);
        }
      }
    }
    return [...caps];
  }

  /**
   * Check if a capability is available.
   */
  hasCapability(capability) {
    return this.getAllCapabilities().includes(capability);
  }

  // ========================================================================
  // USAGE TRACKING
  // ========================================================================

  /**
   * Record a successful call.
   */
  recordSuccess(iface, tokens = 0) {
    if (!this._usage.has(iface)) {
      this._usage.set(iface, { calls: 0, tokens: 0, errors: 0, lastCall: null });
    }
    const usage = this._usage.get(iface);
    usage.calls++;
    usage.tokens += tokens;
    usage.lastCall = new Date();
    this.emit('usage:recorded', { interface: iface, tokens });
  }

  /**
   * Record a failed call.
   */
  recordError(iface, error) {
    if (!this._usage.has(iface)) {
      this._usage.set(iface, { calls: 0, tokens: 0, errors: 0, lastCall: null });
    }
    const usage = this._usage.get(iface);
    usage.errors++;
    usage.lastCall = new Date();

    // If too many errors, mark interface as unavailable
    if (usage.errors >= 3) {
      const status = this._interfaceStatus.get(iface);
      if (status && status.available) {
        status.available = false;
        this.emit('interface:degraded', { interface: iface, errors: usage.errors });
        // Try fallback if this was the active interface
        if (this._activeInterface === iface) {
          this.fallback();
        }
      }
    }

    this.emit('usage:error', { interface: iface, error: error?.message || String(error) });
  }

  /**
   * Get usage stats.
   */
  getUsageStats() {
    const stats = {};
    for (const [iface, usage] of this._usage) {
      stats[iface] = { ...usage };
    }
    return stats;
  }

  // ========================================================================
  // SUMMARY (safe — no key exposure)
  // ========================================================================

  /**
   * Get a safe summary.
   */
  getSummary() {
    return {
      activeInterface: this._activeInterface,
      fallbackChain: [...this._fallbackChain],
      interfaces: this.getInterfaceStatus(),
      capabilities: this.getAllCapabilities(),
      usage: this.getUsageStats(),
    };
  }
}

module.exports = KimiManager;
