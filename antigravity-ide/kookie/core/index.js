/* ==========================================================================
   KOOKIE HEAD — Core Module Index
   Exports all Main Brain components.
   ========================================================================== */

'use strict';

const { EventBus, EVENTS } = require('./event_bus');
const { TaskManager, createTask, TASK_STATUS, TASK_PRIORITY, TASK_TYPE, PRIVACY_LEVEL } = require('./task_manager');
const { TaskAnalyzer } = require('./task_analyzer');
const { ContextManager } = require('./context_manager');
const { ExecutionManager } = require('./execution_manager');
const { ResultManager } = require('./result_manager');
const { MainBrain, BRAIN_STATE } = require('./main_brain');

module.exports = {
  // Core
  MainBrain,
  BRAIN_STATE,

  // Components
  EventBus,
  EVENTS,
  TaskManager,
  createTask,
  TASK_STATUS,
  TASK_PRIORITY,
  TASK_TYPE,
  PRIVACY_LEVEL,
  TaskAnalyzer,
  ContextManager,
  ExecutionManager,
  ResultManager
};
