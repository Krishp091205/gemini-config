'use strict';

class GeminiProvider {
  constructor({ id = 'gemini', baseUrl, chatModel, getApiKey } = {}) {
    this.id = id;
    this.kind = 'cloud';
    this.baseUrl = (baseUrl ||
      'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    this.chatModel = chatModel;
    this._getApiKey = getApiKey || (() => null);
  }

  _key() {
    const key = this._getApiKey();
    if (!key) throw new Error('gemini: no API key configured');
    return key;
  }

  async chat({ model, messages, temperature, maxTokens, signal }) {
    const system = [];
    const contents = [];
    for (const m of messages) {
      if (m.role === 'system') system.push(m.content);
      else contents.push({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      });
    }
    const body = { contents: contents.length ? contents : [{ role: 'user', parts: [{ text: 'Hello' }] }] };
    if (system.length) body.systemInstruction = { parts: [{ text: system.join('\n') }] };
    const gen = {};
    if (temperature !== undefined) gen.temperature = temperature;
    if (maxTokens !== undefined) gen.maxOutputTokens = maxTokens;
    if (Object.keys(gen).length) body.generationConfig = gen;

    const url = `${this.baseUrl}/models/${model || this.chatModel}:generateContent?key=${this._key()}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return { text: parts.map(p => p.text ?? '').join(''), raw: data };
  }

  async ping() {
    return Boolean(this._getApiKey());
  }
}

module.exports = { GeminiProvider };
