/* ==========================================================================
   KOOKIE HEAD — EXECUTION MANAGER
   Orchestrates task execution: assigns agents, manages timeouts,
   handles retries, and coordinates multi-agent workflows.
   ========================================================================== */

'use strict';

const { EventEmitter } = require('events');
const { TASK_STATUS } = require('./task_manager');
const { EVENTS } = require('./event_bus');

/**
 * ExecutionManager - Manages the execution of tasks.
 *
 * Responsibilities:
 * - Assign tasks to agents or handlers
 * - Manage execution timeouts
 * - Handle retries on failure
 * - Coordinate multi-agent workflows
 * - Emit progress events
 */
class ExecutionManager {
  /**
   * @param {Object} options
   * @param {import('./event_bus').EventBus} [options.eventBus]
   * @param {import('./task_manager').TaskManager} [options.taskManager]
   */
  constructor(options = {}) {
    this._eventBus = options.eventBus || null;
    this._taskManager = options.taskManager || null;

    /** @type {Map<string, Function>} Registered execution handlers */
    this._handlers = new Map();

    /** @type {Map<string, Object>} Active executions */
    this._activeExecutions = new Map();

    /** @type {Map<string, Function>} Registered model routers */
    this._modelRouters = new Map();

    /** @type {Map<string, Function>} Registered agent executors */
    this._agentExecutors = new Map();

    /** @type {Object[]} Execution history */
    this._history = [];

    /** @type {number} Max history entries */
    this._maxHistory = options.maxHistory || 500;

    /** @type {number} Default timeout */
    this._defaultTimeout = options.defaultTimeout || 30000;
  }

  // ── Handler Registration ───────────────────────────────────────────────────

  /**
   * Register an execution handler for a task type.
   * @param {string} taskType - Task type (e.g., 'code', 'file', 'system')
   * @param {Function} handler - async (task, context) => result
   */
  registerHandler(taskType, handler) {
    if (typeof handler !== 'function') {
      throw new TypeError('Handler must be a function');
    }
    this._handlers.set(taskType, handler);
  }

  /**
   * Unregister a handler.
   * @param {string} taskType
   */
  unregisterHandler(taskType) {
    this._handlers.delete(taskType);
  }

  /**
   * Register a model router function.
   * @param {string} name - Router name
   * @param {Function} router - async (task, capabilities) => modelConfig
   */
  registerModelRouter(name, router) {
    this._modelRouters.set(name, router);
  }

  /**
   * Register an agent executor.
   * @param {string} agentName - Agent name
   * @param {Function} executor - async (task, context, modelConfig) => result
   */
  registerAgentExecutor(agentName, executor) {
    this._agentExecutors.set(agentName, executor);
  }

  // ── Execution ──────────────────────────────────────────────────────────────

  /**
   * Execute a task.
   * @param {Object} task - Task object
   * @param {Object} analysis - Analysis from TaskAnalyzer
   * @param {Object} context - Full context from ContextManager
   * @returns {Promise<Object>} Execution result
   */
  async execute(task, analysis, context) {
    const executionId = `exec_${task.task_id}_${Date.now()}`;

    const execution = {
      executionId,
      taskId: task.task_id,
      taskType: analysis.task_type,
      strategy: analysis.strategy,
      startedAt: Date.now(),
      status: 'running',
      steps: [],
      result: null,
      error: null
    };

    this._activeExecutions.set(executionId, execution);
    this._emit(EVENTS.EXECUTION_STARTED, { executionId, taskId: task.task_id });

    try {
      let result;

      switch (analysis.strategy) {
        case 'direct':
          result = await this._executeDirect(task, analysis, context, execution);
          break;
        case 'single_agent':
          result = await this._executeSingleAgent(task, analysis, context, execution);
          break;
        case 'multi_agent':
          result = await this._executeMultiAgent(task, analysis, context, execution);
          break;
        case 'orchestrated':
          result = await this._executeOrchestrated(task, analysis, context, execution);
          break;
        default:
          result = await this._executeDirect(task, analysis, context, execution);
      }

      execution.status = 'completed';
      execution.result = result;
      execution.completedAt = Date.now();

      this._emit(EVENTS.EXECUTION_COMPLETE, {
        executionId,
        taskId: task.task_id,
        duration: execution.completedAt - execution.startedAt
      });

      this._addToHistory(execution);
      return result;

    } catch (error) {
      execution.status = 'failed';
      execution.error = {
        message: error.message,
        code: error.code || 'EXECUTION_ERROR',
        stack: error.stack
      };
      execution.completedAt = Date.now();

      this._emit(EVENTS.EXECUTION_FAILED, {
        executionId,
        taskId: task.task_id,
        error: error.message
      });

      this._addToHistory(execution);
      throw error;

    } finally {
      this._activeExecutions.delete(executionId);
    }
  }

  /**
   * Execute a task directly (simple handler call).
   * @private
   */
  async _executeDirect(task, analysis, context, execution) {
    const handler = this._handlers.get(analysis.task_type) || this._handlers.get('default');

    if (!handler) {
      throw new Error(`No handler registered for task type: ${analysis.task_type}`);
    }

    execution.steps.push({ step: 'direct_handler', startedAt: Date.now() });

    const result = await this._withTimeout(
      handler(task, context, analysis),
      task.timeout_ms || this._defaultTimeout
    );

    execution.steps[execution.steps.length - 1].completedAt = Date.now();
    return result;
  }

  /**
   * Execute via a single agent.
   * @private
   */
  async _executeSingleAgent(task, analysis, context, execution) {
    // Find appropriate agent
    const agentName = this._selectAgent(analysis);

    execution.steps.push({ step: 'agent_selection', agent: agentName, startedAt: Date.now() });

    // Route to model
    const modelConfig = await this._routeToModel(task, analysis);
    execution.steps.push({ step: 'model_routing', model: modelConfig.model, startedAt: Date.now() });

    // Execute via agent
    const executor = this._agentExecutors.get(agentName) || this._agentExecutors.get('default');

    if (!executor) {
      throw new Error(`No executor registered for agent: ${agentName}`);
    }

    const result = await this._withTimeout(
      executor(task, context, modelConfig),
      task.timeout_ms || this._defaultTimeout
    );

    execution.steps[execution.steps.length - 1].completedAt = Date.now();
    task.assigned_agent = agentName;
    task.assigned_model = modelConfig.model;

    return result;
  }

  /**
   * Execute via multiple agents in parallel.
   * @private
   */
  async _executeMultiAgent(task, analysis, context, execution) {
    const agents = this._selectAgents(analysis);
    const modelConfig = await this._routeToModel(task, analysis);

    execution.steps.push({
      step: 'multi_agent',
      agents,
      model: modelConfig.model,
      startedAt: Date.now()
    });

    // Execute all agents in parallel
    const promises = agents.map(async (agentName) => {
      const executor = this._agentExecutors.get(agentName) || this._agentExecutors.get('default');
      if (!executor) return { agent: agentName, error: 'No executor' };

      try {
        const result = await this._withTimeout(
          executor(task, context, modelConfig),
          task.timeout_ms || this._defaultTimeout
        );
        return { agent: agentName, result, success: true };
      } catch (err) {
        return { agent: agentName, error: err.message, success: false };
      }
    });

    const results = await Promise.all(promises);

    execution.steps[execution.steps.length - 1].completedAt = Date.now();

    // Synthesize results
    return this._synthesizeResults(results, analysis);
  }

  /**
   * Execute via orchestrated workflow.
   * @private
   */
  async _executeOrchestrated(task, analysis, context, execution) {
    const agents = this._selectAgents(analysis);
    const modelConfig = await this._routeToModel(task, analysis);

    execution.steps.push({
      step: 'orchestrated_workflow',
      agents,
      model: modelConfig.model,
      startedAt: Date.now()
    });

    // Sequential execution with context passing
    let currentInput = { task, context, analysis };
    const results = [];

    for (const agentName of agents) {
      const executor = this._agentExecutors.get(agentName) || this._agentExecutors.get('default');
      if (!executor) continue;

      try {
        const result = await this._withTimeout(
          executor(currentInput.task, currentInput.context, modelConfig),
          task.timeout_ms || this._defaultTimeout
        );
        results.push({ agent: agentName, result, success: true });
        currentInput.context = { ...currentInput.context, previousResult: result };
      } catch (err) {
        results.push({ agent: agentName, error: err.message, success: false });
        break; // Stop on failure in orchestrated mode
      }
    }

    execution.steps[execution.steps.length - 1].completedAt = Date.now();
    return this._synthesizeResults(results, analysis);
  }

  // ── Model Routing ──────────────────────────────────────────────────────────

  /**
   * Route to the appropriate model.
   * @private
   */
  async _routeToModel(task, analysis) {
    // Try registered routers
    for (const [name, router] of this._modelRouters) {
      try {
        const config = await router(task, analysis);
        if (config && config.model) return config;
      } catch (_) {}
    }

    // Default: use task's preferred model or a sensible default
    return {
      model: task.assigned_model || 'ollama-local/llama3.2:latest',
      provider: 'ollama-local'
    };
  }

  // ── Agent Selection ────────────────────────────────────────────────────────

  /**
   * Select the best single agent for a task.
   * @private
   */
  _selectAgent(analysis) {
    const caps = analysis.required_capabilities || [];

    if (caps.includes('code_analysis') || caps.includes('code_generation')) return 'CodeMaster';
    if (caps.includes('file_system'))  return 'FileMaster';
    if (caps.includes('system_monitoring') || caps.includes('process_management')) return 'GameMaster';
    if (caps.includes('testing'))      return 'TestMaster';
    if (caps.includes('security'))     return 'SecurityMaster';
    if (caps.includes('web_search'))   return 'ResearchMaster';

    return 'default';
  }

  /**
   * Select multiple agents for complex tasks.
   * @private
   */
  _selectAgents(analysis) {
    const caps = analysis.required_capabilities || [];
    const agents = new Set();

    for (const cap of caps) {
      switch (cap) {
        case 'code_analysis':
        case 'code_generation':
          agents.add('CodeMaster');
          break;
        case 'file_system':
          agents.add('FileMaster');
          break;
        case 'system_monitoring':
        case 'process_management':
          agents.add('GameMaster');
          break;
        case 'testing':
          agents.add('TestMaster');
          break;
        case 'security':
          agents.add('SecurityMaster');
          break;
        case 'web_search':
          agents.add('ResearchMaster');
          break;
      }
    }

    return agents.size > 0 ? Array.from(agents) : ['default'];
  }

  // ── Result Synthesis ───────────────────────────────────────────────────────

  /**
   * Synthesize results from multiple agents.
   * @private
   */
  _synthesizeResults(results, analysis) {
    const successful = results.filter(r => r.success);
    const failed = results.filter(r => !r.success);

    return {
      synthesized: true,
      strategy: analysis.strategy,
      results: successful.map(r => ({ agent: r.agent, data: r.result })),
      failures: failed.map(r => ({ agent: r.agent, error: r.error })),
      confidence: successful.length / Math.max(results.length, 1)
    };
  }

  // ── Utilities ──────────────────────────────────────────────────────────────

  /**
   * Execute a promise with a timeout.
   * @private
   */
  _withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Execution timed out after ${ms}ms`)), ms);
      promise
        .then(result => { clearTimeout(timer); resolve(result); })
        .catch(err => { clearTimeout(timer); reject(err); });
    });
  }

  /**
   * Cancel an active execution.
   * @param {string} executionId
   * @returns {boolean}
   */
  cancel(executionId) {
    const exec = this._activeExecutions.get(executionId);
    if (!exec) return false;

    exec.status = 'cancelled';
    exec.completedAt = Date.now();
    this._activeExecutions.delete(executionId);
    return true;
  }

  /**
   * Get active executions.
   * @returns {Object[]}
   */
  getActiveExecutions() {
    return Array.from(this._activeExecutions.values());
  }

  /**
   * Get execution history.
   * @param {number} [limit]
   * @returns {Object[]}
   */
  getHistory(limit) {
    const history = [...this._history];
    return limit ? history.slice(-limit) : history;
  }

  /**
   * Add to history.
   * @private
   */
  _addToHistory(execution) {
    this._history.push({
      executionId: execution.executionId,
      taskId: execution.taskId,
      taskType: execution.taskType,
      status: execution.status,
      duration: execution.completedAt - execution.startedAt,
      stepsCount: execution.steps.length,
      timestamp: execution.startedAt
    });
    if (this._history.length > this._maxHistory) {
      this._history.shift();
    }
  }

  /**
   * Get statistics.
   * @returns {Object}
   */
  stats() {
    const statuses = {};
    for (const h of this._history) {
      statuses[h.status] = (statuses[h.status] || 0) + 1;
    }

    return {
      handlers: Array.from(this._handlers.keys()),
      modelRouters: Array.from(this._modelRouters.keys()),
      agentExecutors: Array.from(this._agentExecutors.keys()),
      activeExecutions: this._activeExecutions.size,
      historySize: this._history.length,
      statusCounts: statuses
    };
  }

  /**
   * Emit event.
   * @private
   */
  _emit(event, data) {
    if (this._eventBus) this._eventBus.emit(event, data);
  }
}

module.exports = { ExecutionManager };
