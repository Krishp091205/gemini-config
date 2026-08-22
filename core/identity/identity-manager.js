'use strict';

const PERSONAS = {
  kookie: {
    id: 'kookie',
    display: 'KOOKIE',
    tagline: 'soft, playful, helpful',
    color: 'cyan',
    styleHint: 'You are KOOKIE: warm, bubbly, encouraging. Keep replies light and friendly.',
  },
  kenpachi: {
    id: 'kenpachi',
    display: 'KENPACHI',
    tagline: 'blunt, fierce, relentless',
    color: 'magenta',
    styleHint: 'You are KENPACHI: blunt, competitive, zero fluff. Short, sharp replies with attitude.',
  },
};

const AFFECTED_SUBSYSTEMS = Object.freeze([
  'voice',
  'orb_renderer',
  'personality_mode',
  'ui_theme',
  'response_style',
  'wake_word_behavior',
  'agent_pool',
  'animations',
  'notifications',
]);

class IdentityManager {
  constructor({ bus, memory, defaultPersona } = {}) {
    this.name = 'identity';
    this.bus = bus || null;
    this.memory = memory || null;
    this._current = defaultPersona || this.memory?.get('identity.persona') || 'kookie';
    if (!PERSONAS[this._current]) this._current = 'kookie';
    this._attached = new Set();
    if (this.bus) {
      this.bus.on('identity:attach', ({ subsystem }) => {
        if (AFFECTED_SUBSYSTEMS.includes(subsystem)) this._attached.add(subsystem);
      });
      this.bus.on('req:identity:get', () => this.current());
      this.bus.on('req:identity:list', () => this.list());
      this.bus.on('req:identity:switch', ({ persona }) => this.switch(persona));
    }
  }

  current() {
    return { ...PERSONAS[this._current] };
  }

  list() {
    return Object.values(PERSONAS).map(p => ({ ...p }));
  }

  affectedSubsystems() {
    return [...AFFECTED_SUBSYSTEMS];
  }

  attachedSubsystems() {
    return [...this._attached];
  }

  switch(personaId) {
    if (!PERSONAS[personaId]) {
      return { ok: false, error: `unknown persona '${personaId}'` };
    }
    if (personaId === this._current) {
      return { ok: true, persona: this.current(), changed: false };
    }
    const from = this._current;
    const to = personaId;
    const ts = Date.now();

    const applyPayload = { from, to, timestamp: ts };
    const acks = this.bus ? this.bus.emit('identity:apply', applyPayload,
      { source: this.name }) : [];

    const verdict = this._collect(acks, to);
    if (!verdict.ok) {
      this._rollback(to, from, verdict);
      return {
        ok: false,
        error: `atomic identity switch failed: ${verdict.problems.join('; ')}`,
        problems: verdict.problems,
        rolledBackTo: from,
      };
    }

    this._current = to;
    this.memory?.set('identity.persona', to);
    const envelope = {
      from,
      to,
      timestamp: ts,
      affected_subsystems: [...AFFECTED_SUBSYSTEMS],
      acks: verdict.acks,
    };
    this.bus?.emit('identity:changed',
      { previous: from, persona: this.current() }, { source: this.name });
    this.bus?.emit('identity:switch', envelope, { source: this.name });
    return { ok: true, persona: this.current(), changed: true, previous: from };
  }

  _collect(acks, to) {
    const problems = [];
    const goodAcks = [];
    const ackedBy = new Set();
    for (const a of acks) {
      if (!a || typeof a !== 'object' || !a.subsystem) {
        problems.push(`malformed or missing ack: ${JSON.stringify(a)}`);
        continue;
      }
      if (a.ok !== true || a.appliedTo !== to) {
        problems.push(`${a.subsystem} refused: ${a.error ?? `stale target ${a.appliedTo}`}`);
        continue;
      }
      ackedBy.add(a.subsystem);
      goodAcks.push(a);
    }
    for (const expected of this._attached) {
      if (!ackedBy.has(expected)) {
        problems.push(`${expected} did not acknowledge`);
      }
    }
    return { ok: problems.length === 0, problems, acks: goodAcks };
  }

  _rollback(attemptedTo, restoreTo, verdict) {
    let rollbackOk = true;
    try {
      const rbAcks = this.bus?.emit('identity:apply',
        { from: attemptedTo, to: restoreTo, rollback: true },
        { source: this.name }) ?? [];
      rollbackOk = this._collect(rbAcks, restoreTo).ok;
    } catch (_) {
      rollbackOk = false;
    }
    this.bus?.emit('identity:error', {
      critical: true,
      attempted: { from: restoreTo, to: attemptedTo },
      problems: verdict.problems,
      rollbackRestoredAll: rollbackOk,
      activeRemains: this._current,
      ts: Date.now(),
    }, { source: this.name });
  }

  invariant() {
    const ids = Object.keys(PERSONAS);
    if (!ids.includes(this._current)) {
      return { ok: false, critical: 'no valid active identity', active: this._current };
    }
    if (ids.filter(id => id === this._current).length !== 1) {
      return { ok: false, critical: 'multiple identities active' };
    }
    return { ok: true, active: this._current };
  }

  systemPrompt() {
    return this.current().styleHint;
  }

  status() {
    return {
      name: this.name,
      active: this._current,
      known: Object.keys(PERSONAS),
      attached: this.attachedSubsystems(),
      invariant: this.invariant(),
    };
  }
}

module.exports = { IdentityManager, PERSONAS, AFFECTED_SUBSYSTEMS };
