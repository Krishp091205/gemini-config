'use strict';

class ToolRegistry {
  constructor({ bus, permissions, security } = {}) {
    this.name = 'tools';
    this.bus = bus || null;
    this.permissions = permissions || null;
    this.security = security || null;
    this._tools = new Map();
    if (this.bus) {
      this.bus.on('req:tools:invoke', req => this.invoke(req.name, req.args, req.subject));
      this.bus.on('req:tools:list', () => this.list());
    }
  }

  register(tool) {
    if (!tool?.name || typeof tool.handler !== 'function') {
      throw new TypeError('tool needs { name, handler }');
    }
    this._tools.set(tool.name, {
      permission: tool.permission ?? 'tools:invoke',
      description: tool.description ?? '',
      danger: tool.danger ?? 'low',
      handler: tool.handler,
    });
  }

  list() {
    return [...this._tools.entries()].map(([name, t]) => ({
      name,
      description: t.description,
      permission: t.permission,
      danger: t.danger,
    }));
  }

  async invoke(name, args = {}, subject = 'system') {
    const tool = this._tools.get(name);
    if (!tool) return { ok: false, error: `unknown tool '${name}'` };
    if (this.security && typeof args?._text === 'string') {
      const scan = this.security.scanInput(args._text);
      if (scan.maxLevel === 'high') {
        return { ok: false, error: 'blocked by security scan' };
      }
    }
    const action = `${this.name}:${name}`;
    if (this.permissions && !this.permissions.check(subject, tool.permission) &&
        !this.permissions.check(subject, action)) {
      return { ok: false, error: `permission denied for ${subject}` };
    }
    try {
      const result = await tool.handler(args);
      this.bus?.emit('tools:invoked',
        { name, subject, ok: true }, { source: this.name });
      return { ok: true, result };
    } catch (err) {
      this.bus?.emit('tools:invoked',
        { name, subject, ok: false }, { source: this.name });
      return { ok: false, error: String(err.message || err).slice(0, 200) };
    }
  }

  status() {
    return { name: this.name, tools: this._tools.size };
  }
}

module.exports = { ToolRegistry };
