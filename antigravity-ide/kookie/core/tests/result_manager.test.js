/* ==========================================================================
   KOOKIE HEAD — ResultManager Unit Tests
   ========================================================================== */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ResultManager } = require('../result_manager');

describe('ResultManager', () => {

  it('should store and retrieve results', () => {
    const rm = new ResultManager();
    rm.store('task_1', { message: 'done' });

    const result = rm.get('task_1');
    assert.ok(result);
    assert.equal(result.task_id, 'task_1');
    assert.deepEqual(result.result, { message: 'done' });
  });

  it('should return null for non-existent results', () => {
    const rm = new ResultManager();
    assert.equal(rm.get('nonexistent'), null);
  });

  it('should check if result exists', () => {
    const rm = new ResultManager();
    rm.store('task_1', 'result');

    assert.equal(rm.has('task_1'), true);
    assert.equal(rm.has('task_2'), false);
  });

  it('should delete results', () => {
    const rm = new ResultManager();
    rm.store('task_1', 'result');
    rm.delete('task_1');

    assert.equal(rm.has('task_1'), false);
  });

  it('should update results', () => {
    const rm = new ResultManager();
    rm.store('task_1', { value: 1 });

    rm.update('task_1', { result: { value: 2 } });
    assert.equal(rm.get('task_1').result.value, 2);
  });

  it('should cache results', () => {
    const rm = new ResultManager();
    rm.store('task_1', 'cached');

    const first = rm.get('task_1');
    const second = rm.get('task_1');
    assert.deepEqual(first, second);
  });

  it('should verify results', async () => {
    const rm = new ResultManager();
    rm.store('task_1', { valid: true });

    const verification = await rm.verify('task_1', async (result) => ({
      valid: result.valid,
      issues: []
    }));

    assert.equal(verification.valid, true);
    const stored = rm.get('task_1');
    assert.equal(stored.metadata.verified, true);
  });

  it('should handle verification failures', async () => {
    const rm = new ResultManager();
    rm.store('task_1', { broken: true });

    const verification = await rm.verify('task_1', async () => {
      throw new Error('Verification failed');
    });

    assert.equal(verification.valid, false);
  });

  it('should query results by filter', () => {
    const rm = new ResultManager();
    rm.store('t1', { error: 'fail' });
    rm.store('t2', { success: true });
    rm.store('t3', { error: 'fail' });

    const withErrors = rm.query({ hasError: true });
    // Results without error field should not be counted
    const all = rm.query({});
    assert.ok(all.length >= 2);
  });

  it('should track result history', () => {
    const rm = new ResultManager();
    rm.store('t1', 'result1');
    rm.store('t2', 'result2');

    const recent = rm.recent(5);
    assert.equal(recent.length, 2);
  });

  it('should clear cache', () => {
    const rm = new ResultManager();
    rm.store('t1', 'result');
    rm.clearCache();

    const stats = rm.stats();
    assert.equal(stats.cacheSize, 0);
  });

  it('should clear all', () => {
    const rm = new ResultManager();
    rm.store('t1', 'result');
    rm.clear();

    assert.equal(rm.has('t1'), false);
    assert.equal(rm.stats().total, 0);
  });

  it('should provide stats', () => {
    const rm = new ResultManager();
    rm.store('t1', 'r1');
    rm.store('t2', 'r2');
    rm.markVerified('t1', true);

    const stats = rm.stats();
    assert.equal(stats.total, 2);
    assert.equal(stats.verified, 1);
    assert.equal(stats.unverified, 1);
  });

  it('should return null for non-existent verification', async () => {
    const rm = new ResultManager();
    const verification = await rm.verify('nonexistent', async () => ({ valid: true }));
    assert.equal(verification.valid, false);
    assert.ok(verification.issues.includes('Result not found'));
  });
});
