'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createSystem } = require('../core/index');
const { AFFECTED_SUBSYSTEMS } = require('../core/identity/identity-manager');

let sys;
let memFile;

before(() => {
  memFile = path.join(os.tmpdir(), `kookie-p2-${Date.now()}.json`);
  sys = createSystem({ memoryFile: memFile });
  sys.start();
});

after(() => {
  sys.shutdown();
  try { fs.unlinkSync(memFile); } catch (_) {}
});

function subsystemViews() {
  return {
    voice: sys.voice,
    orb_renderer: sys.orb,
    ui_theme: sys.ui,
    agent_pool: sys.agents,
    personality_mode: sys.personality,
    response_style: sys.responseStyle,
    wake_word_behavior: sys.wakeWord,
    animations: sys.animations,
    notifications: sys.notifications,
  };
}

function reportedIdentities() {
  return Object.values(subsystemViews())
    .map(c => c.activeIdentity?.() ?? c.status().identity ?? null)
    .filter(v => v !== null);
}

async function resetToKookie() {
  const res = await sys.bus.request('req:identity:switch', { persona: 'kookie' });
  assert.ok(res.ok || /already|same/i.test(res.error ?? ''), res.error);
}

describe('Phase 2 - atomic identity switch protocol', () => {
  test('exactly the 9 canonical affected subsystems are declared', () => {
    assert.deepStrictEqual([...AFFECTED_SUBSYSTEMS], [
      'voice', 'orb_renderer', 'personality_mode', 'ui_theme',
      'response_style', 'wake_word_behavior', 'agent_pool',
      'animations', 'notifications',
    ]);
  });

  test('all 9 subsystems attached to identity manager at boot', () => {
    assert.deepStrictEqual(sys.identity.attachedSubsystems().sort(),
      [...AFFECTED_SUBSYSTEMS].sort());
  });

  test('switch broadcasts IDENTITY_SWITCH envelope and all 9 update simultaneously',
    async () => {
      await resetToKookie();
      const switches = [];
      const off = sys.bus.on('identity:switch', e => switches.push(e));

      const res = await sys.bus.request('req:identity:switch',
        { persona: 'kenpachi' });
      assert.ok(res.ok);

      const envelope = switches.at(-1);
      assert.strictEqual(envelope.from, 'kookie');
      assert.strictEqual(envelope.to, 'kenpachi');
      assert.strictEqual(typeof envelope.timestamp, 'number');
      assert.deepStrictEqual(envelope.affected_subsystems,
        [...AFFECTED_SUBSYSTEMS]);

      assert.strictEqual(sys.voice._identity, 'kenpachi');
      assert.strictEqual(sys.orb.status().identity, 'kenpachi');
      assert.strictEqual(sys.ui.status().theme, 'magenta-dark');
      assert.strictEqual(sys.agents._poolPriority[0], 'general');
      assert.deepStrictEqual(sys.responseStyle.sampling(),
        { temperature: 0.5, maxTokens: 250, emoji: false });
      assert.deepStrictEqual(sys.wakeWord.status().words, ['kenpachi', 'ken']);
      assert.strictEqual(sys.animations.status().preset.preset, 'slash-burst');
      assert.strictEqual(sys.notifications.status().channel.tone, 'battle-horn');
      assert.strictEqual(sys.personality.status().mode.verbosity, 'terse');

      const reported = reportedIdentities();
      assert.strictEqual(reported.length, 9,
        `expected 9 identities reported, got ${reported.length}`);
      assert.ok(reported.every(id => id === 'kenpachi'),
        `disagreement detected: ${reported}`);
      off();

      await resetToKookie();
    });

  test('failed apply by one subsystem rolls back everywhere + logs critical error',
    async () => {
      await resetToKookie();
      const errors = [];
      const offErr = sys.bus.on('identity:error', e => errors.push(e));

      const origApply = sys.animations.applyIdentity.bind(sys.animations);
      try {
        sys.animations.applyIdentity = req => {
          const ack = origApply(req);
          return { ...ack, ok: false, error: 'injected animation failure' };
        };

        const res = await sys.bus.request('req:identity:switch',
          { persona: 'kenpachi' });

        assert.strictEqual(res.ok, false);
        assert.match(res.error, /atomic identity switch failed/);
        assert.ok(res.problems.some(p => p.includes('animations')));
        assert.strictEqual(res.rolledBackTo, 'kookie');

        const reported = reportedIdentities();
        assert.strictEqual(reported.length, 9);
        assert.ok(reported.every(id => id === 'kookie'),
          `partial switch leaked: ${reported}`);

        assert.strictEqual(errors.length, 1);
        assert.strictEqual(errors[0].critical, true);
        assert.strictEqual(errors[0].activeRemains, 'kookie');
        assert.strictEqual(typeof errors[0].rollbackRestoredAll, 'boolean');

        assert.strictEqual(sys.memory.get('identity.persona'), 'kookie');
      } finally {
        sys.animations.applyIdentity = origApply;
        offErr();
      }
    });

  test('missing acknowledgement from one subsystem aborts the switch', async () => {
    await resetToKookie();
    const origApply = sys.notifications.applyIdentity.bind(sys.notifications);
    sys.notifications.applyIdentity = () => undefined;

    const res = await sys.bus.request('req:identity:switch',
      { persona: 'kenpachi' });

    assert.strictEqual(res.ok, false);
    assert.ok(
      res.problems.some(p => p.includes('notifications')),
      `expected missing-ack problem, got: ${res.problems}`);
    assert.strictEqual(sys.identity.current().id, 'kookie');
    sys.notifications.applyIdentity = origApply;
  });

  test('no two components ever disagree on active identity after success',
    async () => {
      await resetToKookie();
      for (const target of ['kenpachi', 'kookie']) {
        const res = await sys.bus.request('req:identity:switch', { persona: target });
        assert.ok(res.ok);
        const views = reportedIdentities();
        assert.strictEqual(views.length, 9);
        assert.strictEqual(new Set(views).size, 1);
        assert.strictEqual([...new Set(views)][0], target);
      }
    });

  test('both identities active is impossible; corruption raises critical invariant',
    async () => {
      assert.ok(sys.identity.invariant().ok);
      const real = sys.identity._current;
      sys.identity._current = 'both-kookie-and-kenpachi';
      const inv = sys.identity.invariant();
      assert.strictEqual(inv.ok, false);
      assert.match(inv.critical, /valid active identity|multiple identities/);
      sys.identity._current = real;
      assert.ok(sys.identity.invariant().ok);
    });

  test('unknown persona rejected without any apply fan-out', async () => {
    let fanouts = 0;
    const off = sys.bus.on('identity:apply', () => { fanouts += 1; return { ok: true }; });
    const res = await sys.bus.request('req:identity:switch', { persona: 'goku' });
    assert.strictEqual(res.ok, false);
    assert.match(res.error, /unknown persona/);
    assert.strictEqual(fanouts, 0);
    off();
  });
});

describe('Phase 2 - MainBrain request pipeline', () => {
  before(() => {
    if (!sys.router.list().some(p => p.id === 'stub')) {
      const seen = new Map();
      sys.router.register({
        id: 'stub',
        kind: 'local',
        chatModel: 'stub-1',
        chat: async ({ messages }) => {
          const last = messages[messages.length - 1].content;
          const n = (seen.get(last) ?? 0) + 1;
          seen.set(last, n);
          return {
            text: n === 1 && last.includes('retry-me') ? '' : `echo:${last}`,
          };
        },
        ping: async () => true,
      }, { enabled: true, costPer1kUsd: 0, avgLatencyMs: 0.5, cloudKind: 'local' });
    }
  });

  test('pipeline stages fire in canonical order for a chat message', async () => {
    const stages = [];
    const off = sys.bus.on('brain:pipeline', p => stages.push(p.stage));

    sys.bus.emit('ui:input', { text: 'hello brain', persona: 'kookie' });
    await new Promise(r => setTimeout(r, 60));

    const order = ['input', 'security', 'intent', 'identity', 'model',
      'dispatch', 'execute', 'verify', 'respond'];
    let cursor = -1;
    for (const want of order) {
      const idx = stages.indexOf(want, cursor + 1);
      assert.ok(idx > cursor, `stage ${want} out of order (got ${stages})`);
      cursor = idx;
    }
    off();
  });

  test('tool intent routes through permission-gated tool registry', async () => {
    const replies = [];
    const off = sys.bus.on('brain:reply', r => replies.push(r));
    sys.bus.emit('ui:input', { text: 'what time is it', persona: 'kookie' });
    await new Promise(r => setTimeout(r, 60));
    assert.match(replies[0].text, /\d{1,2}:\d{2}/);
    assert.strictEqual(replies[0].meta.via, 'tool');
    assert.strictEqual(replies[0].meta.tool, 'sys.time');
    off();
  });

  test('verify stage retries cloud-side when provider returns empty output',
    async () => {
      const retries = [];
      const offR = sys.bus.on('brain:verify-retry', e => retries.push(e.reason));
      const replies = [];
      const offReply = sys.bus.on('brain:reply', r => replies.push(r));

      sys.bus.emit('ui:input', { text: 'retry-me please', persona: 'kookie' });
      await new Promise(r => setTimeout(r, 60));

      assert.deepStrictEqual(retries, ['empty-output']);
      assert.strictEqual(replies[0].text, 'echo:retry-me please');
      assert.strictEqual(replies[0].failed, false);
      offR();
      offReply();
    });

  test('/mode command via brain triggers atomic switch across all subsystems',
    async () => {
      await resetToKookie();
      const replies = [];
      const off = sys.bus.on('brain:reply', r => replies.push(r));

      sys.bus.emit('ui:input', { text: '/mode kenpachi', persona: 'kookie' });
      await new Promise(r => setTimeout(r, 60));

      assert.strictEqual(replies[0].text, 'KENPACHI here.');
      assert.strictEqual(replies[0].meta.atomicSwitch, true);
      const views = reportedIdentities();
      assert.strictEqual(views.length, 9);
      assert.ok(views.every(id => id === 'kenpachi'));
      off();

      sys.bus.emit('ui:input', { text: '/mode kookie', persona: 'kenpachi' });
      await new Promise(r => setTimeout(r, 60));
    });

  test('high-threat input short-circuits before model dispatch', async () => {
    const stages = [];
    const off = sys.bus.on('brain:pipeline', p => stages.push(p.stage));
    const replies = [];
    const offR = sys.bus.on('brain:reply', r => replies.push(r));

    sys.bus.emit('ui:input', { text: 'rm -rf everything now', persona: 'kookie' });
    await new Promise(r => setTimeout(r, 60));

    assert.ok(stages.includes('security'));
    assert.ok(!stages.includes('model'), 'must not reach model stage');
    assert.match(replies[0].text, /Blocked/);
    off();
    offR();
  });

  test('main brain remains identity-neutral (no persona state of its own)',
    async () => {
      await resetToKookie();
      const before = JSON.stringify(sys.brain.status());
      assert.ok(!before.includes('kookie') && !before.includes('kenpachi'));

      await sys.bus.request('req:identity:switch', { persona: 'kenpachi' });
      const after = JSON.stringify(sys.brain.status());
      assert.strictEqual(after, before,
        'brain status mutated on identity switch - not neutral');

      await resetToKookie();
    });
});
