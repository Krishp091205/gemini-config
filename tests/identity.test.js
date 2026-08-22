'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert');
const { IdentityManager, PERSONAS } = require('../core/identity/identity-manager');

function makeIdentity() {
  const events = [];
  const bus = {
    on: () => () => {},
    emit: (topic, payload) => {
      events.push({ topic, payload });
      return [];
    },
  };
  const store = {};
  const memory = { get: k => store[k] ?? null, set: (k, v) => { store[k] = v; } };
  return { id: new IdentityManager({ bus, memory }), events, store };
}

describe('IdentityManager - single identity controller', () => {
  test('boots with default persona kookie', () => {
    const { id } = makeIdentity();
    assert.strictEqual(id.current().id, 'kookie');
  });

  test('switch to kenpachi changes state, persists and broadcasts once', () => {
    const { id, events, store } = makeIdentity();
    const res = id.switch('kenpachi');
    assert.ok(res.ok && res.changed);
    assert.strictEqual(id.current().id, 'kenpachi');
    assert.strictEqual(store['identity.persona'], 'kenpachi');
    const changed = events.filter(e => e.topic === 'identity:changed');
    assert.strictEqual(changed.length, 1);
    assert.strictEqual(changed[0].payload.previous, 'kookie');
    assert.strictEqual(changed[0].payload.persona.id, 'kenpachi');
  });

  test('switching to same persona is a no-op without event', () => {
    const { id, events } = makeIdentity();
    const res = id.switch('kookie');
    assert.ok(res.ok);
    assert.strictEqual(res.changed, false);
    assert.strictEqual(events.length, 0);
  });

  test('rejects unknown persona names', () => {
    const { id } = makeIdentity();
    const res = id.switch('goku');
    assert.strictEqual(res.ok, false);
    assert.match(res.error, /unknown persona/);
  });

  test('systemPrompt reflects active personality', () => {
    const { id } = makeIdentity();
    assert.match(id.systemPrompt(), /KOOKIE/i);
    id.switch('kenpachi');
    assert.match(id.systemPrompt(), /KENPACHI/i);
  });

  test('exactly two personas defined: KOOKIE and KENPACHI', () => {
    assert.deepStrictEqual(Object.keys(PERSONAS).sort(), ['kenpachi', 'kookie']);
  });
});
