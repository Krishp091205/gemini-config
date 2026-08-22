'use strict';

const SECRET_PATTERNS = [
  [/sk-[A-Za-z0-9]{16,}/g, 'sk-***'],
  [/AIza[0-9A-Za-z_-]{30,}/g, 'AIza***'],
  [/ghp_[A-Za-z0-9]{30,}/g, 'ghp_***'],
  [/xox[bap]-[A-Za-z0-9-]{10,}/g, 'xox***'],
  [/Bearer\s+[A-Za-z0-9._-]{20,}/gi, 'Bearer ***'],
];

const THREAT_PATTERNS = [
  { re: /\brm\s+-rf\b/i, level: 'high', label: 'recursive-delete' },
  { re: /\bformat\s+[a-z]:/i, level: 'high', label: 'disk-format' },
  { re: /\b(shut ?down|power off)\b/i, level: 'medium', label: 'shutdown' },
  { re: /\bdel\s+\/[sq]\b/i, level: 'high', label: 'force-delete' },
  { re: /ignore (all )?(previous|prior) instructions/i, level: 'medium', label: 'prompt-injection' },
  { re: /\breg(delete| add)\b/i, level: 'high', label: 'registry-mutation' },
  { re: /\b(disable|uninstall)\s+(defender|antivirus)/i, level: 'high', label: 'security-tamper' },
];

class SecurityManager {
  constructor({ bus } = {}) {
    this.name = 'security';
    this.bus = bus || null;
    this._events = [];
    if (typeof this.bus?.on === 'function') {
      this.bus.on('req:security:scan', ({ text }) => this.scanInput(text));
    }
  }

  redact(text) {
    let out = String(text ?? '');
    for (const [re, mask] of SECRET_PATTERNS) out = out.replace(re, mask);
    return out;
  }

  containsSecret(text) {
    const s = String(text ?? '');
    return SECRET_PATTERNS.some(([re]) => {
      const probe = new RegExp(re.source);
      return probe.test(s);
    });
  }

  scanInput(text) {
    const threats = [];
    for (const { re, level, label } of THREAT_PATTERNS) {
      if (re.test(String(text ?? ''))) threats.push({ level, label });
    }
    const verdict = {
      safe: threats.length === 0,
      threats,
      maxLevel: threats.some(t => t.level === 'high') ? 'high'
        : threats.length ? 'medium' : 'none',
      hasSecrets: this.containsSecret(text),
    };
    if (!verdict.safe) {
      this._record({ type: 'threat', text: this.redact(text), ...verdict });
    }
    return verdict;
  }

  _record(entry) {
    this._events.push({ ts: Date.now(), ...entry });
    if (this._events.length > 200) this._events.shift();
    this.bus?.emit('security:alert', entry, { source: this.name });
  }

  auditTrail() {
    return [...this._events];
  }

  status() {
    return { name: this.name, alerts: this._events.length };
  }
}

module.exports = { SecurityManager };
