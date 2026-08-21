/* ==========================================================================
   KOOKIE HEAD — ExecutionManager Unit Tests
   ========================================================================== */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionManager } = require('../execution_manager');
const { createTask, TASK_TYPE, TASK_PRIORITY } = require('../task_manager');

describe('ExecutionManager', () => {

  it('should register and use handlers', async () => {
    const em = new ExecutionManager();
    em.registerHandler('test', async (task) => ({
      type: 'test_result',
      input: task.request
    }));

    const task = createTask({ request: 'hello', taskType: 'test' });
    const analysis = { task_type: 'test', strategy: 'direct', required_capabilities: [] };
    const result = await em.execute(task, analysis, {});

    assert.equal(result.type, 'test_result');
    assert.equal(result.input, 'hello');
  });

  it('should execute with default handler', async () => {
    const em = new ExecutionManager();
    em.registerHandler('default', async (task) => ({
      type: 'default_response',
      input: task.request
    }));

    const task = createTask({ request: 'hello' });
    const analysis = { task_type: 'unknown', strategy: 'direct', required_capabilities: [] };
    const result = await em.execute(task, analysis, {});

    assert.ok(result);
    assert.equal(result.type, 'default_response');
  });

  it('should throw when no handler exists', async () => {
    const em = new ExecutionManager();
    // No default handler registered

    const task = createTask({ request: 'hello' });
    const analysis = { task_type: 'nonexistent', strategy: 'direct', required_capabilities: [] };

    await assert.rejects(em.execute(task, analysis, {}), /No handler registered/);
  });

  it('should handle timeouts', async () => {
    const em = new ExecutionManager();
    em.registerHandler('slow', async () => {
      await new Promise(r => setTimeout(r, 500));
      return 'done';
    });

    const task = createTask({ request: 'hello' });
    task.timeout_ms = 50; // Override the default 30000ms timeout
    const analysis = { task_type: 'slow', strategy: 'direct', required_capabilities: [] };

    await assert.rejects(em.execute(task, analysis, {}), /timed out/);
  });

  it('should track active executions', async () => {
    const em = new ExecutionManager();
    let resolve;
    em.registerHandler('slow', () => new Promise(r => { resolve = r; }));

    const task = createTask({ request: 'hello' });
    const analysis = { task_type: 'slow', strategy: 'direct', required_capabilities: [] };

    const promise = em.execute(task, analysis, {});
    assert.equal(em.getActiveExecutions().length, 1);

    resolve('done');
    await promise;
    assert.equal(em.getActiveExecutions().length, 0);
  });

  it('should register agent executors', async () => {
    const em = new ExecutionManager();
    em.registerAgentExecutor('CodeMaster', async (task) => ({
      agent: 'CodeMaster',
      result: task.request
    }));

    const task = createTask({ request: 'hello' });
    const analysis = {
      task_type: 'code',
      strategy: 'single_agent',
      required_capabilities: ['code_analysis']
    };

    const result = await em.execute(task, analysis, {});
    assert.ok(result);
  });

  it('should register model routers', async () => {
    const em = new ExecutionManager();
    em.registerAgentExecutor('default', async (task) => ({ done: true }));
    em.registerModelRouter('testRouter', async () => ({
      model: 'test-model',
      provider: 'test'
    }));

    const task = createTask({ request: 'hello' });
    const analysis = {
      task_type: 'code',
      strategy: 'single_agent',
      required_capabilities: ['code_analysis']
    };

    const result = await em.execute(task, analysis, {});
    assert.ok(result);
  });

  it('should record execution history', async () => {
    const em = new ExecutionManager();
    em.registerHandler('test', async () => 'done');

    const task = createTask({ request: 'hello' });
    const analysis = { task_type: 'test', strategy: 'direct', required_capabilities: [] };
    await em.execute(task, analysis, {});

    const history = em.getHistory();
    assert.equal(history.length, 1);
    assert.equal(history[0].status, 'completed');
  });

  it('should provide stats', async () => {
    const em = new ExecutionManager();
    em.registerHandler('test', async () => 'done');
    em.registerAgentExecutor('Agent1', async () => ({}));

    const stats = em.stats();
    assert.ok(stats.handlers.includes('test'));
    assert.ok(stats.agentExecutors.includes('Agent1'));
  });

  it('should validate handler registration', () => {
    const em = new ExecutionManager();
    assert.throws(() => em.registerHandler('test', 'not a function'), TypeError);
  });
});

describe('ExecutionManager - Handler Unregistration', () => {

  it('should unregister handlers', async () => {
    const em = new ExecutionManager();
    em.registerHandler('test', async () => 'done');
    em.unregisterHandler('test');

    const task = createTask({ request: 'hello' });
    const analysis = { task_type: 'test', strategy: 'direct', required_capabilities: [] };

    await assert.rejects(em.execute(task, analysis, {}));
  });
});
