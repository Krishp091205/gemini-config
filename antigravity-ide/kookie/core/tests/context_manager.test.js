/* ==========================================================================
   KOOKIE HEAD — ContextManager Unit Tests
   ========================================================================== */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ContextManager } = require('../context_manager');

describe('ContextManager', () => {

  it('should initialize with system context', () => {
    const cm = new ContextManager();
    const sys = cm.getSystemContext();

    assert.ok(sys.os);
    assert.ok(sys.arch);
    assert.ok(sys.nodeVersion);
    assert.ok(sys.hostname);
  });

  it('should update system context', () => {
    const cm = new ContextManager();
    cm.updateSystemContext({ customField: 'value' });

    const sys = cm.getSystemContext();
    assert.equal(sys.customField, 'value');
  });

  it('should register tools', () => {
    const cm = new ContextManager();
    cm.registerTool('node', { version: '20.x', found: true });

    const sys = cm.getSystemContext();
    assert.ok(sys.tools.node);
    assert.equal(sys.tools.node.version, '20.x');
  });

  it('should register providers', () => {
    const cm = new ContextManager();
    cm.registerProvider('ollama', { status: 'running' });

    const sys = cm.getSystemContext();
    assert.ok(sys.providers.ollama);
  });

  it('should manage session identity', () => {
    const cm = new ContextManager();

    assert.equal(cm.getIdentity(), 'kookie');

    cm.setIdentity('kenpachi');
    assert.equal(cm.getIdentity(), 'kenpachi');

    assert.throws(() => cm.setIdentity('invalid'), Error);
  });

  it('should manage project context', () => {
    const cm = new ContextManager();
    cm.setProject({ name: 'test-app', path: '/test', type: 'node' });

    const proj = cm.getProjectContext();
    assert.equal(proj.name, 'test-app');
    assert.equal(proj.path, '/test');
  });

  it('should clear project context', () => {
    const cm = new ContextManager();
    cm.setProject({ name: 'test' });
    cm.clearProject();

    const proj = cm.getProjectContext();
    assert.equal(proj.name, null);
  });

  it('should manage user preferences', () => {
    const cm = new ContextManager();
    cm.setPreference('theme', 'dark');
    cm.setPreference('language', 'en');

    assert.equal(cm.getPreference('theme'), 'dark');
    assert.equal(cm.getPreference('language'), 'en');
    assert.equal(cm.getPreference('missing', 'default'), 'default');
  });

  it('should manage conversation history', () => {
    const cm = new ContextManager();
    cm.addConversationEntry('user', 'hello');
    cm.addConversationEntry('assistant', 'hi there');

    const history = cm.getConversationHistory();
    assert.equal(history.length, 2);
    assert.equal(history[0].role, 'user');
    assert.equal(history[1].role, 'assistant');
  });

  it('should limit conversation history', () => {
    const cm = new ContextManager({ maxHistory: 3 });
    for (let i = 0; i < 5; i++) {
      cm.addConversationEntry('user', `msg ${i}`);
    }

    const history = cm.getConversationHistory();
    assert.ok(history.length <= 3);
  });

  it('should manage task contexts', () => {
    const cm = new ContextManager();
    cm.createTaskContext('task_1', { intent: 'code' });

    const ctx = cm.getTaskContext('task_1');
    assert.equal(ctx.intent, 'code');

    cm.updateTaskContext('task_1', { result: 'done' });
    assert.equal(cm.getTaskContext('task_1').result, 'done');

    cm.removeTaskContext('task_1');
    assert.equal(cm.getTaskContext('task_1'), null);
  });

  it('should assemble full context', () => {
    const cm = new ContextManager();
    cm.setProject({ name: 'test' });
    cm.addConversationEntry('user', 'hi');
    cm.createTaskContext('task_1', { intent: 'code' });

    const full = cm.assembleContext('task_1');
    assert.ok(full.system);
    assert.ok(full.session);
    assert.ok(full.project);
    assert.ok(full.conversation);
    assert.ok(full.task);
  });

  it('should create and restore snapshots', () => {
    const cm = new ContextManager();
    cm.setProject({ name: 'snapshot-test' });
    cm.addConversationEntry('user', 'test');

    const snap = cm.snapshot();
    assert.ok(snap.project.name === 'snapshot-test');

    const cm2 = new ContextManager();
    cm2.restore(snap);
    assert.equal(cm2.getProjectContext().name, 'snapshot-test');
  });

  it('should provide stats', () => {
    const cm = new ContextManager();
    cm.registerTool('node', {});
    cm.registerProvider('ollama', {});
    cm.addConversationEntry('user', 'hi');

    const stats = cm.stats();
    assert.equal(stats.tools, 1);
    assert.equal(stats.providers, 1);
    assert.equal(stats.conversationLength, 1);
  });

  it('should track message count', () => {
    const cm = new ContextManager();
    assert.equal(cm.getSessionContext().messageCount, 0);

    cm.incrementMessageCount();
    cm.incrementMessageCount();
    assert.equal(cm.getSessionContext().messageCount, 2);
  });

  it('should manage known projects', () => {
    const cm = new ContextManager();
    cm.addKnownProject({ name: 'a', path: '/a' });
    cm.addKnownProject({ name: 'b', path: '/b' });

    assert.equal(cm.getKnownProjects().length, 2);

    // Update existing
    cm.addKnownProject({ name: 'a-updated', path: '/a' });
    assert.equal(cm.getKnownProjects().length, 2);
    assert.equal(cm.getKnownProjects()[0].name, 'a-updated');
  });
});
