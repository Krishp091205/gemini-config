'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert');
const { EventBus } = require('../core/bus/event-bus');

describe('EventBus component communication', () => {
  test('delivers payload to exact-topic subscriber', () => {
    const bus = new EventBus();
    const seen = [];
    bus.on('identity:changed', p => seen.push(p));
    bus.emit('identity:changed', { persona: 'kenpachi' });
    assert.deepStrictEqual(seen, [{ persona: 'kenpachi' }]);
  });

  test('wildcard pattern receives child topics but not siblings', () => {
    const bus = new EventBus();
    const hits = [];
    bus.on('memory:*', (_p, e) => hits.push(e.topic));
    bus.emit('memory:changed', {});
    bus.emit('memory:wiped', {});
    bus.emit('tools:invoked', {});
    assert.deepStrictEqual(hits.sort(), ['memory:changed', 'memory:wiped']);
  });

  test('any() audit listener observes every event', () => {
    const bus = new EventBus();
    const topics = [];
    bus.any(e => topics.push(e.topic));
    bus.emit('a:b', {});
    bus.emit('c:d:e', {});
    assert.ok(topics.includes('a:b') && topics.includes('c:d:e'));
  });

  test('once fires exactly one time', () => {
    const bus = new EventBus();
    let n = 0;
    bus.once('x:y', () => n++);
    bus.emit('x:y', {});
    bus.emit('x:y', {});
    assert.strictEqual(n, 1);
  });

  test('off removes subscription', () => {
    const bus = new EventBus();
    let n = 0;
    const off = bus.on('t:a', () => n++);
    off();
    bus.emit('t:a', {});
    assert.strictEqual(n, 0);
    assert.strictEqual(bus.listenerCount('t:a'), 0);
  });

  test('handler errors are isolated and surfaced on bus:error', () => {
    const bus = new EventBus();
    let good = 0;
    const errs = [];
    bus.on('boom', () => { throw new Error('kaboom'); });
    bus.on('boom', () => good++);
    bus.on('bus:error', p => errs.push(p.error));
    bus.emit('boom', {});
    assert.strictEqual(good, 1);
    assert.match(errs[0], /kaboom/);
  });

  test('request resolves first responder value', async () => {
    const bus = new EventBus();
    bus.on('req:memory:get', () => 'cached-value');
    const v = await bus.request('req:memory:get', { key: 'x' });
    assert.strictEqual(v, 'cached-value');
  });

  test('request supports async responders across components', async () => {
    const bus = new EventBus();
    bus.on('req:ai:complete', async () => {
      await new Promise(r => setTimeout(r, 10));
      return { text: 'pong' };
    });
    const res = await bus.request('req:ai:complete', { prompt: 'ping' });
    assert.strictEqual(res.text, 'pong');
  });

  test('request rejects when nobody responds', async () => {
    const bus = new EventBus();
    await assert.rejects(
      () => bus.request('req:nobody:home', {}),
      /no responder/,
    );
  });

  test('request rejects after timeout with slow responder', async () => {
    const bus = new EventBus();
    bus.on('slow:req', async () => {
      await new Promise(r => setTimeout(r, 200));
      return 'late';
    });
    await assert.rejects(() => bus.request('slow:req', {}, 20), /timeout/);
  });

  test('emit returns collected handler results in order', () => {
    const bus = new EventBus();
    bus.on('multi', () => 1);
    bus.on('multi', () => undefined);
    bus.on('multi', () => 3);
    const results = bus.emit('multi');
    assert.deepStrictEqual(results, [1, undefined, 3]);
  });

  test('events carry seq/ts/source metadata for tracing', () => {
    const bus = new EventBus();
    let meta = null;
    bus.on('trace:me', (_p, e) => { meta = e; });
    bus.emit('trace:me', {}, { source: 'unit-test' });
    assert.strictEqual(meta.source, 'unit-test');
    assert.strictEqual(typeof meta.seq, 'number');
    assert.ok(meta.ts <= Date.now());
  });

  test('rejects malformed topics', () => {
    const bus = new EventBus();
    assert.throws(() => bus.emit('BAD TOPIC!!', {}), /invalid topic/);
  });
});
