'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { MemoryManager } = require('../core/memory/memory-manager');

function tmpFile() {
  return path.join(os.tmpdir(), `kookie-mem-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
}

describe('MemoryManager - shared persistent store', () => {
  test('set/get roundtrip with dotted namespaces', () => {
    const mem = new MemoryManager({ file: tmpFile() });
    mem.set('user.prefs.voice', 'on');
    assert.strictEqual(mem.get('user.prefs.voice'), 'on');
    assert.deepStrictEqual(mem.get('user.prefs'), { voice: 'on' });
    mem.flush();
  });

  test('persists to disk and reloads in a fresh instance', () => {
    const file = tmpFile();
    const a = new MemoryManager({ file });
    a.set('identity.persona', 'kenpachi');
    a.set('counter', 7);
    a.flush();
    const b = new MemoryManager({ file });
    assert.strictEqual(b.get('identity.persona'), 'kenpachi');
    assert.strictEqual(b.get('counter'), 7);
    fs.unlinkSync(file);
  });

  test('get returns deep copies to prevent shared-state mutation', () => {
    const mem = new MemoryManager({ file: tmpFile() });
    mem.set('obj', { nested: [1, 2, 3] });
    const copy = mem.get('obj');
    copy.nested.push(999);
    assert.deepStrictEqual(mem.get('obj').nested, [1, 2, 3]);
    mem.flush();
  });

  test('delete removes keys', () => {
    const mem = new MemoryManager({ file: tmpFile() });
    mem.set('gone.soon', 1);
    assert.ok(mem.delete('gone.soon'));
    assert.strictEqual(mem.get('gone.soon'), null);
    mem.flush();
  });

  test('missing key yields fallback value', () => {
    const mem = new MemoryManager({ file: tmpFile() });
    assert.strictEqual(mem.get('nope', 'fallback'), 'fallback');
    mem.flush();
  });

  test('keys(prefix) filters flattened key list', () => {
    const mem = new MemoryManager({ file: tmpFile() });
    mem.set('a.b.c', 1);
    mem.set('x.y', 2);
    assert.deepStrictEqual(mem.keys('a.'), ['a.b.c']);
    mem.flush();
  });

  test('change events emitted through bus', () => {
    const seen = [];
    const bus = { emit: (t, p) => seen.push(t) };
    const mem = new MemoryManager({ bus, file: tmpFile() });
    mem.set('k', 'v');
    assert.ok(seen.includes('memory:changed'));
    mem.flush();
  });
});
