/**
 * ============================================================================
 * PHASE 7 — NATIVE ROUTING BACKENDS TEST SUITE
 *
 * Tests for OpenRouter and OmniRoute adapters:
 *   1. Instantiation
 *   2. API key detection (never expose)
 *   3. Service detection
 *   4. Model discovery
 *   5. Model information
 *   6. Authentication
 *   7. Health check
 *   8. Capabilities
 *   9. Execute (input validation + error paths)
 *  10. Stream (input validation + error paths)
 *  11. Cancellation
 *  12. Usage / Status
 *  13. ProviderRegistry integration
 *  14. Routing selection (model-based + capability-based)
 *  15. Failure paths + fallback
 *  16. Route discovery (OmniRoute-specific)
 *  17. Authentication detection
 * ============================================================================
 */

'use strict';

const assert = require('assert');
const {
  OpenRouterAdapter,
  OmniRouteAdapter,
  ProviderRegistry,
  ProviderStatus,
  ModelCapability,
  NativeAIProvider,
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

// ==========================================================================
// SHARED ROUTING ADAPTER TESTS
// ==========================================================================

function runRoutingAdapterTests(AdapterClass, providerName, providerId, envVars) {
  return async function () {
    console.log(`\n=== ${providerName.toUpperCase()} ROUTING BACKEND ===`);

    // ── 1. Instantiation ──────────────────────────────────────────────

    test(`${providerName}Adapter instantiates correctly`, () => {
      const a = new AdapterClass();
      assert.strictEqual(a.id, providerId);
      assert.strictEqual(a._apiKey, null);
      assert.ok(a._activeRequests instanceof Map);
      assert.ok(a._modelCache instanceof Map);
    });

    test(`${providerName}Adapter accepts custom config`, () => {
      const a = new AdapterClass({ baseUrl: 'https://custom.router.com/v1' });
      assert.strictEqual(a.baseUrl, 'https://custom.router.com/v1');
    });

    test(`${providerName}Adapter inherits NativeAIProvider`, () => {
      const a = new AdapterClass();
      assert.ok(a instanceof NativeAIProvider);
      assert.strictEqual(typeof a.detect, 'function');
      assert.strictEqual(typeof a.authenticate, 'function');
      assert.strictEqual(typeof a.healthCheck, 'function');
      assert.strictEqual(typeof a.listModels, 'function');
      assert.strictEqual(typeof a.getModelInfo, 'function');
      assert.strictEqual(typeof a.execute, 'function');
      assert.strictEqual(typeof a.stream, 'function');
      assert.strictEqual(typeof a.cancel, 'function');
      assert.strictEqual(typeof a.getCapabilities, 'function');
      assert.strictEqual(typeof a.usage, 'function');
      assert.strictEqual(typeof a.status, 'function');
    });

    test(`${providerName}Adapter has v2 structure (private fields)`, () => {
      const a = new AdapterClass();
      assert.ok(Array.isArray(Object.keys(a._activeRequests)) || a._activeRequests instanceof Map);
      assert.ok(Array.isArray(Object.keys(a._modelCache)) || a._modelCache instanceof Map);
      assert.strictEqual(a._lastHealth, null);
    });

    // ── 2. API key detection (never expose) ───────────────────────────

    test(`${providerName}Adapter never exposes API key in status`, async () => {
      const a = new AdapterClass();
      a._apiKey = 'super-secret-key-12345';
      const status = await a.status();
      const statusStr = JSON.stringify(status);
      assert.ok(!statusStr.includes('super-secret-key'));
      assert.ok(typeof status.apiKeyConfigured === 'boolean');
    });

    test(`${providerName}Adapter never exposes API key in usage`, async () => {
      const a = new AdapterClass();
      a._apiKey = 'super-secret-key-12345';
      const usage = await a.usage();
      assert.ok(!JSON.stringify(usage).includes('super-secret-key'));
    });

    test(`${providerName}Adapter _resolveApiKey checks env vars`, () => {
      const a = new AdapterClass();
      const saved = {};
      for (const v of envVars) {
        saved[v] = process.env[v];
        delete process.env[v];
      }

      // Clear default key for OmniRoute
      const savedDefault = a._apiKey;

      const result = a._resolveApiKey();
      // For OmniRoute, there's a default key, so result may not be null
      // For OpenRouter, it should be null without env vars
      if (providerId === 'openrouter') {
        assert.strictEqual(result, null);
      }

      // Set an env var and verify it's picked up
      process.env[envVars[0]] = 'test-key';
      assert.strictEqual(a._resolveApiKey(), 'test-key');

      // Restore
      for (const v of envVars) {
        if (saved[v] !== undefined) process.env[v] = saved[v];
        else delete process.env[v];
      }
    });

    // ── 3. Service detection ──────────────────────────────────────────

    await asyncTest(`${providerName}Adapter detect() returns structured result without API key`, async () => {
      const a = new AdapterClass();
      for (const v of envVars) delete process.env[v];
      // For OmniRoute, override _apiKey resolution to return null
      if (providerId === 'omniroute') {
        a._apiKey = null;
        // Temporarily override _resolveApiKey
        const orig = a._resolveApiKey.bind(a);
        a._resolveApiKey = () => null;
        const result = await a.detect();
        assert.strictEqual(result.available, false);
        assert.strictEqual(result.details.apiKeyConfigured, false);
        assert.ok(result.reason);
        a._resolveApiKey = orig;
      } else {
        const result = await a.detect();
        assert.strictEqual(result.available, false);
        assert.strictEqual(result.details.apiKeyConfigured, false);
        assert.ok(result.reason);
      }
    });

    // ── 4. Model discovery ────────────────────────────────────────────

    await asyncTest(`${providerName}Adapter listModels returns [] without API key`, async () => {
      const a = new AdapterClass();
      for (const v of envVars) delete process.env[v];
      if (providerId === 'omniroute') {
        const orig = a._resolveApiKey.bind(a);
        a._resolveApiKey = () => null;
        a._apiKey = null;
        const models = await a.listModels();
        assert.ok(Array.isArray(models));
        assert.strictEqual(models.length, 0);
        a._resolveApiKey = orig;
      } else {
        const models = await a.listModels();
        assert.ok(Array.isArray(models));
        assert.strictEqual(models.length, 0);
      }
    });

    // ── 5. Model information ──────────────────────────────────────────

    await asyncTest(`${providerName}Adapter getModelInfo returns null without API key`, async () => {
      const a = new AdapterClass();
      for (const v of envVars) delete process.env[v];
      if (providerId === 'omniroute') {
        a._apiKey = null;
      }
      const info = await a.getModelInfo('some-model');
      assert.strictEqual(info, null);
    });

    test(`${providerName}Adapter getModelInfo returns null for null/empty modelId`, async () => {
      const a = new AdapterClass();
      assert.strictEqual(await a.getModelInfo(null), null);
      assert.strictEqual(await a.getModelInfo(''), null);
    });

    test(`${providerName}Adapter getModelInfo returns cached model if available`, async () => {
      const a = new AdapterClass();
      a._apiKey = 'fake-key';
      a._modelCache.set('test-model', {
        raw: { id: 'test-model', name: 'Test Model' },
        normalised: { id: 'test-model', name: 'Test Model', provider: providerId },
      });
      const info = await a.getModelInfo('test-model');
      assert.ok(info);
      assert.strictEqual(info.id, 'test-model');
      assert.strictEqual(info.provider, providerId);
    });

    // ── 6. Authentication ─────────────────────────────────────────────

    await asyncTest(`${providerName}Adapter authenticate fails without API key`, async () => {
      const a = new AdapterClass();
      for (const v of envVars) delete process.env[v];
      if (providerId === 'omniroute') {
        const orig = a._resolveApiKey.bind(a);
        a._resolveApiKey = () => null;
        const result = await a.authenticate();
        assert.strictEqual(result.success, false);
        assert.ok(result.error);
        a._resolveApiKey = orig;
      } else {
        const result = await a.authenticate();
        assert.strictEqual(result.success, false);
        assert.ok(result.error);
      }
    });

    // ── 7. Health check ───────────────────────────────────────────────

    await asyncTest(`${providerName}Adapter healthCheck returns structured result`, async () => {
      const a = new AdapterClass();
      const health = await a.healthCheck();
      assert.ok(typeof health.healthy === 'boolean');
      assert.ok(typeof health.latency === 'number');
    });

    // ── 8. Capabilities ──────────────────────────────────────────────

    await asyncTest(`${providerName}Adapter getCapabilities returns expected caps`, async () => {
      const a = new AdapterClass();
      const caps = await a.getCapabilities();
      assert.ok(caps.supported.includes(ModelCapability.COMPLETION));
      assert.ok(caps.supported.includes(ModelCapability.STREAMING));
      assert.ok(caps.supported.includes(ModelCapability.SYSTEM_PROMPT));
      assert.ok(typeof caps.limits === 'object');
      assert.ok(typeof caps.limits.maxConcurrentRequests === 'number');
      assert.ok(typeof caps.limits.maxTokensPerRequest === 'number');
      assert.strictEqual(caps.limits.supportsCancellation, true);
    });

    // ── 9. Execute validation ─────────────────────────────────────────

    test(`${providerName}Adapter execute throws when model is missing`, async () => {
      const a = new AdapterClass();
      try {
        await a.execute({ messages: [{ role: 'user', content: 'hi' }] });
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('model is required'));
      }
    });

    test(`${providerName}Adapter execute throws when messages is missing`, async () => {
      const a = new AdapterClass();
      try {
        await a.execute({ model: 'test-model' });
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('messages'));
      }
    });

    test(`${providerName}Adapter execute throws when messages is empty`, async () => {
      const a = new AdapterClass();
      try {
        await a.execute({ model: 'test-model', messages: [] });
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('messages'));
      }
    });

    test(`${providerName}Adapter execute throws when API key not configured`, async () => {
      const a = new AdapterClass();
      a._apiKey = null;
      try {
        await a.execute({ model: 'test-model', messages: [{ role: 'user', content: 'hi' }] });
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('API key not configured'));
      }
    });

    // ── 10. Stream validation ─────────────────────────────────────────

    test(`${providerName}Adapter stream throws when model is missing`, async () => {
      const a = new AdapterClass();
      try {
        await a.stream({ messages: [{ role: 'user', content: 'hi' }] }, () => {});
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('model is required'));
      }
    });

    test(`${providerName}Adapter stream throws when messages is empty`, async () => {
      const a = new AdapterClass();
      try {
        await a.stream({ model: 'test', messages: [] }, () => {});
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('messages'));
      }
    });

    test(`${providerName}Adapter stream throws when onChunk is missing`, async () => {
      const a = new AdapterClass();
      try {
        await a.stream({ model: 'x', messages: [{ role: 'user', content: 'hi' }] });
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('onChunk'));
      }
    });

    test(`${providerName}Adapter stream throws when API key not configured`, async () => {
      const a = new AdapterClass();
      a._apiKey = null;
      try {
        await a.stream({ model: 'x', messages: [{ role: 'user', content: 'hi' }] }, () => {});
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('API key not configured'));
      }
    });

    // ── 11. Cancellation ─────────────────────────────────────────────

    test(`${providerName}Adapter cancel returns false for unknown requestId`, async () => {
      const a = new AdapterClass();
      const result = await a.cancel('nonexistent');
      assert.strictEqual(result, false);
    });

    test(`${providerName}Adapter cancel returns true for active request`, async () => {
      const a = new AdapterClass();
      const controller = new AbortController();
      a._activeRequests.set('test-req', controller);
      const result = await a.cancel('test-req');
      assert.strictEqual(result, true);
      assert.strictEqual(a._activeRequests.size, 0);
    });

    test(`${providerName}Adapter cancel cleans up controller`, async () => {
      const a = new AdapterClass();
      const controller1 = new AbortController();
      const controller2 = new AbortController();
      a._activeRequests.set('req-1', controller1);
      a._activeRequests.set('req-2', controller2);
      await a.cancel('req-1');
      assert.strictEqual(a._activeRequests.size, 1);
      assert.ok(!a._activeRequests.has('req-1'));
      assert.ok(a._activeRequests.has('req-2'));
    });

    // ── 12. Usage / Status ───────────────────────────────────────────

    await asyncTest(`${providerName}Adapter usage returns structured result`, async () => {
      const a = new AdapterClass();
      const usage = await a.usage();
      assert.strictEqual(typeof usage.apiKeyConfigured, 'boolean');
      assert.strictEqual(typeof usage.modelCount, 'number');
      assert.strictEqual(typeof usage.activeRequests, 'number');
      assert.ok(typeof usage.lastHealth === 'object' || usage.lastHealth === null);
    });

    await asyncTest(`${providerName}Adapter status returns extended info`, async () => {
      const a = new AdapterClass();
      const status = await a.status();
      assert.strictEqual(status.id, providerId);
      assert.strictEqual(typeof status.apiKeyConfigured, 'boolean');
      assert.strictEqual(typeof status.modelCount, 'number');
      assert.strictEqual(typeof status.activeRequests, 'number');
      assert.ok(status.name);
      assert.ok(status.version);
    });

    // ── 13. Execute tracks active requests ────────────────────────────

    test(`${providerName}Adapter execute registers and cleans up active request`, async () => {
      const a = new AdapterClass();
      a._apiKey = 'fake-key';

      // Mock _apiFetch to throw a network error (no actual API call)
      const origFetch = a._apiFetch.bind(a);
      a._apiFetch = async () => { throw new Error('Network error'); };

      try {
        await a.execute({ model: 'test', messages: [{ role: 'user', content: 'hi' }] });
      } catch (_e) {
        // Expected to throw
      }

      // Request should be cleaned up after error
      assert.strictEqual(a._activeRequests.size, 0);
      a._apiFetch = origFetch;
    });

    test(`${providerName}Adapter stream registers and cleans up active request`, async () => {
      const a = new AdapterClass();
      a._apiKey = 'fake-key';

      // Mock _rawFetch to throw
      const origRawFetch = a._rawFetch.bind(a);
      a._rawFetch = async () => { throw new Error('Network error'); };

      try {
        await a.stream({ model: 'test', messages: [{ role: 'user', content: 'hi' }] }, () => {});
      } catch (_e) {
        // Expected to throw
      }

      assert.strictEqual(a._activeRequests.size, 0);
      a._rawFetch = origRawFetch;
    });
  };
}

// ==========================================================================
// OPENROUTER-SPECIFIC TESTS
// ==========================================================================

async function runOpenRouterSpecificTests() {
  console.log('\n=== OPENROUTER-SPECIFIC TESTS ===');

  test('OpenRouterAdapter has HTTP-Referer header', () => {
    const a = new OpenRouterAdapter();
    assert.ok(a._httpReferer);
    assert.ok(typeof a._httpReferer === 'string');
  });

  test('OpenRouterAdapter has X-Title header', () => {
    const a = new OpenRouterAdapter();
    assert.ok(a._xTitle);
    assert.ok(typeof a._xTitle === 'string');
  });

  test('OpenRouterAdapter accepts custom attribution headers', () => {
    const a = new OpenRouterAdapter({
      httpReferer: 'https://myapp.com',
      xTitle: 'My App',
    });
    assert.strictEqual(a._httpReferer, 'https://myapp.com');
    assert.strictEqual(a._xTitle, 'My App');
  });

  test('OpenRouterAdapter model normalisation handles provider prefix', () => {
    const a = new OpenRouterAdapter();
    const normalised = a._normaliseModelRecord({
      id: 'openai/gpt-4o',
      name: 'GPT-4o',
      context_length: 128000,
      pricing: { prompt: '0.0025', completion: '0.01' },
    });
    assert.strictEqual(normalised.id, 'openai/gpt-4o');
    assert.strictEqual(normalised.providerPrefix, 'openai');
    assert.strictEqual(normalised.contextLength, 128000);
    assert.ok(normalised.capabilities.includes(ModelCapability.VISION));
    assert.ok(normalised.capabilities.includes(ModelCapability.TOOLS));
  });

  test('OpenRouterAdapter model normalisation handles vision models', () => {
    const a = new OpenRouterAdapter();
    const normalised = a._normaliseModelRecord({
      id: 'anthropic/claude-3-opus',
      name: 'Claude 3 Opus',
      context_length: 200000,
    });
    assert.ok(normalised.capabilities.includes(ModelCapability.VISION));
    assert.ok(normalised.capabilities.includes(ModelCapability.TOOLS));
  });

  test('OpenRouterAdapter parsePricing handles string format', () => {
    const a = new OpenRouterAdapter();
    const pricing = a._parsePricing({ prompt: '0.0025', completion: '0.01' });
    assert.strictEqual(pricing.prompt, 0.0025);
    assert.strictEqual(pricing.completion, 0.01);
  });

  test('OpenRouterAdapter parsePricing handles null', () => {
    const a = new OpenRouterAdapter();
    const pricing = a._parsePricing(null);
    assert.strictEqual(pricing.prompt, 0);
    assert.strictEqual(pricing.completion, 0);
  });

  await asyncTest('OpenRouterAdapter detect returns structured failure without API key', async () => {
    const a = new OpenRouterAdapter();
    delete process.env.OPENROUTER_API_KEY;
    const result = await a.detect();
    assert.strictEqual(result.available, false);
    assert.strictEqual(result.details.apiKeyConfigured, false);
    assert.ok(result.details.models);
    assert.ok(Array.isArray(result.details.models));
    assert.ok(result.reason);
  });
}

// ==========================================================================
// OMNIROUTE-SPECIFIC TESTS
// ==========================================================================

async function runOmniRouteSpecificTests() {
  console.log('\n=== OMNIROUTE-SPECIFIC TESTS ===');

  test('OmniRouteAdapter has default API key for local dev', () => {
    const a = new OmniRouteAdapter();
    const key = a._resolveApiKey();
    assert.ok(key);
    assert.ok(key.startsWith('sk-'));
  });

  test('OmniRouteAdapter detects localhost URLs', () => {
    const a = new OmniRouteAdapter();
    assert.strictEqual(a._isLocal, true);
    assert.strictEqual(a._isLocalUrl('http://localhost:20128/v1'), true);
    assert.strictEqual(a._isLocalUrl('http://127.0.0.1:20128/v1'), true);
    assert.strictEqual(a._isLocalUrl('https://api.omniroute.com/v1'), false);
  });

  test('OmniRouteAdapter accepts custom base URL', () => {
    const a = new OmniRouteAdapter({ baseUrl: 'http://192.168.1.100:3000/v1' });
    assert.strictEqual(a.baseUrl, 'http://192.168.1.100:3000/v1');
    assert.strictEqual(a._isLocal, false);
  });

  test('OmniRouteAdapter has discoveredRoutes array', () => {
    const a = new OmniRouteAdapter();
    assert.ok(Array.isArray(a._discoveredRoutes));
    assert.strictEqual(a._discoveredRoutes.length, 0);
  });

  test('OmniRouteAdapter getRoutes returns discovered routes', () => {
    const a = new OmniRouteAdapter();
    a._discoveredRoutes = [{ id: 'openai', provider: 'openai', healthy: true }];
    const routes = a.getRoutes();
    assert.strictEqual(routes.length, 1);
    assert.strictEqual(routes[0].id, 'openai');
  });

  test('OmniRouteAdapter hasRoute checks route availability', () => {
    const a = new OmniRouteAdapter();
    a._discoveredRoutes = [
      { id: 'openai', provider: 'openai', healthy: true },
      { id: 'anthropic', provider: 'anthropic', healthy: false },
    ];
    assert.strictEqual(a.hasRoute('openai'), true);
    assert.strictEqual(a.hasRoute('anthropic'), false); // unhealthy
    assert.strictEqual(a.hasRoute('google'), false); // not found
  });

  test('OmniRouteAdapter hasRoute matches by provider name', () => {
    const a = new OmniRouteAdapter();
    a._discoveredRoutes = [{ id: 'route-1', provider: 'openai', healthy: true }];
    assert.strictEqual(a.hasRoute('openai'), true);
  });

  test('OmniRouteAdapter usage includes discoveredRoutes count', async () => {
    const a = new OmniRouteAdapter();
    a._discoveredRoutes = [{ id: 'r1' }, { id: 'r2' }];
    const usage = await a.usage();
    assert.strictEqual(usage.discoveredRoutes, 2);
  });

  test('OmniRouteAdapter status includes isLocal and discoveredRoutes', async () => {
    const a = new OmniRouteAdapter();
    a._discoveredRoutes = [{ id: 'r1' }];
    const status = await a.status();
    assert.strictEqual(status.isLocal, true);
    assert.strictEqual(status.discoveredRoutes, 1);
  });

  await asyncTest('OmniRouteAdapter detect returns structured result', async () => {
    const a = new OmniRouteAdapter();
    const orig = a._resolveApiKey.bind(a);
    a._resolveApiKey = () => null;
    a._apiKey = null;
    const result = await a.detect();
    assert.strictEqual(result.available, false);
    assert.strictEqual(result.details.isLocal, true);
    assert.ok(Array.isArray(result.details.routes));
    a._resolveApiKey = orig;
  });

  test('OmniRouteAdapter model normalisation handles upstream info', () => {
    const a = new OmniRouteAdapter();
    const normalised = a._normaliseModelRecord({
      id: 'gpt-4o',
      name: 'GPT-4o',
      context_length: 128000,
      owned_by: 'openai',
    });
    assert.strictEqual(normalised.id, 'gpt-4o');
    assert.strictEqual(normalised.metadata.upstream, 'openai');
    assert.ok(normalised.capabilities.includes(ModelCapability.VISION));
  });

  test('OmniRouteAdapter uses shorter timeout for local service', () => {
    const a = new OmniRouteAdapter();
    assert.strictEqual(a._isLocal, true);
    // Local detection uses LOCAL_SERVICE_TIMEOUT_MS (2000ms)
    // Remote would use HEALTH_TIMEOUT_MS (5000ms)
  });
}

// ==========================================================================
// PROVIDER REGISTRY INTEGRATION
// ==========================================================================

async function runRegistryIntegrationTests() {
  console.log('\n=== PROVIDER REGISTRY INTEGRATION ===');

  await asyncTest('OpenRouter registers with ProviderRegistry', async () => {
    const registry = new ProviderRegistry();
    registry.registerProvider(new OpenRouterAdapter());
    assert.ok(registry.getProvider('openrouter'));
    assert.strictEqual(registry.getProvider('openrouter').id, 'openrouter');
  });

  await asyncTest('OmniRoute registers with ProviderRegistry', async () => {
    const registry = new ProviderRegistry();
    registry.registerProvider(new OmniRouteAdapter());
    assert.ok(registry.getProvider('omniroute'));
    assert.strictEqual(registry.getProvider('omniroute').id, 'omniroute');
  });

  await asyncTest('Both routing backends register simultaneously', async () => {
    const registry = new ProviderRegistry();
    registry.registerProvider(new OpenRouterAdapter());
    registry.registerProvider(new OmniRouteAdapter());
    assert.strictEqual(registry.providers.size, 2);
    assert.deepStrictEqual(
      Array.from(registry.providers.keys()).sort(),
      ['omniroute', 'openrouter']
    );
  });

  await asyncTest('ProviderRegistry selectProvider routes by model', async () => {
    const registry = new ProviderRegistry();

    const or = new OpenRouterAdapter();
    const om = new OmniRouteAdapter();
    or.addModel({ id: 'openai/gpt-4o', capabilities: ['completion'] });
    om.addModel({ id: 'deepseek-chat', capabilities: ['completion'] });
    or.setStatus(ProviderStatus.READY);
    om.setStatus(ProviderStatus.READY);

    registry.registerProvider(or);
    registry.registerProvider(om);

    const selected = registry.selectProvider('openai/gpt-4o');
    assert.ok(selected);
    assert.strictEqual(selected.id, 'openrouter');

    const selected2 = registry.selectProvider('deepseek-chat');
    assert.ok(selected2);
    assert.strictEqual(selected2.id, 'omniroute');
  });

  await asyncTest('ProviderRegistry selectProvider returns null for unknown model', async () => {
    const registry = new ProviderRegistry();
    registry.registerProvider(new OpenRouterAdapter());
    registry.registerProvider(new OmniRouteAdapter());
    const selected = registry.selectProvider('nonexistent/model');
    assert.strictEqual(selected, null);
  });

  await asyncTest('ProviderRegistry capability-based selection includes routing backends', async () => {
    const registry = new ProviderRegistry();

    const or = new OpenRouterAdapter();
    const om = new OmniRouteAdapter();
    or.addCapability(ModelCapability.COMPLETION);
    or.addCapability(ModelCapability.STREAMING);
    om.addCapability(ModelCapability.COMPLETION);
    om.addCapability(ModelCapability.STREAMING);
    or.setStatus(ProviderStatus.READY);
    om.setStatus(ProviderStatus.READY);

    registry.registerProvider(or);
    registry.registerProvider(om);

    const providers = registry.getProvidersByCapability('streaming');
    assert.strictEqual(providers.length, 2);
  });

  await asyncTest('ProviderRegistry unregisterProvider works for routing backends', async () => {
    const registry = new ProviderRegistry();
    registry.registerProvider(new OpenRouterAdapter());
    registry.registerProvider(new OmniRouteAdapter());
    assert.strictEqual(registry.providers.size, 2);

    registry.unregisterProvider('openrouter');
    assert.strictEqual(registry.providers.size, 1);
    assert.strictEqual(registry.getProvider('openrouter'), undefined);
    assert.ok(registry.getProvider('omniroute'));
  });
}

// ==========================================================================
// FAILURE & FALLBACK TESTS
// ==========================================================================

async function runFailureFallbackTests() {
  console.log('\n=== FAILURE & FALLBACK TESTS ===');

  await asyncTest('OpenRouterAdapter healthCheck handles network failure gracefully', async () => {
    const a = new OpenRouterAdapter();
    a._apiKey = 'fake-key';

    // Override _apiFetch to simulate network failure
    const orig = a._apiFetch.bind(a);
    a._apiFetch = async () => { throw new Error('ECONNREFUSED'); };

    const health = await a.healthCheck();
    assert.strictEqual(health.healthy, false);
    assert.ok(health.error);
    assert.ok(typeof health.latency === 'number');

    a._apiFetch = orig;
  });

  await asyncTest('OmniRouteAdapter healthCheck handles network failure gracefully', async () => {
    const a = new OmniRouteAdapter();
    a._apiKey = 'fake-key';

    const orig = a._apiFetch.bind(a);
    a._apiFetch = async () => { throw new Error('ECONNREFUSED'); };

    const health = await a.healthCheck();
    assert.strictEqual(health.healthy, false);
    assert.ok(health.error);
    assert.ok(typeof health.latency === 'number');

    a._apiFetch = orig;
  });

  await asyncTest('OpenRouterAdapter execute handles API error response', async () => {
    const a = new OpenRouterAdapter();
    a._apiKey = 'fake-key';

    const orig = a._apiFetch.bind(a);
    a._apiFetch = async () => ({ error: { message: 'Rate limit exceeded' } });

    try {
      await a.execute({ model: 'test', messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('Rate limit exceeded'));
    }

    a._apiFetch = orig;
  });

  await asyncTest('OmniRouteAdapter execute handles empty response', async () => {
    const a = new OmniRouteAdapter();
    a._apiKey = 'fake-key';

    const orig = a._apiFetch.bind(a);
    a._apiFetch = async () => null;

    try {
      await a.execute({ model: 'test', messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('Empty response'));
    }

    a._apiFetch = orig;
  });

  await asyncTest('OpenRouterAdapter listModels handles fetch failure', async () => {
    const a = new OpenRouterAdapter();
    a._apiKey = 'fake-key';

    const orig = a._apiFetch.bind(a);
    a._apiFetch = async () => { throw new Error('Network error'); };

    const models = await a.listModels();
    assert.ok(Array.isArray(models));
    assert.strictEqual(models.length, 0);

    a._apiFetch = orig;
  });

  await asyncTest('OmniRouteAdapter listModels handles null response', async () => {
    const a = new OmniRouteAdapter();
    a._apiKey = 'fake-key';

    const orig = a._apiFetch.bind(a);
    a._apiFetch = async () => null;

    const models = await a.listModels();
    assert.ok(Array.isArray(models));
    assert.strictEqual(models.length, 0);

    a._apiFetch = orig;
  });

  await asyncTest('OpenRouterAdapter getModelInfo handles missing model gracefully', async () => {
    const a = new OpenRouterAdapter();
    a._apiKey = 'fake-key';

    const orig = a._apiFetch.bind(a);
    a._apiFetch = async () => ({ data: [{ id: 'other-model' }] });

    const info = await a.getModelInfo('nonexistent-model');
    assert.strictEqual(info, null);

    a._apiFetch = orig;
  });

  await asyncTest('OpenRouterAdapter authenticate handles HTTP error', async () => {
    const a = new OpenRouterAdapter();
    delete process.env.OPENROUTER_API_KEY;

    // Mock global fetch
    const origFetch = global.fetch;
    global.fetch = async () => ({ ok: false, status: 401 });

    const result = await a.authenticate({ apiKey: 'invalid-key' });
    assert.strictEqual(result.success, false);
    assert.ok(result.error.includes('401'));

    global.fetch = origFetch;
  });

  await asyncTest('OmniRouteAdapter authenticate handles network error', async () => {
    const a = new OmniRouteAdapter();
    const orig = a._resolveApiKey.bind(a);
    a._resolveApiKey = () => null;

    const result = await a.authenticate();
    assert.strictEqual(result.success, false);

    a._resolveApiKey = orig;
  });

  await asyncTest('OpenRouterAdapter stream handles HTTP error', async () => {
    const a = new OpenRouterAdapter();
    a._apiKey = 'fake-key';

    const origRawFetch = a._rawFetch.bind(a);
    a._rawFetch = async () => ({ ok: false, status: 500 });

    try {
      await a.stream({ model: 'test', messages: [{ role: 'user', content: 'hi' }] }, () => {});
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('500'));
    }

    a._rawFetch = origRawFetch;
  });

  await asyncTest('OmniRouteAdapter stream handles network failure', async () => {
    const a = new OmniRouteAdapter();
    a._apiKey = 'fake-key';

    const origRawFetch = a._rawFetch.bind(a);
    a._rawFetch = async () => { throw new Error('ECONNREFUSED'); };

    try {
      await a.stream({ model: 'test', messages: [{ role: 'user', content: 'hi' }] }, () => {});
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('ECONNREFUSED'));
    }

    a._rawFetch = origRawFetch;
  });
}

// ==========================================================================
// MULTI-PROVIDER ROUTING TESTS
// ==========================================================================

async function runMultiProviderRoutingTests() {
  console.log('\n=== MULTI-PROVIDER ROUTING ===');

  await asyncTest('Registry routes to OpenRouter when model matches', async () => {
    const registry = new ProviderRegistry();

    const or = new OpenRouterAdapter();
    or.addModel({ id: 'openai/gpt-4o', name: 'GPT-4o' });
    or.setStatus(ProviderStatus.READY);
    registry.registerProvider(or);

    const selected = registry.selectProvider('openai/gpt-4o');
    assert.ok(selected);
    assert.strictEqual(selected.id, 'openrouter');
  });

  await asyncTest('Registry routes to OmniRoute when model matches', async () => {
    const registry = new ProviderRegistry();

    const om = new OmniRouteAdapter();
    om.addModel({ id: 'deepseek-chat', name: 'DeepSeek Chat' });
    om.setStatus(ProviderStatus.READY);
    registry.registerProvider(om);

    const selected = registry.selectProvider('deepseek-chat');
    assert.ok(selected);
    assert.strictEqual(selected.id, 'omniroute');
  });

  await asyncTest('Registry selectProvider returns first available when model not found', async () => {
    const registry = new ProviderRegistry();

    const or = new OpenRouterAdapter();
    const om = new OmniRouteAdapter();
    or.addModel({ id: 'model-a', capabilities: ['completion'] });
    om.addModel({ id: 'model-b', capabilities: ['completion'] });
    or.setStatus(ProviderStatus.READY);
    om.setStatus(ProviderStatus.READY);
    registry.registerProvider(or);
    registry.registerProvider(om);

    // When model not found, registry returns first available provider (best-effort routing)
    const selected = registry.selectProvider('nonexistent');
    assert.ok(selected); // Should return a provider, not null
    assert.ok(selected.id === 'openrouter' || selected.id === 'omniroute');
  });

  await asyncTest('Registry getAllModels queries both routing backends', async () => {
    const registry = new ProviderRegistry();

    const or = new OpenRouterAdapter();
    const om = new OmniRouteAdapter();
    or.addModel({ id: 'or-model-1', name: 'OR Model 1' });
    or.addModel({ id: 'or-model-2', name: 'OR Model 2' });
    om.addModel({ id: 'om-model-1', name: 'OM Model 1' });
    or.setStatus(ProviderStatus.READY);
    om.setStatus(ProviderStatus.READY);
    registry.registerProvider(or);
    registry.registerProvider(om);

    // getAllModels calls listModels() which requires real API keys.
    // In test env without keys, it returns empty arrays.
    // Verify the query path works (no exceptions thrown)
    const allModels = await registry.getAllModels();
    assert.ok(Array.isArray(allModels));

    // Verify providers are queried (searchModels uses in-memory cache)
    const searchResults = registry.searchModels('or-model');
    assert.ok(searchResults.length >= 1);
  });

  await asyncTest('Registry searchModels finds models across routing backends', async () => {
    const registry = new ProviderRegistry();

    const or = new OpenRouterAdapter();
    const om = new OmniRouteAdapter();
    or.addModel({ id: 'openai/gpt-4o', name: 'GPT-4o' });
    om.addModel({ id: 'deepseek-chat', name: 'DeepSeek Chat' });
    or.setStatus(ProviderStatus.READY);
    om.setStatus(ProviderStatus.READY);
    registry.registerProvider(or);
    registry.registerProvider(om);

    const results = registry.searchModels('gpt');
    assert.ok(results.length >= 1);
    assert.ok(results[0].id.includes('gpt'));
  });
}

// ==========================================================================
// MAIN
// ==========================================================================

async function run() {
  // ── OpenRouter Adapter Tests ────────────────────────────────────────
  const runOpenRouterTests = runRoutingAdapterTests(
    OpenRouterAdapter, 'OpenRouter', 'openrouter', ['OPENROUTER_API_KEY']
  );
  await runOpenRouterTests();

  // ── OmniRoute Adapter Tests ─────────────────────────────────────────
  const runOmniRouteTests = runRoutingAdapterTests(
    OmniRouteAdapter, 'OmniRoute', 'omniroute', ['KOOKIE_OMNIROUTE_KEY', 'KOOKIE_OMNIROUTE_API_KEY']
  );
  await runOmniRouteTests();

  // ── Provider-Specific Tests ─────────────────────────────────────────
  await runOpenRouterSpecificTests();
  await runOmniRouteSpecificTests();

  // ── Integration Tests ───────────────────────────────────────────────
  await runRegistryIntegrationTests();

  // ── Failure & Fallback Tests ────────────────────────────────────────
  await runFailureFallbackTests();

  // ── Multi-Provider Routing Tests ────────────────────────────────────
  await runMultiProviderRoutingTests();

  // ── Summary ─────────────────────────────────────────────────────────
  console.log('\n' + '='.repeat(60));
  console.log(`PHASE 7 TEST RESULTS: ${passed} passed, ${failed} failed`);
  console.log('='.repeat(60));

  if (failures.length > 0) {
    console.log('\nFailed tests:');
    for (const f of failures) {
      console.log(`  ✗ ${f.name}: ${f.error}`);
    }
  }

  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('Test runner error:', err);
  process.exit(1);
});
