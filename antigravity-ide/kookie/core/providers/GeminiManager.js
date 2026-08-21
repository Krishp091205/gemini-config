/**
 * ============================================================================
 * GEMINI MANAGER — Key Management, Usage Tracking, Rate Limiting
 *
 * Higher-level manager that wraps GeminiAdapter with:
 *   • Multiple API key support with rotation
 *   • Per-key usage tracking
 *   • Rate-limit awareness
 *   • Model availability monitoring
 *   • Graceful degradation
 *
 * Never exposes API keys in any output.
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');

class GeminiManager extends EventEmitter {
  constructor(config = {}) {
    super();

    /** @type {Array<{key: string, label: string, active: boolean, lastUsed: Date|null, errorCount: number}>} */
    this._keys = [];

    /** @type {number} Current key index for rotation */
    this._keyIndex = 0;

    /** @type {Map<string, {calls: number, tokens: number, errors: number, lastCall: Date}>} usage per key label */
    this._usage = new Map();

    /** @type {number} Max errors before disabling a key */
    this._maxErrors = config.maxErrors || 5;

    /** @type {number} Rate limit: max calls per minute per key */
    this._rateLimitPerMinute = config.rateLimitPerMinute || 60;

    /** @type {Map<string, number[]>} key label → timestamps of recent calls */
    this._rateWindows = new Map();

    // Load initial keys from environment
    this._loadEnvKeys();
  }

  // ========================================================================
  // KEY MANAGEMENT
  // ========================================================================

  /**
   * Add an API key with a label (key itself is never logged).
   */
  addKey(key, label = 'default') {
    if (!key || typeof key !== 'string') throw new Error('key must be a non-empty string');
    const existing = this._keys.find((k) => k.label === label);
    if (existing) {
      existing.key = key;
      existing.active = true;
      existing.errorCount = 0;
    } else {
      this._keys.push({ key, label, active: true, lastUsed: null, errorCount: 0 });
    }
    this._usage.set(label, { calls: 0, tokens: 0, errors: 0, lastCall: null });
    this.emit('key:added', { label });
  }

  /**
   * Remove a key by label.
   */
  removeKey(label) {
    const idx = this._keys.findIndex((k) => k.label === label);
    if (idx === -1) return false;
    this._keys.splice(idx, 1);
    this._usage.delete(label);
    this._rateWindows.delete(label);
    this.emit('key:removed', { label });
    return true;
  }

  /**
   * Disable a key (e.g. after too many errors).
   */
  disableKey(label) {
    const key = this._keys.find((k) => k.label === label);
    if (!key) return false;
    key.active = false;
    this.emit('key:disabled', { label });
    return true;
  }

  /**
   * Re-enable a key.
   */
  enableKey(label) {
    const key = this._keys.find((k) => k.label === label);
    if (!key) return false;
    key.active = true;
    key.errorCount = 0;
    this.emit('key:enabled', { label });
    return true;
  }

  /**
   * Get the next available key (round-robin, skipping disabled/rate-limited).
   * Returns null if no key is available.
   */
  getNextKey() {
    const activeKeys = this._keys.filter((k) => k.active);
    if (activeKeys.length === 0) return null;

    // Try each key starting from current index
    for (let i = 0; i < activeKeys.length; i++) {
      const idx = (this._keyIndex + i) % activeKeys.length;
      const candidate = activeKeys[idx];

      if (!this._isRateLimited(candidate.label)) {
        this._keyIndex = (idx + 1) % activeKeys.length;
        candidate.lastUsed = new Date();
        return candidate;
      }
    }

    // All keys rate-limited
    return null;
  }

  /**
   * Get the best available key (alias for getNextKey).
   */
  getApiKey() {
    const keyObj = this.getNextKey();
    return keyObj ? keyObj.key : null;
  }

  // ========================================================================
  // USAGE TRACKING
  // ========================================================================

  /**
   * Record a successful call.
   */
  recordSuccess(label, tokens = 0) {
    const usage = this._usage.get(label);
    if (usage) {
      usage.calls++;
      usage.tokens += tokens;
      usage.lastCall = new Date();
    }
    this._trackRateWindow(label);
    this.emit('usage:recorded', { label, tokens });
  }

  /**
   * Record a failed call.
   */
  recordError(label, error) {
    const usage = this._usage.get(label);
    if (usage) {
      usage.errors++;
      usage.lastCall = new Date();
    }

    const keyObj = this._keys.find((k) => k.label === label);
    if (keyObj) {
      keyObj.errorCount++;
      if (keyObj.errorCount >= this._maxErrors) {
        this.disableKey(label);
        this.emit('key:auto-disabled', { label, errorCount: keyObj.errorCount });
      }
    }

    this.emit('usage:error', { label, error: error?.message || String(error) });
  }

  /**
   * Get usage stats for all keys.
   */
  getUsageStats() {
    const stats = {};
    for (const [label, usage] of this._usage) {
      stats[label] = { ...usage };
    }
    return {
      keyCount: this._keys.length,
      activeKeyCount: this._keys.filter((k) => k.active).length,
      keys: stats,
    };
  }

  // ========================================================================
  // RATE LIMITING
  // ========================================================================

  _isRateLimited(label) {
    const window = this._rateWindows.get(label) || [];
    const oneMinuteAgo = Date.now() - 60000;
    const recentCalls = window.filter((t) => t > oneMinuteAgo);
    return recentCalls.length >= this._rateLimitPerMinute;
  }

  _trackRateWindow(label) {
    if (!this._rateWindows.has(label)) {
      this._rateWindows.set(label, []);
    }
    const window = this._rateWindows.get(label);
    window.push(Date.now());
    // Prune old entries
    const oneMinuteAgo = Date.now() - 60000;
    while (window.length > 0 && window[0] < oneMinuteAgo) {
      window.shift();
    }
  }

  // ========================================================================
  // ENVIRONMENT KEY LOADING
  // ========================================================================

  _loadEnvKeys() {
    const envKeys = [
      { env: 'GEMINI_API_KEY', label: 'gemini-primary' },
      { env: 'GOOGLE_API_KEY', label: 'google-primary' },
      { env: 'GOOGLE_GENERATIVE_AI_API_KEY', label: 'google-genai' },
    ];

    for (const { env, label } of envKeys) {
      const key = process.env[env];
      if (key && typeof key === 'string' && key.length > 0) {
        this.addKey(key, label);
      }
    }
  }

  // ========================================================================
  // SERIALIZATION (safe — no key exposure)
  // ========================================================================

  /**
   * Get a safe summary (no keys exposed).
   */
  getSummary() {
    return {
      totalKeys: this._keys.length,
      activeKeys: this._keys.filter((k) => k.active).length,
      labels: this._keys.map((k) => k.label),
      usage: this.getUsageStats(),
    };
  }
}

module.exports = GeminiManager;
