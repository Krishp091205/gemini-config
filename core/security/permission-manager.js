'use strict';

class PermissionManager {
  constructor({ bus } = {}) {
    this.name = 'permissions';
    this.bus = bus || null;
    this._rules = new Map();
    this.denyAll();
  }

  denyAll() {
    this._rules.clear();
    this._rules.set('*', { allow: [] });
    this.grant('system', ['*']);
    this.grant('persona:kookie', ['tools:*']);
    this.grant('persona:kenpachi', ['tools:*']);
  }

  grant(subject, actions) {
    const rule = this._rules.get(subject) || { allow: [] };
    rule.allow = [...new Set([...rule.allow, ...actions])];
    this._rules.set(subject, rule);
  }

  revoke(subject, actions) {
    const rule = this._rules.get(subject);
    if (!rule) return;
    rule.allow = rule.allow.filter(a => !actions.includes(a));
  }

  can(subject, action) {
    const rule = this._rules.get(subject) || this._rules.get('*') || { allow: [] };
    if (rule.allow.includes('*')) return true;
    if (rule.allow.includes(action)) return true;
    const top = String(action).split(':')[0];
    return rule.allow.includes(`${top}:*`);
  }

  check(subject, action) {
    const ok = this.can(subject, action);
    if (!ok) {
      this.bus?.emit('security:denied', { subject, action }, { source: this.name });
    }
    return ok;
  }

  rules() {
    return Object.fromEntries(this._rules);
  }

  status() {
    return { name: this.name, subjects: this._rules.size };
  }
}

module.exports = { PermissionManager };
