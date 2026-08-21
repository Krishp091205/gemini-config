/**
 * ============================================================================
 * UNIVERSAL NATIVE PROVIDER ARCHITECTURE — Test Suite
 * Tests for ProviderRegistry, ModelRegistry, CapabilityRegistry,
 * AuthenticationManager, ProviderHealthManager, and all Adapters
 * ============================================================================
 */

'use strict';

const assert = require('assert');
const {
  NativeAIProvider,
  ProviderStatus,
  ModelCapability,
  ProviderRegistry,
  ModelRegistry,
  CapabilityRegistry,
  AuthenticationManager,
  ProviderHealthManager,
  OllamaAdapter,
  OpenAIAdapter,
  ClaudeAdapter,
  GeminiAdapter,
  DeepSeekAdapter,
  QwenAdapter,
  KimiAdapter,
  OpenRouterAdapter,
  OmniRouteAdapter,
  createProvider,
  getAvailableAdapters
} = require('../index');

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, error: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`    ${err.message}`);
  }
}

async function asyncTest(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, error: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`    ${err.message}`);
  }
}

async function run() {
  // ============================================================================
  // 1. NativeAIProvider (Base Class)
  // ============================================================================
  console.log('\n=== NativeAIProvider (Base Class) ===');

  test('cannot instantiate NativeAIProvider directly', () => {
    try {
      new NativeAIProvider();
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('abstract class'));
    }
  });

  test('ProviderStatus enum has all statuses', () => {
    assert.strictEqual(ProviderStatus.UNKNOWN, 'unknown');
    assert.strictEqual(ProviderStatus.DETECTING, 'detecting');
    assert.strictEqual(ProviderStatus.READY, 'ready');
    assert.strictEqual(ProviderStatus.DEGRADED, 'degraded');
    assert.strictEqual(ProviderStatus.UNAVAILABLE, 'unavailable');
    assert.strictEqual(ProviderStatus.ERROR, 'error');
  });

  test('ModelCapability enum has all capabilities', () => {
    assert.strictEqual(ModelCapability.COMPLETION, 'completion');
    assert.strictEqual(ModelCapability.STREAMING, 'streaming');
    assert.strictEqual(ModelCapability.VISION, 'vision');
    assert.strictEqual(ModelCapability.TOOLS, 'tools');
    assert.strictEqual(ModelCapability.EMBEDDINGS, 'embeddings');
  });

  // ============================================================================
  // 2. ProviderRegistry
  // ============================================================================
  console.log('\n=== ProviderRegistry ===');

  await asyncTest('ProviderRegistry can be instantiated', async () => {
    const registry = new ProviderRegistry();
    assert.ok(registry);
    assert.strictEqual(registry.initialized, false);
  });

  await asyncTest('ProviderRegistry registers providers', async () => {
    const registry = new ProviderRegistry();
    const adapter = new OllamaAdapter();
    registry.registerProvider(adapter);
    assert.ok(registry.getProvider('ollama'));
    assert.strictEqual(registry.getProvider('ollama').name, 'Ollama (Local)');
  });

  await asyncTest('ProviderRegistry unregisters providers', async () => {
    const registry = new ProviderRegistry();
    const adapter = new OllamaAdapter();
    registry.registerProvider(adapter);
    const result = registry.unregisterProvider('ollama');
    assert.strictEqual(result, true);
    assert.strictEqual(registry.getProvider('ollama'), undefined);
  });

  await asyncTest('ProviderRegistry gets available providers', async () => {
    const registry = new ProviderRegistry();
    const adapter = new OllamaAdapter();
    adapter.setStatus(ProviderStatus.READY);
    registry.registerProvider(adapter);
    const available = registry.getAvailableProviders();
    assert.strictEqual(available.length, 1);
  });

  await asyncTest('ProviderRegistry gets providers by capability', async () => {
    const registry = new ProviderRegistry();
    const adapter = new OllamaAdapter();
    adapter.addCapability(ModelCapability.COMPLETION);
    adapter.setStatus(ProviderStatus.READY);
    registry.registerProvider(adapter);
    const providers = registry.getProvidersByCapability(ModelCapability.COMPLETION);
    assert.ok(providers.length >= 1);
  });

  await asyncTest('ProviderRegistry selectProvider finds provider with model', async () => {
    const registry = new ProviderRegistry();
    const adapter = new OllamaAdapter();
    adapter.addModel({ id: 'test-model', name: 'Test Model' });
    adapter.setStatus(ProviderStatus.READY);
    registry.registerProvider(adapter);
    const selected = registry.selectProvider('test-model');
    assert.ok(selected);
    assert.strictEqual(selected.id, 'ollama');
  });

  await asyncTest('ProviderRegistry getStatus returns status object', async () => {
    const registry = new ProviderRegistry();
    const status = await registry.getStatus();
    assert.ok(status.initialized !== undefined);
    assert.ok(status.providerCount !== undefined);
    assert.ok(Array.isArray(status.providers));
  });

  // ============================================================================
  // 3. ModelRegistry
  // ============================================================================
  console.log('\n=== ModelRegistry ===');

  await asyncTest('ModelRegistry registers models', async () => {
    const modelReg = new ModelRegistry();
    const model = modelReg.registerModel(
      { id: 'test-model', name: 'Test Model', capabilities: ['completion'] },
      'test-provider'
    );
    assert.ok(model);
    assert.strictEqual(model.provider, 'test-provider');
    assert.strictEqual(modelReg.getAllModels().length, 1);
  });

  await asyncTest('ModelRegistry unregisters models', async () => {
    const modelReg = new ModelRegistry();
    modelReg.registerModel({ id: 'test-model', name: 'Test Model' }, 'provider');
    const result = modelReg.unregisterModel('provider/test-model');
    assert.strictEqual(result, true);
    assert.strictEqual(modelReg.getAllModels().length, 0);
  });

  await asyncTest('ModelRegistry gets models by provider', async () => {
    const modelReg = new ModelRegistry();
    modelReg.registerModel({ id: 'm1', name: 'Model 1' }, 'p1');
    modelReg.registerModel({ id: 'm2', name: 'Model 2' }, 'p1');
    modelReg.registerModel({ id: 'm3', name: 'Model 3' }, 'p2');
    const p1Models = modelReg.getModelsByProvider('p1');
    assert.strictEqual(p1Models.length, 2);
  });

  await asyncTest('ModelRegistry gets models by capability', async () => {
    const modelReg = new ModelRegistry();
    modelReg.registerModel({ id: 'm1', capabilities: ['completion', 'streaming'] }, 'p1');
    modelReg.registerModel({ id: 'm2', capabilities: ['completion'] }, 'p1');
    const streamingModels = modelReg.getModelsByCapability('streaming');
    assert.strictEqual(streamingModels.length, 1);
  });

  await asyncTest('ModelRegistry search works', async () => {
    const modelReg = new ModelRegistry();
    modelReg.registerModel({ id: 'gpt-4', name: 'GPT-4' }, 'openai');
    modelReg.registerModel({ id: 'claude-3', name: 'Claude 3' }, 'anthropic');
    const results = modelReg.searchModels('gpt');
    assert.strictEqual(results.length, 1);
    assert.strictEqual(results[0].id, 'gpt-4');
  });

  await asyncTest('ModelRegistry aliases work', async () => {
    const modelReg = new ModelRegistry();
    modelReg.registerModel({ id: 'gpt-4', name: 'GPT-4' }, 'openai');
    modelReg.setAlias('fast', 'openai/gpt-4');
    const model = modelReg.getModelByAlias('fast');
    assert.ok(model);
    assert.strictEqual(model.id, 'gpt-4');
  });

  await asyncTest('ModelRegistry filterModels works', async () => {
    const modelReg = new ModelRegistry();
    modelReg.registerModel({ id: 'm1', contextLength: 8192 }, 'p1');
    modelReg.registerModel({ id: 'm2', contextLength: 128000 }, 'p1');
    const filtered = modelReg.filterModels({ minContextLength: 100000 });
    assert.strictEqual(filtered.length, 1);
    assert.strictEqual(filtered[0].id, 'm2');
  });

  await asyncTest('ModelRegistry getStats works', async () => {
    const modelReg = new ModelRegistry();
    modelReg.registerModel({ id: 'm1', capabilities: ['completion'] }, 'p1');
    const stats = modelReg.getStats();
    assert.strictEqual(stats.totalModels, 1);
    assert.strictEqual(stats.providerCount, 1);
  });

  // ============================================================================
  // 4. CapabilityRegistry
  // ============================================================================
  console.log('\n=== CapabilityRegistry ===');

  await asyncTest('CapabilityRegistry registers capabilities', async () => {
    const capReg = new CapabilityRegistry();
    capReg.registerCapability('provider1', 'completion');
    const caps = capReg.getProviderCapabilities('provider1');
    assert.strictEqual(caps.length, 1);
    assert.strictEqual(caps[0].name, 'completion');
  });

  await asyncTest('CapabilityRegistry gets providers by capability', async () => {
    const capReg = new CapabilityRegistry();
    capReg.registerCapability('p1', 'completion');
    capReg.registerCapability('p2', 'completion');
    const providers = capReg.getCapabilityProviders('completion');
    assert.strictEqual(providers.length, 2);
  });

  await asyncTest('CapabilityRegistry hasCapability works', async () => {
    const capReg = new CapabilityRegistry();
    capReg.registerCapability('p1', 'streaming');
    assert.strictEqual(capReg.hasCapability('p1', 'streaming'), true);
    assert.strictEqual(capReg.hasCapability('p1', 'vision'), false);
  });

  await asyncTest('CapabilityRegistry enable/disable works', async () => {
    const capReg = new CapabilityRegistry();
    capReg.registerCapability('p1', 'tools');
    capReg.disableCapability('p1', 'tools');
    assert.strictEqual(capReg.hasCapability('p1', 'tools'), false);
    capReg.enableCapability('p1', 'tools');
    assert.strictEqual(capReg.hasCapability('p1', 'tools'), true);
  });

  await asyncTest('CapabilityRegistry getStats works', async () => {
    const capReg = new CapabilityRegistry();
    capReg.registerCapability('p1', 'completion');
    capReg.registerCapability('p1', 'streaming');
    capReg.registerCapability('p2', 'completion');
    const stats = capReg.getStats();
    assert.strictEqual(stats.uniqueCapabilities, 2);
    assert.strictEqual(stats.providerCount, 2);
  });

  // ============================================================================
  // 5. AuthenticationManager
  // ============================================================================
  console.log('\n=== AuthenticationManager ===');

  await asyncTest('AuthenticationManager stores credentials', async () => {
    const auth = new AuthenticationManager();
    auth.storeCredentials('openai', { apiKey: 'sk-test123' });
    const creds = auth.getCredentials('openai');
    assert.ok(creds);
    assert.strictEqual(creds.apiKey, 'sk-test123');
  });

  await asyncTest('AuthenticationManager registers strategies', async () => {
    const auth = new AuthenticationManager();
    const strategy = {
      authenticate: async () => ({ success: true, token: 'test-token' })
    };
    auth.registerStrategy('test-provider', strategy);
    assert.ok(auth.authStrategies.has('test-provider'));
  });

  await asyncTest('AuthenticationManager authenticates', async () => {
    const auth = new AuthenticationManager();
    const strategy = {
      authenticate: async () => ({ success: true, token: 'test-token' })
    };
    auth.registerStrategy('test-provider', strategy);
    const result = await auth.authenticate('test-provider');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.token, 'test-token');
  });

  await asyncTest('AuthenticationManager isAuthenticated works', async () => {
    const auth = new AuthenticationManager();
    const strategy = {
      authenticate: async () => ({ success: true, token: 'test-token' })
    };
    auth.registerStrategy('test-provider', strategy);
    assert.strictEqual(auth.isAuthenticated('test-provider'), false);
    await auth.authenticate('test-provider');
    assert.strictEqual(auth.isAuthenticated('test-provider'), true);
  });

  await asyncTest('AuthenticationManager getAuthStatus works', async () => {
    const auth = new AuthenticationManager();
    const strategy = { authenticate: async () => ({ success: true }) };
    auth.registerStrategy('p1', strategy);
    const status = auth.getAuthStatus();
    assert.ok(status.p1);
    assert.strictEqual(status.p1.hasStrategy, true);
  });

  await asyncTest('AuthenticationManager isSensitiveField works', async () => {
    const auth = new AuthenticationManager();
    assert.strictEqual(auth.isSensitiveField('apiKey'), true);
    assert.strictEqual(auth.isSensitiveField('secret'), true);
    assert.strictEqual(auth.isSensitiveField('token'), true);
    assert.strictEqual(auth.isSensitiveField('name'), false);
  });

  await asyncTest('AuthenticationManager clear works', async () => {
    const auth = new AuthenticationManager();
    auth.storeCredentials('p1', { apiKey: 'test' });
    auth.clear();
    assert.strictEqual(auth.getCredentials('p1'), null);
  });

  // ============================================================================
  // 6. ProviderHealthManager
  // ============================================================================
  console.log('\n=== ProviderHealthManager ===');

  await asyncTest('ProviderHealthManager records health', async () => {
    const hm = new ProviderHealthManager();
    hm.recordHealth({
      provider: 'p1',
      timestamp: new Date(),
      healthy: true,
      latency: 100,
      details: {},
      error: null
    });
    const history = hm.getHealthHistory('p1');
    assert.strictEqual(history.length, 1);
    assert.strictEqual(history[0].healthy, true);
  });

  await asyncTest('ProviderHealthManager getHealthStats works', async () => {
    const hm = new ProviderHealthManager();
    hm.recordHealth({ provider: 'p1', timestamp: new Date(), healthy: true, latency: 100 });
    hm.recordHealth({ provider: 'p1', timestamp: new Date(), healthy: true, latency: 200 });
    hm.recordHealth({ provider: 'p1', timestamp: new Date(), healthy: false, latency: 500 });
    const stats = hm.getHealthStats('p1');
    assert.strictEqual(stats.totalChecks, 3);
    assert.strictEqual(stats.healthyChecks, 2);
    assert.strictEqual(stats.unhealthyChecks, 1);
    assert.ok(stats.avgLatency > 0);
  });

  await asyncTest('ProviderHealthManager getSystemHealth works', async () => {
    const hm = new ProviderHealthManager();
    hm.recordHealth({ provider: 'p1', timestamp: new Date(), healthy: true, latency: 50 });
    hm.recordHealth({ provider: 'p2', timestamp: new Date(), healthy: false, latency: 5000 });
    const systemHealth = hm.getSystemHealth();
    assert.strictEqual(systemHealth.totalProviders, 2);
    assert.strictEqual(systemHealth.healthyCount, 1);
    assert.strictEqual(systemHealth.unhealthyCount, 1);
  });

  await asyncTest('ProviderHealthManager alerts work', async () => {
    const hm = new ProviderHealthManager();
    hm.addAlert({ type: 'test', provider: 'p1', message: 'Test alert', severity: 'warning', timestamp: new Date() });
    const alerts = hm.getAlerts();
    assert.strictEqual(alerts.length, 1);
    hm.clearAlerts();
    assert.strictEqual(hm.getAlerts().length, 0);
  });

  await asyncTest('ProviderHealthManager threshold detection works', async () => {
    const hm = new ProviderHealthManager();
    const alertsBefore = hm.getAlerts().length;
    hm.recordHealth({ provider: 'p1', timestamp: new Date(), healthy: false, latency: 6000, error: 'timeout' });
    const alertsAfter = hm.getAlerts().length;
    assert.ok(alertsAfter > alertsBefore);
  });

  // ============================================================================
  // 7. Adapter Instantiation
  // ============================================================================
  console.log('\n=== Adapter Instantiation ===');

  test('OllamaAdapter instantiates correctly', () => {
    const a = new OllamaAdapter();
    assert.strictEqual(a.id, 'ollama');
    assert.strictEqual(a.name, 'Ollama (Local)');
  });

  test('OpenAIAdapter instantiates correctly', () => {
    const a = new OpenAIAdapter();
    assert.strictEqual(a.id, 'openai');
    assert.strictEqual(a.name, 'OpenAI');
  });

  test('ClaudeAdapter instantiates correctly', () => {
    const a = new ClaudeAdapter();
    assert.strictEqual(a.id, 'claude');
    assert.strictEqual(a.name, 'Anthropic Claude');
  });

  test('GeminiAdapter instantiates correctly', () => {
    const a = new GeminiAdapter();
    assert.strictEqual(a.id, 'gemini');
    assert.strictEqual(a.name, 'Google Gemini');
  });

  test('DeepSeekAdapter instantiates correctly', () => {
    const a = new DeepSeekAdapter();
    assert.strictEqual(a.id, 'deepseek');
    assert.strictEqual(a.name, 'DeepSeek');
  });

  test('QwenAdapter instantiates correctly', () => {
    const a = new QwenAdapter();
    assert.strictEqual(a.id, 'qwen');
    assert.strictEqual(a.name, 'Alibaba Qwen');
  });

  test('KimiAdapter instantiates correctly', () => {
    const a = new KimiAdapter();
    assert.strictEqual(a.id, 'kimi');
    assert.strictEqual(a.name, 'Moonshot Kimi');
  });

  test('OpenRouterAdapter instantiates correctly', () => {
    const a = new OpenRouterAdapter();
    assert.strictEqual(a.id, 'openrouter');
    assert.strictEqual(a.name, 'OpenRouter');
  });

  test('OmniRouteAdapter instantiates correctly', () => {
    const a = new OmniRouteAdapter();
    assert.strictEqual(a.id, 'omniroute');
    assert.strictEqual(a.name, 'OmniRoute');
  });

  // ============================================================================
  // 8. createProvider helper
  // ============================================================================
  console.log('\n=== createProvider Helper ===');

  test('createProvider creates OllamaAdapter', () => {
    const p = createProvider('ollama');
    assert.ok(p instanceof OllamaAdapter);
  });

  test('createProvider creates OpenAIAdapter', () => {
    const p = createProvider('openai');
    assert.ok(p instanceof OpenAIAdapter);
  });

  test('createProvider throws for unknown provider', () => {
    try {
      createProvider('nonexistent');
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('Unknown provider'));
    }
  });

  test('getAvailableAdapters returns all adapter IDs', () => {
    const adapters = getAvailableAdapters();
    assert.ok(adapters.includes('ollama'));
    assert.ok(adapters.includes('openai'));
    assert.ok(adapters.includes('claude'));
    assert.ok(adapters.includes('gemini'));
    assert.ok(adapters.includes('deepseek'));
    assert.ok(adapters.includes('qwen'));
    assert.ok(adapters.includes('kimi'));
    assert.ok(adapters.includes('openrouter'));
    assert.ok(adapters.includes('omniroute'));
    assert.strictEqual(adapters.length, 9);
  });

  // ============================================================================
  // 9. Adapter capabilities()
  // ============================================================================
  console.log('\n=== Adapter Capabilities ===');

  await asyncTest('OllamaAdapter capabilities returns expected caps', async () => {
    const a = new OllamaAdapter();
    const caps = await a.getCapabilities();
    assert.ok(caps.supported.includes(ModelCapability.COMPLETION));
    assert.ok(caps.supported.includes(ModelCapability.STREAMING));
    assert.ok(caps.supported.includes(ModelCapability.TOOLS));
  });

  await asyncTest('OpenAIAdapter capabilities returns expected caps', async () => {
    const a = new OpenAIAdapter();
    const caps = await a.getCapabilities();
    assert.ok(caps.supported.includes(ModelCapability.COMPLETION));
    assert.ok(caps.supported.includes(ModelCapability.STREAMING));
    assert.ok(caps.supported.includes(ModelCapability.JSON_MODE));
    assert.ok(typeof caps.limits === 'object');
  });

  await asyncTest('ClaudeAdapter capabilities returns expected caps', async () => {
    const a = new ClaudeAdapter();
    const caps = await a.getCapabilities();
    assert.ok(caps.supported.includes(ModelCapability.COMPLETION));
    assert.ok(caps.supported.includes(ModelCapability.STREAMING));
    assert.ok(caps.supported.includes(ModelCapability.TOOLS));
    assert.ok(typeof caps.limits === 'object');
  });

  // ============================================================================
  // 10. Integration: ProviderRegistry + Adapters
  // ============================================================================
  console.log('\n=== Integration: Registry + Adapters ===');

  await asyncTest('Registry initializes and detects Ollama (local)', async () => {
    const registry = new ProviderRegistry();
    const ollama = new OllamaAdapter();
    registry.registerProvider(ollama);
    
    const result = await ollama.detect();
    
    if (result.available) {
      // Note: detect() returns available=true but doesn't set status
      // Status is set by ProviderRegistry.detectAllProviders()
      assert.ok(ollama.models.size > 0);
      console.log(`    (Ollama detected with ${ollama.models.size} models)`);
    } else {
      // Ollama not available on this system - this is expected
      console.log('    (Ollama not running — this is expected in CI/test environments)');
      assert.ok(true); // Pass the test gracefully
    }
  });

  await asyncTest('Registry can list models from detected providers', async () => {
    const registry = new ProviderRegistry();
    const ollama = new OllamaAdapter();
    registry.registerProvider(ollama);
    await ollama.detect();
    
    const models = await ollama.listModels();
    assert.ok(Array.isArray(models));
    if (models.length > 0) {
      assert.ok(models[0].id);
      assert.ok(models[0].provider);
    }
  });

  // ============================================================================
  // 11. MainBrain integration
  // ============================================================================
  console.log('\n=== MainBrain Integration ===');

  await asyncTest('MainBrain exports backward-compatible API', async () => {
    const brain = require('../../../../kookie-desktop/agents/llm_brain');
    assert.strictEqual(typeof brain.ask, 'function');
    assert.strictEqual(typeof brain.systemPrompt, 'function');
    assert.strictEqual(typeof brain.isEnabled, 'function');
    assert.ok(Array.isArray(brain.DEFAULT_MODELS));
    assert.ok(brain.DEFAULT_BASE);
  });

  await asyncTest('MainBrain systemPrompt generates valid prompt', async () => {
    const brain = require('../../../../kookie-desktop/agents/llm_brain');
    const prompt = brain.systemPrompt({ intent: 'GREET', backend: 'windows' });
    assert.ok(prompt.includes('Kookie'));
    assert.ok(prompt.includes('GREET'));
    assert.ok(prompt.includes('windows'));
  });

  await asyncTest('MainBrain isEnabled respects env var', async () => {
    const brain = require('../../../../kookie-desktop/agents/llm_brain');
    const original = process.env.KOOKIE_LLM_DISABLED;
    
    process.env.KOOKIE_LLM_DISABLED = '1';
    assert.strictEqual(brain.isEnabled(), false);
    
    process.env.KOOKIE_LLM_DISABLED = '';
    assert.strictEqual(brain.isEnabled(), true);
    
    if (original !== undefined) process.env.KOOKIE_LLM_DISABLED = original;
  });

  await asyncTest('MainBrain getRegistry returns ProviderRegistry', async () => {
    const brain = require('../../../../kookie-desktop/agents/llm_brain');
    const registry = await brain.getRegistry();
    assert.ok(registry);
    assert.ok(typeof registry.execute === 'function');
    assert.ok(typeof registry.getAllProviders === 'function');
  });

  // ============================================================================
  // SUMMARY
  // ============================================================================
  console.log('\n' + '='.repeat(60));
  console.log(`RESULTS: ${passed} passed, ${failed} failed`);
  console.log('='.repeat(60));

  if (failures.length > 0) {
    console.log('\nFailed tests:');
    for (const f of failures) {
      console.log(`  ✗ ${f.name}: ${f.error}`);
    }
  }

  process.exit(failed > 0 ? 1 : 0);
}

run().catch(err => {
  console.error('Test runner error:', err);
  process.exit(1);
});
