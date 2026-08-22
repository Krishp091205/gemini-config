'use strict';

const fs = require('fs');
const path = require('path');

class MemoryManager {
  constructor({ bus, file } = {}) {
    this.name = 'memory';
    this.bus = bus || null;
    this.file = path.isAbsolute(file || '')
      ? file
      : path.join(__dirname, '..', file || 'data/memory.json');
    this._data = {};
    this._saveTimer = null;
    this._load();
    if (typeof this.bus?.on === 'function') {
      this.bus.on('req:memory:get', ({ key, fallback }) => this.get(key, fallback));
      this.bus.on('req:memory:set', ({ key, value }) => this.set(key, value));
      this.bus.on('req:memory:delete', ({ key }) => this.delete(key));
    }
  }

  _load() {
    try {
      this._data = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
    } catch (_) {
      this._data = {};
    }
  }

  _scheduleSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush(), 150);
  }

  flush() {
    clearTimeout(this._saveTimer);
    const tmp = `${this.file}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(this._data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get(key, fallback) {
    let node = this._data;
    for (const part of String(key).split('.')) {
      if (node == null || typeof node !== 'object') return fallback === undefined ? null : fallback;
      node = node[part];
    }
    return node === undefined ? (fallback === undefined ? null : fallback)
                              : JSON.parse(JSON.stringify(node));
  }

  set(key, value) {
    const parts = String(key).split('.');
    let node = this._data;
    while (parts.length > 1) {
      const p = parts.shift();
      if (node[p] == null || typeof node[p] !== 'object') node[p] = {};
      node = node[p];
    }
    node[parts[0]] = value;
    this._scheduleSave();
    this.bus?.emit('memory:changed', { key }, { source: this.name });
    return true;
  }

  delete(key) {
    const parts = String(key).split('.');
    let node = this._data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node || typeof node !== 'object') return false;
      node = node[parts[i]];
    }
    const ok = delete node[parts.at(-1)];
    if (ok) this._scheduleSave();
    return ok;
  }

  keys(prefix = '') {
    const out = [];
    const walk = (obj, base) => {
      for (const [k, v] of Object.entries(obj)) {
        const full = base ? `${base}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, full);
        else out.push(full);
      }
    };
    walk(this._data, '');
    return prefix ? out.filter(k => k.startsWith(prefix)) : out;
  }

  status() {
    return { name: this.name, keys: this.keys().length, file: this.file };
  }
}

module.exports = { MemoryManager };
