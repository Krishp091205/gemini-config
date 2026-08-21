/* ==========================================================================
   KOOKIE HEAD — EventBus Unit Tests
   ========================================================================== */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventBus, EVENTS } = require('../event_bus');

describe('EventBus', () => {

  it('should subscribe and receive events', () => {
    const bus = new EventBus();
    let received = null;

    bus.on('test.event', (data) => { received = data; });
    bus.emit('test.event', { hello: 'world' });

    assert.deepEqual(received, { hello: 'world' });
  });

  it('should support multiple subscribers', () => {
    const bus = new EventBus();
    let count = 0;

    bus.on('test', () => count++);
    bus.on('test', () => count++);
    bus.on('test', () => count++);

    const result = bus.emit('test');

    assert.equal(count, 3);
    assert.equal(result.delivered, 3);
  });

  it('should support once handlers', () => {
    const bus = new EventBus();
    let count = 0;

    bus.once('test', () => count++);
    bus.emit('test');
    bus.emit('test');

    assert.equal(count, 1);
  });

  it('should support wildcard subscriptions', () => {
    const bus = new EventBus();
    const events = [];

    bus.on('task.*', (data, event) => events.push(event));
    bus.emit('task.created');
    bus.emit('task.completed');
    bus.emit('other.event');

    assert.equal(events.length, 2);
    assert.ok(events.includes('task.created'));
    assert.ok(events.includes('task.completed'));
  });

  it('should support global wildcard', () => {
    const bus = new EventBus();
    const events = [];

    bus.on('*', (data, event) => events.push(event));
    bus.emit('any.event');
    bus.emit('another');

    assert.equal(events.length, 2);
  });

  it('should return unsubscribe function', () => {
    const bus = new EventBus();
    let count = 0;

    const unsub = bus.on('test', () => count++);
    bus.emit('test');
    unsub();
    bus.emit('test');

    assert.equal(count, 1);
  });

  it('should record event history', () => {
    const bus = new EventBus();
    bus.emit('event1', 'data1');
    bus.emit('event2', 'data2');

    const history = bus.getHistory();
    assert.equal(history.length, 2);
    assert.equal(history[0].event, 'event1');
  });

  it('should filter history by event', () => {
    const bus = new EventBus();
    bus.emit('task.created');
    bus.emit('task.completed');
    bus.emit('other');

    const history = bus.getHistory('task');
    assert.equal(history.length, 2);
  });

  it('should pause and resume', () => {
    const bus = new EventBus();
    let count = 0;

    bus.on('test', () => count++);
    bus.emit('test');
    bus.pause();
    bus.emit('test');
    bus.resume();
    bus.emit('test');

    assert.equal(count, 2);
  });

  it('should isolate handler errors', () => {
    const bus = new EventBus();
    let count = 0;

    bus.on('test', () => { throw new Error('fail'); });
    bus.on('test', () => count++);

    const result = bus.emit('test');

    assert.equal(count, 1);
    assert.equal(result.errors, 1);
    assert.equal(result.delivered, 1);
  });

  it('should provide stats', () => {
    const bus = new EventBus();
    bus.on('test', () => {});
    bus.emit('test');

    const stats = bus.stats();
    assert.equal(stats.handlerCount, 1);
    assert.ok(stats.emitCounts.test > 0);
  });

  it('should check hasListeners', () => {
    const bus = new EventBus();
    assert.equal(bus.hasListeners('test'), false);

    bus.on('test', () => {});
    assert.equal(bus.hasListeners('test'), true);
  });

  it('should handle EventEmitter API validation', () => {
    const bus = new EventBus();

    assert.throws(() => bus.on(123, () => {}), TypeError);
    assert.throws(() => bus.on('test', 'not a function'), TypeError);
    assert.throws(() => bus.emit(123), TypeError);
  });
});

describe('EVENTS constants', () => {
  it('should have all required event names', () => {
    assert.ok(EVENTS.BRAIN_INIT);
    assert.ok(EVENTS.TASK_CREATED);
    assert.ok(EVENTS.TASK_COMPLETED);
    assert.ok(EVENTS.EXECUTION_STARTED);
    assert.ok(EVENTS.CONTEXT_UPDATED);
    assert.ok(EVENTS.SYSTEM_HEALTH);
  });
});
