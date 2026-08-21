/* ============================================================================
   TESTS — MASTER ORCHESTRATOR (safe, non-side-effecting intents)
   ============================================================================ */

'use strict';

// Keep rule-based tests hermetic: no LLM round-trips for the GENERAL fallback.
process.env.KOOKIE_LLM_DISABLED = '1';

const test = require('node:test');
const assert = require('node:assert');
const { process: runAgent } = require('../agents/orchestrator');
const LLMBrain = require('../agents/llm_brain');

test('process returns a structured result', async () => {
  const r = await runAgent('hello', {}, {});
  assert.ok(r.success);
  assert.strictEqual(r.intent, 'GREET');
  assert.ok(r.pikaResponse.length > 0);
  assert.ok(Array.isArray(r.agents));
});

test('sleep intent returns sleepMode flag', async () => {
  const r = await runAgent('go to sleep', {}, {});
  assert.ok(r.success);
  assert.strictEqual(r.intent, 'SLEEP');
  assert.strictEqual(r.sleepMode, true);
});

test('meta-agent intent reports the previous agent', async () => {
  await runAgent('open VS Code', {}, {});          // OPEN_VSCODE -> FileMaster
  const r = await runAgent('which agent did that', {}, {});
  assert.strictEqual(r.intent, 'META_AGENT');
  assert.ok(r.pikaResponse.includes('FileMaster'));
});

test('opening VS Code without the tool installed is a graceful failure', async () => {
  const r = await runAgent('open VS Code', {}, {});
  assert.strictEqual(r.success, false);
  assert.strictEqual(r.intent, 'OPEN_VSCODE');
  assert.ok(r.pikaResponse.includes('VS Code'));
});

test('tools intent reports only installed tools', async () => {
  const registry = {
    vscode: { found: true, label: 'VS Code', version: '1.90.0' },
    git:    { found: false, label: 'Git' }
  };
  const r = await runAgent('what tools are installed', registry, {});
  assert.ok(r.success);
  assert.strictEqual(r.intent, 'INFO_TOOLS');
  assert.ok(r.pikaResponse.includes('VS Code'));
  assert.ok(r.pikaResponse.includes('Git'));
});

test('ram cleanup intent returns a friendly reply', async () => {
  const r = await runAgent('free up my ram', {}, {});
  assert.ok(r.success);
  assert.strictEqual(r.intent, 'CLEAN_RAM');
  assert.ok(r.pikaResponse.startsWith('Pikachu!'));
});

test('unknown commands fall back to GENERAL', async () => {
  const r = await runAgent('sing me a lullaby', {}, {});
  assert.ok(r.success);
  assert.strictEqual(r.intent, 'GENERAL');
});

test('GENERAL uses the LLM brain reply when enabled and reachable', async () => {
  const prev = process.env.KOOKIE_LLM_DISABLED;
  process.env.KOOKIE_LLM_DISABLED = '0';
  LLMBrain._setFetcher(async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: 'PikaPi! Skilled answer here.' } }] })
  }));
  try {
    const r = await runAgent('sing me a lullaby', {}, {});
    assert.ok(r.success);
    assert.strictEqual(r.intent, 'GENERAL');
    assert.strictEqual(r.pikaResponse, 'PikaPi! Skilled answer here.');
  } finally {
    process.env.KOOKIE_LLM_DISABLED = prev;
    LLMBrain._setFetcher(null);
  }
});
