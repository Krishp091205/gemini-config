'use strict';

const TOOL_INTENTS = [
  { re: /\b(what.?s the )?time\b|\bcurrent time\b/i, tool: 'sys.time' },
  { re: /^\/say\s+/i, tool: 'sys.echo', argFrom: m => m[0].replace(/^\/say\s+/i, '') },
];

class MainBrain {
  constructor({ bus }) {
    this.name = 'main-brain';
    this.bus = bus;
    this._components = new Map();
    this._busy = false;
    this.wire();
  }

  attach(component) {
    if (!component?.name) throw new TypeError('component must expose .name');
    this._components.set(component.name, component);
  }

  wire() {
    this.bus.on('ui:input', input => {
      void this.handleInput(input).catch(err => {
        this.bus.emit('brain:error',
          { error: String(err.message || err) }, { source: this.name });
      });
    });
    this.bus.on('scheduler:due', job => {
      this.bus.emit('brain:notice',
        { text: `scheduled job ${job.id} due` }, { source: this.name });
    });
  }

  _stage(stage, meta = {}) {
    this.bus.emit('brain:pipeline',
      { stage, ts: Date.now(), ...meta }, { source: this.name });
  }

  async handleInput({ text, persona }) {
    this._busy = true;
    try {
      return await this.pipeline(String(text ?? ''), persona);
    } finally {
      this._busy = false;
    }
  }

  async pipeline(text, personaHint) {
    this._stage('input');
    this.bus.emit('brain:thinking', {}, { source: this.name });

    const scan = await this._securityScan(text);
    const intent = this._classifyIntent(text);
    this._stage('intent', { intent: intent.kind });
    const identity = await this._resolveIdentity();

    let reply;
    if (scan.maxLevel === 'high') {
      reply = { text: 'Blocked by security policy.', persona: identity.id };
    } else {
      reply = await this._execute(intent, identity);
    }

    const verified = await this._verify(reply, intent);
    this._respond(verified);
    return verified;
  }

  async _securityScan(text) {
    this._stage('security');
    const scan = await this.bus.request('req:security:scan', { text })
      .catch(() => ({ safe: true, maxLevel: 'none' }));
    if (!scan.safe) {
      this.bus.emit('security:alert',
        { origin: 'brain-pipeline', maxLevel: scan.maxLevel },
        { source: this.name });
    }
    return scan;
  }

  async _resolveIdentity() {
    this._stage('identity');
    const identity = await this.bus.request('req:identity:get')
      .catch(() => null);
    if (!identity?.id) throw new Error('no active identity resolved');
    return identity;
  }

  _classifyIntent(text) {
    const slash = text.match(/^\/(\w+)\s*(.*)$/s);
    if (slash) {
      return { kind: 'command', command: slash[1].toLowerCase(), rest: slash[2].trim(), raw: text };
    }
    for (const t of TOOL_INTENTS) {
      const m = text.match(t.re);
      if (m) return { kind: 'tool', tool: t.tool, raw: text,
        args: t.argFrom ? t.argFrom(m) : {} };
    }
    return { kind: 'chat', raw: text };
  }

  async _execute(intent, identity) {
    if (intent.kind === 'command') return this._runCommand(intent, identity);

    this._stage('model', { reason: intent.kind });
    if (intent.kind === 'tool') {
      this._stage('dispatch', { target: intent.tool });
      const res = await this.bus.request('req:tools:invoke',
        { name: intent.tool, args: intent.args, subject: `persona:${identity.id}` })
        .catch(err => ({ ok: false, error: err.message }));
      return { text: res.ok ? String(res.result) : (res.error ?? 'tool failed'),
               persona: identity.id, meta: { via: 'tool', tool: intent.tool } };
    }

    this._stage('dispatch', { target: 'agent_pool' });
    const agentCtx = await this.bus.request('req:agents:run',
      { agent: 'general', input: intent.raw, personaPrompt: identity.styleHint })
      .catch(err => ({ ok: false, error: err.message }));
    if (!agentCtx.ok) {
      return { text: `No route available: ${agentCtx.error}`, persona: identity.id };
    }
    const style = await this.bus.request('req:response:sampling').catch(() => ({}));
    return {
      pending: true,
      persona: identity.id,
      messages: agentCtx.messages,
      sampling: style,
    };
  }

  async _runCommand(intent, identity) {
    if (intent.command === 'mode') {
      this._stage('dispatch', { target: 'identity_manager' });
      const res = await this.bus.request('req:identity:switch',
        { persona: intent.rest.toLowerCase().replace(/\s+mode$/, '') });
      if (!res.ok) return { text: `Switch failed: ${res.error}`, persona: identity.id };
      return {
        text: res.changed ? `${res.persona.display} here.` : `Already ${res.persona.id}.`,
        persona: res.persona.id,
        meta: { atomicSwitch: true },
      };
    }
    if (intent.command === 'who') {
      return { text: `Identity: ${identity.display}`, persona: identity.id };
    }
    if (intent.command === 'help') {
      return {
        text: '/mode kookie|kenpachi · /who · /help',
        persona: identity.id,
      };
    }
    return { text: `Unknown command /${intent.command}`, persona: identity.id };
  }

  async _complete(messages, sampling, preferLocal) {
    return this.bus.request('req:ai:complete', {
      messages,
      temperature: sampling?.temperature,
      maxTokens: sampling?.maxTokens,
      preferLocal,
    });
  }

  async _verify(reply, intent) {
    this._stage('execute', { kind: intent.kind });
    if (!reply.pending) {
      const ok = typeof reply.text === 'string' && reply.text.trim().length > 0;
      this._stage('verify', { pass: ok });
      return ok ? reply : { ...reply, text: reply.text || 'Empty response.', failed: true };
    }
    let completion = await this._complete(reply.messages, reply.sampling, true)
      .catch(err => ({ error: err }));
    if (completion.error || !completion.text?.trim()) {
      this.bus.emit('brain:verify-retry',
        { reason: completion.error ? 'provider-error' : 'empty-output' },
        { source: this.name });
      completion = await this._complete(reply.messages, reply.sampling, false)
        .catch(err => ({ error: err }));
    }
    const good = !completion.error && Boolean(completion.text?.trim());
    this._stage('verify', { pass: good });
    return {
      text: good ? completion.text : 'All providers failed to answer.',
      persona: reply.persona,
      failed: !good,
      meta: { provider: completion.provider },
    };
  }

  _respond(reply) {
    this._stage('respond', { persona: reply.persona });
    this.bus.emit('brain:speaking', { persona: reply.persona }, { source: this.name });
    this.bus.emit('brain:reply',
      { text: reply.text, persona: reply.persona, meta: reply.meta ?? {},
        failed: Boolean(reply.failed) },
      { source: this.name });
    void this.bus.request('req:voice:speak',
      { text: reply.text, persona: reply.persona }).catch(() => {});
    setImmediate(() => this.bus.emit('brain:idle', {}, { source: this.name }));
  }

  health() {
    const comps = {};
    for (const [name, c] of this._components) {
      comps[name] = typeof c.status === 'function' ? c.status() : { name };
    }
    return { brain: this.name, busy: this._busy, components: comps };
  }

  status() {
    return { name: this.name, components: [...this._components.keys()], busy: this._busy };
  }
}

module.exports = { MainBrain };
