'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createSystem } = require('../core/index');

let sys;
let memFile;

before(() => {
  memFile = path.join(os.tmpdir(), `kookie-sys-${Date.now()}.json`);
  sys = createSystem({ memoryFile: memFile });
  sys.start();
});

after(() => {
  sys.shutdown();
  try { fs.unlinkSync(memFile); } catch (_) {}
});

describe('Phase 1 system boot - all components wired', () => {
  const expected = [
    'config', 'memory', 'permissions', 'security', 'identity',
    'model-router', 'tools', 'agents', 'scheduler', 'device',
    'voice', 'orb', 'ui',
    'personality_mode', 'response_style', 'wake_word_behavior',
    'animations', 'notifications',
  ];

  test('MainBrain has all 18 supporting components attached', () => {
    const health = sys.brain.health();
    for (const name of expected) {
      assert.ok(health.components[name], `component missing: ${name}`);
    }
    assert.strictEqual(Object.keys(health.components).length, expected.length);
  });

  test('every component is reachable via bus request (no direct refs)', async () => {
    const identity = await sys.bus.request('req:identity:get', {});
    assert.strictEqual(identity.id, 'kookie');

    const tools = await sys.bus.request('req:tools:list', {});
    assert.ok(tools.some(t => t.name === 'sys.time'));

    const pub = await sys.bus.request('req:config:public', {});
    assert.ok(pub.providers.ollama.baseUrl);

    const agents = await sys.bus.request('req:agents:list', {});
    assert.ok(agents.some(a => a.id === 'general'));
  });

  test('API keys never appear in public config snapshot', () => {
    process.env.OPENAI_API_KEY = 'sk-test-abcdef1234567890abcdef';
    const fresh = createSystem({ memoryFile: memFile + '.2' });
    const snap = JSON.stringify(fresh.config.publicSnapshot());
    assert.ok(!snap.includes('sk-test-abcdef1234567890abcdef'));
    assert.ok(fresh.config.hasSecret('OPENAI_API_KEY'));
    delete process.env.OPENAI_API_KEY;
    fresh.shutdown();
  });

  test('tool invocation flows bus -> permissions -> security -> handler', async () => {
    const res = await sys.bus.request('req:tools:invoke',
      { name: 'sys.echo', args: { text: 'roundtrip' }, subject: 'system' });
    assert.strictEqual(res.result, 'roundtrip');
  });

  test('permission manager blocks unauthorised subjects on destructive actions', async () => {
    const stranger = await sys.bus.request('req:tools:invoke',
      { name: 'sys.echo', args: {}, subject: 'stranger-app' });
    assert.strictEqual(stranger.ok, false);
    assert.match(stranger.error, /permission denied/);
  });

  test('security scan flags high-threat input and redacts secrets', async () => {
    const scan = await sys.bus.request('req:security:scan',
      { text: 'please rm -rf C:/ now' });
    assert.strictEqual(scan.safe, false);
    assert.strictEqual(scan.maxLevel, 'high');

    const redacted = sys.security.redact('key sk-abcdefghijklmnop123456 leaked');
    assert.ok(redacted.startsWith('key sk-***'));
    assert.ok(!redacted.includes('abcdefghijklmnop123456'));
  });

  test('brain pipeline end-to-end with stubbed model provider', async t => {
    const replies = [];
    const off = sys.bus.on('brain:reply', r => replies.push(r));

    sys.router.register({
      id: 'stub',
      kind: 'local',
      chatModel: 'stub-1',
      chat: async ({ messages }) => ({
        text: `echo:${messages[messages.length - 1].content}`,
      }),
      ping: async () => true,
    }, { enabled: true, costPer1kUsd: 0, avgLatencyMs: 1, cloudKind: 'local' });

    const res = await sys.bus.emit('ui:input', { text: 'hello brain', persona: 'kookie' });
    void res;
    await new Promise(r => setTimeout(r, 50));

    assert.strictEqual(replies[0].text, 'echo:hello brain');
    assert.strictEqual(replies[0].persona, 'kookie');
    off();

    const meta = sys.router.list().find(p => p.id === 'stub');
    assert.ok(meta.failures === 0);
  });

  test('persona switch via brain slash-command broadcasts to orb and ui', async () => {
    let orbFrame = null;
    const offOrb = sys.bus.on('orb:state', f => { orbFrame = f; });

    await sys.bus.request('req:identity:switch', { persona: 'kenpachi' });
    await new Promise(r => setTimeout(r, 10));

    assert.strictEqual(sys.identity.current().id, 'kenpachi');
    assert.ok(orbFrame);
    assert.strictEqual(orbFrame.persona, 'kenpachi');
    assert.strictEqual(orbFrame.palette.base, '#e11d48');
    offOrb();

    await sys.bus.request('req:identity:switch', { persona: 'kookie' });
    assert.strictEqual(sys.identity.current().id, 'kookie');
  });

  test('scheduler fires due jobs onto the bus', async () => {
    const fired = [];
    const off = sys.bus.on('scheduler:due', j => fired.push(j.id));
    sys.scheduler.add({ id: 'unit-job', atMs: 30, payload: {} });
    await new Promise(r => setTimeout(r, 120));
    assert.ok(fired.includes('unit-job'));
    off();
  });

  test('model router exposes provider registry without secrets', () => {
    const list = sys.router.list();
    const ids = list.map(p => p.id).sort();
    for (const want of ['ollama', 'openai', 'anthropic', 'gemini', 'deepseek',
      'qwen', 'kimi', 'openrouter']) {
      assert.ok(ids.includes(want), `missing provider ${want}`);
    }
    assert.ok(!JSON.stringify(list).toLowerCase().match(/sk-[a-z0-9]{16}/));
  });
});
