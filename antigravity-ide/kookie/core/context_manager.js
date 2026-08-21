/* ==========================================================================
   KOOKIE HEAD — CONTEXT MANAGER
   Manages contextual state: conversation history, project context,
   user preferences, system state, and session data.
   ========================================================================== */

'use strict';

const { EVENTS } = require('./event_bus');

/**
 * ContextManager - Manages all contextual state for the KOOKIE HEAD.
 *
 * Layers:
 * - System: Hardware, OS, installed tools (read-only from outside)
 * - Session: Current conversation/session state
 * - Project: Active project context (files, config, etc.)
 * - User: User preferences and history
 * - Task: Per-task context (created per task, discarded after)
 */
class ContextManager {
  /**
   * @param {Object} options
   * @param {import('./event_bus').EventBus} [options.eventBus]
   */
  constructor(options = {}) {
    this._eventBus = options.eventBus || null;

    /** @type {Object} System context (hardware, OS, tools) */
    this._system = {
      os: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      hostname: require('os').hostname(),
      username: require('os').userInfo().username,
      homeDir: require('os').homedir(),
      totalRamGB: Math.round(require('os').totalmem() / (1024 ** 3)),
      tools: {},
      providers: {},
      agents: {}
    };

    /** @type {Object} Session context */
    this._session = {
      sessionId: `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      startTime: Date.now(),
      currentIdentity: 'kookie',  // 'kookie' | 'kenpachi'
      activeProject: null,
      lastIntent: null,
      messageCount: 0
    };

    /** @type {Object} Project context */
    this._project = {
      name: null,
      path: null,
      type: null,
      files: [],
      config: {},
      dependencies: [],
      gitBranch: null,
      lastModified: null
    };

    /** @type {Object} User preferences */
    this._user = {
      preferences: {},
      history: [],
      knownProjects: []
    };

    /** @type {Map<string, Object>} Per-task contexts */
    this._taskContexts = new Map();

    /** @type {Object[]} Conversation history */
    this._conversationHistory = [];

    /** @type {number} Max conversation history entries */
    this._maxHistory = options.maxHistory || 100;
  }

  // ── System Context ─────────────────────────────────────────────────────────

  /**
   * Get the full system context.
   * @returns {Object}
   */
  getSystemContext() {
    return { ...this._system };
  }

  /**
   * Update system context (e.g., after tool discovery).
   * @param {Object} updates
   */
  updateSystemContext(updates) {
    Object.assign(this._system, updates);
    this._emit(EVENTS.CONTEXT_UPDATED, { layer: 'system', keys: Object.keys(updates) });
  }

  /**
   * Register an available tool in system context.
   * @param {string} name
   * @param {Object} info
   */
  registerTool(name, info) {
    this._system.tools[name] = { ...info, discovered_at: Date.now() };
  }

  /**
   * Register an AI provider in system context.
   * @param {string} name
   * @param {Object} info
   */
  registerProvider(name, info) {
    this._system.providers[name] = { ...info, registered_at: Date.now() };
  }

  /**
   * Register an agent in system context.
   * @param {string} name
   * @param {Object} info
   */
  registerAgent(name, info) {
    this._system.agents[name] = { ...info, registered_at: Date.now() };
  }

  // ── Session Context ────────────────────────────────────────────────────────

  /**
   * Get current session context.
   * @returns {Object}
   */
  getSessionContext() {
    return { ...this._session };
  }

  /**
   * Switch identity (kookie ↔ kenpachi).
   * @param {string} identity - 'kookie' or 'kenpachi'
   */
  setIdentity(identity) {
    if (identity !== 'kookie' && identity !== 'kenpachi') {
      throw new Error(`Invalid identity: ${identity}. Must be 'kookie' or 'kenpachi'.`);
    }
    this._session.currentIdentity = identity;
    this._emit(EVENTS.CONTEXT_UPDATED, { layer: 'session', identity });
  }

  /**
   * Get current identity.
   * @returns {string}
   */
  getIdentity() {
    return this._session.currentIdentity;
  }

  /**
   * Increment message count.
   */
  incrementMessageCount() {
    this._session.messageCount++;
  }

  // ── Project Context ────────────────────────────────────────────────────────

  /**
   * Get current project context.
   * @returns {Object}
   */
  getProjectContext() {
    return { ...this._project };
  }

  /**
   * Set the active project.
   * @param {Object} projectInfo
   */
  setProject(projectInfo) {
    Object.assign(this._project, {
      name: projectInfo.name || null,
      path: projectInfo.path || null,
      type: projectInfo.type || null,
      files: projectInfo.files || [],
      config: projectInfo.config || {},
      dependencies: projectInfo.dependencies || [],
      gitBranch: projectInfo.gitBranch || null,
      lastModified: Date.now()
    });
    this._session.activeProject = this._project.path;
    this._emit(EVENTS.CONTEXT_UPDATED, { layer: 'project', project: this._project.name });
  }

  /**
   * Clear project context.
   */
  clearProject() {
    Object.assign(this._project, {
      name: null, path: null, type: null,
      files: [], config: {}, dependencies: [],
      gitBranch: null, lastModified: null
    });
    this._session.activeProject = null;
    this._emit(EVENTS.CONTEXT_CLEARED, { layer: 'project' });
  }

  // ── User Context ───────────────────────────────────────────────────────────

  /**
   * Get user preferences.
   * @returns {Object}
   */
  getUserPreferences() {
    return { ...this._user.preferences };
  }

  /**
   * Set a user preference.
   * @param {string} key
   * @param {any} value
   */
  setPreference(key, value) {
    this._user.preferences[key] = value;
    this._emit(EVENTS.CONTEXT_UPDATED, { layer: 'user', key });
  }

  /**
   * Get a user preference.
   * @param {string} key
   * @param {any} defaultValue
   * @returns {any}
   */
  getPreference(key, defaultValue = undefined) {
    return key in this._user.preferences ? this._user.preferences[key] : defaultValue;
  }

  /**
   * Add a project to user's known projects.
   * @param {Object} project
   */
  addKnownProject(project) {
    const existing = this._user.knownProjects.findIndex(p => p.path === project.path);
    if (existing >= 0) {
      this._user.knownProjects[existing] = project;
    } else {
      this._user.knownProjects.push(project);
    }
  }

  /**
   * Get known projects.
   * @returns {Object[]}
   */
  getKnownProjects() {
    return [...this._user.knownProjects];
  }

  // ── Conversation History ───────────────────────────────────────────────────

  /**
   * Add a conversation entry.
   * @param {string} role - 'user' | 'assistant' | 'system'
   * @param {string} content
   * @param {Object} [metadata]
   */
  addConversationEntry(role, content, metadata = {}) {
    this._conversationHistory.push({
      role,
      content,
      timestamp: Date.now(),
      ...metadata
    });

    // Trim if over max
    if (this._conversationHistory.length > this._maxHistory) {
      this._conversationHistory = this._conversationHistory.slice(-this._maxHistory);
    }

    this._session.messageCount++;
  }

  /**
   * Get conversation history.
   * @param {number} [limit] - Max entries
   * @returns {Object[]}
   */
  getConversationHistory(limit) {
    const history = [...this._conversationHistory];
    return limit ? history.slice(-limit) : history;
  }

  /**
   * Clear conversation history.
   */
  clearConversationHistory() {
    this._conversationHistory = [];
    this._emit(EVENTS.CONTEXT_CLEARED, { layer: 'conversation' });
  }

  // ── Task Context ───────────────────────────────────────────────────────────

  /**
   * Create a context for a specific task.
   * @param {string} taskId
   * @param {Object} context
   */
  createTaskContext(taskId, context = {}) {
    this._taskContexts.set(taskId, {
      ...context,
      created_at: Date.now()
    });
  }

  /**
   * Get a task's context.
   * @param {string} taskId
   * @returns {Object|null}
   */
  getTaskContext(taskId) {
    return this._taskContexts.get(taskId) || null;
  }

  /**
   * Update a task's context.
   * @param {string} taskId
   * @param {Object} updates
   */
  updateTaskContext(taskId, updates) {
    const ctx = this._taskContexts.get(taskId);
    if (ctx) {
      Object.assign(ctx, updates);
    }
  }

  /**
   * Remove a task's context.
   * @param {string} taskId
   */
  removeTaskContext(taskId) {
    this._taskContexts.delete(taskId);
  }

  // ── Full Context Assembly ──────────────────────────────────────────────────

  /**
   * Assemble the full context for a task (used by MainBrain).
   * @param {string} taskId
   * @returns {Object}
   */
  assembleContext(taskId) {
    const taskCtx = taskId ? this.getTaskContext(taskId) : null;

    return {
      system: this.getSystemContext(),
      session: this.getSessionContext(),
      project: this.getProjectContext(),
      user: {
        preferences: this.getUserPreferences(),
        knownProjects: this.getKnownProjects()
      },
      conversation: this.getConversationHistory(10),
      task: taskCtx
    };
  }

  // ── Snapshot & Restore ─────────────────────────────────────────────────────

  /**
   * Create a snapshot of the current context state.
   * @returns {Object}
   */
  snapshot() {
    return {
      system: this.getSystemContext(),
      session: this.getSessionContext(),
      project: this.getProjectContext(),
      user: { ...this._user },
      conversation: this.getConversationHistory(),
      taskContexts: Object.fromEntries(this._taskContexts),
      timestamp: Date.now()
    };
  }

  /**
   * Restore context from a snapshot.
   * @param {Object} snapshot
   */
  restore(snapshot) {
    if (!snapshot) return;
    if (snapshot.system) Object.assign(this._system, snapshot.system);
    if (snapshot.session) Object.assign(this._session, snapshot.session);
    if (snapshot.project) Object.assign(this._project, snapshot.project);
    if (snapshot.user) this._user = snapshot.user;
    if (snapshot.conversation) this._conversationHistory = snapshot.conversation;
    if (snapshot.taskContexts) this._taskContexts = new Map(Object.entries(snapshot.taskContexts));
    this._emit(EVENTS.CONTEXT_UPDATED, { layer: 'restored', timestamp: snapshot.timestamp });
  }

  /**
   * Get statistics.
   * @returns {Object}
   */
  stats() {
    return {
      tools: Object.keys(this._system.tools).length,
      providers: Object.keys(this._system.providers).length,
      agents: Object.keys(this._system.agents).length,
      conversationLength: this._conversationHistory.length,
      taskContexts: this._taskContexts.size,
      knownProjects: this._user.knownProjects.length,
      sessionAge: Date.now() - this._session.startTime,
      messageCount: this._session.messageCount
    };
  }

  /**
   * Emit event via bus.
   * @private
   */
  _emit(event, data) {
    if (this._eventBus) this._eventBus.emit(event, data);
  }
}

module.exports = { ContextManager };
