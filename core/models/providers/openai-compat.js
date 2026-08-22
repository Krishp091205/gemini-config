'use strict';

const OPENAI_COMPAT_IDS = new Set([
  'openai', 'deepseek', 'qwen', 'kimi', 'openrouter', 'omniroute',
]);

class OpenAICompatProvider {
  constructor({ id, baseUrl, chatModel, getApiKey } = {}) {
    this.id = id;
    this.kind = 'cloud';
    this.baseUrl = (baseUrl || '').replace(/\/$/, '');
    this.chatModel = chatModel;
    this._getApiKey = getApiKey || (() => null);
  }

  _headers() {
    const key = this._getApiKey();
    if (!key) throw new Error(`${this.id}: no API key configured`);
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    };
  }

  async chat({ model, messages, temperature, maxTokens, signal }) {
    const body = {
      model: model || this.chatModel,
      messages,
    };
    if (temperature !== undefined) body.temperature = temperature;
    if (maxTokens !== undefined) body.max_tokens = maxTokens;
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this._headers(),
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(`${this.id} ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return { text: data?.choices?.[0]?.message?.content ?? '', raw: data };
  }

  async ping() {
    return Boolean(this._getApiKey()) && Boolean(this.baseUrl);
  }
}

module.exports = { OpenAICompatProvider, OPENAI_COMPAT_IDS };
