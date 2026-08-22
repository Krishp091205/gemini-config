'use strict';

const PROFILES = {
  kookie: {
    personality: { verbosity: 'chatty', warmth: 0.9 },
    responseStyle: { temperature: 0.8, maxTokens: 400, emoji: true },
    wakeWord: ['hey kookie', 'kookie'],
    animation: { preset: 'bounce', burstOnSwitch: false },
    notification: { tone: 'soft-chime', prefix: '✿' },
  },
  kenpachi: {
    personality: { verbosity: 'terse', warmth: 0.2 },
    responseStyle: { temperature: 0.5, maxTokens: 250, emoji: false },
    wakeWord: ['kenpachi', 'ken'],
    animation: { preset: 'slash-burst', burstOnSwitch: true },
    notification: { tone: 'battle-horn', prefix: '⚡' },
  },
};

function profileFor(personaId) {
  return PROFILES[personaId] ?? PROFILES.kookie;
}

class BaseSubsystem {
  constructor(name, bus) {
    this.name = name;
    this.bus = bus || null;
    this._identity = null;
    if (typeof this.bus?.emit === 'function') {
      this.bus.emit('identity:attach', { subsystem: name }, { source: name });
    }
    if (typeof this.bus?.on === 'function') {
      this.bus.on('identity:apply', req => this.applyIdentity(req));
    }
  }

  applyIdentity({ to }) {
    if (!PROFILES[to]) {
      return { ok: false, subsystem: this.name, error: `unknown persona '${to}'` };
    }
    this._identity = to;
    this._apply(profileFor(to));
    return { ok: true, subsystem: this.name, appliedTo: to };
  }

  _apply() {}

  activeIdentity() {
    return this._identity;
  }
}

class PersonalityMode extends BaseSubsystem {
  constructor({ bus } = {}) { super('personality_mode', bus); }
  _apply(p) { this.mode = p.personality; }
  status() { return { name: this.name, mode: this.mode, identity: this._identity }; }
}

class ResponseStyle extends BaseSubsystem {
  constructor({ bus } = {}) {
    super('response_style', bus);
    this.current = {};
    if (typeof this.bus?.on === 'function') {
      this.bus.on('req:response:sampling', () => this.sampling());
    }
  }
  _apply(p) { this.current = { ...p.responseStyle }; }
  sampling() { return { ...this.current }; }
  status() { return { name: this.name, style: this.current, identity: this._identity }; }
}

class WakeWordBehavior extends BaseSubsystem {
  constructor({ bus } = {}) { super('wake_word_behavior', bus); }
  _apply(p) { this.words = [...p.wakeWord]; }
  status() { return { name: this.name, words: this.words, identity: this._identity }; }
}

class AnimationEngine extends BaseSubsystem {
  constructor({ bus } = {}) { super('animations', bus); }
  _apply(p) { this.preset = { ...p.animation }; }
  status() { return { name: this.name, preset: this.preset, identity: this._identity }; }
}

class NotificationHub extends BaseSubsystem {
  constructor({ bus } = {}) { super('notifications', bus); }
  _apply(p) { this.channel = { ...p.notification }; }
  status() { return { name: this.name, channel: this.channel, identity: this._identity }; }
}

module.exports = {
  PersonalityMode, ResponseStyle, WakeWordBehavior,
  AnimationEngine, NotificationHub, PROFILES,
};
