/* ==========================================================================
   KOOKIE HEAD — MainBrain Unit Tests
   ========================================================================== */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { MainBrain, BRAIN_STATE } = require('../main_brain');

describe('MainBrain', () => {

  it('should initialize successfully', async () => {
    const brain = new MainBrain();
    await brain.init();

    assert.equal(brain.status().state, BRAIN_STATE.READY);
  });

  it('should stop successfully', async () => {
    const brain = new MainBrain();
    await brain.init();
    brain.stop();

    assert.equal(brain.status().state, BRAIN_STATE.STOPPED);
  });

  it('should reject operations when not ready', async () => {
    const brain = new MainBrain();
    // Not initialized

    await assert.rejects(brain.execute({ request: 'hello' }), /not ready/);
  });

  it('should execute a conversation request', async () => {
    const brain = new MainBrain();
    await brain.init();

    const result = await brain.execute({ request: 'hello' });

    assert.equal(result.success, true);
    assert.ok(result.task_id);
    assert.ok(result.result);
  });

  it('should analyze a request', async () => {
    const brain = new MainBrain();
    await brain.init();

    const analysis = await brain.analyze('create a REST API');

    assert.equal(analysis.task_type, 'code');
    assert.ok(analysis.complexity);
    assert.ok(analysis.strategy);
  });

  it('should route a task', async () => {
    const brain = new MainBrain();
    await brain.init();

    const task = brain.taskManager.create({ request: 'test' });
    const analysis = await brain.analyze(task);

    const route = await brain.route(task, analysis);
    assert.equal(route.strategy, analysis.strategy);
  });

  it('should provide status', async () => {
    const brain = new MainBrain();
    await brain.init();

    const status = brain.status();
    assert.equal(status.state, BRAIN_STATE.READY);
    assert.ok(status.taskStats);
    assert.ok(status.contextStats);
    assert.ok(status.executionStats);
    assert.ok(status.resultStats);
    assert.ok(status.eventBusStats);
  });

  it('should provide health check', async () => {
    const brain = new MainBrain();
    await brain.init();

    const health = await brain.health();
    assert.equal(health.overall, 'healthy');
    assert.ok(health.components.eventBus);
    assert.ok(health.components.taskManager);
    assert.ok(health.components.contextManager);
    assert.ok(health.components.executionManager);
    assert.ok(health.components.resultManager);
  });

  it('should manage identity', async () => {
    const brain = new MainBrain();
    await brain.init();

    assert.equal(brain.getIdentity(), 'kookie');

    brain.setIdentity('kenpachi');
    assert.equal(brain.getIdentity(), 'kenpachi');
    assert.equal(brain.contextManager.getIdentity(), 'kenpachi');
  });

  it('should register handlers', async () => {
    const brain = new MainBrain();
    await brain.init();

    brain.registerHandler('custom', async (task) => ({
      custom: true,
      input: task.request
    }));

    const result = await brain.execute({
      request: 'test',
      options: { metadata: { taskType: 'custom' } }
    });

    assert.equal(result.success, true);
  });

  it('should register agents', async () => {
    const brain = new MainBrain();
    await brain.init();

    brain.registerAgent('TestAgent', async (task) => ({
      agent: 'TestAgent',
      result: 'done'
    }));

    const sys = brain.getSystemContext();
    assert.ok(sys.agents.TestAgent);
  });

  it('should register tools', async () => {
    const brain = new MainBrain();
    await brain.init();

    brain.registerTool('node', { version: '20.x' });

    const sys = brain.getSystemContext();
    assert.ok(sys.tools.node);
  });

  it('should register providers', async () => {
    const brain = new MainBrain();
    await brain.init();

    brain.registerProvider('ollama', { status: 'running' });

    const sys = brain.getSystemContext();
    assert.ok(sys.providers.ollama);
  });

  it('should get tasks by ID', async () => {
    const brain = new MainBrain();
    await brain.init();

    const result = await brain.execute({ request: 'hello' });
    const task = brain.getTask(result.task_id);

    assert.ok(task);
    assert.equal(task.task_id, result.task_id);
  });

  it('should get results by task ID', async () => {
    const brain = new MainBrain();
    await brain.init();

    const result = await brain.execute({ request: 'hello' });
    const stored = brain.getResult(result.task_id);

    assert.ok(stored);
  });

  it('should get conversation history', async () => {
    const brain = new MainBrain();
    await brain.init();

    await brain.execute({ request: 'hello' });
    await brain.execute({ request: 'how are you?' });

    const history = brain.getConversationHistory();
    assert.ok(history.length >= 4); // 2 user + 2 assistant
  });

  it('should handle errors gracefully', async () => {
    const brain = new MainBrain();
    await brain.init();

    // Register a failing handler
    brain.registerHandler('failing', async () => {
      throw new Error('Test error');
    });

    // This should not crash the brain
    const status = brain.status();
    assert.equal(status.state, BRAIN_STATE.READY);
  });

  it('should emit events', async () => {
    const brain = new MainBrain();
    const events = [];

    brain.eventBus.on('*', (data, event) => {
      if (event.startsWith('brain.')) events.push(event);
    });

    await brain.init();

    assert.ok(events.includes('brain.init'));
    assert.ok(events.includes('brain.started'));
  });

  it('should not re-initialize if already ready', async () => {
    const brain = new MainBrain();
    await brain.init();

    await assert.rejects(brain.init(), /Cannot initialize/);
  });

  it('should provide system context', async () => {
    const brain = new MainBrain();
    await brain.init();

    const ctx = brain.getSystemContext();
    assert.ok(ctx.os);
    assert.ok(ctx.arch);
    assert.ok(ctx.nodeVersion);
  });
});
