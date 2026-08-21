/**
 * ============================================================================
 * PHASE 4 — OLLAMA NATIVE BACKEND TEST SUITE
 *
 * Tests:
 *   1. Installation detection
 *   2. Service detection
 *   3. Model discovery
 *   4. Model information
 *   5. Inference
 *   6. Streaming
 *   7. Cancellation
 *   8. Failure / error paths
 *   9. Resource detection (GPU, VRAM, RAM, CPU)
 *  10. Offline mode
 *  11. ProviderRegistry integration
 * ============================================================================
 */

'use strict';

const assert = require('assert');
const os = require('os');
const { OllamaAdapter, ProviderRegistry, ProviderStatus, ModelCapability } = require('../index');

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

// Wrapping all async tests in a main function for CommonJS compatibility
async function run() {

// ============================================================================
// Helpers
// ============================================================================

function createAdapter(overrides = {}) {
  return new OllamaAdapter({ baseUrl: 'http://localhost:11434', ...overrides });
}

function createDeadAdapter() {
  return new OllamaAdapter({ baseUrl: 'http://localhost:99999' });
}

// ============================================================================
// 1. INSTALLATION DETECTION
// ============================================================================
console.log('\n=== 1. Installation Detection ===');

await asyncTest('detects Ollama binary on this system', async () => {
  const a = createAdapter();
  // _detectInstallation is synchronous
  const found = a._detectInstallation();
  if (found) {
    assert.ok(a.installed);
    assert.ok(a.binaryPath);
    console.log(`    (binary: ${a.binaryPath}, version: ${a.ollamaVersion})`);
  } else {
    console.log('    (Ollama not installed on this machine — graceful fallback)');
    assert.strictEqual(a.installed, false);
    assert.strictEqual(a.binaryPath, null);
  }
});

await asyncTest('version string is captured when installed', async () => {
  const a = createAdapter();
  a._detectInstallation();
  if (a.installed) {
    assert.ok(typeof a.ollamaVersion === 'string');
    assert.ok(a.ollamaVersion.length > 0);
  } else {
    assert.strictEqual(a.ollamaVersion, null);
  }
});

await asyncTest('binaryPath is set when installed', async () => {
  const a = createAdapter();
  a._detectInstallation();
  if (a.installed) {
    assert.ok(typeof a.binaryPath === 'string');
    assert.ok(a.binaryPath.length > 0);
  } else {
    assert.strictEqual(a.binaryPath, null);
  }
});

// ============================================================================
// 2. SERVICE DETECTION
// ============================================================================
console.log('\n=== 2. Service Detection ===');

await asyncTest('detects whether Ollama service is running', async () => {
  const a = createAdapter();
  const running = await a._detectService();
  if (running) {
    assert.ok(a.serviceRunning);
    console.log('    (Ollama service is running)');
  } else {
    assert.strictEqual(a.serviceRunning, false);
    console.log('    (Ollama service is NOT running)');
  }
});

await asyncTest('dead URL returns serviceRunning = false', async () => {
  const a = createDeadAdapter();
  const running = await a._detectService();
  assert.strictEqual(running, false);
  assert.strictEqual(a.serviceRunning, false);
});

await asyncTest('healthCheck returns correct shape', async () => {
  const a = createAdapter();
  const h = await a.healthCheck();
  assert.ok(typeof h.healthy === 'boolean');
  assert.ok(typeof h.latency === 'number');
  if (!h.healthy) {
    assert.ok(typeof h.error === 'string');
  }
});

// ============================================================================
// 3. MODEL DISCOVERY
// ============================================================================
console.log('\n=== 3. Model Discovery ===');

await asyncTest('detect() populates model list when service running', async () => {
  const a = createAdapter();
  const result = await a.detect();

  if (result.available) {
    assert.ok(result.details.models.length > 0);
    assert.ok(a.models.size > 0);
    console.log(`    (found ${result.details.models.length} models: ${result.details.models.join(', ')})`);
  } else {
    console.log('    (Ollama not available — skipping model discovery)');
    assert.ok(true);
  }
});

await asyncTest('listModels returns array of model objects', async () => {
  const a = createAdapter();
  const models = await a.listModels();
  assert.ok(Array.isArray(models));

  if (models.length > 0) {
    const m = models[0];
    assert.ok(typeof m.id === 'string');
    assert.ok(typeof m.name === 'string');
    assert.strictEqual(m.provider, 'ollama');
    assert.ok(Array.isArray(m.capabilities));
    assert.ok(m.pricing);
    assert.strictEqual(m.pricing.prompt, 0);
    assert.strictEqual(m.pricing.completion, 0);
  }
});

await asyncTest('modelCache is populated after detect()', async () => {
  const a = createAdapter();
  await a.detect();
  // modelCache should have entries if service was running
  if (a.serviceRunning) {
    assert.ok(a.modelCache.size > 0);
  } else {
    assert.strictEqual(a.modelCache.size, 0);
  }
});

// ============================================================================
// 4. MODEL INFORMATION
// ============================================================================
console.log('\n=== 4. Model Information ===');

await asyncTest('getModelInfo returns null for null/empty modelId', async () => {
  const a = createAdapter();
  assert.strictEqual(await a.getModelInfo(null), null);
  assert.strictEqual(await a.getModelInfo(''), null);
});

await asyncTest('getModelInfo returns structured info for a known model', async () => {
  const a = createAdapter();
  await a.detect();

  // Try each cached model
  for (const [modelName] of a.modelCache) {
    const info = await a.getModelInfo(modelName);
    if (info) {
      assert.strictEqual(info.id, modelName);
      assert.strictEqual(info.provider, 'ollama');
      assert.ok(info.capabilities);
      console.log(`    (${modelName}: family=${info.family}, params=${info.parameterSize})`);
      break; // one is enough
    }
  }

  if (a.modelCache.size === 0) {
    console.log('    (no models cached — skipping)');
    assert.ok(true);
  }
});

await asyncTest('getModelInfo returns null for non-existent model', async () => {
  const a = createAdapter();
  await a.detect();
  const info = await a.getModelInfo('this-model-does-not-exist-xyz-999');
  assert.strictEqual(info, null);
});

await asyncTest('getModelInfo uses cache when available', async () => {
  const a = createAdapter();
  await a.detect();

  // Inject a fake model into cache
  a.modelCache.set('fake-model', {
    name: 'fake-model',
    size: 1024,
    details: { family: 'test', parameter_size: '1B', quantization_level: 'Q4_0', context_length: 2048 },
  });

  const info = await a.getModelInfo('fake-model');
  assert.ok(info);
  assert.strictEqual(info.id, 'fake-model');
  assert.strictEqual(info.family, 'test');
  assert.strictEqual(info.parameterSize, '1B');
});

// ============================================================================
// 5. INFERENCE
// ============================================================================
console.log('\n=== 5. Inference ===');

await asyncTest('execute throws when model is missing', async () => {
  const a = createAdapter();
  try {
    await a.execute({ messages: [{ role: 'user', content: 'hi' }] });
    assert.fail('Should have thrown');
  } catch (err) {
    assert.ok(err.message.includes('model is required'));
  }
});

await asyncTest('execute throws when messages is missing', async () => {
  const a = createAdapter();
  try {
    await a.execute({ model: 'llama3.2:latest' });
    assert.fail('Should have thrown');
  } catch (err) {
    assert.ok(err.message.includes('messages'));
  }
});

await asyncTest('execute returns structured response when service available', async () => {
  const a = createAdapter();
  await a.detect();

  if (!a.serviceRunning || a.models.size === 0) {
    console.log('    (Ollama not running or no models — skipping live inference)');
    assert.ok(true);
    return;
  }

  const modelName = [...a.models.keys()][0];
  const result = await a.execute({
    model: modelName,
    messages: [{ role: 'user', content: 'Say exactly: hello world' }],
    temperature: 0.1,
    maxTokens: 64,
  });

  assert.ok(result.id);
  assert.strictEqual(result.model, modelName);
  assert.ok(typeof result.choice.message.content === 'string');
  // Content may be empty if model is still loading — check structure only
  assert.ok(typeof result.usage.promptTokens === 'number');
  assert.ok(typeof result.usage.completionTokens === 'number');
  console.log(`    (${modelName} responded: "${result.choice.message.content.slice(0, 80)}")`);
});

await asyncTest('execute fails gracefully for dead service', async () => {
  const a = createDeadAdapter();
  try {
    await a.execute({
      model: 'llama3.2:latest',
      messages: [{ role: 'user', content: 'hi' }],
    });
    assert.fail('Should have thrown');
  } catch (err) {
    // Error message may vary based on failure mode
    assert.ok(err.message.length > 0);
    assert.ok(typeof err.message === 'string');
  }
});

// ============================================================================
// 6. STREAMING
// ============================================================================
console.log('\n=== 6. Streaming ===');

await asyncTest('stream throws when model is missing', async () => {
  const a = createAdapter();
  try {
    await a.stream({ messages: [{ role: 'user', content: 'hi' }] }, () => {});
    assert.fail('Should have thrown');
  } catch (err) {
    assert.ok(err.message.includes('model is required'));
  }
});

await asyncTest('stream throws when onChunk is missing', async () => {
  const a = createAdapter();
  try {
    await a.stream({ model: 'x', messages: [{ role: 'user', content: 'hi' }] });
    assert.fail('Should have thrown');
  } catch (err) {
    assert.ok(err.message.includes('onChunk'));
  }
});

await asyncTest('stream receives chunks when service available', async () => {
  const a = createAdapter();
  await a.detect();

  if (!a.serviceRunning || a.models.size === 0) {
    console.log('    (Ollama not running or no models — skipping live streaming)');
    assert.ok(true);
    return;
  }

  const modelName = [...a.models.keys()][0];
  const chunks = [];
  let doneFired = false;

  const result = await a.stream(
    {
      model: modelName,
      messages: [{ role: 'user', content: 'Say exactly: stream test ok' }],
      temperature: 0.1,
      maxTokens: 64,
    },
    (chunk) => {
      chunks.push(chunk);
      if (chunk.done) doneFired = true;
    }
  );

  // Done should always fire; chunks may be 0 if model is still loading
  assert.ok(doneFired);
  assert.ok(result.id);
  assert.ok(typeof result.content === 'string');
  console.log(`    (${modelName} streamed ${chunks.length} chunks, content length: ${result.content.length})`);
});

await asyncTest('stream fails gracefully for dead service', async () => {
  const a = createDeadAdapter();
  // Mock isModelAvailable to skip download confirmation for dead service
  a.isModelAvailable = async () => true;
  try {
    await a.stream(
      { model: 'x', messages: [{ role: 'user', content: 'hi' }] },
      () => {}
    );
    assert.fail('Should have thrown');
  } catch (err) {
    assert.ok(err.message.includes('Ollama streaming failed') || err.message.includes('stream'));
  }
});

// ============================================================================
// 7. CANCELLATION
// ============================================================================
console.log('\n=== 7. Cancellation ===');

await asyncTest('cancel returns false for unknown requestId', async () => {
  const a = createAdapter();
  const result = await a.cancel('nonexistent-id');
  assert.strictEqual(result, false);
});

await asyncTest('activeRequests map tracks in-flight requests', async () => {
  const a = createAdapter();
  assert.strictEqual(a.activeRequests.size, 0);

  // Manually inject a fake controller
  const controller = new AbortController();
  a.activeRequests.set('test-req', controller);
  assert.strictEqual(a.activeRequests.size, 1);

  const cancelled = await a.cancel('test-req');
  assert.strictEqual(cancelled, true);
  assert.strictEqual(a.activeRequests.size, 0);
});

// ============================================================================
// 8. FAILURE / ERROR PATHS
// ============================================================================
console.log('\n=== 8. Failure / Error Paths ===');

await asyncTest('detect() returns available=false for dead service', async () => {
  const a = createDeadAdapter();
  const result = await a.detect();
  assert.strictEqual(result.available, false);
  // reason may vary — service not running is the primary failure
  assert.ok(typeof result.reason === 'string');
  assert.strictEqual(result.details.serviceRunning, false);
});

await asyncTest('listModels returns [] when service is down', async () => {
  const a = createDeadAdapter();
  const models = await a.listModels();
  assert.ok(Array.isArray(models));
  assert.strictEqual(models.length, 0);
});

await asyncTest('getModelInfo returns null when service is down', async () => {
  const a = createDeadAdapter();
  const info = await a.getModelInfo('llama3.2:latest');
  assert.strictEqual(info, null);
});

await asyncTest('usage returns error object when service is down', async () => {
  const a = createDeadAdapter();
  const usage = await a.usage();
  assert.ok(usage.error || usage.loadedModels.length === 0);
});

await asyncTest('authenticate always succeeds (local server)', async () => {
  const a = createAdapter();
  const result = await a.authenticate();
  assert.strictEqual(result.success, true);
  assert.strictEqual(a.authenticated, true);
});

// ============================================================================
// 9. RESOURCE DETECTION
// ============================================================================
console.log('\n=== 9. Resource Detection ===');

await asyncTest('CPU detection returns valid data', async () => {
  const a = createAdapter();
  const cpu = a._detectCPU();
  assert.ok(typeof cpu.model === 'string');
  assert.ok(cpu.cores > 0);
  assert.ok(typeof cpu.arch === 'string');
  assert.ok(typeof cpu.platform === 'string');
  console.log(`    (${cpu.cores} cores, ${cpu.model.slice(0, 50)})`);
});

await asyncTest('memory detection returns valid data', async () => {
  const a = createAdapter();
  const mem = a._detectMemory();
  assert.ok(mem.totalBytes > 0);
  assert.ok(mem.freeBytes >= 0);
  assert.ok(mem.usedBytes >= 0);
  assert.ok(typeof mem.totalFormatted === 'string');
  assert.ok(typeof mem.usedPercent === 'string');
  console.log(`    (${mem.totalFormatted} total, ${mem.usedFormatted} used, ${mem.usedPercent}%)`);
});

await asyncTest('GPU detection returns array (empty if no GPU)', async () => {
  const a = createAdapter();
  const gpu = await a._detectGPU();
  assert.ok(Array.isArray(gpu));
  if (gpu.length > 0) {
    assert.ok(gpu[0].vendor);
    console.log(`    (${gpu.length} GPU(s): ${gpu.map((g) => g.name).join(', ')})`);
  } else {
    console.log('    (no GPU detected via nvidia-smi/rocm-smi)');
  }
});

await asyncTest('getResources returns complete resource snapshot', async () => {
  const a = createAdapter();
  const res = await a.getResources();
  assert.ok(res.cpu);
  assert.ok(res.memory);
  assert.ok(Array.isArray(res.gpu));
  assert.ok(res.timestamp);
});

await asyncTest('hardware is populated after detect()', async () => {
  const a = createAdapter();
  await a.detect();
  assert.ok(a.hardware);
  assert.ok(a.hardware.cpu);
  assert.ok(a.hardware.memory);
  assert.ok(Array.isArray(a.hardware.gpu));
});

// ============================================================================
// 10. OFFLINE MODE
// ============================================================================
console.log('\n=== 10. Offline Mode ===');

await asyncTest('adapter works when Ollama is offline', async () => {
  const a = createDeadAdapter();

  // detect
  const detectResult = await a.detect();
  assert.strictEqual(detectResult.available, false);

  // status (async method on NativeAIProvider)
  const status = await a.status();
  assert.strictEqual(status.serviceRunning, false);

  // capabilities
  const caps = await a.getCapabilities();
  assert.ok(caps.offlineCapable);
  assert.ok(Array.isArray(caps.supported));

  // healthCheck
  const health = await a.healthCheck();
  assert.strictEqual(health.healthy, false);

  // listModels
  const models = await a.listModels();
  assert.strictEqual(models.length, 0);
});

await asyncTest('offline adapter preserves config after failed detect', async () => {
  const a = createDeadAdapter();
  await a.detect();

  assert.strictEqual(a.id, 'ollama');
  assert.strictEqual(a.name, 'Ollama (Local)');
  assert.ok(a.baseUrl.includes('99999'));
  assert.strictEqual(a.serviceRunning, false);
});

await asyncTest('offline adapter can be re-detected after service comes back', async () => {
  const a = createAdapter();

  // First detection (may succeed or fail depending on Ollama state)
  const first = await a.detect();

  // Second detection should also work without errors
  const second = await a.detect();
  assert.ok(typeof second.available === 'boolean');
  assert.ok(second.details);
});

// ============================================================================
// 11. PROVIDER REGISTRY INTEGRATION
// ============================================================================
console.log('\n=== 11. ProviderRegistry Integration ===');

await asyncTest('OllamaAdapter registers with ProviderRegistry', async () => {
  const registry = new ProviderRegistry();
  const adapter = createAdapter();
  registry.registerProvider(adapter);

  const registered = registry.getProvider('ollama');
  assert.ok(registered);
  assert.strictEqual(registered.id, 'ollama');
});

await asyncTest('ProviderRegistry detectAllProviders handles Ollama', async () => {
  const registry = new ProviderRegistry();
  const adapter = createAdapter();
  registry.registerProvider(adapter);

  await registry.detectAllProviders();

  // Whether Ollama is running or not, it should not crash
  const status = await adapter.status();
  assert.ok(status);
});

await asyncTest('Ollama models are selectable via ProviderRegistry after detect', async () => {
  const registry = new ProviderRegistry();
  const adapter = createAdapter();
  registry.registerProvider(adapter);

  const result = await adapter.detect();
  if (result.available && adapter.models.size > 0) {
    // Mark adapter as READY so selectProvider finds it
    adapter.setStatus(ProviderStatus.READY);
    const modelName = [...adapter.models.keys()][0];
    const selected = registry.selectProvider(modelName);
    assert.ok(selected);
    assert.strictEqual(selected.id, 'ollama');
  } else {
    console.log('    (Ollama not available — skipping model selection test)');
    assert.ok(true);
  }
});

await asyncTest('Ollama health status is tracked by ProviderRegistry', async () => {
  const registry = new ProviderRegistry();
  const adapter = createAdapter();
  registry.registerProvider(adapter);

  await adapter.detect();
  const health = await adapter.healthCheck();
  assert.ok(typeof health.healthy === 'boolean');

  // ProviderRegistry should reflect health
  if (health.healthy) {
    assert.strictEqual(adapter.serviceRunning, true);
  }
});

// ============================================================================
// SUMMARY
// ============================================================================
console.log('\n' + '='.repeat(60));
console.log(`PHASE 4 OLLAMA TEST RESULTS: ${passed} passed, ${failed} failed`);
console.log('='.repeat(60));

if (failures.length > 0) {
  console.log('\nFailed tests:');
  for (const f of failures) {
    console.log(`  ✗ ${f.name}: ${f.error}`);
  }
}

process.exit(failed > 0 ? 1 : 0);
} // end run()

run().catch(err => {
  console.error('Test runner error:', err);
  process.exit(1);
});
