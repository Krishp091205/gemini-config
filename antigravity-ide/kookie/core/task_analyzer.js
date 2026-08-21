/* ==========================================================================
   KOOKIE HEAD — TASK ANALYZER
   Analyzes incoming requests to determine intent, complexity, capabilities
   needed, privacy level, and optimal execution strategy.
   ========================================================================== */

'use strict';

const { TASK_TYPE, TASK_PRIORITY, PRIVACY_LEVEL } = require('./task_manager');
const { EVENTS } = require('./event_bus');

// ── Intent Patterns ──────────────────────────────────────────────────────────
const INTENT_PATTERNS = {
  // Code-related
  CODE_GENERATE:  /\b(create|build|write|generate|make|develop)\b.+\b(code|app|application|website|project|function|api|script|component)\b/i,
  CODE_FIX:       /\b(fix|debug|repair|patch|resolve|debug)\b.+\b(error|bug|issue|problem|crash|fail)\b/i,
  CODE_REFACTOR:  /\b(refactor|clean|restructure|optimize|improve)\b.+\b(code|function|class|module|file)\b/i,
  CODE_ANALYZE:   /\b(analyze|review|inspect|check|audit|examine)\b.+\b(code|project|file|repository)\b/i,
  CODE_TEST:      /\b(test|verify|validate|check|run)\b.+\b(test|suite|spec|coverage)\b/i,

  // File-related
  FILE_ORGANIZE:   /\b(organize|sort|clean up|deduplicate|manage|arrange)\b.+\b(file|folder|download|desktop|directory)\b/i,
  FILE_SEARCH:     /\b(find|search|locate|look for|discover)\b.+\b(file|folder|document)\b/i,
  FILE_READ:       /\b(read|open|show|display|view|cat)\b.+\b(file|document|content)\b/i,

  // System-related
  SYSTEM_PERF:     /\b(performance|specs?|specifications?|cpu|gpu|ram|memory|hardware|laptop|system)\b/i,
  SYSTEM_CLEAN:    /\b(clean|junk|temp|temporary|clear|free up|purge|boost|flush|wipe)\b/i,
  SYSTEM_OPTIMIZE: /\b(optimize|speed up|accelerate|turbo|boost|fast)\b/i,

  // Research
  RESEARCH:        /\b(research|investigate|explore|study|learn about|explain|compare)\b/i,

  // Automation
  AUTOMATE:        /\b(automate|automatically|schedule|cron|batch|repeat)\b/i,

  // Conversation
  GREET:           /^(hi|hello|hey|sup|what'?s up|howdy|greetings)\b/i,
  HELP:            /\b(help|assist|guide|support|what can you)\b/i,
  STOP:            /\b(stop|cancel|halt|abort|nevermind|never mind)\b/i,
  STATUS:          /\b(status|health|check|how are you|what's your)\b/i,
};

// ── Complexity Indicators ────────────────────────────────────────────────────
const COMPLEXITY_LOW = [
  'hello', 'hi', 'hey', 'help', 'status', 'stop', 'cancel',
  'what time', 'what is', 'who are you'
];

const COMPLEXITY_HIGH = [
  'build an', 'create an', 'design a', 'implement', 'architect',
  'full stack', 'entire system', 'multi-agent', 'distributed',
  'real-time', 'production', 'deploy', 'migrate', 'refactor entire'
];

const COMPLEXITY_MEDIUM = [
  'fix the', 'update the', 'add a', 'change the', 'modify',
  'improve', 'optimize', 'configure', 'setup', 'install'
];

/**
 * TaskAnalyzer - Analyzes requests to determine intent, complexity, and strategy.
 */
class TaskAnalyzer {
  /**
   * @param {Object} options
   * @param {import('./event_bus').EventBus} [options.eventBus]
   */
  constructor(options = {}) {
    this._eventBus = options.eventBus || null;

    /** @type {Map<string, Function>} Custom intent patterns */
    this._customPatterns = new Map();

    /** @type {Object} Intent statistics */
    this._intentStats = {};
  }

  /**
   * Analyze a request and return a full analysis.
   * @param {Object} task - Task object
   * @param {Object} [context] - Additional context
   * @returns {Object} Analysis result
   */
  analyze(task, context = {}) {
    const request = task.request || '';
    const pLower = request.toLowerCase().trim();

    this._emit(EVENTS.ANALYSIS_STARTED, { taskId: task.task_id });

    // 1. Classify intent
    const intent = this._classifyIntent(pLower);

    // 2. Determine task type
    const taskType = this._determineTaskType(pLower, intent);

    // 3. Assess complexity
    const complexity = this._assessComplexity(pLower);

    // 4. Determine required capabilities
    const capabilities = this._determineCapabilities(pLower, intent, taskType, complexity);

    // 5. Determine privacy level
    const privacyLevel = this._determinePrivacyLevel(pLower, task.privacy_level);

    // 6. Determine priority
    const priority = this._determinePriority(pLower, task.priority);

    // 7. Estimate execution strategy
    const strategy = this._determineStrategy(taskType, complexity, capabilities);

    // 8. Determine required models
    const models = this._determineModelNeeds(taskType, complexity);

    const analysis = {
      intent,
      task_type: taskType,
      complexity,
      required_capabilities: capabilities,
      privacy_level: privacyLevel,
      priority,
      strategy,
      model_requirements: models,
      estimated_duration_ms: this._estimateDuration(complexity, strategy),
      requires_verification: complexity !== 'low' || taskType === TASK_TYPE.CODE,
      requires_permission: this._requiresPermission(pLower, taskType),
      analysis_timestamp: Date.now()
    };

    // Update intent stats
    this._intentStats[intent] = (this._intentStats[intent] || 0) + 1;

    this._emit(EVENTS.ANALYSIS_COMPLETE, { taskId: task.task_id, analysis });
    return analysis;
  }

  /**
   * Classify the intent of a request.
   * @private
   */
  _classifyIntent(pLower) {
    // Check custom patterns first
    for (const [name, pattern] of this._customPatterns) {
      if (pattern.test(pLower)) return name;
    }

    // Check built-in patterns
    for (const [name, pattern] of Object.entries(INTENT_PATTERNS)) {
      if (pattern.test(pLower)) return name;
    }

    return 'UNKNOWN';
  }

  /**
   * Determine the task type from request content.
   * @private
   */
  _determineTaskType(pLower, intent) {
    if (intent.startsWith('CODE_'))  return TASK_TYPE.CODE;
    if (intent.startsWith('FILE_'))  return TASK_TYPE.FILE;
    if (intent.startsWith('SYSTEM_')) return TASK_TYPE.SYSTEM;
    if (intent === 'RESEARCH')       return TASK_TYPE.RESEARCH;
    if (intent === 'AUTOMATE')       return TASK_TYPE.AUTOMATION;
    if (['GREET', 'HELP', 'STOP', 'STATUS'].includes(intent)) return TASK_TYPE.CONVERSATION;

    // Fallback heuristics
    if (/\b(code|function|api|server|database|deploy)\b/.test(pLower))  return TASK_TYPE.CODE;
    if (/\b(file|folder|directory|path)\b/.test(pLower))                return TASK_TYPE.FILE;
    if (/\b(cpu|gpu|ram|memory|disk|process)\b/.test(pLower))          return TASK_TYPE.SYSTEM;

    return TASK_TYPE.UNKNOWN;
  }

  /**
   * Assess complexity level.
   * @private
   */
  _assessComplexity(pLower) {
    if (COMPLEXITY_HIGH.some(k => pLower.includes(k))) return 'high';
    if (COMPLEXITY_MEDIUM.some(k => pLower.includes(k))) return 'medium';
    if (COMPLEXITY_LOW.some(k => pLower.includes(k))) return 'low';

    // Heuristic: longer requests tend to be more complex
    if (pLower.length > 200) return 'high';
    if (pLower.length > 50) return 'medium';
    return 'low';
  }

  /**
   * Determine required capabilities.
   * @private
   */
  _determineCapabilities(pLower, intent, taskType, complexity) {
    const caps = new Set();

    // Base capabilities by task type
    if (taskType === TASK_TYPE.CODE) {
      caps.add('code_analysis');
      if (complexity !== 'low') caps.add('code_generation');
      caps.add('file_system');
    }
    if (taskType === TASK_TYPE.FILE) {
      caps.add('file_system');
    }
    if (taskType === TASK_TYPE.SYSTEM) {
      caps.add('system_monitoring');
      caps.add('process_management');
    }
    if (taskType === TASK_TYPE.RESEARCH) {
      caps.add('web_search');
    }

    // Specific capabilities from keywords
    if (/\b(test|verify)\b/.test(pLower))      caps.add('testing');
    if (/\b(deploy|deploy)\b/.test(pLower))     caps.add('deployment');
    if (/\b(git|commit|push|pull)\b/.test(pLower)) caps.add('git');
    if (/\b(docker|container)\b/.test(pLower))  caps.add('containerization');
    if (/\b(database|sql|query)\b/.test(pLower)) caps.add('database');
    if (/\b(api|endpoint|rest|graphql)\b/.test(pLower)) caps.add('api_design');
    if (/\b(security|vulnerability|auth)\b/.test(pLower)) caps.add('security');
    if (/\b(voice|speak|audio)\b/.test(pLower)) caps.add('voice');
    if (/\b(image|screenshot|visual)\b/.test(pLower)) caps.add('vision');
    if (/\b(search|find|google)\b/.test(pLower)) caps.add('web_search');

    return Array.from(caps);
  }

  /**
   * Determine privacy level from request content.
   * @private
   */
  _determinePrivacyLevel(pLower, existingLevel) {
    if (existingLevel && existingLevel !== PRIVACY_LEVEL.PUBLIC) {
      return existingLevel;
    }

    // Sensitive keywords
    if (/\b(password|secret|token|api.?key|credential|private.?key)\b/.test(pLower)) {
      return PRIVACY_LEVEL.SENSITIVE;
    }
    if (/\b(personal|private|confidential|internal)\b/.test(pLower)) {
      return PRIVACY_LEVEL.PRIVATE;
    }

    return PRIVACY_LEVEL.PUBLIC;
  }

  /**
   * Determine task priority.
   * @private
   */
  _determinePriority(pLower, existingPriority) {
    if (existingPriority !== undefined && existingPriority !== TASK_PRIORITY.NORMAL) {
      return existingPriority;
    }

    if (/\b(urgent|critical|emergency|asap|immediately)\b/.test(pLower)) return TASK_PRIORITY.CRITICAL;
    if (/\b(important|priority|soon|quickly)\b/.test(pLower)) return TASK_PRIORITY.HIGH;
    if (/\b(whenever|eventually|low priority|when you can)\b/.test(pLower)) return TASK_PRIORITY.LOW;
    if (/\b(idle|background|no rush|later)\b/.test(pLower)) return TASK_PRIORITY.IDLE;

    return TASK_PRIORITY.NORMAL;
  }

  /**
   * Determine execution strategy.
   * @private
   */
  _determineStrategy(taskType, complexity, capabilities) {
    if (complexity === 'low') return 'direct';
    if (complexity === 'medium') return 'single_agent';
    if (complexity === 'high' && taskType === TASK_TYPE.CODE) return 'multi_agent';
    if (complexity === 'high') return 'orchestrated';
    return 'single_agent';
  }

  /**
   * Determine model requirements.
   * @private
   */
  _determineModelNeeds(taskType, complexity) {
    const needs = {
      min_context: 4096,
      requires_tools: false,
      requires_reasoning: false,
      requires_vision: false,
      preferred_local: true,
      max_latency_ms: 30000
    };

    if (complexity === 'high') {
      needs.min_context = 32768;
      needs.requires_reasoning = true;
      needs.preferred_local = false;
      needs.max_latency_ms = 60000;
    }

    if (taskType === TASK_TYPE.CODE) {
      needs.requires_tools = true;
      needs.min_context = Math.max(needs.min_context, 16384);
    }

    return needs;
  }

  /**
   * Estimate execution duration.
   * @private
   */
  _estimateDuration(complexity, strategy) {
    const base = { low: 1000, medium: 5000, high: 15000 }[complexity] || 1000;
    const multiplier = { direct: 1, single_agent: 1.5, multi_agent: 3, orchestrated: 4 }[strategy] || 1;
    return Math.round(base * multiplier);
  }

  /**
   * Determine if the task requires user permission.
   * @private
   */
  _requiresPermission(pLower, taskType) {
    if (/\b(delete|remove|destroy|wipe|purge|kill|terminate)\b/.test(pLower)) return true;
    if (/\b(deploy|push|publish|release)\b/.test(pLower)) return true;
    if (taskType === TASK_TYPE.SECURITY) return true;
    return false;
  }

  /**
   * Add a custom intent pattern.
   * @param {string} name - Intent name
   * @param {RegExp} pattern - Match pattern
   */
  addIntentPattern(name, pattern) {
    this._customPatterns.set(name, pattern);
  }

  /**
   * Remove a custom intent pattern.
   * @param {string} name - Intent name
   */
  removeIntentPattern(name) {
    this._customPatterns.delete(name);
  }

  /**
   * Get intent statistics.
   * @returns {Object}
   */
  stats() {
    return {
      customPatterns: this._customPatterns.size,
      intentCounts: { ...this._intentStats }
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

module.exports = { TaskAnalyzer, INTENT_PATTERNS };
