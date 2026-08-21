/**
 * ============================================================================
 * PROVIDER HEALTH MANAGER - Health Monitoring
 * Monitors and reports health status for all providers.
 *
 * Can operate standalone or connected to a ProviderRegistry via connect().
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');
const { ProviderStatus } = require('./NativeAIProvider');

/**
 * ProviderHealthManager - Monitors and manages provider health
 */
class ProviderHealthManager extends EventEmitter {
  constructor(config = {}) {
    super();
    this.healthHistory = new Map();
    this.healthChecks = new Map();
    this.alerts = [];
    this.thresholds = {
      latencyWarning: config.latencyWarning || 1000,    // 1 second
      latencyCritical: config.latencyCritical || 5000,  // 5 seconds
      errorRateWarning: config.errorRateWarning || 0.1,  // 10%
      errorRateCritical: config.errorRateCritical || 0.3 // 30%
    };
    this.monitoringInterval = null;
    this.monitoringFrequency = config.monitoringFrequency || 60000; // 1 minute

    /** @type {import('./ProviderRegistry').ProviderRegistry|null} */
    this._registry = null;

    /** @type {boolean} */
    this._connected = false;
  }

  // ========================================================================
  // REGISTRY INTEGRATION
  // ========================================================================

  /**
   * Connect to a ProviderRegistry and start automatic health monitoring.
   * All registered providers (including Gemini, Kimi, etc.) will be monitored.
   *
   * @param {import('./ProviderRegistry').ProviderRegistry} registry
   * @param {Object} [options]
   * @param {number} [options.interval] - Monitoring interval in ms (default: 60s)
   * @param {boolean} [options.updateStatus=true] - Update provider status on health change
   * @param {boolean} [options.emitEvents=true] - Emit events on the registry
   * @returns {Promise<void>}
   */
  async connect(registry, options = {}) {
    if (!registry) throw new Error('registry is required');
    if (this._connected) {
      this.disconnect();
    }

    this._registry = registry;
    this._connected = true;
    this._updateStatus = options.updateStatus !== false;
    this._emitEvents = options.emitEvents !== false;

    const interval = options.interval || this.monitoringFrequency;

    // Listen for provider registration/unregistration
    this._onProviderRegistered = (provider) => {
      this.emit('provider:added', { id: provider.id, name: provider.name });
    };
    this._onProviderUnregistered = (providerId) => {
      this.emit('provider:removed', { id: providerId });
    };

    registry.on('provider:registered', this._onProviderRegistered);
    registry.on('provider:unregistered', this._onProviderUnregistered);

    // Start periodic monitoring
    this.startMonitoring(registry.getAllProviders(), interval);

    console.log(`[HealthManager] Connected to registry (${registry.providers.size} providers, interval=${interval / 1000}s)`);
  }

  /**
   * Disconnect from the current registry and stop monitoring.
   */
  disconnect() {
    if (this._registry) {
      if (this._onProviderRegistered) {
        this._registry.removeListener('provider:registered', this._onProviderRegistered);
      }
      if (this._onProviderUnregistered) {
        this._registry.removeListener('provider:unregistered', this._onProviderUnregistered);
      }
    }

    this.stopMonitoring();
    this._registry = null;
    this._connected = false;
    console.log('[HealthManager] Disconnected from registry');
  }

  /**
   * Check if connected to a registry.
   */
  isConnected() {
    return this._connected && this._registry !== null;
  }

  /**
   * Get the connected registry (if any).
   */
  getRegistry() {
    return this._registry;
  }

  // ========================================================================
  // MONITORING
  // ========================================================================

  /**
   * Start health monitoring on a list of providers.
   */
  startMonitoring(providers, interval = this.monitoringFrequency) {
    if (this.monitoringInterval) {
      this.stopMonitoring();
    }

    this._monitoredProviders = providers;

    this.monitoringInterval = setInterval(async () => {
      await this.performHealthChecks(providers);
    }, interval);

    console.log(`[HealthManager] Started monitoring ${providers.length} providers (every ${interval / 1000}s)`);
  }

  /**
   * Stop health monitoring.
   */
  stopMonitoring() {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = null;
      console.log('[HealthManager] Stopped monitoring');
    }
  }

  // ========================================================================
  // HEALTH CHECKS
  // ========================================================================

  /**
   * Perform health checks on all providers.
   * When connected to a registry, also updates provider status.
   */
  async performHealthChecks(providers) {
    const providerList = providers || (this._registry ? this._registry.getAllProviders() : []);

    const checks = providerList.map(async (provider) => {
      const startTime = Date.now();

      try {
        const health = await provider.healthCheck();
        const latency = Date.now() - startTime;

        const healthRecord = {
          provider: provider.id,
          timestamp: new Date(),
          healthy: health.healthy,
          latency,
          details: health,
          error: null
        };

        this.recordHealth(healthRecord);
        this.checkThresholds(healthRecord);
        this._syncProviderStatus(provider, healthRecord);

        return healthRecord;
      } catch (error) {
        const latency = Date.now() - startTime;

        const healthRecord = {
          provider: provider.id,
          timestamp: new Date(),
          healthy: false,
          latency,
          details: null,
          error: error.message
        };

        this.recordHealth(healthRecord);
        this.checkThresholds(healthRecord);
        this._syncProviderStatus(provider, healthRecord);

        return healthRecord;
      }
    });

    return Promise.allSettled(checks);
  }

  /**
   * Run a single health check on a specific provider.
   */
  async checkProvider(providerId) {
    if (!this._registry) throw new Error('Not connected to a registry');

    const provider = this._registry.getProvider(providerId);
    if (!provider) throw new Error(`Provider not found: ${providerId}`);

    const startTime = Date.now();
    try {
      const health = await provider.healthCheck();
      const latency = Date.now() - startTime;

      const healthRecord = {
        provider: provider.id,
        timestamp: new Date(),
        healthy: health.healthy,
        latency,
        details: health,
        error: null
      };

      this.recordHealth(healthRecord);
      this.checkThresholds(healthRecord);
      this._syncProviderStatus(provider, healthRecord);

      return healthRecord;
    } catch (error) {
      const latency = Date.now() - startTime;

      const healthRecord = {
        provider: provider.id,
        timestamp: new Date(),
        healthy: false,
        latency,
        details: null,
        error: error.message
      };

      this.recordHealth(healthRecord);
      this.checkThresholds(healthRecord);
      this._syncProviderStatus(provider, healthRecord);

      return healthRecord;
    }
  }

  /**
   * Sync provider status based on health check results.
   * @private
   */
  _syncProviderStatus(provider, healthRecord) {
    if (!this._updateStatus || !provider) return;

    const prevStatus = provider._status;

    if (healthRecord.healthy) {
      provider.setStatus(ProviderStatus.READY);
      provider.lastHealthCheck = healthRecord.timestamp;
      provider.healthStatus = healthRecord.details;
    } else {
      // Only degrade if currently READY; don't override UNAVAILABLE/ERROR
      if (prevStatus === ProviderStatus.READY || prevStatus === ProviderStatus.DEGRADED) {
        provider.setStatus(ProviderStatus.DEGRADED);
      }
      provider.lastHealthCheck = healthRecord.timestamp;
      provider.healthStatus = { healthy: false, error: healthRecord.error };
    }

    // Emit on registry if connected
    if (this._emitEvents && this._registry) {
      this._registry.emit('health:check', provider, healthRecord);
    }
  }

  // ========================================================================
  // RECORDING
  // ========================================================================

  /**
   * Record health check result.
   */
  recordHealth(healthRecord) {
    const { provider } = healthRecord;

    if (!this.healthHistory.has(provider)) {
      this.healthHistory.set(provider, []);
    }

    const history = this.healthHistory.get(provider);
    history.push(healthRecord);

    // Keep only last 100 records per provider
    if (history.length > 100) {
      history.shift();
    }

    this.emit('health:recorded', healthRecord);

    // Check thresholds and generate alerts
    this.checkThresholds(healthRecord);
  }

  // ========================================================================
  // THRESHOLDS & ALERTS
  // ========================================================================

  /**
   * Check health thresholds and generate alerts.
   */
  checkThresholds(healthRecord) {
    const { provider, latency, healthy, error } = healthRecord;

    // Latency alerts
    if (latency > this.thresholds.latencyCritical) {
      this.addAlert({
        type: 'latency_critical',
        provider,
        message: `Critical latency: ${latency}ms`,
        severity: 'critical',
        timestamp: new Date()
      });
    } else if (latency > this.thresholds.latencyWarning) {
      this.addAlert({
        type: 'latency_warning',
        provider,
        message: `High latency: ${latency}ms`,
        severity: 'warning',
        timestamp: new Date()
      });
    }

    // Error alerts
    if (!healthy && error) {
      this.addAlert({
        type: 'health_error',
        provider,
        message: `Health check failed: ${error}`,
        severity: 'error',
        timestamp: new Date()
      });
    }
  }

  /**
   * Add an alert.
   */
  addAlert(alert) {
    this.alerts.push(alert);

    // Keep only last 100 alerts
    if (this.alerts.length > 100) {
      this.alerts.shift();
    }

    this.emit('alert:new', alert);
    console.warn(`[HealthManager] Alert: ${alert.message} (${alert.provider})`);
  }

  // ========================================================================
  // QUERIES
  // ========================================================================

  /**
   * Get health history for a provider.
   */
  getHealthHistory(providerId, limit = 10) {
    const history = this.healthHistory.get(providerId) || [];
    return history.slice(-limit);
  }

  /**
   * Get health statistics for a provider.
   */
  getHealthStats(providerId) {
    const history = this.healthHistory.get(providerId) || [];

    if (history.length === 0) {
      return { provider: providerId, noData: true };
    }

    const healthyChecks = history.filter(h => h.healthy);
    const latencies = history.map(h => h.latency);

    return {
      provider: providerId,
      totalChecks: history.length,
      healthyChecks: healthyChecks.length,
      unhealthyChecks: history.length - healthyChecks.length,
      healthRate: healthyChecks.length / history.length,
      avgLatency: latencies.reduce((a, b) => a + b, 0) / latencies.length,
      minLatency: Math.min(...latencies),
      maxLatency: Math.max(...latencies),
      lastCheck: history[history.length - 1].timestamp,
      lastHealthy: healthyChecks.length > 0 ? healthyChecks[healthyChecks.length - 1].timestamp : null
    };
  }

  /**
   * Get overall system health.
   */
  getSystemHealth() {
    const providers = Array.from(this.healthHistory.keys());
    const stats = providers.map(p => this.getHealthStats(p));

    const healthyProviders = stats.filter(s => s.healthRate > 0.9);
    const degradedProviders = stats.filter(s => s.healthRate > 0.5 && s.healthRate <= 0.9);
    const unhealthyProviders = stats.filter(s => s.healthRate <= 0.5);

    return {
      timestamp: new Date(),
      connected: this._connected,
      registryId: this._registry ? 'connected' : null,
      totalProviders: providers.length,
      healthyCount: healthyProviders.length,
      degradedCount: degradedProviders.length,
      unhealthyCount: unhealthyProviders.length,
      healthScore: providers.length > 0
        ? (healthyProviders.length / providers.length) * 100
        : 0,
      providers: stats,
      recentAlerts: this.alerts.slice(-10)
    };
  }

  /**
   * Get active alerts.
   */
  getAlerts(severity = null) {
    if (severity) {
      return this.alerts.filter(a => a.severity === severity);
    }
    return this.alerts;
  }

  /**
   * Clear alerts.
   */
  clearAlerts() {
    this.alerts = [];
    this.emit('alerts:cleared');
  }

  /**
   * Update monitoring thresholds.
   */
  updateThresholds(newThresholds) {
    this.thresholds = { ...this.thresholds, ...newThresholds };
    this.emit('thresholds:updated', this.thresholds);
  }

  /**
   * Clear all health data.
   */
  clear() {
    this.healthHistory.clear();
    this.healthChecks.clear();
    this.alerts = [];
    this.emit('health:cleared');
  }
}

// Singleton instance
let instance = null;

function getHealthManager() {
  if (!instance) {
    instance = new ProviderHealthManager();
  }
  return instance;
}

module.exports = { ProviderHealthManager, getHealthManager };
