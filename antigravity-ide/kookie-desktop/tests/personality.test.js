/* ============================================================================
   TESTS — PERSONALITY LAYER (intent classification + response mapping)
   ============================================================================ */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { classifyIntent, getResponse } = require('../agents/personality');

test('classifyIntent routes common commands', () => {
  assert.strictEqual(classifyIntent('open VS Code'), 'OPEN_VSCODE');
  assert.strictEqual(classifyIntent('launch code'), 'OPEN_VSCODE');
  assert.strictEqual(classifyIntent('open chrome'), 'OPEN_APP');
  assert.strictEqual(classifyIntent('fix this bug in my code'), 'CODE_FIX');
  assert.strictEqual(classifyIntent('debug the crash'), 'CODE_FIX');
  assert.strictEqual(classifyIntent('build me a website'), 'CODE_BUILD');
  assert.strictEqual(classifyIntent('create an app'), 'CODE_BUILD');
  assert.strictEqual(classifyIntent('organize my downloads folder'), 'FILE_ORGANIZE');
  assert.strictEqual(classifyIntent('what is my GPU'), 'INFO_GPU');
  assert.strictEqual(classifyIntent('show me my specs'), 'INFO_SPECS');
  assert.strictEqual(classifyIntent('what tools are installed'), 'INFO_TOOLS');
  assert.strictEqual(classifyIntent('change my desktop theme'), 'UI_THEME');
  assert.strictEqual(classifyIntent('clean junk files'), 'CLEAN_RAM');
  assert.strictEqual(classifyIntent('free up my ram'), 'CLEAN_RAM');
  assert.strictEqual(classifyIntent('go to sleep'), 'SLEEP');
  assert.strictEqual(classifyIntent('goodnight'), 'SLEEP');
  assert.strictEqual(classifyIntent('hello'), 'GREET');
  assert.strictEqual(classifyIntent('which agent handled that'), 'META_AGENT');
  assert.strictEqual(classifyIntent('sing me a song'), 'GENERAL');
});

test('classifyIntent is case-insensitive', () => {
  assert.strictEqual(classifyIntent('OPEN VS CODE'), 'OPEN_VSCODE');
  assert.strictEqual(classifyIntent('Open Chrome'), 'OPEN_APP');
});

test('getResponse always returns a string for any intent/stage', () => {
  const intents = [
    'OPEN_VSCODE', 'OPEN_APP', 'CODE_FIX', 'CODE_BUILD', 'FILE_ORGANIZE',
    'INFO_GPU', 'INFO_SPECS', 'INFO_TOOLS', 'UI_THEME', 'CLEAN_RAM',
    'SLEEP', 'GREET', 'META_AGENT', 'GENERAL', 'UNKNOWN_INTENT'
  ];
  const stages = ['thinking', 'success', 'failure'];
  for (const intent of intents) {
    for (const stage of stages) {
      const r = getResponse(intent, stage);
      assert.strictEqual(typeof r, 'string');
      assert.ok(r.length > 0, `response for ${intent}/${stage} must not be empty`);
    }
  }
  assert.strictEqual(getResponse('OPEN_VSCODE', 'success'), 'Pika! VS Code is open.');
  assert.strictEqual(getResponse('GENERAL', 'success'), 'PikaPi! Done.');
});
