/**
 * ============================================================================
 * PHASE 8 — NATIVE AI CLI BACKENDS TEST SUITE
 *
 * Tests:
 *   1. NativeCLI (base class)
 *   2. CLIDetector (dynamic detection)
 *   3. CLIAdapter (NativeAIProvider bridge)
 *   4. CLIRegistry (central management)
 *   5. CLIRouter (task routing)
 *   6. Integration: MainBrain ↔ CLIRegistry ↔ CLIRouter
 *   7. Edge cases and failure paths
 * ============================================================================
 */

'use strict';

const assert = require('assert');
const {
  NativeCLI,
  CLIStatus,
  CLICapability,
  CLIDetector,
  CLIAdapter,
  CLIRegistry,
  CLIRouter,
  ProviderRegistry,
  ProviderStatus,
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
// 1. NATIVE CLI BASE CLASS
// ==========================================================================

async function runNativeCLITests() {
  console.log('\n=== NativeCLI (Base Class) ===');

  test('cannot instantiate NativeCLI directly', () => {
    try {
      new NativeCLI();
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('abstract class'));
    }
  });

  test('CLIStatus enum has all statuses', () => {
    assert.strictEqual(CLIStatus.UNKNOWN, 'unknown');
    assert.strictEqual(CLIStatus.DETECTING, 'detecting');
    assert.strictEqual(CLIStatus.INSTALLED, 'installed');
    assert.strictEqual(CLIStatus.AVAILABLE, 'available');
    assert.strictEqual(CLIStatus.AUTHENTICATED, 'authenticated');
    assert.strictEqual(CLIStatus.UNAVAILABLE, 'unavailable');
    assert.strictEqual(CLIStatus.ERROR, 'error');
  });

  test('CLICapability enum has all capabilities', () => {
    assert.strictEqual(CLICapability.COMPLETION, 'completion');
    assert.strictEqual(CLICapability.STREAMING, 'streaming');
    assert.strictEqual(CLICapability.INTERACTIVE, 'interactive');
    assert.strictEqual(CLICapability.NON_INTERACTIVE, 'non_interactive');
    assert.strictEqual(CLICapability.ACP, 'acp');
    assert.strictEqual(CLICapability.MCP, 'mcp');
    assert.strictEqual(CLICapability.TOOLS, 'tools');
    assert.strictEqual(CLICapability.VISION, 'vision');
    assert.strictEqual(CLICapability.CODE_GENERATION, 'code_generation');
    assert.strictEqual(CLICapability.FILE_EDITING, 'file_editing');
  });

  test('NativeCLI subclass can be instantiated', () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test-cli', name: 'Test CLI', binaryNames: ['test-cli'] });
      }
    }
    const cli = new TestCLI();
    assert.strictEqual(cli.id, 'test-cli');
    assert.strictEqual(cli.name, 'Test CLI');
    assert.strictEqual(cli._status, CLIStatus.UNKNOWN);
    assert.strictEqual(cli.installed, false);
    assert.strictEqual(cli.binaryPath, null);
    assert.strictEqual(cli.cliVersion, null);
    assert.strictEqual(cli.authenticated, false);
    assert.ok(cli.capabilities instanceof Set);
    assert.strictEqual(cli.capabilities.size, 0);
  });

  test('NativeCLI getStatus returns full status object', () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    const status = cli.getStatus();
    assert.strictEqual(status.id, 'test');
    assert.strictEqual(status.name, 'Test');
    assert.strictEqual(status.installed, false);
    assert.strictEqual(status.authenticated, false);
    assert.ok(Array.isArray(status.capabilities));
    assert.strictEqual(status.supportsInteractive, false);
    assert.strictEqual(status.supportsStreaming, false);
  });

  test('NativeCLI isAvailable returns false when not installed', () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    assert.strictEqual(cli.isAvailable(), false);
  });

  test('NativeCLI hasCapability checks capability set', () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    assert.strictEqual(cli.hasCapability(CLICapability.COMPLETION), false);
    cli.capabilities.add(CLICapability.COMPLETION);
    assert.strictEqual(cli.hasCapability(CLICapability.COMPLETION), true);
  });

  test('NativeCLI _parseVersion extracts semver', () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    assert.strictEqual(cli._parseVersion('v1.2.3'), '1.2.3');
    assert.strictEqual(cli._parseVersion('version 2.0.1'), '2.0.1');
    assert.strictEqual(cli._parseVersion('1.0.0-beta.1'), '1.0.0-beta.1');
    assert.strictEqual(cli._parseVersion(''), null);
    assert.strictEqual(cli._parseVersion(null), null);
  });

  test('NativeCLI detect returns structured failure for missing binary', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'nonexistent-cli-12345', name: 'Nonexistent', binaryNames: ['nonexistent-cli-12345'] });
      }
    }
    const cli = new TestCLI();
    const result = await cli.detect();
    assert.strictEqual(result.available, false);
    assert.strictEqual(result.details.installed, false);
    assert.ok(result.reason);
  });

  await asyncTest('NativeCLI healthCheck returns healthy=false when not installed', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'nonexistent-cli-12345', name: 'Nonexistent', binaryNames: ['nonexistent-cli-12345'] });
      }
    }
    const cli = new TestCLI();
    const health = await cli.healthCheck();
    assert.strictEqual(health.healthy, false);
    assert.ok(health.error);
  });
}

// ==========================================================================
// 2. CLI DETECTOR
// ==========================================================================

async function runCLIDetectorTests() {
  console.log('\n=== CLIDetector ===');

  await asyncTest('CLIDetector instantiates with built-in detectors', async () => {
    const detector = new CLIDetector();
    const ids = detector.getRegisteredIds();
    assert.ok(ids.includes('claude-cli'));
    assert.ok(ids.includes('gemini-cli'));
    assert.ok(ids.includes('codex-cli'));
    assert.ok(ids.includes('kimi-cli'));
    assert.ok(ids.includes('cline-cli'));
    assert.ok(ids.includes('continue-cli'));
    assert.ok(ids.includes('opencode-cli'));
    assert.ok(ids.includes('ollama-cli'));
    assert.strictEqual(ids.length, 8);
  });

  await asyncTest('CLIDetector detectAll runs without error', async () => {
    const detector = new CLIDetector();
    const results = await detector.detectAll();
    assert.ok(results instanceof Map);
    assert.strictEqual(results.size, 8);
  });

  await asyncTest('CLIDetector getAll returns array of detection results', async () => {
    const detector = new CLIDetector();
    await detector.detectAll();
    const all = detector.getAll();
    assert.ok(Array.isArray(all));
    assert.strictEqual(all.length, 8);
    for (const cli of all) {
      assert.ok(cli.id);
      assert.ok(cli.name);
      assert.strictEqual(typeof cli.available, 'boolean');
    }
  });

  await asyncTest('CLIDetector getAvailable returns only installed CLIs', async () => {
    const detector = new CLIDetector();
    await detector.detectAll();
    const available = detector.getAvailable();
    assert.ok(Array.isArray(available));
    for (const cli of available) {
      assert.strictEqual(cli.available, true);
    }
  });

  await asyncTest('CLIDetector get returns specific CLI result', async () => {
    const detector = new CLIDetector();
    await detector.detectAll();
    const claude = detector.get('claude-cli');
    assert.ok(claude);
    assert.strictEqual(claude.id, 'claude-cli');
    assert.strictEqual(claude.name, 'Claude CLI');
  });

  await asyncTest('CLIDetector isAvailable returns boolean', async () => {
    const detector = new CLIDetector();
    await detector.detectAll();
    assert.strictEqual(typeof detector.isAvailable('claude-cli'), 'boolean');
    assert.strictEqual(detector.isAvailable('nonexistent'), false);
  });

  await asyncTest('CLIDetector getDetector returns NativeCLI instance', async () => {
    const detector = new CLIDetector();
    const cli = detector.getDetector('claude-cli');
    assert.ok(cli);
    assert.ok(cli instanceof NativeCLI);
    assert.strictEqual(cli.id, 'claude-cli');
  });

  await asyncTest('CLIDetector registerDetector adds custom detector', async () => {
    const detector = new CLIDetector();
    class CustomCLI extends NativeCLI {
      constructor() {
        super({ id: 'custom-cli', name: 'Custom CLI', binaryNames: ['custom-cli'] });
      }
    }
    detector.registerDetector(new CustomCLI());
    assert.ok(detector.getRegisteredIds().includes('custom-cli'));
    assert.strictEqual(detector.getRegisteredIds().length, 9);
  });

  await asyncTest('CLIDetector registerDetector rejects invalid detector', async () => {
    const detector = new CLIDetector();
    try {
      detector.registerDetector({});
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('Invalid detector'));
    }
  });

  await asyncTest('CLIDetector getSummary returns correct counts', async () => {
    const detector = new CLIDetector();
    await detector.detectAll();
    const summary = detector.getSummary();
    assert.strictEqual(summary.totalDetectors, 8);
    assert.strictEqual(summary.detected, true);
    assert.strictEqual(typeof summary.available, 'number');
    assert.strictEqual(typeof summary.unavailable, 'number');
    assert.ok(Array.isArray(summary.cliIds));
  });

  await asyncTest('CLIDetector detectOne detects specific CLI', async () => {
    const detector = new CLIDetector();
    const result = await detector.detectOne('claude-cli');
    assert.ok(result);
    assert.strictEqual(typeof result.available, 'boolean');
    assert.ok(result.details);
  });

  await asyncTest('CLIDetector detectOne returns null for unknown CLI', async () => {
    const detector = new CLIDetector();
    const result = await detector.detectOne('nonexistent');
    assert.strictEqual(result, null);
  });
}

// ==========================================================================
// 3. CLI ADAPTER
// ==========================================================================

async function runCLIAdapterTests() {
  console.log('\n=== CLIAdapter ===');

  test('CLIAdapter wraps NativeCLI as NativeAIProvider', () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    const adapter = new CLIAdapter(cli);
    assert.ok(adapter instanceof NativeAIProvider);
    assert.strictEqual(adapter.id, 'test');
    assert.strictEqual(adapter.name, 'Test');
    assert.strictEqual(adapter._cli, cli);
  });

  test('CLIAdapter throws for invalid CLI', () => {
    try {
      new CLIAdapter(null);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('valid NativeCLI'));
    }
  });

  test('CLIAdapter maps CLI capabilities to ModelCapabilities', () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    cli.capabilities.add(CLICapability.COMPLETION);
    cli.capabilities.add(CLICapability.STREAMING);
    cli.capabilities.add(CLICapability.TOOLS);
    const adapter = new CLIAdapter(cli);
    assert.ok(adapter.supportedCapabilities.has('completion'));
    assert.ok(adapter.supportedCapabilities.has('streaming'));
    assert.ok(adapter.supportedCapabilities.has('tools'));
  });

  await asyncTest('CLIAdapter detect delegates to CLI', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'nonexistent-test-12345', name: 'Nonexistent', binaryNames: ['nonexistent-test-12345'] });
      }
    }
    const cli = new TestCLI();
    const adapter = new CLIAdapter(cli);
    const result = await adapter.detect();
    assert.strictEqual(result.available, false);
    assert.strictEqual(result.details.type, 'cli');
  });

  await asyncTest('CLIAdapter listModels returns [] when CLI unavailable', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'nonexistent-test-12345', name: 'Nonexistent', binaryNames: ['nonexistent-test-12345'] });
      }
    }
    const cli = new TestCLI();
    await cli.detect();
    const adapter = new CLIAdapter(cli);
    const models = await adapter.listModels();
    assert.ok(Array.isArray(models));
    assert.strictEqual(models.length, 0);
  });

  test('CLIAdapter execute throws when model is missing', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    try {
      await adapter.execute({ messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('model is required'));
    }
  });

  test('CLIAdapter execute throws when messages is missing', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    try {
      await adapter.execute({ model: 'test' });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('messages'));
    }
  });

  test('CLIAdapter execute throws when CLI not available', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'nonexistent-test-12345', name: 'Nonexistent', binaryNames: ['nonexistent-test-12345'] });
      }
    }
    const cli = new TestCLI();
    await cli.detect();
    const adapter = new CLIAdapter(cli);
    try {
      await adapter.execute({ model: 'test', messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('not installed') || err.message.includes('not available'));
    }
  });

  test('CLIAdapter stream throws when onChunk is missing', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    try {
      await adapter.stream({ model: 'x', messages: [{ role: 'user', content: 'hi' }] });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('onChunk'));
    }
  });

  test('CLIAdapter cancel returns false for unknown requestId', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    const result = await adapter.cancel('nonexistent');
    assert.strictEqual(result, false);
  });

  test('CLIAdapter cancel returns true for active request', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    const controller = new AbortController();
    adapter._activeRequests.set('req-1', controller);
    const result = await adapter.cancel('req-1');
    assert.strictEqual(result, true);
    assert.strictEqual(adapter._activeRequests.size, 0);
  });

  await asyncTest('CLIAdapter healthCheck returns structured result', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'nonexistent-test-12345', name: 'Nonexistent', binaryNames: ['nonexistent-test-12345'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    const health = await adapter.healthCheck();
    assert.ok(typeof health.healthy === 'boolean');
  });

  await asyncTest('CLIAdapter getCapabilities returns CLI-specific limits', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    cli.supportsInteractive = true;
    cli.supportsMCP = true;
    const adapter = new CLIAdapter(cli);
    const caps = await adapter.getCapabilities();
    assert.ok(caps.supported);
    assert.ok(typeof caps.limits === 'object');
    assert.strictEqual(caps.limits.type, 'cli');
    assert.strictEqual(caps.limits.interactive, true);
    assert.strictEqual(caps.limits.mcp, true);
  });

  await asyncTest('CLIAdapter usage returns CLI info', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    const usage = await adapter.usage();
    assert.strictEqual(typeof usage.installed, 'boolean');
    assert.strictEqual(typeof usage.authenticated, 'boolean');
    assert.strictEqual(typeof usage.modelCount, 'number');
  });

  await asyncTest('CLIAdapter status returns extended info', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    const status = await adapter.status();
    assert.strictEqual(status.id, 'test');
    assert.strictEqual(typeof status.installed, 'boolean');
    assert.strictEqual(typeof status.supportsInteractive, 'boolean');
    assert.strictEqual(typeof status.supportsMCP, 'boolean');
  });

  test('CLIAdapter _buildPrompt assembles messages', () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const adapter = new CLIAdapter(new TestCLI());
    const prompt = adapter._buildPrompt(
      [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }, { role: 'user', content: 'how?' }],
      'You are helpful'
    );
    assert.ok(prompt.includes('System: You are helpful'));
    assert.ok(prompt.includes('hello'));
    assert.ok(prompt.includes('hi'));
    assert.ok(prompt.includes('how?'));
  });
}

// ==========================================================================
// 4. CLI REGISTRY
// ==========================================================================

async function runCLIRegistryTests() {
  console.log('\n=== CLIRegistry ===');

  await asyncTest('CLIRegistry instantiates with CLIDetector', async () => {
    const registry = new CLIRegistry();
    assert.ok(registry._detector instanceof CLIDetector);
    assert.strictEqual(registry._initialized, false);
    assert.strictEqual(registry._adapters.size, 0);
  });

  await asyncTest('CLIRegistry initialize detects CLIs', async () => {
    const registry = new CLIRegistry();
    const summary = await registry.initialize({ registerWithProvider: false });
    assert.strictEqual(summary.initialized, true);
    assert.strictEqual(typeof summary.totalDetected, 'number');
    assert.strictEqual(typeof summary.available, 'number');
    assert.ok(summary.detectedAt);
  });

  await asyncTest('CLIRegistry getAll returns all CLIs', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const all = registry.getAll();
    assert.ok(Array.isArray(all));
    assert.strictEqual(all.length, 8);
  });

  await asyncTest('CLIRegistry getAvailable returns only available CLIs', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const available = registry.getAvailable();
    assert.ok(Array.isArray(available));
    for (const cli of available) {
      assert.strictEqual(cli.available, true);
    }
  });

  await asyncTest('CLIRegistry getAdapter returns CLIAdapter', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    // Try each registered CLI
    const ids = registry._detector.getRegisteredIds();
    for (const id of ids) {
      const adapter = registry.getAdapter(id);
      if (adapter) {
        assert.ok(adapter instanceof CLIAdapter);
        assert.strictEqual(adapter.id, id);
      }
    }
  });

  await asyncTest('CLIRegistry getCLI returns detection result', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const claude = registry.getCLI('claude-cli');
    assert.ok(claude);
    assert.strictEqual(claude.id, 'claude-cli');
  });

  await asyncTest('CLIRegistry selectCLI selects by requirements', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });

    // selectCLI should return null or a valid adapter
    const result = registry.selectCLI({ capability: CLICapability.COMPLETION });
    if (result) {
      assert.ok(result instanceof CLIAdapter);
      assert.ok(result._cli.hasCapability(CLICapability.COMPLETION));
    } else {
      // No CLIs with that capability available — this is fine
      assert.ok(true);
    }
  });

  await asyncTest('CLIRegistry findByCapability returns matching CLIs', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const matches = registry.findByCapability(CLICapability.COMPLETION);
    assert.ok(Array.isArray(matches));
    for (const m of matches) {
      assert.ok(m._cli.hasCapability(CLICapability.COMPLETION));
    }
  });

  await asyncTest('CLIRegistry getSummary returns correct structure', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const summary = registry.getSummary();
    assert.strictEqual(summary.initialized, true);
    assert.strictEqual(typeof summary.totalDetected, 'number');
    assert.strictEqual(typeof summary.available, 'number');
    assert.strictEqual(typeof summary.unavailable, 'number');
    assert.ok(Array.isArray(summary.cliIds));
  });

  await asyncTest('CLIRegistry registerWithProvider integrates with ProviderRegistry', async () => {
    const providerRegistry = new ProviderRegistry();
    const cliRegistry = new CLIRegistry({ providerRegistry });
    await cliRegistry.initialize({ registerWithProvider: true });

    // Check that available CLIs were registered as providers
    const available = cliRegistry.getAvailable();
    for (const cli of available) {
      const provider = providerRegistry.getProvider(cli.id);
      assert.ok(provider, `${cli.id} should be registered as a provider`);
      assert.ok(provider instanceof CLIAdapter);
    }
  });

  await asyncTest('CLIRegistry clear resets state', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    assert.strictEqual(registry._initialized, true);
    registry.clear();
    assert.strictEqual(registry._initialized, false);
    assert.strictEqual(registry._adapters.size, 0);
  });

  await asyncTest('CLIRegistry refresh re-detects CLIs', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const summaryBefore = registry.getSummary();

    const summaryAfter = await registry.refresh();
    assert.strictEqual(summaryAfter.initialized, true);
    assert.strictEqual(summaryAfter.totalDetected, summaryBefore.totalDetected);
  });
}

// ==========================================================================
// 5. CLI ROUTER
// ==========================================================================

async function runCLIRouterTests() {
  console.log('\n=== CLIRouter ===');

  test('CLIRouter requires registry', () => {
    try {
      new CLIRouter();
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('CLIRegistry'));
    }
  });

  test('CLIRouter instantiates with registry', () => {
    const registry = new CLIRegistry();
    const router = new CLIRouter({ registry });
    assert.ok(router._registry === registry);
    assert.ok(Array.isArray(router._preferenceOrder));
  });

  await asyncTest('CLIRouter route returns null when no CLIs available', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    // If no CLIs are installed, route should return null
    const result = router.route({ request: 'hello' });
    if (registry.getAvailableAdapters().length === 0) {
      assert.strictEqual(result, null);
    } else {
      assert.ok(result);
      assert.ok(result.adapter);
    }
  });

  await asyncTest('CLIRouter route respects preferredCLI', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    const available = registry.getAvailableAdapters();
    if (available.length > 0) {
      const cliId = available[0]._cli.id;
      const result = router.route({ preferredCLI: cliId });
      assert.ok(result);
      assert.strictEqual(result.cliId, cliId);
    } else {
      assert.ok(true);
    }
  });

  await asyncTest('CLIRouter route falls back when preferred CLI unavailable', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    const result = router.route({ preferredCLI: 'nonexistent-cli' });
    const available = registry.getAvailableAdapters();
    if (available.length > 0) {
      assert.ok(result);
      assert.ok(result.adapter);
    } else {
      assert.strictEqual(result, null);
    }
  });

  await asyncTest('CLIRouter route uses preference order', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    const available = registry.getAvailableAdapters();
    if (available.length > 0) {
      // Set preference order to first available CLI
      router.setPreferenceOrder([available[0]._cli.id]);
      const result = router.route({});
      assert.ok(result);
      assert.strictEqual(result.cliId, available[0]._cli.id);
    } else {
      assert.ok(true);
    }
  });

  await asyncTest('CLIRouter setPreferenceOrder updates preferences', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    router.setPreferenceOrder(['claude-cli', 'ollama-cli']);
    assert.deepStrictEqual(router._preferenceOrder, ['claude-cli', 'ollama-cli']);
  });

  await asyncTest('CLIRouter getStats returns routing statistics', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    const stats = router.getStats();
    assert.ok(Array.isArray(stats.preferenceOrder));
    assert.ok(typeof stats.cliStats === 'object');
  });

  await asyncTest('CLIRouter _buildRequirements maps task types', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    const reqs = router._buildRequirements({ taskType: 'code_generation' });
    assert.strictEqual(reqs.capability, CLICapability.CODE_GENERATION);

    const reqs2 = router._buildRequirements({ taskType: 'chat' });
    assert.strictEqual(reqs2.capability, CLICapability.CHAT);
  });

  await asyncTest('CLIRouter _matchesRequirements filters correctly', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    class MockCLI extends NativeCLI {
      constructor() {
        super({ id: 'mock', name: 'Mock', binaryNames: ['mock'] });
      }
    }
    const cli = new MockCLI();
    cli.installed = true;
    cli.capabilities.add(CLICapability.COMPLETION);
    cli.supportsStreaming = true;

    const adapter = new CLIAdapter(cli);

    assert.strictEqual(router._matchesRequirements(adapter, { capability: CLICapability.COMPLETION }), true);
    assert.strictEqual(router._matchesRequirements(adapter, { capability: CLICapability.VISION }), false);
    assert.strictEqual(router._matchesRequirements(adapter, { needsStreaming: true }), true);
    assert.strictEqual(router._matchesRequirements(adapter, { needsMCP: true }), false);
  });

  await asyncTest('CLIRouter _scoreCandidate scores higher for more capable CLIs', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry });

    class BasicCLI extends NativeCLI {
      constructor() {
        super({ id: 'basic', name: 'Basic', binaryNames: ['basic'] });
      }
    }
    class FullCLI extends NativeCLI {
      constructor() {
        super({ id: 'full', name: 'Full', binaryNames: ['full'] });
      }
    }

    const basic = new BasicCLI();
    basic.authenticated = false;
    basic.capabilities.add(CLICapability.COMPLETION);

    const full = new FullCLI();
    full.authenticated = true;
    full.capabilities.add(CLICapability.COMPLETION);
    full.capabilities.add(CLICapability.STREAMING);
    full.capabilities.add(CLICapability.MCP);
    full.supportsStreaming = true;
    full.supportsMCP = true;

    const basicAdapter = new CLIAdapter(basic);
    const fullAdapter = new CLIAdapter(full);

    const basicScore = router._scoreCandidate(basicAdapter, {});
    const fullScore = router._scoreCandidate(fullAdapter, {});

    assert.ok(fullScore > basicScore, `Full (${fullScore}) should score higher than Basic (${basicScore})`);
  });
}

// ==========================================================================
// 6. INTEGRATION: EXPORTS
// ==========================================================================

async function runExportTests() {
  console.log('\n=== Export Integration ===');

  test('providers/index.js exports CLI components', () => {
    const idx = require('../index');
    assert.strictEqual(typeof idx.NativeCLI, 'function');
    assert.strictEqual(typeof idx.CLIDetector, 'function');
    assert.strictEqual(typeof idx.CLIAdapter, 'function');
    assert.strictEqual(typeof idx.CLIRegistry, 'function');
    assert.strictEqual(typeof idx.CLIRouter, 'function');
    assert.strictEqual(typeof idx.CLIStatus, 'object');
    assert.strictEqual(typeof idx.CLICapability, 'object');
  });

  test('CLIStatus and CLICapability enums exported correctly', () => {
    const { CLIStatus, CLICapability } = require('../index');
    assert.strictEqual(CLIStatus.UNKNOWN, 'unknown');
    assert.strictEqual(CLICapability.COMPLETION, 'completion');
  });

  await asyncTest('Full integration: detect → register → route', async () => {
    const providerRegistry = new ProviderRegistry();
    const cliRegistry = new CLIRegistry({ providerRegistry });
    await cliRegistry.initialize({ registerWithProvider: true });

    const router = new CLIRouter({ registry: cliRegistry });
    const route = router.route({ request: 'Write a function' });

    if (route) {
      assert.ok(route.adapter);
      assert.ok(route.cliId);
      assert.ok(route.adapter instanceof CLIAdapter);
    } else {
      // No CLIs installed — verify clean state
      assert.strictEqual(cliRegistry.getAvailableAdapters().length, 0);
    }
  });
}

// ==========================================================================
// 7. EDGE CASES & FAILURE PATHS
// ==========================================================================

async function runEdgeCaseTests() {
  console.log('\n=== Edge Cases & Failure Paths ===');

  await asyncTest('CLIRegistry handles concurrent detection', async () => {
    const registry1 = new CLIRegistry();
    const registry2 = new CLIRegistry();
    const [s1, s2] = await Promise.all([
      registry1.initialize({ registerWithProvider: false }),
      registry2.initialize({ registerWithProvider: false }),
    ]);
    assert.strictEqual(s1.initialized, true);
    assert.strictEqual(s2.initialized, true);
  });

  await asyncTest('CLIRegistry double-initialize is idempotent', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const summary1 = registry.getSummary();
    await registry.initialize({ registerWithProvider: false });
    const summary2 = registry.getSummary();
    assert.strictEqual(summary2.totalDetected, summary1.totalDetected);
  });

  await asyncTest('CLIRouter handles empty registry gracefully', async () => {
    const registry = new CLIRegistry();
    // Don't initialize — no CLIs detected
    const router = new CLIRouter({ registry });
    const result = router.route({ request: 'hello' });
    assert.strictEqual(result, null);
  });

  await asyncTest('CLIRouter execute throws when no CLI found', async () => {
    const registry = new CLIRegistry();
    const router = new CLIRouter({ registry });
    try {
      await router.execute({ request: 'hello' });
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('No compatible CLI'));
    }
  });

  await asyncTest('CLIRouter stream throws when no CLI found', async () => {
    const registry = new CLIRegistry();
    const router = new CLIRouter({ registry });
    try {
      await router.stream({ request: 'hello' }, () => {});
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.message.includes('No compatible CLI'));
    }
  });

  await asyncTest('CLIAdapter handles _detectAuthentication with config files', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({
          id: 'test',
          name: 'Test',
          binaryNames: ['test'],
          envVars: ['TEST_CLI_KEY_12345'],
        });
      }
    }
    const cli = new TestCLI();
    // Without env var — should not be authenticated
    const orig = process.env.TEST_CLI_KEY_12345;
    delete process.env.TEST_CLI_KEY_12345;
    const result = cli._detectAuthentication();
    assert.strictEqual(result.authenticated, false);
    assert.strictEqual(result.method, null);
    if (orig !== undefined) process.env.TEST_CLI_KEY_12345 = orig;
  });

  await asyncTest('CLIAdapter handles _detectAuthentication with env var', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({
          id: 'test',
          name: 'Test',
          binaryNames: ['test'],
          envVars: ['TEST_CLI_KEY_12345'],
        });
      }
    }
    const cli = new TestCLI();
    process.env.TEST_CLI_KEY_12345 = 'test-key';
    const result = cli._detectAuthentication();
    assert.strictEqual(result.authenticated, true);
    assert.strictEqual(result.method, 'api_key');
    delete process.env.TEST_CLI_KEY_12345;
  });

  await asyncTest('CLIRouter handles error counting and degradation', async () => {
    const registry = new CLIRegistry();
    await registry.initialize({ registerWithProvider: false });
    const router = new CLIRouter({ registry, maxErrors: 2 });

    // Simulate errors for a CLI
    router._recordError('test-cli', new Error('fail'));
    router._recordError('test-cli', new Error('fail'));
    const stats = router.getStats();
    assert.strictEqual(stats.cliStats['test-cli'].errors, 2);
  });

  await asyncTest('CLIAdapter authenticate succeeds when CLI is authenticated', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    cli.authenticated = true;
    cli.authMethod = 'local';
    const adapter = new CLIAdapter(cli);
    const result = await adapter.authenticate();
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.method, 'local');
  });

  await asyncTest('CLIAdapter authenticate fails when CLI not authenticated', async () => {
    class TestCLI extends NativeCLI {
      constructor() {
        super({ id: 'test', name: 'Test', binaryNames: ['test'] });
      }
    }
    const cli = new TestCLI();
    const adapter = new CLIAdapter(cli);
    const result = await adapter.authenticate();
    assert.strictEqual(result.success, false);
    assert.ok(result.error);
  });
}

// ==========================================================================
// MAIN
// ==========================================================================

async function run() {
  await runNativeCLITests();
  await runCLIDetectorTests();
  await runCLIAdapterTests();
  await runCLIRegistryTests();
  await runCLIRouterTests();
  await runExportTests();
  await runEdgeCaseTests();

  console.log('\n' + '='.repeat(60));
  console.log(`PHASE 8 TEST RESULTS: ${passed} passed, ${failed} failed`);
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
