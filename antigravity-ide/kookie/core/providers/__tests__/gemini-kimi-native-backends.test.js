/**
 * ============================================================================
 * PHASE 5 — GEMINI & KIMI NATIVE BACKENDS TEST SUITE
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
 *  13. Manager integration
 *  14. ProviderRegistry integration
 * ============================================================================
 */

'use strict';

const assert = require('assert');
const {
  GeminiAdapter,
  GeminiManager,
  KimiAdapter,
  KimiManager,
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

// ============================================================================
// GEMINI TESTS
// ============================================================================
async function runGeminiTests() {
  console.log('\n=== GEMINI ADAPTER ===');

  // 1. Instantiation
  test('GeminiAdapter instantiates correctly', () => {
    const a = new GeminiAdapter();
    assert.strictEqual(a.id, 'gemini');
    assert.strictEqual(a.name, 'Google Gemini');
    assert.strictEqual(a._apiKey, null);
  });

  test('GeminiAdapter accepts custom config', () => {
    const a = new GeminiAdapter({ baseUrl: 'https://custom.api.com/v1' });
    assert.strictEqual(a.baseUrl, 'https://custom.api.com/v1');
  });

  // 2. API key detection
  test('GeminiAdapter never exposes API key in status', async () => {
    const a = new GeminiAdapter();
    a._apiKey = 'super-secret-key-12345';
    const status = await a.status();
    assert.ok(!JSON.stringify(status).includes('super-secret-key'));
    assert.ok(status.apiKeyConfigured);
  });

  test('GeminiAdapter never exposes API key in usage', async () => {
    const a = new GeminiAdapter();
    a._apiKey = 'super-secret-key-12345';
    const usage = await a.usage();
    assert.ok(!JSON.stringify(usage).includes('super-secret-key'));
  });

  test('GeminiAdapter _resolveApiKey checks multiple env vars', () => {
    const a = new GeminiAdapter();
    const original = { GEMINI_API_KEY: process.env.GEMINI_API_KEY, GOOGLE_API_KEY: process.env.GOOGLE_API_KEY };
    
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    assert.strictEqual(a._resolveApiKey(), null);
    
    process.env.GOOGLE_API_KEY = 'test-key-from-google';
    assert.strictEqual(a._resolveApiKey(), 'test-key-from-google');
    
    process.env.GEMINI_API_KEY = 'test-key-from-gemini';
    assert.strictEqual(a._resolveApiKey(), 'test-key-from-gemini');
    
    // Restore
    for (const [k, v] of Object.entries(original)) {
      if (v !== undefined) process.env[k] = v;
      else delete process.env[k];
    }
  });

  // 3. Service detection
  await asyncTest('GeminiAdapter detect() returns available=false without API key', async () => {
    const a = new GeminiAdapter();
    const result = await a.detect();
    assert.strictEqual(result.available, false);
    assert.strictEqual(result.details.apiKeyConfigured, false);
    assert.ok(result.reason);
  });

  // 4. Model discovery
  await asyncTest('GeminiAdapter listModels returns [] without API key', async () => {
    const a = new GeminiAdapter();
    const models = await a.listModels();
    assert.ok(Array.isArray(models));
    assert.strictEqual(models.length, 0);
  });

  // 5. Model information
  await asyncTest('GeminiAdapter getModelInfo returns null without API key', async () => {
    const a = new GeminiAdapter();
    const info = await a.getModelInfo('gemini-1.5-pro');
    assert.strictEqual(info, null);
  });

  test('GeminiAdapter getModelInfo returns null for null modelId', async () => {
    const a = new GeminiAdapter();
    assert.strictEqual(await a.getModelInfo(null), null);
    assert.strictEqual(await a.getModelInfo(''), null);
  });

  // 6. Authentication
  await asyncTest('GeminiAdapter authenticate fails without API key', async () => {
    const a = new GeminiAdapter();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    const result = await a.authenticate();
    assert.strictEqual(result.success, false);
    assert.ok(result.error);
  });

  // 7. Health check
  await asyncTest('GeminiAdapter healthCheck returns structured result', async () => {
    const a = new GeminiAdapter();
    const health = await a.healthCheck();
    assert.ok(typeof health.healthy === 'boolean');
    assert.ok(typeof health.latency === 'number');
    // error may or may not be present depending on failure mode
  });

  // 8. Capabilities
  await asyncTest('GeminiAdapter getCapabilities returns expected caps', async () => {
    const a = new GeminiAdapter();
    const caps = await a.getCapabilities();
    assert.ok(caps.supported.includes(ModelCapability.COMPLETION));
    assert.ok(caps.supported.includes(ModelCapability.STREAMING));
    assert.ok(caps.supported.includes(ModelCapability.SYSTEM_PROMPT));
    assert.ok(typeof caps.limits === 'object');
    assert.ok(caps.limits.supportsCancellation);
  });

  // 9. Execute validation
  test('GeminiAdapter execute throws when model is missing', async () => {
    const a = new GeminiAdapter();
    try {
      await a.execute({ messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('model is required'));
    }
  });

  test('GeminiAdapter execute throws when messages is missing', async () => {
    const a = new GeminiAdapter();
    try {
      await a.execute({ model: 'gemini-1.5-pro' });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('messages'));
    }
  });

  test('GeminiAdapter execute throws when API key not configured', async () => {
    const a = new GeminiAdapter();
    a._apiKey = null;
    try {
      await a.execute({ model: 'gemini-1.5-pro', messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('API key not configured'));
    }
  });

  // 10. Stream validation
  test('GeminiAdapter stream throws when model is missing', async () => {
    const a = new GeminiAdapter();
    try {
      await a.stream({ messages: [{ role: 'user', content: 'hi' }] }, () => {});
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('model is required'));
    }
  });

  test('GeminiAdapter stream throws when onChunk is missing', async () => {
    const a = new GeminiAdapter();
    try {
      await a.stream({ model: 'x', messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('onChunk'));
    }
  });

  test('GeminiAdapter stream throws when API key not configured', async () => {
    const a = new GeminiAdapter();
    a._apiKey = null;
    try {
      await a.stream({ model: 'x', messages: [{ role: 'user', content: 'hi' }] }, () => {});
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('API key not configured'));
    }
  });

  // 11. Cancellation
  test('GeminiAdapter cancel returns false for unknown requestId', async () => {
    const a = new GeminiAdapter();
    const result = await a.cancel('nonexistent');
    assert.strictEqual(result, false);
  });

  test('GeminiAdapter cancel returns true for active request', async () => {
    const a = new GeminiAdapter();
    const controller = new AbortController();
    a._activeRequests.set('test-req', controller);
    const result = await a.cancel('test-req');
    assert.strictEqual(result, true);
    assert.strictEqual(a._activeRequests.size, 0);
  });

  // 12. Message conversion
  test('GeminiAdapter _convertMessages handles system prompt', () => {
    const a = new GeminiAdapter();
    const msgs = [{ role: 'user', content: 'hello' }];
    const result = a._convertMessages(msgs, 'You are helpful');
    assert.strictEqual(result.length, 3); // system user + system model + user
    assert.strictEqual(result[0].role, 'user');
    assert.strictEqual(result[1].role, 'model');
    assert.strictEqual(result[2].role, 'user');
  });

  test('GeminiAdapter _convertMessages maps assistant to model role', () => {
    const a = new GeminiAdapter();
    const msgs = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ];
    const result = a._convertMessages(msgs);
    assert.strictEqual(result[0].role, 'user');
    assert.strictEqual(result[1].role, 'model');
  });
}

// ============================================================================
// KIMI TESTS
// ============================================================================
async function runKimiTests() {
  console.log('\n=== KIMI ADAPTER ===');

  // 1. Instantiation
  test('KimiAdapter instantiates correctly', () => {
    const a = new KimiAdapter();
    assert.strictEqual(a.id, 'kimi');
    assert.strictEqual(a.name, 'Moonshot Kimi');
    assert.strictEqual(a._apiKey, null);
  });

  test('KimiAdapter accepts custom config', () => {
    const a = new KimiAdapter({ baseUrl: 'https://custom.moonshot.com/v1' });
    assert.strictEqual(a.baseUrl, 'https://custom.moonshot.com/v1');
  });

  // 2. API key detection
  test('KimiAdapter never exposes API key in status', async () => {
    const a = new KimiAdapter();
    a._apiKey = 'super-secret-moonshot-key';
    const status = await a.status();
    assert.ok(!JSON.stringify(status).includes('super-secret-moonshot'));
    assert.ok(status.apiKeyConfigured);
  });

  test('KimiAdapter _resolveApiKey checks multiple env vars', () => {
    const a = new KimiAdapter();
    const original = {
      MOONSHOT_API_KEY: process.env.MOONSHOT_API_KEY,
      KIMI_API_KEY: process.env.KIMI_API_KEY,
    };
    
    delete process.env.MOONSHOT_API_KEY;
    delete process.env.KIMI_API_KEY;
    assert.strictEqual(a._resolveApiKey(), null);
    
    process.env.KIMI_API_KEY = 'kimi-test-key';
    assert.strictEqual(a._resolveApiKey(), 'kimi-test-key');
    
    process.env.MOONSHOT_API_KEY = 'moonshot-test-key';
    assert.strictEqual(a._resolveApiKey(), 'moonshot-test-key');
    
    for (const [k, v] of Object.entries(original)) {
      if (v !== undefined) process.env[k] = v;
      else delete process.env[k];
    }
  });

  // 3. Interface detection
  await asyncTest('KimiAdapter detect() finds interfaces without API key', async () => {
    const a = new KimiAdapter();
    delete process.env.MOONSHOT_API_KEY;
    delete process.env.KIMI_API_KEY;
    const result = await a.detect();
    // Should detect CLI or ACP even without API key
    assert.ok(result.details);
    assert.ok(Array.isArray(result.details.interfaces));
  });

  // 4. Model discovery
  await asyncTest('KimiAdapter listModels returns [] without API key', async () => {
    const a = new KimiAdapter();
    const models = await a.listModels();
    assert.ok(Array.isArray(models));
    assert.strictEqual(models.length, 0);
  });

  // 5. Authentication
  await asyncTest('KimiAdapter authenticate fails without API key', async () => {
    const a = new KimiAdapter();
    delete process.env.MOONSHOT_API_KEY;
    delete process.env.KIMI_API_KEY;
    const result = await a.authenticate();
    assert.strictEqual(result.success, false);
    assert.ok(result.error);
  });

  // 6. Health check
  await asyncTest('KimiAdapter healthCheck returns structured result', async () => {
    const a = new KimiAdapter();
    const health = await a.healthCheck();
    assert.ok(typeof health.healthy === 'boolean');
    assert.ok(typeof health.latency === 'number');
  });

  // 7. Capabilities
  await asyncTest('KimiAdapter getCapabilities returns expected caps', async () => {
    const a = new KimiAdapter();
    const caps = await a.getCapabilities();
    assert.ok(caps.supported.includes(ModelCapability.COMPLETION));
    assert.ok(caps.supported.includes(ModelCapability.STREAMING));
    assert.ok(Array.isArray(caps.interfaces));
    assert.ok(caps.limits.supportsCancellation);
  });

  // 8. Execute validation
  test('KimiAdapter execute throws when model is missing', async () => {
    const a = new KimiAdapter();
    try {
      await a.execute({ messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('model is required'));
    }
  });

  test('KimiAdapter execute throws when API key not configured', async () => {
    const a = new KimiAdapter();
    a._apiKey = null;
    try {
      await a.execute({ model: 'moonshot-v1-8k', messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('API key not configured'));
    }
  });

  // 9. Stream validation
  test('KimiAdapter stream throws when model is missing', async () => {
    const a = new KimiAdapter();
    try {
      await a.stream({ messages: [{ role: 'user', content: 'hi' }] }, () => {});
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('model is required'));
    }
  });

  test('KimiAdapter stream throws when API key not configured', async () => {
    const a = new KimiAdapter();
    a._apiKey = null;
    try {
      await a.stream({ model: 'x', messages: [{ role: 'user', content: 'hi' }] }, () => {});
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('API key not configured'));
    }
  });

  // 10. Cancellation
  test('KimiAdapter cancel returns false for unknown requestId', async () => {
    const a = new KimiAdapter();
    const result = await a.cancel('nonexistent');
    assert.strictEqual(result, false);
  });

  test('KimiAdapter cancel returns true for active request', async () => {
    const a = new KimiAdapter();
    const controller = new AbortController();
    a._activeRequests.set('test-req', controller);
    const result = await a.cancel('test-req');
    assert.strictEqual(result, true);
    assert.strictEqual(a._activeRequests.size, 0);
  });
}

// ============================================================================
// GEMINI MANAGER TESTS
// ============================================================================
async function runGeminiManagerTests() {
  console.log('\n=== GEMINI MANAGER ===');

  test('GeminiManager instantiates correctly', () => {
    const m = new GeminiManager();
    assert.ok(m);
    assert.strictEqual(typeof m.addKey, 'function');
    assert.strictEqual(typeof m.removeKey, 'function');
  });

  test('GeminiManager addKey stores key securely', () => {
    const m = new GeminiManager();
    m.addKey('test-key-123', 'test-label');
    const summary = m.getSummary();
    assert.ok(!JSON.stringify(summary).includes('test-key-123'));
    assert.ok(summary.labels.includes('test-label'));
  });

  test('GeminiManager removeKey works', () => {
    const m = new GeminiManager();
    m.addKey('key1', 'label1');
    assert.strictEqual(m.removeKey('label1'), true);
    assert.strictEqual(m.removeKey('nonexistent'), false);
  });

  test('GeminiManager enable/disable key works', () => {
    const m = new GeminiManager();
    m.addKey('key1', 'label1');
    m.disableKey('label1');
    assert.strictEqual(m.getApiKey(), null); // all disabled
    m.enableKey('label1');
    assert.strictEqual(m.getApiKey(), 'key1');
  });

  test('GeminiManager getNextKey rotates keys', () => {
    const m = new GeminiManager();
    m.addKey('key1', 'label1');
    m.addKey('key2', 'label2');
    const first = m.getNextKey();
    const second = m.getNextKey();
    assert.ok(first);
    assert.ok(second);
    // Should rotate (may be same if only 2 keys)
    assert.ok(['key1', 'key2'].includes(first.key));
    assert.ok(['key1', 'key2'].includes(second.key));
  });

  test('GeminiManager rate limiting works', () => {
    const m = new GeminiManager({ rateLimitPerMinute: 2 });
    m.addKey('key1', 'label1');
    
    // First two calls should work
    assert.ok(m.getNextKey());
    m.recordSuccess('label1');
    assert.ok(m.getNextKey());
    m.recordSuccess('label1');
    
    // Third call should be rate-limited
    assert.strictEqual(m.getNextKey(), null);
  });

  test('GeminiManager auto-disables key after max errors', () => {
    const m = new GeminiManager({ maxErrors: 2 });
    m.addKey('key1', 'label1');
    
    m.recordError('label1', new Error('err1'));
    assert.ok(m.getNextKey()); // still active
    
    m.recordError('label1', new Error('err2'));
    assert.strictEqual(m.getNextKey(), null); // auto-disabled
  });

  test('GeminiManager getUsageStats returns correct data', () => {
    const m = new GeminiManager();
    m.addKey('key1', 'label1');
    m.recordSuccess('label1', 100);
    const stats = m.getUsageStats();
    assert.strictEqual(stats.keys.label1.calls, 1);
    assert.strictEqual(stats.keys.label1.tokens, 100);
  });

  test('GeminiManager getSummary never exposes keys', () => {
    const m = new GeminiManager();
    m.addKey('super-secret-key', 'secret');
    const summary = m.getSummary();
    assert.ok(!JSON.stringify(summary).includes('super-secret-key'));
  });
}

// ============================================================================
// KIMI MANAGER TESTS
// ============================================================================
async function runKimiManagerTests() {
  console.log('\n=== KIMI MANAGER ===');

  test('KimiManager instantiates correctly', () => {
    const m = new KimiManager();
    assert.ok(m);
    assert.strictEqual(typeof m.detect, 'function');
    assert.strictEqual(typeof m.fallback, 'function');
  });

  test('KimiManager getInterfaceStatus returns all interfaces', () => {
    const m = new KimiManager();
    const status = m.getInterfaceStatus();
    assert.ok(status.api);
    assert.ok(status.cli);
    assert.ok(status.acp);
  });

  test('KimiManager setActiveInterface works', async () => {
    const m = new KimiManager();
    // Manually mark API as available
    m._interfaceStatus.get('api').available = true;
    m.setActiveInterface('api');
    assert.strictEqual(m.getActiveInterface(), 'api');
  });

  test('KimiManager setActiveInterface throws for unavailable interface', () => {
    const m = new KimiManager();
    try {
      m.setActiveInterface('api');
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('not available'));
    }
  });

  test('KimiManager fallback moves to next interface', () => {
    const m = new KimiManager();
    m._interfaceStatus.get('api').available = true;
    m._interfaceStatus.get('cli').available = true;
    m.setActiveInterface('api');
    const next = m.fallback();
    assert.strictEqual(next, 'cli');
    assert.strictEqual(m.getActiveInterface(), 'cli');
  });

  test('KimiManager fallback returns null when no more interfaces', () => {
    const m = new KimiManager();
    m._interfaceStatus.get('api').available = true;
    m.setActiveInterface('api');
    const next = m.fallback();
    assert.strictEqual(next, null);
  });

  test('KimiManager getInterfaceCapabilities returns correct caps', () => {
    const m = new KimiManager();
    m._interfaceStatus.get('api').available = true;
    m._interfaceStatus.get('api').capabilities = ['completion', 'streaming'];
    const caps = m.getInterfaceCapabilities('api');
    assert.ok(caps.includes('completion'));
    assert.ok(caps.includes('streaming'));
  });

  test('KimiManager getAllCapabilities combines all interfaces', () => {
    const m = new KimiManager();
    m._interfaceStatus.get('api').available = true;
    m._interfaceStatus.get('api').capabilities = ['completion'];
    m._interfaceStatus.get('cli').available = true;
    m._interfaceStatus.get('cli').capabilities = ['completion', 'code'];
    const all = m.getAllCapabilities();
    assert.ok(all.includes('completion'));
    assert.ok(all.includes('code'));
  });

  test('KimiManager recordSuccess tracks usage', () => {
    const m = new KimiManager();
    m.recordSuccess('api', 50);
    const stats = m.getUsageStats();
    assert.strictEqual(stats.api.calls, 1);
    assert.strictEqual(stats.api.tokens, 50);
  });

  test('KimiManager recordError degrades interface after 3 errors', () => {
    const m = new KimiManager();
    m._interfaceStatus.get('api').available = true;
    m._interfaceStatus.get('cli').available = true;
    m._activeInterface = 'api'; // Set active interface
    
    m.recordError('api', new Error('e1'));
    m.recordError('api', new Error('e2'));
    m.recordError('api', new Error('e3'));
    
    assert.strictEqual(m._interfaceStatus.get('api').available, false);
    // Should have fallen back to CLI
    assert.strictEqual(m.getActiveInterface(), 'cli');
  });

  test('KimiManager getSummary never exposes keys', () => {
    const m = new KimiManager();
    m._apiKey = 'super-secret';
    const summary = m.getSummary();
    assert.ok(!JSON.stringify(summary).includes('super-secret'));
  });
}

// ============================================================================
// PROVIDER REGISTRY INTEGRATION
// ============================================================================
async function runRegistryTests() {
  console.log('\n=== PROVIDER REGISTRY INTEGRATION ===');

  await asyncTest('GeminiAdapter registers with ProviderRegistry', async () => {
    const registry = new ProviderRegistry();
    const adapter = new GeminiAdapter();
    registry.registerProvider(adapter);
    assert.ok(registry.getProvider('gemini'));
  });

  await asyncTest('KimiAdapter registers with ProviderRegistry', async () => {
    const registry = new ProviderRegistry();
    const adapter = new KimiAdapter();
    registry.registerProvider(adapter);
    assert.ok(registry.getProvider('kimi'));
  });

  await asyncTest('ProviderRegistry detectAllProviders handles Gemini gracefully', async () => {
    const registry = new ProviderRegistry();
    const adapter = new GeminiAdapter();
    registry.registerProvider(adapter);
    await registry.detectAllProviders();
    // Should not crash regardless of API key availability
    const status = await adapter.status();
    assert.ok(status);
  });

  await asyncTest('ProviderRegistry detectAllProviders handles Kimi gracefully', async () => {
    const registry = new ProviderRegistry();
    const adapter = new KimiAdapter();
    registry.registerProvider(adapter);
    await registry.detectAllProviders();
    const status = await adapter.status();
    assert.ok(status);
  });
}

// ============================================================================
// MAIN
// ============================================================================
async function run() {
  await runGeminiTests();
  await runKimiTests();
  await runGeminiManagerTests();
  await runKimiManagerTests();
  await runRegistryTests();

  console.log('\n' + '='.repeat(60));
  console.log(`PHASE 5 TEST RESULTS: ${passed} passed, ${failed} failed`);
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
