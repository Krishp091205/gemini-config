'use strict';

const CYAN = '\x1b[96m';
const MAGENTA = '\x1b[95m';
const GREEN = '\x1b[92m';
const RED = '\x1b[91m';
const DIM = '\x1b[90m';
const RESET = '\x1b[0m';

class UIManager {
  constructor({ bus, security, identity } = {}) {
    this.name = 'ui';
    this.bus = bus || null;
    this.security = security || null;
    this.identity = identity || null;
    this._history = [];
    this._theme = 'kookie';
    if (typeof this.bus?.emit === 'function') {
      this.bus.emit('identity:attach', { subsystem: 'ui_theme' }, { source: this.name });
    }
    if (this.bus) {
      this.bus.on('brain:reply', msg => this.render(msg));
      this.bus.on('identity:changed', e => this.onPersonaSwitch(e));
      this.bus.on('orb:state', f => { this._lastOrbFrame = f; });
      this.bus.on('identity:apply', req => this.applyIdentity(req));
    }
  }

  applyIdentity({ to }) {
    const themes = { kookie: 'cyan-light', kenpachi: 'magenta-dark' };
    if (!themes[to]) {
      return { ok: false, subsystem: 'ui_theme', error: `unknown persona '${to}'` };
    }
    this._theme = themes[to];
    this._identity = to;
    return { ok: true, subsystem: 'ui_theme', appliedTo: to };
  }

  submit(text) {
    const persona = this.identity?.current().id ?? 'kookie';
    this.bus?.emit('ui:input', {
      text,
      persona,
      source: 'console',
      ts: Date.now(),
    }, { source: this.name });
  }

  render({ text, persona }) {
    const safe = this.security?.redact(text) ?? text;
    const color = persona === 'kenpachi' ? MAGENTA : CYAN;
    const who = persona === 'kenpachi' ? 'KENPACHI' : 'KOOKIE';
    this._push(`[${who}] ${safe}`);
    process.stdout.write(`${color}[${who}]${RESET} ${safe}\n`);
  }

  onPersonaSwitch({ persona }) {
    const color = persona.id === 'kenpachi' ? MAGENTA : CYAN;
    this._push(`switched to ${persona.display}`);
    process.stdout.write(
      `${GREEN}identity -> ${color}${persona.display}${RESET}\n`);
  }

  systemLine(text) {
    this._push(text);
    process.stdout.write(`${DIM}${text}${RESET}\n`);
  }

  errorLine(text) {
    const safe = this.security?.redact(text) ?? text;
    this._push(`error: ${safe}`);
    process.stdout.write(`${RED}${safe}${RESET}\n`);
  }

  _push(line) {
    this._history.push({ ts: Date.now(), line });
    if (this._history.length > 500) this._history.shift();
  }

  snapshot() {
    return {
      name: this.name,
      history: [...this._history],
      orb: this._lastOrbFrame ?? null,
      configView: null,
    };
  }

  status() {
    return { name: this.name, lines: this._history.length, theme: this._theme,
             identity: this._identity ?? null };
  }
}

module.exports = { UIManager };
