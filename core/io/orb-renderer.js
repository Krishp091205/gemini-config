'use strict';

const PALETTES = {
  kookie: { base: '#22d3ee', glow: '#67e8f9', accent: '#0ea5e9' },
  kenpachi: { base: '#e11d48', glow: '#fb7185', accent: '#7c3aed' },
};

const MOOD_SPEED = {
  idle: 1.0,
  listening: 1.6,
  thinking: 2.4,
  speaking: 3.2,
  alert: 5.0,
};

class OrbRenderer {
  constructor({ bus, identity } = {}) {
    this.name = 'orb';
    this.bus = bus || null;
    this.identity = identity || null;
    this._identity = this.identity?.current().id ?? 'kookie';
    this._state = {
      mood: 'idle',
      persona: this._identity,
      intensity: 0.3,
    };
    if (typeof this.bus?.emit === 'function') {
      this.bus.emit('identity:attach', { subsystem: 'orb_renderer' }, { source: this.name });
    }
    if (typeof this.bus?.on === 'function') {
      this.bus.on('identity:apply', req => this.applyIdentity(req));
      this.bus.on('identity:changed', ({ persona }) => {
        this.setMood('idle', persona.id);
      });
      this.bus.on('brain:thinking', () => this.setMood('thinking'));
      this.bus.on('brain:speaking', () => this.setMood('speaking'));
      this.bus.on('brain:idle', () => this.setMood('idle'));
      this.bus.on('security:alert', () => this.setMood('alert'));
    }
  }

  setMood(mood, personaId = this._state.persona) {
    const prev = { ...this._state };
    this._state = {
      mood,
      persona: personaId,
      intensity: (MOOD_SPEED[mood] ?? 1) / 3,
    };
    if (prev.mood !== mood || prev.persona !== personaId) {
      this.bus?.emit('orb:state', this.frame(), { source: this.name });
    }
    return this._state;
  }

  frame() {
    const palette = PALETTES[this._state.persona] ?? PALETTES.kookie;
    return {
      ...this._state,
      palette,
      pulseHz: MOOD_SPEED[this._state.mood] ?? 1.0,
      ts: Date.now(),
    };
  }

  applyIdentity({ to }) {
    if (!PALETTES[to]) {
      return { ok: false, subsystem: 'orb_renderer', error: `unknown persona '${to}'` };
    }
    this._identity = to;
    if (this._state.persona !== to) {
      this._state.persona = to;
      this.bus?.emit('orb:state', this.frame(), { source: this.name });
    }
    return { ok: true, subsystem: 'orb_renderer', appliedTo: to };
  }

  status() {
    return { name: this.name, ...this._state, identity: this._identity ?? null };
  }
}

module.exports = { OrbRenderer, PALETTES };
