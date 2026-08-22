'use strict';

class DeviceManager {
  constructor({ bus, config } = {}) {
    this.name = 'device';
    this.bus = bus || null;
    this.config = config || null;
    this._devices = new Map();
    if (this.bus) {
      this.bus.on('req:devices:status', () => this.status());
      this.bus.on('req:devices:exec', req => this.exec(req.action, req.arg));
    }
  }

  registerDevice({ id, kind, baseUrl }) {
    this._devices.set(id, { id, kind, baseUrl, lastSeen: null, online: false });
  }

  async _probe(baseUrl) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2500);
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ping' }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async status() {
    for (const d of this._devices.values()) {
      if (!d.baseUrl) continue;
      const online = await this._probe(d.baseUrl);
      d.online = online;
      if (online) d.lastSeen = Date.now();
    }
    return [...this._devices.values()].map(({ ...d }) => d);
  }

  async exec(action, arg) {
    const laptop = [...this._devices.values()]
      .find(d => d.kind === 'laptop' && d.baseUrl);
    if (!laptop) return { ok: false, error: 'no laptop device registered' };
    const online = await this._probe(laptop.baseUrl);
    if (!online) return { ok: false, error: `laptop bridge offline (${laptop.baseUrl})` };
    try {
      const res = await fetch(`${laptop.baseUrl.replace(/\/$/, '')}/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, arg }),
      });
      return await res.json();
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  }

  status0() {
    return {
      name: this.name,
      devices: [...this._devices.values()].map(d => ({
        id: d.id, kind: d.kind, online: d.online,
      })),
    };
  }
}

module.exports = { DeviceManager };
