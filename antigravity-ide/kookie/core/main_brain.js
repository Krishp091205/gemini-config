/* ==========================================================================
   KOOKIE HEAD — MAIN BRAIN
   Central AI Kernel and orchestrator for the entire KOOKIE/KENPACHI system.
   Single source of truth for all system state and operations.
   ========================================================================== */

'use strict';

const { EventBus, EVENTS } = require('./event_bus');
const { TaskManager, TASK_STATUS, TASK_TYPE, PRIVACY_LEVEL } = require('./task_manager');
const { TaskAnalyzer } = require('./task_analyzer');
const { ContextManager } = require('./context_manager');
const { ExecutionManager } = require('./execution_manager');
const { ResultManager } = require('./result_manager');

// ── Brain States ─────────────────────────────────────────────────────────────
const BRAIN_STATE = {
  UNINITIALIZED: 'uninitialized',
  INITIALIZING:  'initializing',
  READY:         'ready',
  PROCESSING:    'processing',
  DEGRADED:      'degraded',
  STOPPED:       'stopped',
  ERROR:         'error'
};

/**
 * MainBrain - The central AI Kernel for KOOKIE/KENPACHI.
 *
 * This is the authoritative source for:
 * - System state
 * - Task orchestration
 * - Context management
 * - Result tracking
 * - Event coordination
 *
 * Usage:
 *   const brain = new MainBrain();
 *   await brain.init();
 *   const result = await brain.execute({ request: "fix this code" });
 *   const status = brain.status();
 *   const health = await brain.health();
 */
class MainBrain {
  /**
   * @param {Object} [options]
   * @param {boolean} [options.enableHistory=true]
   * @param {number} [options.maxConcurrent=5]
   * @param {number} [options.defaultTimeout=30000]
   */
  constructor(options = {}) {
    // ── Core Components ────────────────────────────────────────────────────
    /** @type {EventBus} */
    this.eventBus = new EventBus({ history: options.enableHistory !== false });

    /** @type {TaskManager} */
    this.taskManager = new TaskManager({
      eventBus: this.eventBus,
      maxConcurrent: options.maxConcurrent || 5
    });

    /** @type {TaskAnalyzer} */
    this.taskAnalyzer = new TaskAnalyzer({ eventBus: this.eventBus });

    /** @type {ContextManager} */
    this.contextManager = new ContextManager({ eventBus: this.eventBus });

    /** @type {ExecutionManager} */
    this.executionManager = new ExecutionManager({
      eventBus: this.eventBus,
      taskManager: this.taskManager,
      defaultTimeout: options.defaultTimeout || 30000
    });

    /** @type {ResultManager} */
    this.resultManager = new ResultManager({ eventBus: this.eventBus });

    // ── State ──────────────────────────────────────────────────────────────
    /** @type {string} */
    this._state = BRAIN_STATE.UNINITIALIZED;

    /** @type {number} */
    this._initializedAt = null;

    /** @type {number} */
    this._lastActivity = null;

    /** @type {Object} Health metrics */
    this._health = {
      uptime: 0,
      tasksProcessed: 0,
      tasksFailed: 0,
      avgResponseTime: 0,
      lastError: null,
      errorCount: 0,
      providerStatus: {},
      componentHealth: {}
    };

    /** @type {string} Current identity */
    this._identity = 'kookie';

    /** @type {Object[]} Error log */
    this._errors = [];
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  /**
   * Initialize the Main Brain.
   * @returns {Promise<void>}
   */
  async init() {
    if (this._state !== BRAIN_STATE.UNINITIALIZED && this._state !== BRAIN_STATE.STOPPED) {
      throw new Error(`Cannot initialize: brain is in state ${this._state}`);
    }

    this._state = BRAIN_STATE.INITIALIZING;
    this._emit(EVENTS.BRAIN_INIT, { timestamp: Date.now() });

    try {
      // Initialize system context
      this.contextManager.updateSystemContext({
        brainVersion: '1.0.0',
        brainState: this._state
      });

      // Register default handlers
      this._registerDefaultHandlers();

      this._state = BRAIN_STATE.READY;
      this._initializedAt = Date.now();
      this._lastActivity = Date.now();

      this._emit(EVENTS.BRAIN_STARTED, { timestamp: this._initializedAt });

    } catch (error) {
      this._state = BRAIN_STATE.ERROR;
      this._recordError(error);
      this._emit(EVENTS.BRAIN_ERROR, { error: error.message });
      throw error;
    }
  }

  /**
   * Stop the Main Brain.
   */
  stop() {
    this._state = BRAIN_STATE.STOPPED;
    this._emit(EVENTS.BRAIN_STOPPED, { timestamp: Date.now() });
  }

  // ── Primary API ────────────────────────────────────────────────────────────

  /**
   * Execute a request through the full pipeline.
   * @param {Object} params
   * @param {string} params.request - User request text
   * @param {string} [params.source='user'] - Request source
   * @param {Object} [params.context] - Additional context
   * @param {Object} [params.options] - Execution options
   * @returns {Promise<Object>} Execution result
   */
  async execute({ request, source = 'user', context = {}, options = {} }) {
    this._ensureReady();
    this._lastActivity = Date.now();

    // 1. Create task
    const task = this.taskManager.create({
      source,
      request,
      context,
      privacyLevel: options.privacyLevel || PRIVACY_LEVEL.PUBLIC,
      priority: options.priority,
      metadata: options.metadata
    });

    // 2. Add conversation to context
    this.contextManager.addConversationEntry('user', request, { taskId: task.task_id });

    // 3. Create task context
    this.contextManager.createTaskContext(task.task_id, context);

    try {
      // 4. Analyze the request
      const analysis = await this.analyze(task);

      // 5. Route to execution
      const routeInfo = await this.route(task, analysis);

      // 6. Execute
      this.taskManager.updateStatus(task.task_id, TASK_STATUS.EXECUTING);

      const fullContext = this.contextManager.assembleContext(task.task_id);
      const result = await this.executionManager.execute(task, analysis, fullContext);

      // 7. Store result
      this.resultManager.store(task.task_id, result, {
        source,
        analysis,
        routeInfo
      });

      // 8. Complete task
      this.taskManager.updateStatus(task.task_id, TASK_STATUS.COMPLETED, { result });

      // 9. Add response to context
      const responseText = this._extractResponse(result);
      this.contextManager.addConversationEntry('assistant', responseText, {
        taskId: task.task_id
      });

      // 10. Update health
      this._health.tasksProcessed++;
      this._updateResponseTime(Date.now() - task.created_at);

      return {
        success: true,
        task_id: task.task_id,
        result,
        analysis: {
          intent: analysis.intent,
          task_type: analysis.task_type,
          complexity: analysis.complexity,
          strategy: analysis.strategy
        }
      };

    } catch (error) {
      // Handle failure
      this.taskManager.updateStatus(task.task_id, TASK_STATUS.FAILED, {
        error: { message: error.message, code: error.code }
      });

      this._health.tasksFailed++;
      this._recordError(error);

      return {
        success: false,
        task_id: task.task_id,
        error: { message: error.message, code: error.code }
      };
    }
  }

  /**
   * Analyze a request without executing.
   * @param {Object|string} input - Task object or request string
   * @returns {Promise<Object>} Analysis result
   */
  async analyze(input) {
    this._ensureReady();
    this._lastActivity = Date.now();

    let task;
    if (typeof input === 'string') {
      task = this.taskManager.create({ request: input });
    } else {
      task = input;
    }

    this.taskManager.updateStatus(task.task_id, TASK_STATUS.ANALYZING);

    const fullContext = this.contextManager.assembleContext(task.task_id);
    const analysis = this.taskAnalyzer.analyze(task, fullContext);

    // Update task with analysis results
    this.taskManager.updateStatus(task.task_id, TASK_STATUS.PENDING, {
      task_type: analysis.task_type,
      priority: analysis.priority,
      required_capabilities: analysis.required_capabilities,
      privacy_level: analysis.privacy_level
    });

    return analysis;
  }

  /**
   * Route a task to the appropriate handler.
   * @param {Object} task
   * @param {Object} analysis
   * @returns {Promise<Object>} Route information
   */
  async route(task, analysis) {
    this._ensureReady();
    this._lastActivity = Date.now();

    this.taskManager.updateStatus(task.task_id, TASK_STATUS.ROUTING);

    const routeInfo = {
      strategy: analysis.strategy,
      required_capabilities: analysis.required_capabilities,
      model_requirements: analysis.model_requirements,
      privacy_level: analysis.privacy_level,
      timestamp: Date.now()
    };

    this._emit(EVENTS.ROUTE_SELECTED, {
      taskId: task.task_id,
      route: routeInfo
    });

    return routeInfo;
  }

  /**
   * Get the current system status.
   * @returns {Object}
   */
  status() {
    return {
      state: this._state,
      identity: this._identity,
      uptime: this._initializedAt ? Date.now() - this._initializedAt : 0,
      lastActivity: this._lastActivity,
      taskStats: this.taskManager.stats(),
      contextStats: this.contextManager.stats(),
      executionStats: this.executionManager.stats(),
      resultStats: this.resultManager.stats(),
      eventBusStats: this.eventBus.stats()
    };
  }

  /**
   * Run health checks on all components.
   * @returns {Promise<Object>}
   */
  async health() {
    const health = {
      overall: 'healthy',
      timestamp: Date.now(),
      uptime: this._initializedAt ? Date.now() - this._initializedAt : 0,
      components: {},
      metrics: { ...this._health }
    };

    // Check each component
    health.components.eventBus = this._checkComponentHealth('EventBus', () => {
      const stats = this.eventBus.stats();
      return stats.handlerCount >= 0;
    });

    health.components.taskManager = this._checkComponentHealth('TaskManager', () => {
      const stats = this.taskManager.stats();
      return stats.total >= 0;
    });

    health.components.contextManager = this._checkComponentHealth('ContextManager', () => {
      const stats = this.contextManager.stats();
      return stats.tools >= 0;
    });

    health.components.executionManager = this._checkComponentHealth('ExecutionManager', () => {
      const stats = this.executionManager.stats();
      return stats.handlers.length >= 0;
    });

    health.components.resultManager = this._checkComponentHealth('ResultManager', () => {
      const stats = this.resultManager.stats();
      return stats.total >= 0;
    });

    // Overall health
    const anyUnhealthy = Object.values(health.components).some(c => c.status === 'unhealthy');
    const anyDegraded = Object.values(health.components).some(c => c.status === 'degraded');

    if (anyUnhealthy) health.overall = 'unhealthy';
    else if (anyDegraded) health.overall = 'degraded';

    this._emit(EVENTS.SYSTEM_HEALTH, health);
    return health;
  }

  // ── Identity Management ────────────────────────────────────────────────────

  /**
   * Switch identity between KOOKIE and KENPACHI.
   * @param {string} identity - 'kookie' or 'kenpachi'
   */
  setIdentity(identity) {
    this.contextManager.setIdentity(identity);
    this._identity = identity;
  }

  /**
   * Get current identity.
   * @returns {string}
   */
  getIdentity() {
    return this._identity;
  }

  // ── Registration APIs ──────────────────────────────────────────────────────

  /**
   * Register an execution handler.
   * @param {string} taskType
   * @param {Function} handler
   */
  registerHandler(taskType, handler) {
    this.executionManager.registerHandler(taskType, handler);
  }

  /**
   * Register an agent executor.
   * @param {string} agentName
   * @param {Function} executor
   */
  registerAgent(agentName, executor) {
    this.executionManager.registerAgentExecutor(agentName, executor);
    this.contextManager.registerAgent(agentName, { name: agentName, registered: true });
  }

  /**
   * Register a model router.
   * @param {string} name
   * @param {Function} router
   */
  registerModelRouter(name, router) {
    this.executionManager.registerModelRouter(name, router);
  }

  /**
   * Register a tool.
   * @param {string} name
   * @param {Object} info
   */
  registerTool(name, info) {
    this.contextManager.registerTool(name, info);
  }

  /**
   * Register an AI provider.
   * @param {string} name
   * @param {Object} info
   */
  registerProvider(name, info) {
    this.contextManager.registerProvider(name, info);
    this._health.providerStatus[name] = info.status || 'unknown';
  }

  // ── Query APIs ─────────────────────────────────────────────────────────────

  /**
   * Get a task by ID.
   * @param {string} taskId
   * @returns {Object|null}
   */
  getTask(taskId) {
    return this.taskManager.get(taskId);
  }

  /**
   * Get a result by task ID.
   * @param {string} taskId
   * @returns {Object|null}
   */
  getResult(taskId) {
    return this.resultManager.get(taskId);
  }

  /**
   * Query tasks by filter.
   * @param {Object} filter
   * @returns {Object[]}
   */
  queryTasks(filter) {
    return this.taskManager.query(filter);
  }

  /**
   * Get conversation history.
   * @param {number} [limit]
   * @returns {Object[]}
   */
  getConversationHistory(limit) {
    return this.contextManager.getConversationHistory(limit);
  }

  /**
   * Get system context.
   * @returns {Object}
   */
  getSystemContext() {
    return this.contextManager.getSystemContext();
  }

  // ── Private Methods ────────────────────────────────────────────────────────

  /**
   * Ensure the brain is ready for operations.
   * @private
   */
  _ensureReady() {
    if (this._state !== BRAIN_STATE.READY && this._state !== BRAIN_STATE.PROCESSING) {
      throw new Error(`Brain is not ready. Current state: ${this._state}`);
    }
  }

  /**
   * Register default handlers.
   * @private
   */
  _registerDefaultHandlers() {
    // Default handler for unknown task types
    this.executionManager.registerHandler('default', async (task, context, analysis) => {
      return {
        type: 'default_response',
        message: `Received task: ${task.request}`,
        analysis: analysis,
        timestamp: Date.now()
      };
    });

    // Conversation handler
    this.executionManager.registerHandler('conversation', async (task, context, analysis) => {
      const intent = analysis.intent;
      const responses = {
        GREET: 'PikaPi! How can I help you?',
        HELP: 'I can help with code, files, system tasks, and more!',
        STOP: 'Stopped. Ready for your next command.',
        STATUS: `Brain is ${this._state}. Identity: ${this._identity}.`,
        UNKNOWN: `I received: "${task.request}". Can you tell me more?`
      };

      return {
        type: 'conversation_response',
        message: responses[intent] || responses.UNKNOWN,
        intent,
        timestamp: Date.now()
      };
    });
  }

  /**
   * Check component health.
   * @private
   */
  _checkComponentHealth(name, checkFn) {
    try {
      const healthy = checkFn();
      return {
        name,
        status: healthy ? 'healthy' : 'degraded',
        checked_at: Date.now()
      };
    } catch (err) {
      return {
        name,
        status: 'unhealthy',
        error: err.message,
        checked_at: Date.now()
      };
    }
  }

  /**
   * Extract response text from a result.
   * @private
   */
  _extractResponse(result) {
    if (!result) return 'No result';
    if (typeof result === 'string') return result;
    if (result.message) return result.message;
    if (result.result && result.result.message) return result.result.message;
    return JSON.stringify(result).slice(0, 200);
  }

  /**
   * Update response time metrics.
   * @private
   */
  _updateResponseTime(duration) {
    const count = this._health.tasksProcessed;
    const current = this._health.avgResponseTime;
    this._health.avgResponseTime = (current * (count - 1) + duration) / count;
  }

  /**
   * Record an error.
   * @private
   */
  _recordError(error) {
    this._errors.push({
      message: error.message,
      code: error.code,
      timestamp: Date.now()
    });
    this._health.lastError = error.message;
    this._health.errorCount++;

    if (this._errors.length > 100) {
      this._errors.shift();
    }
  }

  /**
   * Emit event.
   * @private
   */
  _emit(event, data) {
    this.eventBus.emit(event, data);
  }
}

module.exports = { MainBrain, BRAIN_STATE };
