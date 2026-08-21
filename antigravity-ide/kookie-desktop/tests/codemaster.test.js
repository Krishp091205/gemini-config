/* ============================================================================
   TESTS — CODEMASTER (project detection + tool registry helpers)
   ============================================================================ */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { detect } = require('../agents/codemaster/project_detector');
const { summarize, categorize } = require('../agents/codemaster/tool_registry');

test('detect recognizes a React project', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kookie-rectest-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: { react: '^18' } }));
    const r = await detect(dir);
    assert.strictEqual(r.type, 'React');
    assert.strictEqual(r.detectedFile, 'package.json');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('detect recognizes a Node.js project without react', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kookie-nodetest-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x' }));
    const r = await detect(dir);
    assert.strictEqual(r.type, 'Node.js');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('detect recognizes a Python project', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kookie-pytest-'));
  try {
    fs.writeFileSync(path.join(dir, 'requirements.txt'), 'requests\n');
    const r = await detect(dir);
    assert.strictEqual(r.type, 'Python');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('detect returns null type for unknown/empty dirs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kookie-empty-'));
  try {
    const r = await detect(dir);
    assert.strictEqual(r.type, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('detect handles missing directories', async () => {
  const r = await detect(path.join(os.tmpdir(), 'kookie-does-not-exist-xyz'));
  assert.strictEqual(r.type, null);
});

test('summarize lists only installed tools', () => {
  const registry = {
    vscode: { found: true, label: 'VS Code' },
    git:    { found: true, label: 'Git' },
    docker: { found: false, label: 'Docker' }
  };
  assert.strictEqual(summarize(registry), 'VS Code, Git');
  assert.strictEqual(summarize({}), 'no tools detected');
});

test('categorize groups tools by type', () => {
  const registry = {
    vscode:   { found: true, label: 'VS Code' },
    python:   { found: true, label: 'Python' },
    git:      { found: true, label: 'Git' },
    docker:   { found: false, label: 'Docker' }
  };
  const c = categorize(registry);
  assert.deepStrictEqual(c.ides, ['VS Code']);
  assert.deepStrictEqual(c.runtimes, ['Python']);
  assert.deepStrictEqual(c.tools, ['Git']);
});
