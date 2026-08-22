'use strict';

class Scheduler {
  constructor({ bus, memory } = {}) {
    this.name = 'scheduler';
    this.bus = bus || null;
    this.memory = memory || null;
    this._jobs = new Map(this.memory?.get('scheduler.jobs', [])?.map(j => [j.id, j]) ?? []);
    this._timer = setInterval(() => this._tick(), 100);
    this._timer.unref?.();
  }

  add({ id, atMs, everyMs = null, payload = {} }) {
    const job = {
      id: id || `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dueAt: Date.now() + (atMs ?? everyMs ?? 0),
      everyMs,
      payload,
    };
    this._jobs.set(job.id, job);
    this._persist();
    return job;
  }

  remove(id) {
    const ok = this._jobs.delete(id);
    if (ok) this._persist();
    return ok;
  }

  list() {
    return [...this._jobs.values()].map(({ payload, ...rest }) => {
      void payload;
      return rest;
    });
  }

  _tick() {
    const now = Date.now();
    for (const job of [...this._jobs.values()]) {
      if (job.dueAt > now) continue;
      this.bus?.emit('scheduler:due',
        { id: job.id, payload: job.payload }, { source: this.name });
      if (job.everyMs) {
        while (job.dueAt <= now) job.dueAt += job.everyMs;
      } else {
        this._jobs.delete(job.id);
      }
      this._persist();
    }
  }

  _persist() {
    this.memory?.set('scheduler.jobs', [...this._jobs.values()]);
  }

  stop() {
    clearInterval(this._timer);
  }

  status() {
    return { name: this.name, jobs: this._jobs.size };
  }
}

module.exports = { Scheduler };
