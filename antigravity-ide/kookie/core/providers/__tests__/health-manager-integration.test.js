/**
 * ============================================================================
 * HEALTH MANAGER INTEGRATION TEST SUITE
 *
 * Tests the ProviderHealthManager ↔ ProviderRegistry wiring:
 *   1. Standalone health manager
 *   2. connect() to registry
 *   3. Auto-monitoring of all providers (Gemini, Kimi, OpenAI, etc.)
 *   4. Status sync on health changes
 *   5. Alerts and thresholds
 *   6. Disconnect / reconnect
 *   7. ProviderRegistry.setHealthManager integration
 *   8. Full lifecycle (init → detect → monitor → health → status)
 * ============================================================================
 */

'use strict';

const assert = require('assert');
const {
  ProviderRegistry,
  ProviderHealthManager,
  GeminiAdapter,
  KimiAdapter,
  OpenAIAdapter,
  ClaudeAdapter,
  DeepSeekAdapter,
  QwenAdapter,
  ProviderStatus,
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
// 1. STANDALONE HEALTH MANAGER
// ============================================================================
async function runStandaloneTests() {
  console.log('\n=== STANDALONE HEALTH MANAGER ===');

  test('HealthManager instantiates correctly', () => {
    const hm = new ProviderHealthManager();
    assert.ok(hm);
    assert.strictEqual(hm.isConnected(), false);
    assert.strictEqual(hm.getRegistry(), null);
  });

  test('HealthManager records health', () => {
    const hm = new ProviderHealthManager();
    hm.recordHealth({
      provider: 'gemini',
      timestamp: new Date(),
      healthy: true,
      latency: 150,
      details: {},
      error: null,
    });
    const history = hm.getHealthHistory('gemini');
    assert.strictEqual(history.length, 1);
    assert.strictEqual(history[0].healthy, true);
  });

  test('HealthManager getHealthStats works', () => {
    const hm = new ProviderHealthManager();
    hm.recordHealth({ provider: 'kimi', timestamp: new Date(), healthy: true, latency: 100 });
    hm.recordHealth({ provider: 'kimi', timestamp: new Date(), healthy: true, latency: 200 });
    hm.recordHealth({ provider: 'kimi', timestamp: new Date(), healthy: false, latency: 500 });
    const stats = hm.getHealthStats('kimi');
    assert.strictEqual(stats.totalChecks, 3);
    assert.strictEqual(stats.healthyChecks, 2);
    assert.ok(stats.avgLatency > 0);
  });

  test('HealthManager getSystemHealth works', () => {
    const hm = new ProviderHealthManager();
    hm.recordHealth({ provider: 'gemini', timestamp: new Date(), healthy: true, latency: 50 });
    hm.recordHealth({ provider: 'kimi', timestamp: new Date(), healthy: false, latency: 5000 });
    const system = hm.getSystemHealth();
    assert.strictEqual(system.totalProviders, 2);
    assert.strictEqual(system.healthyCount, 1);
    assert.strictEqual(system.unhealthyCount, 1);
    assert.strictEqual(system.connected, false);
  });

  test('HealthManager alerts work', () => {
    const hm = new ProviderHealthManager();
    hm.addAlert({ type: 'test', provider: 'gemini', message: 'test', severity: 'warning', timestamp: new Date() });
    assert.strictEqual(hm.getAlerts().length, 1);
    assert.strictEqual(hm.getAlerts('warning').length, 1);
    hm.clearAlerts();
    assert.strictEqual(hm.getAlerts().length, 0);
  });

  test('HealthManager threshold detection generates alerts', () => {
    const hm = new ProviderHealthManager();
    const before = hm.getAlerts().length;
    const record = { provider: 'gemini', timestamp: new Date(), healthy: false, latency: 6000, error: 'timeout' };
    hm.recordHealth(record);
    hm.checkThresholds(record);
    assert.ok(hm.getAlerts().length > before);
  });

  test('HealthManager keep history limited to 100 per provider', () => {
    const hm = new ProviderHealthManager();
    for (let i = 0; i < 120; i++) {
      hm.recordHealth({ provider: 'p1', timestamp: new Date(), healthy: true, latency: 10 });
    }
    const history = hm.getHealthHistory('p1', 200);
    assert.strictEqual(history.length, 100);
  });
}

// ============================================================================
// 2. CONNECT TO REGISTRY
// ============================================================================
async function runConnectTests() {
  console.log('\n=== CONNECT TO REGISTRY ===');

  await asyncTest('HealthManager connect() to registry', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.registerProvider(new GeminiAdapter());
    registry.registerProvider(new KimiAdapter());

    await hm.connect(registry, { interval: 60000 });

    assert.strictEqual(hm.isConnected(), true);
    assert.strictEqual(hm.getRegistry(), registry);

    hm.disconnect();
  });

  test('HealthManager connect() throws without registry', async () => {
    const hm = new ProviderHealthManager();
    try {
      await hm.connect(null);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('registry is required'));
    }
  });

  await asyncTest('HealthManager disconnect() works', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.registerProvider(new GeminiAdapter());
    await hm.connect(registry);

    assert.strictEqual(hm.isConnected(), true);
    hm.disconnect();
    assert.strictEqual(hm.isConnected(), false);
    assert.strictEqual(hm.getRegistry(), null);
  });

  await asyncTest('HealthManager reconnect() replaces previous connection', async () => {
    const registry1 = new ProviderRegistry();
    const registry2 = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry1.registerProvider(new GeminiAdapter());
    registry2.registerProvider(new KimiAdapter());

    await hm.connect(registry1);
    assert.strictEqual(hm.getRegistry(), registry1);

    await hm.connect(registry2);
    assert.strictEqual(hm.getRegistry(), registry2);

    hm.disconnect();
  });
}

// ============================================================================
// 3. AUTO-MONITORING ALL PROVIDERS
// ============================================================================
async function runAutoMonitorTests() {
  console.log('\n=== AUTO-MONITORING ALL PROVIDERS ===');

  await asyncTest('HealthManager performs health checks on all connected providers', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.registerProvider(new GeminiAdapter());
    registry.registerProvider(new KimiAdapter());
    registry.registerProvider(new OpenAIAdapter());
    registry.registerProvider(new ClaudeAdapter());
    registry.registerProvider(new DeepSeekAdapter());
    registry.registerProvider(new QwenAdapter());

    const results = await hm.performHealthChecks(registry.getAllProviders());

    assert.strictEqual(results.length, 6);

    // Each provider should have a health history entry
    for (const provider of registry.getAllProviders()) {
      const history = hm.getHealthHistory(provider.id);
      assert.ok(history.length >= 1, `Expected health history for ${provider.id}`);
      assert.ok(typeof history[0].healthy === 'boolean');
      assert.ok(typeof history[0].latency === 'number');
    }

    hm.disconnect();
  });

  await asyncTest('HealthManager checkProvider() works for single provider', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.registerProvider(new GeminiAdapter());
    await hm.connect(registry);

    const record = await hm.checkProvider('gemini');
    assert.ok(record);
    assert.strictEqual(record.provider, 'gemini');
    assert.ok(typeof record.healthy === 'boolean');

    hm.disconnect();
  });

  test('HealthManager checkProvider() throws for unknown provider', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();
    registry.registerProvider(new GeminiAdapter());
    await hm.connect(registry);

    try {
      await hm.checkProvider('nonexistent');
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('not found'));
    }

    hm.disconnect();
  });

  test('HealthManager checkProvider() throws when not connected', async () => {
    const hm = new ProviderHealthManager();
    try {
      await hm.checkProvider('gemini');
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('Not connected'));
    }
  });
}

// ============================================================================
// 4. STATUS SYNC
// ============================================================================
async function runStatusSyncTests() {
  console.log('\n=== STATUS SYNC ===');

  await asyncTest('HealthManager syncs provider status on healthy check', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    const gemini = new GeminiAdapter();
    registry.registerProvider(gemini);
    gemini.setStatus(ProviderStatus.READY);

    await hm.connect(registry, { updateStatus: true });

    const record = await hm.checkProvider('gemini');

    // Provider status should reflect health result
    if (record.healthy) {
      assert.strictEqual(gemini._status, ProviderStatus.READY);
    } else {
      assert.strictEqual(gemini._status, ProviderStatus.DEGRADED);
    }

    hm.disconnect();
  });

  await asyncTest('HealthManager does not override UNAVAILABLE status', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    const gemini = new GeminiAdapter();
    registry.registerProvider(gemini);
    gemini.setStatus(ProviderStatus.UNAVAILABLE);

    await hm.connect(registry, { updateStatus: true });

    await hm.checkProvider('gemini');

    // Should stay UNAVAILABLE since it was already unavailable
    assert.strictEqual(gemini._status, ProviderStatus.UNAVAILABLE);

    hm.disconnect();
  });

  await asyncTest('HealthManager records lastHealthCheck timestamp', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    const gemini = new GeminiAdapter();
    registry.registerProvider(gemini);
    gemini.setStatus(ProviderStatus.READY);

    await hm.connect(registry);
    await hm.checkProvider('gemini');

    assert.ok(gemini.lastHealthCheck instanceof Date);

    hm.disconnect();
  });
}

// ============================================================================
// 5. EVENTS
// ============================================================================
async function runEventTests() {
  console.log('\n=== EVENTS ===');

  await asyncTest('HealthManager emits health:recorded events', async () => {
    const hm = new ProviderHealthManager();
    let emitted = false;
    hm.on('health:recorded', () => { emitted = true; });

    hm.recordHealth({ provider: 'gemini', timestamp: new Date(), healthy: true, latency: 100 });
    assert.strictEqual(emitted, true);
  });

  await asyncTest('HealthManager emits alert:new events', async () => {
    const hm = new ProviderHealthManager();
    let emitted = false;
    hm.on('alert:new', () => { emitted = true; });

    hm.addAlert({ type: 'test', provider: 'gemini', message: 'test', severity: 'warning', timestamp: new Date() });
    assert.strictEqual(emitted, true);
  });

  await asyncTest('Registry emits health:check when health manager runs', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();
    let emitted = false;

    registry.on('health:check', () => { emitted = true; });

    registry.registerProvider(new GeminiAdapter());
    await hm.connect(registry, { emitEvents: true });

    await hm.checkProvider('gemini');
    assert.strictEqual(emitted, true);

    hm.disconnect();
  });
}

// ============================================================================
// 6. PROVIDER REGISTRY INTEGRATION
// ============================================================================
async function runRegistryIntegrationTests() {
  console.log('\n=== PROVIDER REGISTRY INTEGRATION ===');

  await asyncTest('Registry.setHealthManager() works', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.setHealthManager(hm);
    assert.strictEqual(registry.getHealthManager(), hm);
  });

  await asyncTest('Registry.setHealthManager() stops own health checks', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.startHealthChecks();
    assert.ok(registry.healthCheckInterval);

    registry.setHealthManager(hm);
    assert.strictEqual(registry.healthCheckInterval, null);
  });

  await asyncTest('Registry.connectHealthManager() starts monitoring', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.registerProvider(new GeminiAdapter());
    registry.setHealthManager(hm);
    await registry.connectHealthManager({ interval: 60000 });

    assert.strictEqual(hm.isConnected(), true);
    assert.strictEqual(hm.getRegistry(), registry);

    hm.disconnect();
  });

  await asyncTest('Registry.getStatus() includes healthManagerConnected', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    const status1 = await registry.getStatus();
    assert.strictEqual(status1.healthManagerConnected, false);

    registry.setHealthManager(hm);
    await registry.connectHealthManager();

    const status2 = await registry.getStatus();
    assert.strictEqual(status2.healthManagerConnected, true);

    hm.disconnect();
  });

  await asyncTest('Registry.initialize() auto-connects health manager', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.setHealthManager(hm);
    await registry.initialize();

    assert.strictEqual(hm.isConnected(), true);
    assert.strictEqual(hm.getRegistry(), registry);

    hm.disconnect();
    registry.stopHealthChecks();
  });
}

// ============================================================================
// 7. FULL LIFECYCLE
// ============================================================================
async function runLifecycleTests() {
  console.log('\n=== FULL LIFECYCLE ===');

  await asyncTest('Full lifecycle: init → detect → monitor → health → status', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager({ monitoringFrequency: 60000 });

    // 1. Attach health manager
    registry.setHealthManager(hm);

    // 2. Register providers
    registry.registerProvider(new GeminiAdapter());
    registry.registerProvider(new KimiAdapter());

    // 3. Initialize (detect + connect health manager)
    await registry.initialize();
    assert.strictEqual(hm.isConnected(), true);

    // 4. Run health checks
    const results = await hm.performHealthChecks(registry.getAllProviders());
    assert.ok(results.length >= 2);

    // 5. Check system health
    const systemHealth = hm.getSystemHealth();
    assert.strictEqual(systemHealth.connected, true);
    assert.ok(systemHealth.totalProviders >= 2);

    // 6. Check registry status
    const status = await registry.getStatus();
    assert.strictEqual(status.healthManagerConnected, true);

    // 7. Check individual provider health
    const geminiHealth = hm.getHealthStats('gemini');
    assert.ok(geminiHealth.totalChecks >= 1);

    const kimiHealth = hm.getHealthStats('kimi');
    assert.ok(kimiHealth.totalChecks >= 1);

    // 8. Cleanup
    hm.disconnect();
    registry.stopHealthChecks();
  });

  await asyncTest('Full lifecycle with all 6 cloud providers', async () => {
    const registry = new ProviderRegistry();
    const hm = new ProviderHealthManager();

    registry.setHealthManager(hm);

    // Register only the 6 cloud providers (skip built-in adapters)
    registry.registerProvider(new OpenAIAdapter());
    registry.registerProvider(new ClaudeAdapter());
    registry.registerProvider(new GeminiAdapter());
    registry.registerProvider(new DeepSeekAdapter());
    registry.registerProvider(new QwenAdapter());
    registry.registerProvider(new KimiAdapter());

    // Detect + connect health manager manually (don't call initialize which adds built-ins)
    await registry.detectAllProviders();
    await hm.connect(registry);

    const results = await hm.performHealthChecks(registry.getAllProviders());
    assert.strictEqual(results.length, 6);

    // All should have health history
    for (const p of registry.getAllProviders()) {
      const history = hm.getHealthHistory(p.id);
      assert.ok(history.length >= 1, `Expected history for ${p.id}`);
    }

    const system = hm.getSystemHealth();
    assert.strictEqual(system.totalProviders, 6);

    hm.disconnect();
  });
}

// ============================================================================
// MAIN
// ============================================================================
async function run() {
  await runStandaloneTests();
  await runConnectTests();
  await runAutoMonitorTests();
  await runStatusSyncTests();
  await runEventTests();
  await runRegistryIntegrationTests();
  await runLifecycleTests();

  console.log('\n' + '='.repeat(60));
  console.log(`HEALTH MANAGER INTEGRATION RESULTS: ${passed} passed, ${failed} failed`);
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
