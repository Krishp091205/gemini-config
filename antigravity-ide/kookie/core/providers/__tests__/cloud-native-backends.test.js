/**
 * ============================================================================
 * PHASE 6 — CLOUD NATIVE AI BACKENDS TEST SUITE
 *
 * Tests (per provider):
 *   1. Instantiation
 *   2. API key detection (never expose)
 *   3. Service detection
 *   4. Model discovery
 *   5. Model information
 *   6. Authentication
 *   7. Health check
 *   8. Capabilities (only available)
 *   9. Execute (input validation + error paths)
 *  10. Stream (input validation + error paths)
 *  11. Cancellation
 *  12. Error paths
 *  13. ProviderRegistry integration
 * ============================================================================
 */

'use strict';

const assert = require('assert');
const {
  OpenAIAdapter,
  ClaudeAdapter,
  DeepSeekAdapter,
  QwenAdapter,
  ProviderRegistry,
  ProviderStatus,
  ModelCapability,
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

// Shared test patterns for all cloud adapters
function runCloudAdapterTests(AdapterClass, providerName, providerId, envVars) {
  return async function () {
    console.log(`\n=== ${providerName.toUpperCase()} ADAPTER ===`);

    // 1. Instantiation
    test(`${providerName}Adapter instantiates correctly`, () => {
      const a = new AdapterClass();
      assert.strictEqual(a.id, providerId);
      assert.strictEqual(a._apiKey, null);
      assert.ok(a._activeRequests instanceof Map);
      assert.ok(a._modelCache instanceof Map);
    });

    test(`${providerName}Adapter accepts custom config`, () => {
      const a = new AdapterClass({ baseUrl: 'https://custom.api.com/v1' });
      assert.strictEqual(a.baseUrl, 'https://custom.api.com/v1');
    });

    test(`${providerName}Adapter inherits NativeAIProvider`, () => {
      const a = new AdapterClass();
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

    // 2. API key detection (never expose)
    test(`${providerName}Adapter never exposes API key in status`, async () => {
      const a = new AdapterClass();
      a._apiKey = 'super-secret-key-12345';
      const status = await a.status();
      assert.ok(!JSON.stringify(status).includes('super-secret-key'));
      assert.ok(status.apiKeyConfigured);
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
      assert.strictEqual(a._resolveApiKey(), null);

      process.env[envVars[0]] = 'test-key';
      assert.strictEqual(a._resolveApiKey(), 'test-key');

      // Restore
      for (const v of envVars) {
        if (saved[v] !== undefined) process.env[v] = saved[v];
        else delete process.env[v];
      }
    });

    // 3. Service detection
    await asyncTest(`${providerName}Adapter detect() returns available=false without API key`, async () => {
      const a = new AdapterClass();
      for (const v of envVars) delete process.env[v];
      const result = await a.detect();
      assert.strictEqual(result.available, false);
      assert.strictEqual(result.details.apiKeyConfigured, false);
      assert.ok(result.reason);
    });

    // 4. Model discovery
    await asyncTest(`${providerName}Adapter listModels returns [] without API key`, async () => {
      const a = new AdapterClass();
      for (const v of envVars) delete process.env[v];
      const models = await a.listModels();
      assert.ok(Array.isArray(models));
      assert.strictEqual(models.length, 0);
    });

    // 5. Model information
    await asyncTest(`${providerName}Adapter getModelInfo returns null without API key`, async () => {
      const a = new AdapterClass();
      for (const v of envVars) delete process.env[v];
      const info = await a.getModelInfo('some-model');
      assert.strictEqual(info, null);
    });

    test(`${providerName}Adapter getModelInfo returns null for null modelId`, async () => {
      const a = new AdapterClass();
      assert.strictEqual(await a.getModelInfo(null), null);
      assert.strictEqual(await a.getModelInfo(''), null);
    });

    // 6. Authentication
    await asyncTest(`${providerName}Adapter authenticate fails without API key`, async () => {
      const a = new AdapterClass();
      for (const v of envVars) delete process.env[v];
      const result = await a.authenticate();
      assert.strictEqual(result.success, false);
      assert.ok(result.error);
    });

    // 7. Health check
    await asyncTest(`${providerName}Adapter healthCheck returns structured result`, async () => {
      const a = new AdapterClass();
      const health = await a.healthCheck();
      assert.ok(typeof health.healthy === 'boolean');
      assert.ok(typeof health.latency === 'number');
    });

    // 8. Capabilities
    await asyncTest(`${providerName}Adapter getCapabilities returns expected caps`, async () => {
      const a = new AdapterClass();
      const caps = await a.getCapabilities();
      assert.ok(caps.supported.includes(ModelCapability.COMPLETION));
      assert.ok(caps.supported.includes(ModelCapability.STREAMING));
      assert.ok(caps.supported.includes(ModelCapability.SYSTEM_PROMPT));
      assert.ok(typeof caps.limits === 'object');
      assert.ok(caps.limits.supportsCancellation);
      assert.ok(typeof caps.limits.maxConcurrentRequests === 'number');
      assert.ok(typeof caps.limits.maxTokensPerRequest === 'number');
    });

    // 9. Execute validation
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

    // 10. Stream validation
    test(`${providerName}Adapter stream throws when model is missing`, async () => {
      const a = new AdapterClass();
      try {
        await a.stream({ messages: [{ role: 'user', content: 'hi' }] }, () => {});
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('model is required'));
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

    // 11. Cancellation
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
      const controller = new AbortController();
      a._activeRequests.set('req-1', controller);
      a._activeRequests.set('req-2', new AbortController());
      await a.cancel('req-1');
      assert.strictEqual(a._activeRequests.size, 1);
      assert.ok(!a._activeRequests.has('req-1'));
      assert.ok(a._activeRequests.has('req-2'));
    });

    // 12. Usage and status
    await asyncTest(`${providerName}Adapter usage returns structured result`, async () => {
      const a = new AdapterClass();
      const usage = await a.usage();
      assert.strictEqual(typeof usage.apiKeyConfigured, 'boolean');
      assert.strictEqual(typeof usage.modelCount, 'number');
      assert.strictEqual(typeof usage.activeRequests, 'number');
    });

    await asyncTest(`${providerName}Adapter status returns extended info`, async () => {
      const a = new AdapterClass();
      const status = await a.status();
      assert.strictEqual(status.id, providerId);
      assert.strictEqual(typeof status.apiKeyConfigured, 'boolean');
      assert.strictEqual(typeof status.modelCount, 'number');
      assert.strictEqual(typeof status.activeRequests, 'number');
    });
  };
}

// ============================================================================
// OPENAI TESTS
// ============================================================================
const runOpenAITests = runCloudAdapterTests(OpenAIAdapter, 'OpenAI', 'openai', ['OPENAI_API_KEY']);

// ============================================================================
// CLAUDE TESTS
// ============================================================================
const runClaudeTests = runCloudAdapterTests(ClaudeAdapter, 'Claude', 'claude', ['ANTHROPIC_API_KEY']);

// ============================================================================
// DEEPSEEK TESTS
// ============================================================================
async function runDeepSeekTests() {
  console.log('\n=== DEEPSEEK ADAPTER ===');

  // Base tests
  const base = runCloudAdapterTests(DeepSeekAdapter, 'DeepSeek', 'deepseek', ['DEEPSEEK_API_KEY']);
  await base();

  // DeepSeek-specific: known model fallback
  await asyncTest('DeepSeekAdapter registers known models as fallback', async () => {
    const a = new DeepSeekAdapter();
    const orig = process.env.DEEPSEEK_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_API_KEY = 'fake-key-for-fallback';

    const result = await a.detect();
    assert.strictEqual(result.available, true);
    assert.ok(result.details.models.includes('deepseek-chat'));
    assert.ok(result.details.models.includes('deepseek-coder'));
    assert.ok(result.details.models.includes('deepseek-reasoner'));

    if (orig !== undefined) process.env.DEEPSEEK_API_KEY = orig;
    else delete process.env.DEEPSEEK_API_KEY;
  });
}

// ============================================================================
// QWEN TESTS
// ============================================================================
async function runQwenTests() {
  console.log('\n=== QWEN ADAPTER ===');

  // Base tests
  const base = runCloudAdapterTests(QwenAdapter, 'Qwen', 'qwen', ['DASHSCOPE_API_KEY', 'QWEN_API_KEY']);
  await base();

  // Qwen-specific: known model fallback
  await asyncTest('QwenAdapter registers known models as fallback', async () => {
    const a = new QwenAdapter();
    const orig = process.env.DASHSCOPE_API_KEY;
    const orig2 = process.env.QWEN_API_KEY;
    delete process.env.DASHSCOPE_API_KEY;
    delete process.env.QWEN_API_KEY;
    process.env.DASHSCOPE_API_KEY = 'fake-key-for-fallback';

    const result = await a.detect();
    assert.strictEqual(result.available, true);
    assert.ok(result.details.models.includes('qwen-turbo'));
    assert.ok(result.details.models.includes('qwen-plus'));
    assert.ok(result.details.models.includes('qwen-max'));
    assert.ok(result.details.models.includes('qwen-long'));

    if (orig !== undefined) process.env.DASHSCOPE_API_KEY = orig;
    else delete process.env.DASHSCOPE_API_KEY;
    if (orig2 !== undefined) process.env.QWEN_API_KEY = orig2;
    else delete process.env.QWEN_API_KEY;
  });
}

// ============================================================================
// PROVIDER REGISTRY INTEGRATION
// ============================================================================
async function runRegistryTests() {
  console.log('\n=== PROVIDER REGISTRY INTEGRATION ===');

  const allAdapters = [
    { Class: OpenAIAdapter, id: 'openai' },
    { Class: ClaudeAdapter, id: 'claude' },
    { Class: DeepSeekAdapter, id: 'deepseek' },
    { Class: QwenAdapter, id: 'qwen' },
  ];

  for (const { Class, id } of allAdapters) {
    await asyncTest(`${id}Adapter registers with ProviderRegistry`, async () => {
      const registry = new ProviderRegistry();
      registry.registerProvider(new Class());
      assert.ok(registry.getProvider(id));
      assert.strictEqual(registry.getProvider(id).id, id);
    });
  }

  await asyncTest('All 4 adapters register simultaneously', async () => {
    const registry = new ProviderRegistry();
    for (const { Class } of allAdapters) {
      registry.registerProvider(new Class());
    }
    assert.strictEqual(registry.providers.size, 4);
    assert.deepStrictEqual(
      Array.from(registry.providers.keys()).sort(),
      ['claude', 'deepseek', 'openai', 'qwen']
    );
  });

  await asyncTest('ProviderRegistry detectAllProviders handles all gracefully', async () => {
    const registry = new ProviderRegistry();
    for (const { Class } of allAdapters) {
      registry.registerProvider(new Class());
    }

    // Detection should complete without throwing
    for (const [id, provider] of registry.providers) {
      provider.setStatus(ProviderStatus.DETECTING);
      try {
        const result = await Promise.race([
          provider.detect(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000)),
        ]);
        if (result.available) {
          provider.setStatus(ProviderStatus.READY);
        } else {
          provider.setStatus(ProviderStatus.UNAVAILABLE);
        }
      } catch (_e) {
        provider.setStatus(ProviderStatus.UNAVAILABLE);
      }
    }

    // All should have a status, none should be DETECTING
    for (const [, provider] of registry.providers) {
      assert.notStrictEqual(provider._status, ProviderStatus.DETECTING);
    }
  });

  await asyncTest('ProviderRegistry selectProvider routes by model', async () => {
    const registry = new ProviderRegistry();
    for (const { Class } of allAdapters) {
      const a = new Class();
      registry.registerProvider(a);
      a.setStatus(ProviderStatus.READY);
      a.addModel({ id: `test-model-${a.id}`, capabilities: ['completion'] });
    }

    const provider = registry.selectProvider('test-model-openai');
    assert.ok(provider);
    assert.strictEqual(provider.id, 'openai');
  });

  await asyncTest('ProviderRegistry capability-based selection works', async () => {
    const registry = new ProviderRegistry();
    for (const { Class } of allAdapters) {
      const a = new Class();
      a.addCapability('completion');
      a.addCapability('streaming');
      registry.registerProvider(a);
      a.setStatus(ProviderStatus.READY);
    }

    const providers = registry.getProvidersByCapability('streaming');
    assert.strictEqual(providers.length, 4);
  });
}

// ============================================================================
// MAIN
// ============================================================================
async function run() {
  await runOpenAITests();
  await runClaudeTests();
  await runDeepSeekTests();
  await runQwenTests();
  await runRegistryTests();

  console.log('\n' + '='.repeat(60));
  console.log(`PHASE 6 TEST RESULTS: ${passed} passed, ${failed} failed`);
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
