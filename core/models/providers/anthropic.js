'use strict';

class AnthropicProvider {
  constructor({ id = 'anthropic', baseUrl, chatModel, getApiKey } = {}) {
    this.id = id;
    this.kind = 'cloud';
    this.baseUrl = (baseUrl || 'https://api.anthropic.com').replace(/\/$/, '');
    this.chatModel = chatModel;
    this._getApiKey = getApiKey || (() => null);
  }

  _headers() {
    const key = this._getApiKey();
    if (!key) throw new Error('anthropic: no API key configured');
    return {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    };
  }

  async chat({ model, messages, temperature, maxTokens = 1024, signal }) {
    const system = [];
    const convo = [];
    for (const m of messages) {
      if (m.role === 'system') system.push(m.content);
      else convo.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
    }
    const body = {
      model: model || this.chatModel,
      max_tokens: maxTokens,
      messages: convo.length ? convo : [{ role: 'user', content: 'Hello' }],
    };
    if (system.length) body.system = system.join('\n');
    if (temperature !== undefined) body.temperature = temperature;
    const res = await fetch(`${this.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: this._headers(),
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return { text: data?.content?.map(p => p.text ?? '').join('') ?? '', raw: data };
  }

  async ping() {
    return Boolean(this._getApiKey());
  }
}

module.exports = { AnthropicProvider };
