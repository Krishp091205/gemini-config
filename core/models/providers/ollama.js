'use strict';

class OllamaProvider {
  constructor({ id = 'ollama', baseUrl, chatModel } = {}) {
    this.id = id;
    this.kind = 'local';
    this.baseUrl = (baseUrl || '').replace(/\/$/, '');
    this.chatModel = chatModel;
  }

  async chat({ model, messages, temperature, maxTokens, signal }) {
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model || this.chatModel,
        messages,
        stream: false,
        ...(temperature !== undefined ? { options: { temperature } } : {}),
      }),
      signal,
    });
    if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return { text: data?.message?.content ?? '', raw: data };
  }

  async ping(timeoutMs = 1500) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      const res = await fetch(`${this.baseUrl}/api/tags`, { signal: ctrl.signal });
      clearTimeout(t);
      return res.ok;
    } catch (_) {
      return false;
    }
  }
}

module.exports = { OllamaProvider };
