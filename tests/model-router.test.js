'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert');
const { ModelRouter } = require('../core/models/model-router');

function fakeProvider(id, kind, reply) {
  return {
    id,
    kind,
    chatModel: `${id}-model`,
    chat: async () => ({ text: reply ?? `answer-from-${id}` }),
    ping: async () => true,
  };
}

function makeRouter(providerDefs, cfg = {}) {
  const config = {
    get: (path, fallback) => {
      const table = {
        'router.preferLocal': true,
        'router.unhealthyCooldownMs': 0,
        ...cfg,
      };
      if (path in table) return table[path];
      return fallback;
    },
    getSecret: () => null,
  };
  const bus = { emit: () => {}, on: () => {} };
  const router = new ModelRouter({ bus: null, config: null });
  router.bus = null;
  router.config = config;
  for (const [id, kind, meta] of providerDefs) {
    router.register(fakeProvider(id, kind), meta);
  }
  void bus;
  return router;
}

describe('ModelRouter selection + fallback', () => {
  test('prefers local provider when preferLocal is on', async () => {
    const router = makeRouter([
      ['ollama', 'local', { enabled: true, costPer1kUsd: 0, avgLatencyMs: 900, cloudKind: 'local' }],
      ['openai', 'cloud', { enabled: true, costPer1kUsd: 0.0006, avgLatencyMs: 700, cloudKind: 'cloud' }],
    ]);
    const res = await router.complete({ prompt: 'hi there friend' });
    assert.strictEqual(res.provider, 'ollama');
  });

  test('falls back to cloud when local fails', async () => {
    const router = makeRouter([
      ['ollama', 'local', { enabled: true, costPer1kUsd: 0, avgLatencyMs: 900, cloudKind: 'local' }],
      ['openai', 'cloud', { enabled: true, costPer1kUsd: 0.0006, avgLatencyMs: 700, cloudKind: 'cloud' }],
    ]);
    router._providers.get('ollama').chat = async () => {
      throw new Error('connection refused');
    };
    const res = await router.complete({ prompt: 'hello' });
    assert.strictEqual(res.provider, 'openai');
    assert.ok(router._health.get('ollama').failures > 0);
  });

  test('skips providers in cooldown after repeated failures', async () => {
    const router = makeRouter([
      ['a', 'local', { enabled: true, costPer1kUsd: 0, avgLatencyMs: 10, cloudKind: 'local' }],
      ['b', 'cloud', { enabled: true, costPer1kUsd: 1, avgLatencyMs: 10, cloudKind: 'cloud' }],
    ], { 'router.unhealthyCooldownMs': 60000 });
    router._providers.get('a').chat = async () => { throw new Error('down'); };
    await router.complete({ prompt: 'x' });
    const firstChain = router.selectChain({ complexity: 0.2 });
    assert.strictEqual(firstChain[0], 'b');
    assert.ok(!firstChain.includes('a'));
  });

  test('recovers health after a success resets failures', async () => {
    const router = makeRouter([
      ['a', 'local', { enabled: true, costPer1kUsd: 0, avgLatencyMs: 10, cloudKind: 'local' }],
    ], { 'router.unhealthyCooldownMs': 60000 });
    let failing = true;
    router._providers.get('a').chat = async () => {
      if (failing) throw new Error('flaky');
      return { text: 'ok' };
    };
    await assert.rejects(() => router.complete({ prompt: 'x' }));
    failing = false;
    router._health.get('a').cooldownUntil = 0;
    const res = await router.complete({ prompt: 'x' });
    assert.strictEqual(res.provider, 'a');
    assert.strictEqual(router._health.get('a').failures, 0);
  });

  test('disabled providers never enter the chain', () => {
    const router = makeRouter([
      ['off', 'local', { enabled: false, costPer1kUsd: 0, avgLatencyMs: 5, cloudKind: 'local' }],
      ['on', 'cloud', { enabled: true, costPer1kUsd: 1, avgLatencyMs: 50, cloudKind: 'cloud' }],
    ]);
    const chain = router.selectChain({ complexity: 0.3 });
    assert.deepStrictEqual(chain, ['on']);
  });

  test('complex tasks rank cloud higher when preferLocal=false', async () => {
    const router = makeRouter([
      ['ollama', 'local', { enabled: true, costPer1kUsd: 0, avgLatencyMs: 900, cloudKind: 'local' }],
      ['openai', 'cloud', { enabled: true, costPer1kUsd: 0.0006, avgLatencyMs: 700, cloudKind: 'cloud' }],
    ], { 'router.preferLocal': false });
    const res = await router.complete({
      prompt: 'refactor this large codebase architecture'.repeat(80),
      preferLocal: false,
    });
    assert.strictEqual(res.provider, 'openai');
  });

  test('throws when no providers are healthy at all', async () => {
    const router = makeRouter([
      ['only', 'local', { enabled: false }],
    ]);
    await assert.rejects(() => router.complete({ prompt: 'x' }), /no healthy providers/);
  });

  test('estimateComplexity scores simple text low and code high', () => {
    const { estimateComplexity } = require('../core/models/model-router');
    const simple = estimateComplexity('what time is it');
    const hard = estimateComplexity('```js\nfunction quicksort(){}\n```\nimplement this algorithm with tests');
    assert.ok(simple < 0.4);
    assert.ok(hard > 0.6);
  });
});
