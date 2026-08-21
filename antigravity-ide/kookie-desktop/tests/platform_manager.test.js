/* ============================================================================
   TESTS — PLATFORM MANAGER (backend routing + Fedora UI agent availability)
   ============================================================================ */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { getBackend, FedoraUIAgent } = require('../agents/platform_manager');

test('getBackend prefers Fedora WSL over generic WSL', () => {
  assert.strictEqual(getBackend({ hasFedora: true, hasWSL: true }), 'fedora-wsl');
  assert.strictEqual(getBackend({ hasWSL: true }), 'wsl');
  assert.strictEqual(getBackend({}), 'windows');
  assert.strictEqual(getBackend(undefined), 'windows');
});

test('FedoraUIAgent is only available when Fedora is detected', () => {
  assert.strictEqual(FedoraUIAgent.isAvailable({ hasFedora: true }), true);
  assert.strictEqual(FedoraUIAgent.isAvailable({ hasFedora: false }), false);
  assert.strictEqual(FedoraUIAgent.isAvailable({}), false);
  assert.strictEqual(FedoraUIAgent.isAvailable(undefined), false);
});
