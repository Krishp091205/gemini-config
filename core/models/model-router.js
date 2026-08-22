'use strict';

const { OllamaProvider } = require('./providers/ollama');
const { OpenAICompatProvider } = require('./providers/openai-compat');
const { AnthropicProvider } = require('./providers/anthropic');
const { GeminiProvider } = require('./providers/gemini');

function estimateComplexity(text = '', opts = {}) {
  let score = 0.15;
  const t = String(text);
  const len = t.length;
  if (len > 400) score += 0.2;
  if (len > 1200) score += 0.25;
  if (/```/.test(t)) score += 0.15;
  if (/\b(function|class|def)\b/.test(t)) score += 0.15;
  if (/\b(implement|refactor|algorithm|architecture|migrate|optimize)\b/i.test(t)) {
    score += 0.2;
  }
  if (opts.toolsRequired || opts.longContext) score += 0.2;
  return Math.min(1, score);
}

class ModelRouter {
  constructor({ bus, config } = {}) {
    this.name = 'model-router';
    this.bus = bus || null;
    this.config = config || null;
    this._providers = new Map();
    this._health = new Map();
    this._buildFromConfig();
    if (this.bus) {
      this.bus.on('req:ai:complete', req => this.complete(req));
      this.bus.on('req:model:list', () => this.list());
    }
  }

  _cfg(id, key, fallback) {
    return this.config?.get(`providers.${id}.${key}`, fallback);
  }

  _keyGetter(providerId) {
    const envName = this._cfg(providerId, 'apiKeyEnv', '');
    return () => (envName ? this.config?.getSecret(envName) ?? null : null);
  }

  _buildFromConfig() {
    const providersCfg = this.config?.get('providers', {}) || {};
    for (const [id, cfg] of Object.entries(providersCfg)) {
      if (!id) continue;
      let provider = null;
      if (id === 'ollama') {
        provider = new OllamaProvider(cfg);
      } else if (id === 'anthropic') {
        provider = new AnthropicProvider({ ...cfg, getApiKey: this._keyGetter(id) });
      } else if (id === 'gemini') {
        provider = new GeminiProvider({ ...cfg, getApiKey: this._keyGetter(id) });
      } else {
        provider = new OpenAICompatProvider({ id, ...cfg, getApiKey: this._keyGetter(id) });
      }
      this.register(provider, {
        enabled: Boolean(cfg.enabled),
        costPer1kUsd: cfg.costPer1kUsd ?? Infinity,
        avgLatencyMs: cfg.avgLatencyMs ?? 1500,
        cloudKind: cfg.kind,
      });
    }
  }

  register(provider, meta = {}) {
    this._providers.set(provider.id, provider);
    this._health.set(provider.id, {
      enabled: meta.enabled !== false,
      failures: 0,
      cooldownUntil: 0,
      costPer1kUsd: meta.costPer1kUsd ?? Infinity,
      avgLatencyMs: meta.avgLatencyMs ?? 1500,
      cloudKind: meta.cloudKind || provider.kind,
      lastError: null,
    });
  }

  list() {
    return [...this._providers.entries()].map(([id, p]) => ({
      id,
      kind: this._health.get(id).cloudKind,
      model: p.chatModel,
      ...this._health.get(id),
    }));
  }

  _isHealthy(id, now = Date.now()) {
    const h = this._health.get(id);
    return h.enabled && h.cooldownUntil <= now;
  }

  markResult(id, ok, err) {
    const h = this._health.get(id);
    if (!h) return;
    if (ok) {
      h.failures = 0;
      h.lastError = null;
      h.cooldownUntil = 0;
    } else {
      h.failures += 1;
      h.lastError = String(err?.message || err || 'unknown').slice(0, 160);
      const cooldownMs = this.config?.get('router.unhealthyCooldownMs', 30000) ?? 30000;
      h.cooldownUntil = Date.now() + cooldownMs;
      this.bus?.emit('provider:unhealthy',
        { provider: id, failures: h.failures, cooldownMs }, { source: this.name });
    }
  }

  selectChain({ complexity = 0.5, preferLocal } = {}) {
    const wantLocal = preferLocal ??
      this.config?.get('router.preferLocal', true) ?? true;
    const now = Date.now();
    return [...this._providers.keys()]
      .filter(id => this._isHealthy(id, now))
      .filter(id => {
        const h = this._health.get(id);
        if (!wantLocal && h.cloudKind === 'local' && complexity >= 0.8) return false;
        return true;
      })
      .map(id => ({ id, h: this._health.get(id) }))
      .sort((a, b) => this._score(b, { complexity, wantLocal }) -
                      this._score(a, { complexity, wantLocal }))
      .map(x => x.id);
  }

  _score({ id, h }, { complexity, wantLocal }) {
    const isLocal = h.cloudKind === 'local';
    let s = 0;
    if (wantLocal && isLocal) s += 50 + Math.max(0, 25 - complexity * 20);
    if (!wantLocal && !isLocal) s += 40;
    if (complexity > 0.6 && !isLocal) s += 30 * complexity;
    s -= h.costPer1kUsd === Infinity ? 0 : h.costPer1kUsd * 10000;
    s -= Math.min(h.avgLatencyMs / 1000, 5) * 4;
    s -= h.failures * 10;
    void id;
    return s;
  }

  async complete(request = {}) {
    const prompt = request.prompt ||
      (request.messages || []).filter(m => m.role !== 'system')
        .map(m => m.content).join('\n');
    const complexity = request.complexity ??
      estimateComplexity(prompt, request.opts);
    const chain = this.selectChain({
      complexity,
      preferLocal: request.preferLocal,
    });
    if (!chain.length) throw new Error('no healthy providers available');

    const timeoutMs = this.config?.get('router.requestTimeoutMs', 60000);
    for (const id of chain) {
      const provider = this._providers.get(id);
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        const result = await provider.chat({
          model: request.model,
          messages: request.messages || [{ role: 'user', content: prompt }],
          temperature: request.temperature,
          maxTokens: request.maxTokens,
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        this.markResult(id, true);
        this.bus?.emit('model:selected', {
          provider: id,
          complexity,
          chainTried: chain.indexOf(id) + 1,
          chainLength: chain.length,
        }, { source: this.name });
        return { text: result.text, provider: id, complexity, raw: result.raw };
      } catch (err) {
        this.markResult(id, false, err);
        this.bus?.emit('model:fallback', {
          failed: id,
          message: String(err.message || err).slice(0, 120),
        }, { source: this.name });
      }
    }
    throw new Error(`all providers failed (chain: ${chain.join(' -> ')})`);
  }

  async probeHealth() {
    const out = {};
    for (const [id, p] of this._providers) {
      try {
        out[id] = await p.ping();
      } catch (_) {
        out[id] = false;
      }
    }
    return out;
  }

  status() {
    return {
      name: this.name,
      providers: this.list().map(({ raw, ...rest }) => {
        void raw;
        return rest;
      }),
    };
  }
}

module.exports = { ModelRouter, estimateComplexity };
