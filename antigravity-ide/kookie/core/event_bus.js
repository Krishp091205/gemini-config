/* ==========================================================================
   KOOKIE HEAD — EVENT BUS
   Central event system for inter-component communication.
   Publish/subscribe pattern with wildcard support and event history.
   ========================================================================== */

'use strict';

/**
 * EventBus - Publish/Subscribe event system for the KOOKIE HEAD.
 *
 * Supports:
 * - Named event subscriptions
 * - Wildcard subscriptions (监听所有事件)
 * - Once handlers (single-fire)
 * - Event history with replay
 * - Event filtering
 * - Error isolation (one handler failure doesn't break others)
 *
 * Events follow the pattern: "domain.action" e.g. "task.created", "brain.started"
 */
class EventBus {
  constructor(options = {}) {
    /** @type {Map<string, Set<Function>>} */
    this._handlers = new Map();

    /** @type {Map<string, Set<Function>>} */
    this._onceHandlers = new Map();

    /** @type {Array<{event: string, data: any, timestamp: number}>} */
    this._history = [];

    /** @type {number} */
    this._maxHistory = options.maxHistory || 1000;

    /** @type {boolean} */
    this._historyEnabled = options.history !== false;

    /** @type {boolean} */
    this._paused = false;

    /** @type {Map<string, number>} */
    this._emitCounts = new Map();

    /** @type {number} */
    this._handlerCount = 0;
  }

  /**
   * Subscribe to an event.
   * @param {string} event - Event name (supports '*' wildcard)
   * @param {Function} handler - Callback function(data, eventName)
   * @returns {Function} Unsubscribe function
   */
  on(event, handler) {
    if (typeof event !== 'string' || typeof handler !== 'function') {
      throw new TypeError('EventBus.on() requires a string event name and a function handler');
    }

    if (!this._handlers.has(event)) {
      this._handlers.set(event, new Set());
    }
    this._handlers.get(event).add(handler);
    this._handlerCount++;

    // Return unsubscribe function
    return () => this.off(event, handler);
  }

  /**
   * Subscribe to an event, auto-remove after first invocation.
   * @param {string} event - Event name
   * @param {Function} handler - Callback function
   * @returns {Function} Unsubscribe function
   */
  once(event, handler) {
    if (typeof event !== 'string' || typeof handler !== 'function') {
      throw new TypeError('EventBus.once() requires a string event name and a function handler');
    }

    if (!this._onceHandlers.has(event)) {
      this._onceHandlers.set(event, new Set());
    }
    this._onceHandlers.get(event).add(handler);
    this._handlerCount++;

    return () => {
      const set = this._onceHandlers.get(event);
      if (set) {
        set.delete(handler);
        this._handlerCount--;
      }
    };
  }

  /**
   * Unsubscribe from an event.
   * @param {string} event - Event name
   * @param {Function} handler - Handler to remove
   */
  off(event, handler) {
    const set = this._handlers.get(event);
    if (set) {
      set.delete(handler);
      this._handlerCount--;
    }
  }

  /**
   * Emit an event to all subscribers.
   * @param {string} event - Event name
   * @param {any} data - Event data
   * @returns {{delivered: number, errors: number}} Delivery stats
   */
  emit(event, data) {
    if (typeof event !== 'string') {
      throw new TypeError('EventBus.emit() requires a string event name');
    }

    if (this._paused) {
      return { delivered: 0, errors: 0 };
    }

    // Record history
    if (this._historyEnabled) {
      this._history.push({
        event,
        data,
        timestamp: Date.now()
      });
      if (this._history.length > this._maxHistory) {
        this._history.shift();
      }
    }

    // Update emit count
    this._emitCounts.set(event, (this._emitCounts.get(event) || 0) + 1);

    let delivered = 0;
    let errors = 0;

    // Invoke exact-match handlers
    const exactHandlers = this._handlers.get(event);
    if (exactHandlers) {
      for (const handler of exactHandlers) {
        try {
          handler(data, event);
          delivered++;
        } catch (err) {
          errors++;
          console.error(`[EventBus] Error in handler for "${event}":`, err.message);
        }
      }
    }

    // Invoke once handlers (then remove)
    const onceHandlers = this._onceHandlers.get(event);
    if (onceHandlers) {
      for (const handler of onceHandlers) {
        try {
          handler(data, event);
          delivered++;
        } catch (err) {
          errors++;
          console.error(`[EventBus] Error in once-handler for "${event}":`, err.message);
        }
      }
      this._onceHandlers.delete(event);
    }

    // Invoke wildcard handlers (matching ".*" suffix)
    if (event.includes('.')) {
      const wildcard = event.split('.')[0] + '.*';
      const wildcardHandlers = this._handlers.get(wildcard);
      if (wildcardHandlers) {
        for (const handler of wildcardHandlers) {
          try {
            handler(data, event);
            delivered++;
          } catch (err) {
            errors++;
            console.error(`[EventBus] Error in wildcard handler for "${wildcard}":`, err.message);
          }
        }
      }
    }

    // Invoke global wildcard handlers ("*")
    const globalHandlers = this._handlers.get('*');
    if (globalHandlers) {
      for (const handler of globalHandlers) {
        try {
          handler(data, event);
          delivered++;
        } catch (err) {
          errors++;
          console.error(`[EventBus] Error in global wildcard handler for "*":`, err.message);
        }
      }
    }

    return { delivered, errors };
  }

  /**
   * Pause all event delivery.
   */
  pause() {
    this._paused = true;
  }

  /**
   * Resume event delivery.
   */
  resume() {
    this._paused = false;
  }

  /**
   * Clear all handlers.
   */
  clear() {
    this._handlers.clear();
    this._onceHandlers.clear();
    this._handlerCount = 0;
  }

  /**
   * Clear event history.
   */
  clearHistory() {
    this._history = [];
  }

  /**
   * Get event history, optionally filtered.
   * @param {string} [eventFilter] - Optional event name filter
   * @param {number} [limit] - Max entries to return
   * @returns {Array<{event: string, data: any, timestamp: number}>}
   */
  getHistory(eventFilter, limit) {
    let events = this._history;
    if (eventFilter) {
      events = events.filter(e => e.event === eventFilter || e.event.startsWith(eventFilter));
    }
    if (limit) {
      events = events.slice(-limit);
    }
    return [...events];
  }

  /**
   * Get statistics about event bus usage.
   * @returns {Object}
   */
  stats() {
    return {
      handlerCount: this._handlerCount,
      exactHandlers: this._handlers.size,
      onceHandlers: this._onceHandlers.size,
      historySize: this._history.length,
      emitCounts: Object.fromEntries(this._emitCounts),
      paused: this._paused
    };
  }

  /**
   * Check if an event has any subscribers.
   * @param {string} event - Event name
   * @returns {boolean}
   */
  hasListeners(event) {
    if (this._handlers.has(event) && this._handlers.get(event).size > 0) return true;
    if (this._onceHandlers.has(event) && this._onceHandlers.get(event).size > 0) return true;
    if (this._handlers.has('*')) return true;
    if (event.includes('.')) {
      const wildcard = event.split('.')[0] + '.*';
      if (this._handlers.has(wildcard) && this._handlers.get(wildcard).size > 0) return true;
    }
    return false;
  }

  /**
   * Create a namespaced child bus that prefixes all events.
   * @param {string} namespace - Namespace prefix
   * @returns {EventBus}
   */
  namespace(namespace) {
    const child = new EventBus({ history: this._historyEnabled, maxHistory: this._maxHistory });

    // Forward child events to parent with namespace prefix
    const originalEmit = child.emit.bind(child);
    child.emit = (event, data) => {
      this.emit(`${namespace}.${event}`, data);
      return originalEmit(event, data);
    };

    return child;
  }
}

// ── Standard Events ──────────────────────────────────────────────────────────
const EVENTS = {
  // Brain lifecycle
  BRAIN_INIT:       'brain.init',
  BRAIN_STARTED:    'brain.started',
  BRAIN_STOPPED:    'brain.stopped',
  BRAIN_ERROR:      'brain.error',

  // Task lifecycle
  TASK_CREATED:     'task.created',
  TASK_QUEUED:      'task.queued',
  TASK_STARTED:     'task.started',
  TASK_PROGRESS:    'task.progress',
  TASK_COMPLETED:   'task.completed',
  TASK_FAILED:      'task.failed',
  TASK_CANCELLED:   'task.cancelled',
  TASK_TIMEOUT:     'task.timeout',

  // Analysis
  ANALYSIS_STARTED:  'analysis.started',
  ANALYSIS_COMPLETE: 'analysis.complete',

  // Routing
  ROUTE_SELECTED:    'route.selected',
  ROUTE_FAILED:      'route.failed',

  // Execution
  EXECUTION_STARTED:   'execution.started',
  EXECUTION_PROGRESS:  'execution.progress',
  EXECUTION_COMPLETE:  'execution.complete',
  EXECUTION_FAILED:    'execution.failed',

  // Context
  CONTEXT_UPDATED:     'context.updated',
  CONTEXT_CLEARED:     'context.cleared',

  // System
  SYSTEM_HEALTH:       'system.health',
  SYSTEM_ERROR:        'system.error',
  PROVIDER_STATUS:     'provider.status',

  // Security
  SECURITY_VIOLATION:  'security.violation',
  PERMISSION_DENIED:   'permission.denied'
};

module.exports = { EventBus, EVENTS };
