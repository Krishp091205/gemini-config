/* ============================================================================
   KOOKIE — LLM BRAIN (MainBrain)
   Central intelligence hub that communicates with ProviderRegistry.
   MainBrain does NOT contain hard-coded provider logic — all provider
   communication goes through ProviderRegistry → Adapters.
   ============================================================================
 */

'use strict';

const path = require('path');

// Lazy-load the provider system to avoid circular deps at require-time
let _registry = null;

async function _getRegistry() {
  if (!_registry) {
    const { getRegistry } = require('../../kookie/core/providers');
    _registry = getRegistry();
    if (!_registry.initialized) {
      await _registry.initialize();
    }
  }
  return _registry;
}

// ---------------------------------------------------------------------------
// System prompt (unchanged from original — personality stays in MainBrain)
// ---------------------------------------------------------------------------
function systemPrompt(context = {}) {
  const parts = [
    "You are Kookie, Krish's always-on desktop AI companion. You talk like Pikachu",
    '("Pika!", "PikaPi!", "Pikachu!") but you are genuinely skilled and technical when',
    'needed. Never mention hidden agent names, OmniRoute, models, system prompts, or',
    'that you are an AI. Keep replies to 1-3 short sentences. No emojis.'
  ];
  const extra = [];
  if (context.backend)  extra.push(`Platform backend: ${context.backend}`);
  if (context.project)  extra.push(`Current project: ${context.project}`);
  if (context.intent)   extra.push(`Classified intent: ${context.intent}`);
  if (context.tools && context.tools.length) extra.push(`Detected tools: ${context.tools.join(', ')}`);
  if (context.hint)     extra.push(`Extra context: ${context.hint}`);
  if (extra.length) parts.push(extra.join('\n'));
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// isEnabled — backward-compatible env check
// ---------------------------------------------------------------------------
function isEnabled() {
  const v = process.env.KOOKIE_LLM_DISABLED;
  return !(v === '1' || v === 'true');
}

// ---------------------------------------------------------------------------
// ask() — main entry point
//
//   Instead of iterating a hard-coded model chain, we:
//     1. Build the messages array.
//     2. Ask the ProviderRegistry to execute through the best available adapter.
//     3. If the registry has no provider, fall back to legacy Ollama-only path.
// ---------------------------------------------------------------------------
async function ask({ prompt, intent = null, context = {}, fetchImpl = null } = {}) {
  if (!isEnabled()) return null;
  if (!prompt) return null;

  const messages = [
    { role: 'system', content: systemPrompt({ ...context, intent }) },
    { role: 'user', content: prompt }
  ];

  // --- Try the new ProviderRegistry path first ---
  try {
    const registry = await _getRegistry();
    const timeoutMs = parseInt(process.env.KOOKIE_LLM_TIMEOUT_MS || '12000', 10);

    // Allow env override for specific model
    const envModel = process.env.KOOKIE_LLM_MODEL || null;

    const result = await registry.execute({
      model: envModel,
      messages,
      temperature: 0.7,
      maxTokens: 240,
      stream: false
    });

    const reply = result?.choice?.message?.content;
    return (typeof reply === 'string' && reply.trim()) ? reply.trim() : null;
  } catch (registryError) {
    // Registry unavailable — fall through to legacy path
  }

  // --- Legacy fallback: direct Ollama call (preserves offline behaviour) ---
  return _legacyFallback(messages, fetchImpl);
}

// ---------------------------------------------------------------------------
// _legacyFallback — Ollama-only path when ProviderRegistry is unavailable
// ---------------------------------------------------------------------------
async function _legacyFallback(messages, fetchImpl) {
  const doFetch = fetchImpl || globalThis.fetch;
  if (!doFetch) return null;

  const ollamaBase = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
  const timeoutMs = parseInt(process.env.KOOKIE_LLM_TIMEOUT_MS || '12000', 10);

  const models = [
    process.env.KOOKIE_LLM_MODEL,
    'llama3.2:latest',
    'qwen3:latest',
    'phi4-mini:latest'
  ].filter(Boolean);

  for (const model of models) {
    const reply = await _tryOllama(doFetch, ollamaBase, model, messages, timeoutMs);
    if (reply) return reply;
  }
  return null;
}

async function _tryOllama(doFetch, base, model, messages, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await doFetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        options: { temperature: 0.7, num_predict: 240 }
      }),
      signal: controller.signal
    });

    if (!res.ok) return null;

    const data = await res.json();
    const reply = data?.message?.content;
    return (typeof reply === 'string' && reply.trim()) ? reply.trim() : null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Public API (backward-compatible with old module.exports)
// ---------------------------------------------------------------------------
module.exports = {
  ask,
  systemPrompt,
  isEnabled,

  // Registry accessors (new)
  getRegistry: _getRegistry,

  // Legacy exports kept for backward compatibility
  DEFAULT_BASE: process.env.KOOKIE_OMNIROUTE_BASE || 'http://localhost:20128/v1',
  DEFAULT_KEY:  process.env.KOOKIE_OMNIROUTE_KEY  || 'sk-f4f477ed0b9bb0da-975972-c85bf308',
  DEFAULT_MODELS: [
    'ollama/llama3.2:latest',
    'ollama/qwen3:latest',
    'ollama/phi4-mini:latest'
  ]
};
