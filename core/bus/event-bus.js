'use strict';

const TOPIC = /^[a-z][a-z0-9]*(?:[.:][a-z0-9-]+)*(?:[.:]\*)?$/i;

class EventBus {
  constructor() {
    this._subs = new Map();
    this._any = [];
    this._seq = 0;
    this._internalErrors = [];
  }

  on(topic, handler) {
    if (typeof handler !== 'function') throw new TypeError('handler must be a function');
    const list = this._subs.get(topic) || [];
    list.push(handler);
    this._subs.set(topic, list);
    return () => this.off(topic, handler);
  }

  once(topic, handler) {
    const off = this.on(topic, (...args) => {
      off();
      return handler(...args);
    });
    return off;
  }

  any(handler) {
    this._any.push(handler);
    return () => {
      this._any = this._any.filter(h => h !== handler);
    };
  }

  off(topic, handler) {
    const list = this._subs.get(topic);
    if (!list) return;
    const next = list.filter(h => h !== handler);
    if (next.length) this._subs.set(topic, next);
    else this._subs.delete(topic);
  }

  emit(topic, payload, meta = {}) {
    if (!TOPIC.test(topic)) throw new TypeError(`invalid topic: ${topic}`);
    this._seq += 1;
    const event = { topic, payload, seq: this._seq, ts: Date.now(), source: meta.source || null };
    const errors = [];
    for (const h of [...this._any]) {
      try { h(event); } catch (e) { errors.push({ origin: topic, error: e }); }
    }
    const results = [];
    for (const pattern of [...this._subs.keys()]) {
      if (!this._match(pattern, topic)) continue;
      for (const h of [...this._subs.get(pattern)]) {
        try {
          results.push(h(payload, event));
        } catch (e) {
          errors.push({ origin: topic, error: e });
        }
      }
    }
    if (errors.length && topic !== 'bus:error') {
      for (const { origin, error } of errors) {
        try {
          this.emit('bus:error', {
            topic: origin,
            error: String(error?.message || error),
          }, { source: 'event-bus' });
        } catch (_) { /* never propagate from error channel */ }
      }
    } else if (errors.length) {
      this._internalErrors.push(...errors);
      if (this._internalErrors.length > 100) this._internalErrors.shift();
    }
    return results;
  }

  request(topic, payload, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, val) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        fn(val);
      };
      const timer = setTimeout(
        () => finish(reject, new Error(`request timeout on ${topic} after ${timeoutMs}ms`)),
        timeoutMs,
      );
      const results = this.emit(topic, payload).map(r => Promise.resolve(r));
      if (!results.length) {
        return finish(reject, new Error(`no responder for ${topic}`));
      }
      void (async () => {
        for (const p of results) {
          try {
            const v = await p;
            if (v !== undefined) return finish(resolve, v);
          } catch (err) {
            return finish(reject, err);
          }
        }
        return finish(reject, new Error(`no responder for ${topic}`));
      })();
    });
  }

  _segments(s) {
    return s.split(/[.:]/);
  }

  _match(pattern, topic) {
    if (pattern === topic) return true;
    const pp = this._segments(pattern);
    if (pp[pp.length - 1] !== '*') return false;
    const base = pp.slice(0, -1);
    const tp = this._segments(topic);
    if (tp.length < base.length) return false;
    return base.every((seg, i) => seg === tp[i]);
  }

  listenerCount(topic) {
    if (topic) return (this._subs.get(topic) || []).length;
    let n = this._any.length;
    for (const l of this._subs.values()) n += l.length;
    return n;
  }

  topics() {
    return [...this._subs.keys()];
  }

  drainedInternalErrors() {
    const out = [...this._internalErrors];
    this._internalErrors.length = 0;
    return out;
  }
}

module.exports = { EventBus };
