/* ============================================================================
   TESTS — LLM BRAIN (hermetic: injected fetch, no network)
   ============================================================================ */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { ask, _setFetcher, systemPrompt, isEnabled, DEFAULT_MODELS } = require('../agents/llm_brain');

const realDisabled = process.env.KOOKIE_LLM_DISABLED;
process.env.KOOKIE_LLM_DISABLED = '0';

function jsonResponse(content) {
  return {
    ok: true,
    json: async () => ({ choices: [{ message: { content } }] })
  };
}

test('ask returns the assistant reply on a 200', async () => {
  _setFetcher(async () => jsonResponse('PikaPi! Here is a skilled answer.'));
  const r = await ask({ prompt: 'how do I reset my network stack', intent: 'GENERAL' });
  assert.strictEqual(r, 'PikaPi! Here is a skilled answer.');
});

test('ask builds a chat/completions request to the local router', async () => {
  let captured = null;
  _setFetcher(async (url, opts) => {
    captured = { url, opts };
    return jsonResponse('Pika! Done.');
  });
  await ask({ prompt: 'hello', intent: 'GREET', context: { backend: 'windows' } });
  assert.ok(captured.url.endsWith('/chat/completions'));
  assert.ok(captured.opts.headers.Authorization.startsWith('Bearer '));
  const body = JSON.parse(captured.opts.body);
  assert.strictEqual(body.stream, false);
  assert.strictEqual(body.messages[1].content, 'hello');
  assert.ok(body.messages[0].content.includes('backend: windows'));
});

test('ask returns null when the router is unreachable', async () => {
  _setFetcher(async () => { throw new Error('ECONNREFUSED'); });
  const r = await ask({ prompt: 'test' });
  assert.strictEqual(r, null);
});

test('ask returns null on a non-200 response', async () => {
  _setFetcher(async () => ({ ok: false }));
  const r = await ask({ prompt: 'test' });
  assert.strictEqual(r, null);
});

test('ask returns null when choices are missing', async () => {
  _setFetcher(async () => ({ ok: true, json: async () => ({ choices: [] }) }));
  const r = await ask({ prompt: 'test' });
  assert.strictEqual(r, null);
});

test('ask returns null when disabled', async () => {
  const prev = process.env.KOOKIE_LLM_DISABLED;
  process.env.KOOKIE_LLM_DISABLED = '1';
  try {
    const r = await ask({ prompt: 'test' });
    assert.strictEqual(r, null);
  } finally {
    process.env.KOOKIE_LLM_DISABLED = prev;
  }
});

test('ask falls back through the model chain until one answers', async () => {
  const seen = [];
  _setFetcher(async (url, opts) => {
    seen.push(JSON.parse(opts.body).model);
    if (seen.length < 2) return { ok: false };
    return jsonResponse('PikaPi! Claude answered.');
  });
  const r = await ask({ prompt: 'test', intent: 'GENERAL' });
  assert.strictEqual(r, 'PikaPi! Claude answered.');
  assert.ok(seen.length >= 2, `expected fallback, saw ${seen.length} attempt(s)`);
});

test('DEFAULT_MODELS is Claude-first', () => {
  assert.ok(DEFAULT_MODELS[0].startsWith('agy/claude'));
  assert.ok(DEFAULT_MODELS.includes('auto/claude-sonnet'));
});

test('systemPrompt carries persona plus context', () => {
  const p = systemPrompt({ backend: 'windows', project: 'web-app', tools: ['VS Code', 'Git'] });
  assert.ok(p.includes('Pikachu'));
  assert.ok(p.includes('web-app'));
  assert.ok(p.includes('VS Code'));
});

if (realDisabled === undefined) delete process.env.KOOKIE_LLM_DISABLED;
else process.env.KOOKIE_LLM_DISABLED = realDisabled;
