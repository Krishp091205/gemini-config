'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = require('./default-settings.json');
const SECRET_KEY = /key|token|secret|password|credential|apikey/i;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function deepMerge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out;
}

function redactValue(value, keyName) {
  if (isPlainObject(value)) return redactSnapshot(value);
  if (SECRET_KEY.test(String(keyName))) return typeof value === 'string' && value ? '***set***' : value;
  if (typeof value === 'string') {
    return value.replace(/(sk-[A-Za-z0-9]{8})[A-Za-z0-9-_]+/g, '$1***')
                .replace(/(AIza[0-9A-Za-z_-]{6})[0-9A-Za-z_-]+/g, '$1***')
                .replace(/(ghp_[A-Za-z0-9]{4})[A-Za-z0-9]+/g, '$1***');
  }
  return value;
}

function redactSnapshot(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (isPlainObject(v)) out[k] = redactSnapshot(v);
    else if (Array.isArray(v)) out[k] = v.map(x => redactValue(x, k));
    else out[k] = redactValue(v, k);
  }
  return out;
}

class ConfigManager {
  constructor({ bus, settingsPath } = {}) {
    this.name = 'config';
    this.bus = bus || null;
    this.settingsPath = settingsPath ||
      path.join(__dirname, '..', 'config', 'user-settings.json');
    let user = {};
    try {
      user = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
    } catch (_) { /* optional file */ }
    this._settings = deepMerge(DEFAULTS, user);
    this._secrets = new Map();
    this._loadEnvSecrets();
    this.wire();
  }

  _loadEnvSecrets() {
    for (const prov of Object.values(this._settings.providers)) {
      const envName = prov.apiKeyEnv;
      if (!envName) continue;
      const val = process.env[envName];
      if (val) {
        this._secrets.set(envName, val);
        prov.configured = true;
      }
    }
  }

  getSecret(name) {
    return this._secrets.get(name) ?? null;
  }

  hasSecret(name) {
    return this._secrets.has(name);
  }

  get(dotPath, fallback) {
    let node = this._settings;
    for (const part of String(dotPath).split('.')) {
      if (node == null || typeof node !== 'object') return fallback;
      node = node[part];
    }
    return node === undefined ? fallback : node;
  }

  set(dotPath, value, { persist = false } = {}) {
    const parts = String(dotPath).split('.');
    let node = this._settings;
    while (parts.length > 1) {
      const p = parts.shift();
      if (!isPlainObject(node[p])) node[p] = {};
      node = node[p];
    }
    node[parts[0]] = value;
    this.bus?.emit('config:changed', { path: dotPath }, { source: this.name });
    if (persist) this.persist();
  }

  publicSnapshot() {
    return redactSnapshot(this._settings);
  }

  persist() {
    try {
      fs.writeFileSync(this.settingsPath,
        JSON.stringify(redactSnapshot(this._settings), null, 2));
      return true;
    } catch (_) {
      return false;
    }
  }

  status() {
    return {
      name: this.name,
      providersConfigured: [...this._settings.providers.entries?.() ||
        Object.keys(this._settings.providers)].filter(
          id => this.get(`providers.${id}.enabled`)),
      secretsLoaded: [...this._secrets.keys()]
    };
  }

  wire() {
    if (!this.bus) return;
    this.bus.on('req:config:get', ({ path: p, fallback }) => this.get(p, fallback));
    this.bus.on('req:config:public', () => this.publicSnapshot());
  }
}

module.exports = { ConfigManager, redactSnapshot };
