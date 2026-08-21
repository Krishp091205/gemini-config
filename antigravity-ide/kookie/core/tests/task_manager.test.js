/* ==========================================================================
   KOOKIE HEAD — TaskManager Unit Tests
   ========================================================================== */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { TaskManager, createTask, TASK_STATUS, TASK_PRIORITY, TASK_TYPE, PRIVACY_LEVEL } = require('../task_manager');

describe('createTask', () => {
  it('should create a task with defaults', () => {
    const task = createTask({ request: 'hello' });

    assert.ok(task.task_id.startsWith('task_'));
    assert.equal(task.request, 'hello');
    assert.equal(task.source, 'user');
    assert.equal(task.status, TASK_STATUS.PENDING);
    assert.equal(task.priority, TASK_PRIORITY.NORMAL);
    assert.equal(task.privacy_level, PRIVACY_LEVEL.PUBLIC);
    assert.equal(task.result, null);
    assert.equal(task.error, null);
  });

  it('should create a task with custom params', () => {
    const task = createTask({
      request: 'fix code',
      taskType: TASK_TYPE.CODE,
      priority: TASK_PRIORITY.HIGH,
      privacyLevel: PRIVACY_LEVEL.PRIVATE,
      requiredCapabilities: ['code_analysis']
    });

    assert.equal(task.task_type, TASK_TYPE.CODE);
    assert.equal(task.priority, TASK_PRIORITY.HIGH);
    assert.equal(task.privacy_level, PRIVACY_LEVEL.PRIVATE);
    assert.deepEqual(task.required_capabilities, ['code_analysis']);
  });
});

describe('TaskManager', () => {

  it('should create and retrieve tasks', () => {
    const tm = new TaskManager();
    const task = tm.create({ request: 'test' });

    assert.ok(task.task_id);
    assert.equal(tm.get(task.task_id).request, 'test');
  });

  it('should enqueue tasks in priority order', () => {
    const tm = new TaskManager();
    const low = tm.create({ request: 'low', priority: TASK_PRIORITY.LOW });
    const high = tm.create({ request: 'high', priority: TASK_PRIORITY.HIGH });
    const normal = tm.create({ request: 'normal', priority: TASK_PRIORITY.NORMAL });

    tm.enqueue(low.task_id);
    tm.enqueue(high.task_id);
    tm.enqueue(normal.task_id);

    const q = tm.queueStatus();
    assert.equal(q.queued, 3);
  });

  it('should dequeue highest priority first', () => {
    const tm = new TaskManager();
    const low = tm.create({ request: 'low', priority: TASK_PRIORITY.LOW });
    const high = tm.create({ request: 'high', priority: TASK_PRIORITY.HIGH });

    tm.enqueue(low.task_id);
    tm.enqueue(high.task_id);

    const first = tm.dequeue();
    assert.equal(first.request, 'high');
  });

  it('should update task status with valid transitions', () => {
    const tm = new TaskManager();
    const task = tm.create({ request: 'test' });

    assert.equal(tm.updateStatus(task.task_id, TASK_STATUS.QUEUED), true);
    assert.equal(tm.get(task.task_id).status, TASK_STATUS.QUEUED);
  });

  it('should reject invalid status transitions', () => {
    const tm = new TaskManager();
    const task = tm.create({ request: 'test' });

    // Cannot go from PENDING to COMPLETED directly
    assert.equal(tm.updateStatus(task.task_id, TASK_STATUS.COMPLETED), false);
  });

  it('should cancel tasks', () => {
    const tm = new TaskManager();
    const task = tm.create({ request: 'test' });

    tm.cancel(task.task_id);
    assert.equal(tm.get(task.task_id).status, TASK_STATUS.CANCELLED);
  });

  it('should query tasks by filter', () => {
    const tm = new TaskManager();
    tm.create({ request: 'code', taskType: TASK_TYPE.CODE });
    tm.create({ request: 'file', taskType: TASK_TYPE.FILE });
    tm.create({ request: 'code2', taskType: TASK_TYPE.CODE });

    const codeTasks = tm.query({ task_type: TASK_TYPE.CODE });
    assert.equal(codeTasks.length, 2);
  });

  it('should track queue status', () => {
    const tm = new TaskManager({ maxConcurrent: 2 });
    tm.create({ request: 'a' });
    tm.create({ request: 'b' });
    tm.create({ request: 'c' });

    const status = tm.queueStatus();
    assert.equal(status.total, 3);
    assert.equal(status.maxConcurrent, 2);
  });

  it('should respect maxConcurrent', () => {
    const tm = new TaskManager({ maxConcurrent: 1 });
    const t1 = tm.create({ request: 'a' });
    const t2 = tm.create({ request: 'b' });

    tm.enqueue(t1.task_id);
    tm.enqueue(t2.task_id);

    tm.dequeue(); // First one
    const second = tm.dequeue(); // Should return null

    assert.equal(second, null);
  });

  it('should provide stats', () => {
    const tm = new TaskManager();
    tm.create({ request: 'a' });
    tm.create({ request: 'b' });

    const stats = tm.stats();
    assert.equal(stats.total, 2);
  });

  it('should prune old completed tasks', () => {
    const tm = new TaskManager();
    const task = tm.create({ request: 'test' });
    tm.updateStatus(task.task_id, TASK_STATUS.QUEUED);
    tm.updateStatus(task.task_id, TASK_STATUS.EXECUTING);
    tm.updateStatus(task.task_id, TASK_STATUS.COMPLETED);

    // Verify task is completed
    assert.equal(tm.get(task.task_id).status, TASK_STATUS.COMPLETED);

    // Manually set updated_at to the past
    const taskRef = tm.get(task.task_id);
    taskRef.updated_at = Date.now() - 10000;

    // Prune with maxAge=5000 should remove it (10000ms > 5000ms)
    const pruned = tm.prune(5000);
    assert.ok(pruned >= 1);
  });
});

describe('Constants', () => {
  it('should have all task statuses', () => {
    assert.ok(TASK_STATUS.PENDING);
    assert.ok(TASK_STATUS.QUEUED);
    assert.ok(TASK_STATUS.EXECUTING);
    assert.ok(TASK_STATUS.COMPLETED);
    assert.ok(TASK_STATUS.FAILED);
    assert.ok(TASK_STATUS.CANCELLED);
  });

  it('should have all task types', () => {
    assert.ok(TASK_TYPE.CODE);
    assert.ok(TASK_TYPE.FILE);
    assert.ok(TASK_TYPE.SYSTEM);
    assert.ok(TASK_TYPE.CONVERSATION);
  });

  it('should have all privacy levels', () => {
    assert.ok(PRIVACY_LEVEL.PUBLIC);
    assert.ok(PRIVACY_LEVEL.PRIVATE);
    assert.ok(PRIVACY_LEVEL.SENSITIVE);
    assert.ok(PRIVACY_LEVEL.SECRET);
  });
});
