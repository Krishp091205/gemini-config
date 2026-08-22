'use strict';

class AgentManager {
  constructor({ bus } = {}) {
    this.name = 'agents';
    this.bus = bus || null;
    this._agents = new Map();
    this._poolPriority = [];
    if (typeof this.bus?.emit === 'function') {
      this.bus.emit('identity:attach', { subsystem: 'agent_pool' }, { source: this.name });
    }
    if (typeof this.bus?.on === 'function') {
      this.bus.on('req:agents:list', () => this.list());
      this.bus.on('req:agents:run', req => this.buildContext(req));
      this.bus.on('identity:apply', req => this.applyIdentity(req));
    }
  }

  applyIdentity({ to }) {
    if (!['kookie', 'kenpachi'].includes(to)) {
      return { ok: false, subsystem: 'agent_pool', error: `unknown persona '${to}'` };
    }
    this._identity = to;
    this._poolPriority = to === 'kenpachi'
      ? ['general', 'code', 'system']
      : ['general', 'file', 'code'];
    return { ok: true, subsystem: 'agent_pool', appliedTo: to };
  }

  register({ id, description, systemPrompt, tools = [] }) {
    if (!id || !systemPrompt) throw new TypeError('agent needs id + systemPrompt');
    this._agents.set(id, { id, description: description ?? '', systemPrompt, tools });
  }

  list() {
    return [...this._agents.values()].map(a => ({
      id: a.id,
      description: a.description,
      tools: a.tools,
    }));
  }

  buildContext({ agent, input, personaPrompt }) {
    const spec = this._agents.get(agent);
    if (!spec) return { ok: false, error: `unknown agent '${agent}'` };
    return {
      ok: true,
      messages: [
        { role: 'system', content: `${personaPrompt ?? ''}\n${spec.systemPrompt}`.trim() },
        { role: 'user', content: input },
      ],
      allowedTools: spec.tools,
    };
  }

  status() {
    return { name: this.name, agents: [...this._agents.keys()],
             poolPriority: this._poolPriority, identity: this._identity ?? null };
  }
}

module.exports = { AgentManager };
