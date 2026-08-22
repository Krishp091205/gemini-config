'use strict';

class VoiceManager {
  constructor({ bus, config } = {}) {
    this.name = 'voice';
    this.bus = bus || null;
    this.config = config || null;
    this.muted = false;
    this._identity = null;
    if (typeof this.bus?.emit === 'function') {
      this.bus.emit('identity:attach', { subsystem: 'voice' }, { source: this.name });
    }
    if (this.bus) {
      this.bus.on('req:voice:speak', req => this.speak(req.text, req.persona));
      this.bus.on('identity:apply', req => this.applyIdentity(req));
    }
  }

  applyIdentity({ to }) {
    const allowed = ['kookie', 'kenpachi'];
    if (!allowed.includes(to)) {
      return { ok: false, subsystem: 'voice', error: `unknown persona '${to}'` };
    }
    this._identity = to;
    return { ok: true, subsystem: 'voice', appliedTo: to };
  }

  get baseUrl() {
    return (this.config?.get('voiceEngine.baseUrl', '') ?? '').replace(/\/$/, '');
  }

  async _post(path, body, timeoutMs = 8000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      return res.ok;
    } catch (_) {
      return false;
    } finally {
      clearTimeout(t);
    }
  }

  async speak(text, persona) {
    if (this.muted || !text || !this.baseUrl) return false;
    return this._post('/voice/play', { text, persona });
  }

  setMuted(m) {
    this.muted = Boolean(m);
    this.bus?.emit('voice:muted', { muted: this.muted }, { source: this.name });
  }

  status() {
    return { name: this.name, muted: this.muted, engine: this.baseUrl || 'not-configured',
             identity: this._identity };
  }
}

module.exports = { VoiceManager };
