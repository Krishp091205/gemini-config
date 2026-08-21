/* ==========================================================================
   KOOKIE HEAD — TASK MANAGER
   Manages task lifecycle: creation, queuing, state transitions, cancellation.
   Single source of truth for all task state.
   ========================================================================== */

'use strict';

const crypto = require('crypto');
const { EventEmitter } = require('events');
const { EVENTS } = require('./event_bus');

// ── Task Status Constants ────────────────────────────────────────────────────
const TASK_STATUS = {
  PENDING:    'pending',
  QUEUED:     'queued',
  ANALYZING:  'analyzing',
  ROUTING:    'routing',
  EXECUTING:  'executing',
  COMPLETED:  'completed',
  FAILED:     'failed',
  CANCELLED:  'cancelled',
  TIMEOUT:    'timeout'
};

// ── Task Priority Levels ─────────────────────────────────────────────────────
const TASK_PRIORITY = {
  CRITICAL: 0,   // Must execute immediately
  HIGH:    1,   // Execute as soon as possible
  NORMAL:  2,   // Standard queue order
  LOW:     3,   // Execute when resources available
  IDLE:    4    // Execute only when idle
};

// ── Task Types ───────────────────────────────────────────────────────────────
const TASK_TYPE = {
  CODE:         'code',
  FILE:         'file',
  SYSTEM:       'system',
  RESEARCH:     'research',
  CONVERSATION: 'conversation',
  AUTOMATION:   'automation',
  SECURITY:     'security',
  UNKNOWN:      'unknown'
};

// ── Privacy Levels ───────────────────────────────────────────────────────────
const PRIVACY_LEVEL = {
  PUBLIC:   'public',    // Can be sent to any provider
  PRIVATE:  'private',   // Local models only
  SENSITIVE:'sensitive',  // Never sent externally
  SECRET:   'secret'      // Encrypted, restricted access
};

/**
 * Create a Universal Task object.
 * @param {Object} params
 * @returns {Object} Task object
 */
function createTask({
  source = 'user',
  request = '',
  taskType = TASK_TYPE.UNKNOWN,
  priority = TASK_PRIORITY.NORMAL,
  context = {},
  requiredCapabilities = [],
  privacyLevel = PRIVACY_LEVEL.PUBLIC,
  metadata = {}
} = {}) {
  const now = Date.now();
  return {
    task_id:    `task_${crypto.randomBytes(8).toString('hex')}`,
    source,
    request,
    task_type:  taskType,
    priority,
    context,
    required_capabilities: requiredCapabilities,
    privacy_level: privacyLevel,
    status:     TASK_STATUS.PENDING,
    result:     null,
    error:      null,
    created_at: now,
    updated_at: now,
    started_at: null,
    completed_at: null,
    assigned_agent: null,
    assigned_model: null,
    assigned_tools: [],
    attempts:   0,
    max_attempts: 3,
    timeout_ms: 30000,
    metadata
  };
}

/**
 * TaskManager - Manages the full lifecycle of tasks.
 */
class TaskManager {
  /**
   * @param {Object} options
   * @param {import('./event_bus').EventBus} [options.eventBus] - Event bus for notifications
   */
  constructor(options = {}) {
    /** @type {Map<string, Object>} All tasks by ID */
    this._tasks = new Map();

    /** @type {Object[]} Priority queue (sorted array) */
    this._queue = [];

    /** @type {Set<string>} Active task IDs */
    this._active = new Set();

    /** @type {number} Max concurrent tasks */
    this._maxConcurrent = options.maxConcurrent || 5;

    /** @type {import('./event_bus').EventBus} */
    this._eventBus = options.eventBus || null;

    /** @type {number} */
    this._completedCount = 0;

    /** @type {number} */
    this._failedCount = 0;
  }

  /**
   * Create and register a new task.
   * @param {Object} params - Task parameters
   * @returns {Object} Created task
   */
  create(params) {
    const task = createTask(params);
    this._tasks.set(task.task_id, task);
    this._emit(EVENTS.TASK_CREATED, { taskId: task.task_id, taskType: task.task_type });
    return task;
  }

  /**
   * Add a task to the execution queue.
   * @param {string} taskId
   * @returns {boolean} Success
   */
  enqueue(taskId) {
    const task = this._tasks.get(taskId);
    if (!task) return false;
    if (task.status !== TASK_STATUS.PENDING) return false;

    task.status = TASK_STATUS.QUEUED;
    task.updated_at = Date.now();

    // Insert into priority queue (lower priority number = higher priority)
    let insertIdx = this._queue.length;
    for (let i = 0; i < this._queue.length; i++) {
      if (task.priority < this._queue[i].priority) {
        insertIdx = i;
        break;
      }
    }
    this._queue.splice(insertIdx, 0, task);

    this._emit(EVENTS.TASK_QUEUED, { taskId, position: insertIdx });
    return true;
  }

  /**
   * Dequeue the highest-priority task.
   * @returns {Object|null} Next task or null
   */
  dequeue() {
    if (this._queue.length === 0) return null;
    if (this._active.size >= this._maxConcurrent) return null;

    const task = this._queue.shift();
    if (!task) return null;

    task.status = TASK_STATUS.EXECUTING;
    task.started_at = Date.now();
    task.updated_at = Date.now();
    task.attempts++;

    this._active.add(task.task_id);

    this._emit(EVENTS.TASK_STARTED, { taskId: task.task_id });
    return task;
  }

  /**
   * Get a task by ID.
   * @param {string} taskId
   * @returns {Object|null}
   */
  get(taskId) {
    return this._tasks.get(taskId) || null;
  }

  /**
   * Update task status.
   * @param {string} taskId
   * @param {string} status - New status
   * @param {Object} [updates] - Additional updates
   * @returns {boolean} Success
   */
  updateStatus(taskId, status, updates = {}) {
    const task = this._tasks.get(taskId);
    if (!task) return false;

    const validTransitions = {
      [TASK_STATUS.PENDING]:    [TASK_STATUS.QUEUED, TASK_STATUS.CANCELLED],
      [TASK_STATUS.QUEUED]:     [TASK_STATUS.ANALYZING, TASK_STATUS.EXECUTING, TASK_STATUS.CANCELLED],
      [TASK_STATUS.ANALYZING]:  [TASK_STATUS.ROUTING, TASK_STATUS.FAILED, TASK_STATUS.CANCELLED],
      [TASK_STATUS.ROUTING]:    [TASK_STATUS.EXECUTING, TASK_STATUS.FAILED, TASK_STATUS.CANCELLED],
      [TASK_STATUS.EXECUTING]:  [TASK_STATUS.COMPLETED, TASK_STATUS.FAILED, TASK_STATUS.TIMEOUT, TASK_STATUS.CANCELLED],
      [TASK_STATUS.COMPLETED]:  [],
      [TASK_STATUS.FAILED]:     [TASK_STATUS.QUEUED],  // Can retry
      [TASK_STATUS.CANCELLED]:  [],
      [TASK_STATUS.TIMEOUT]:    [TASK_STATUS.QUEUED]   // Can retry
    };

    const allowed = validTransitions[task.status] || [];
    if (!allowed.includes(status)) {
      return false; // Invalid transition
    }

    task.status = status;
    task.updated_at = Date.now();
    Object.assign(task, updates);

    if (status === TASK_STATUS.COMPLETED) {
      task.completed_at = Date.now();
      this._active.delete(taskId);
      this._completedCount++;
      this._emit(EVENTS.TASK_COMPLETED, { taskId, result: task.result });
    } else if (status === TASK_STATUS.FAILED) {
      this._active.delete(taskId);
      this._failedCount++;
      this._emit(EVENTS.TASK_FAILED, { taskId, error: task.error });
    } else if (status === TASK_STATUS.CANCELLED) {
      this._active.delete(taskId);
      this._queue = this._queue.filter(t => t.task_id !== taskId);
      this._emit(EVENTS.TASK_CANCELLED, { taskId });
    } else if (status === TASK_STATUS.TIMEOUT) {
      this._active.delete(taskId);
      this._emit(EVENTS.TASK_TIMEOUT, { taskId });
    }

    return true;
  }

  /**
   * Cancel a task.
   * @param {string} taskId
   * @returns {boolean} Success
   */
  cancel(taskId) {
    return this.updateStatus(taskId, TASK_STATUS.CANCELLED);
  }

  /**
   * Get all tasks matching a filter.
   * @param {Object} filter
   * @returns {Object[]}
   */
  query(filter = {}) {
    let tasks = Array.from(this._tasks.values());

    if (filter.status) {
      tasks = tasks.filter(t => t.status === filter.status);
    }
    if (filter.task_type) {
      tasks = tasks.filter(t => t.task_type === filter.task_type);
    }
    if (filter.source) {
      tasks = tasks.filter(t => t.source === filter.source);
    }
    if (filter.priority !== undefined) {
      tasks = tasks.filter(t => t.priority === filter.priority);
    }
    if (filter.privacy_level) {
      tasks = tasks.filter(t => t.privacy_level === filter.privacy_level);
    }

    return tasks;
  }

  /**
   * Get queue status.
   * @returns {Object}
   */
  queueStatus() {
    return {
      queued: this._queue.length,
      active: this._active.size,
      maxConcurrent: this._maxConcurrent,
      total: this._tasks.size,
      completed: this._completedCount,
      failed: this._failedCount
    };
  }

  /**
   * Clear completed and failed tasks older than a threshold.
   * @param {number} [maxAgeMs=3600000] - Max age in ms (default 1 hour)
   * @returns {number} Number of tasks pruned
   */
  prune(maxAgeMs = 3600000) {
    const now = Date.now();
    let pruned = 0;

    for (const [id, task] of this._tasks) {
      if ([TASK_STATUS.COMPLETED, TASK_STATUS.FAILED, TASK_STATUS.CANCELLED].includes(task.status)) {
        if (task.updated_at && (now - task.updated_at) > maxAgeMs) {
          this._tasks.delete(id);
          pruned++;
        }
      }
    }

    return pruned;
  }

  /**
   * Get statistics.
   * @returns {Object}
   */
  stats() {
    const statusCounts = {};
    for (const task of this._tasks.values()) {
      statusCounts[task.status] = (statusCounts[task.status] || 0) + 1;
    }

    return {
      total: this._tasks.size,
      byStatus: statusCounts,
      queueLength: this._queue.length,
      activeTasks: this._active.size,
      completed: this._completedCount,
      failed: this._failedCount,
      maxConcurrent: this._maxConcurrent
    };
  }

  /**
   * Emit an event via the event bus.
   * @private
   */
  _emit(event, data) {
    if (this._eventBus) {
      this._eventBus.emit(event, data);
    }
  }
}

module.exports = {
  TaskManager,
  createTask,
  TASK_STATUS,
  TASK_PRIORITY,
  TASK_TYPE,
  PRIVACY_LEVEL
};
