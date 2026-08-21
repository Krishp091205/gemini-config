/* ==========================================================================
   KOOKIE HEAD — RESULT MANAGER
   Stores, retrieves, and manages execution results.
   Provides result verification, caching, and history.
   ========================================================================== */

'use strict';

const { EVENTS } = require('./event_bus');

/**
 * ResultManager - Manages execution results.
 *
 * Features:
 * - Store results with metadata
 * - Retrieve results by task ID
 * - Verify result integrity
 * - Cache frequently accessed results
 * - Result history and analytics
 */
class ResultManager {
  /**
   * @param {Object} options
   * @param {import('./event_bus').EventBus} [options.eventBus]
   */
  constructor(options = {}) {
    this._eventBus = options.eventBus || null;

    /** @type {Map<string, Object>} Results by task ID */
    this._results = new Map();

    /** @type {Map<string, Object>} Result cache */
    this._cache = new Map();

    /** @type {Object[]} Result history */
    this._history = [];

    /** @type {number} Max history entries */
    this._maxHistory = options.maxHistory || 500;

    /** @type {number} Max cache size */
    this._maxCache = options.maxCache || 100;

    /** @type {number} Cache TTL in ms */
    this._cacheTTL = options.cacheTTL || 300000; // 5 minutes
  }

  /**
   * Store a result.
   * @param {string} taskId
   * @param {Object} result
   * @param {Object} [metadata]
   * @returns {Object} Stored result
   */
  store(taskId, result, metadata = {}) {
    const stored = {
      task_id: taskId,
      result,
      metadata: {
        ...metadata,
        stored_at: Date.now(),
        verified: false,
        verification_attempts: 0
      }
    };

    this._results.set(taskId, stored);

    // Add to cache
    this._cacheSet(taskId, stored);

    // Add to history
    this._history.push({
      taskId,
      resultType: typeof result,
      hasError: !!(result && result.error),
      timestamp: Date.now()
    });

    if (this._history.length > this._maxHistory) {
      this._history.shift();
    }

    return stored;
  }

  /**
   * Retrieve a result by task ID.
   * @param {string} taskId
   * @returns {Object|null}
   */
  get(taskId) {
    // Check cache first
    const cached = this._cacheGet(taskId);
    if (cached) return cached;

    // Check main storage
    const stored = this._results.get(taskId);
    if (stored) {
      this._cacheSet(taskId, stored);
      return stored;
    }

    return null;
  }

  /**
   * Check if a result exists.
   * @param {string} taskId
   * @returns {boolean}
   */
  has(taskId) {
    return this._results.has(taskId);
  }

  /**
   * Delete a result.
   * @param {string} taskId
   * @returns {boolean}
   */
  delete(taskId) {
    this._cache.delete(taskId);
    return this._results.delete(taskId);
  }

  /**
   * Update a result (e.g., after verification).
   * @param {string} taskId
   * @param {Object} updates
   * @returns {boolean}
   */
  update(taskId, updates) {
    const stored = this._results.get(taskId);
    if (!stored) return false;

    Object.assign(stored, updates);
    stored.metadata.stored_at = Date.now();

    // Invalidate cache
    this._cache.delete(taskId);

    return true;
  }

  // ── Verification ───────────────────────────────────────────────────────────

  /**
   * Verify a result.
   * @param {string} taskId
   * @param {Function} verifier - async (result) => { valid: boolean, issues: string[] }
   * @returns {Promise<Object>} Verification result
   */
  async verify(taskId, verifier) {
    const stored = this._results.get(taskId);
    if (!stored) {
      return { valid: false, issues: ['Result not found'] };
    }

    stored.metadata.verification_attempts++;

    try {
      const verification = await verifier(stored.result);

      stored.metadata.verified = verification.valid;
      stored.metadata.verification_result = verification;
      stored.metadata.verified_at = Date.now();

      return verification;
    } catch (err) {
      stored.metadata.verified = false;
      stored.metadata.verification_result = {
        valid: false,
        issues: [`Verification error: ${err.message}`]
      };
      return stored.metadata.verification_result;
    }
  }

  /**
   * Mark a result as verified.
   * @param {string} taskId
   * @param {boolean} valid
   * @param {string[]} [issues]
   */
  markVerified(taskId, valid, issues = []) {
    const stored = this._results.get(taskId);
    if (!stored) return;

    stored.metadata.verified = valid;
    stored.metadata.verification_result = { valid, issues };
    stored.metadata.verified_at = Date.now();
  }

  // ── Querying ───────────────────────────────────────────────────────────────

  /**
   * Query results by filter.
   * @param {Object} filter
   * @returns {Object[]}
   */
  query(filter = {}) {
    let results = Array.from(this._results.values());

    if (filter.verified !== undefined) {
      results = results.filter(r => r.metadata.verified === filter.verified);
    }
    if (filter.hasError !== undefined) {
      results = results.filter(r => {
        const hasError = !!(r.result && r.result.error);
        return hasError === filter.hasError;
      });
    }
    if (filter.since) {
      results = results.filter(r => r.metadata.stored_at >= filter.since);
    }
    if (filter.resultType) {
      results = results.filter(r => typeof r.result === filter.resultType);
    }

    return results;
  }

  /**
   * Get recent results.
   * @param {number} [limit=10]
   * @returns {Object[]}
   */
  recent(limit = 10) {
    return this._history.slice(-limit).map(h => ({
      ...h,
      result: this._results.get(h.taskId)
    })).filter(h => h.result);
  }

  // ── Cache Management ───────────────────────────────────────────────────────

  /**
   * Get from cache.
   * @private
   */
  _cacheGet(key) {
    const entry = this._cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.cachedAt > this._cacheTTL) {
      this._cache.delete(key);
      return null;
    }
    return entry.data;
  }

  /**
   * Set in cache.
   * @private
   */
  _cacheSet(key, data) {
    if (this._cache.size >= this._maxCache) {
      // Evict oldest
      const firstKey = this._cache.keys().next().value;
      this._cache.delete(firstKey);
    }
    this._cache.set(key, { data, cachedAt: Date.now() });
  }

  /**
   * Clear cache.
   */
  clearCache() {
    this._cache.clear();
  }

  /**
   * Clear all results.
   */
  clear() {
    this._results.clear();
    this._cache.clear();
    this._history = [];
  }

  /**
   * Get statistics.
   * @returns {Object}
   */
  stats() {
    let verified = 0, unverified = 0, withErrors = 0;

    for (const stored of this._results.values()) {
      if (stored.metadata.verified) verified++;
      else unverified++;
      if (stored.result && stored.result.error) withErrors++;
    }

    return {
      total: this._results.size,
      cacheSize: this._cache.size,
      historySize: this._history.length,
      verified,
      unverified,
      withErrors
    };
  }
}

module.exports = { ResultManager };
