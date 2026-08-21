/**
 * ============================================================================
 * PROVIDERS INDEX - Universal Native Provider Architecture
 * Central export point for all provider-related components
 * ============================================================================
 */

'use strict';

// Core components
const { NativeAIProvider, ProviderStatus, ModelCapability } = require('./NativeAIProvider');
const { ProviderRegistry, getRegistry } = require('./ProviderRegistry');
const { ModelRegistry, getModelRegistry } = require('./ModelRegistry');
const { CapabilityRegistry, getCapabilityRegistry } = require('./CapabilityRegistry');
const { AuthenticationManager, getAuthManager, ApiKeyStrategy } = require('./AuthenticationManager');
const { ProviderHealthManager, getHealthManager } = require('./ProviderHealthManager');

// Adapters
const OllamaAdapter = require('./OllamaAdapter');
const OpenAIAdapter = require('./OpenAIAdapter');
const ClaudeAdapter = require('./ClaudeAdapter');
const GeminiAdapter = require('./GeminiAdapter');
const DeepSeekAdapter = require('./DeepSeekAdapter');
const QwenAdapter = require('./QwenAdapter');
const KimiAdapter = require('./KimiAdapter');
const OpenRouterAdapter = require('./OpenRouterAdapter');
const OmniRouteAdapter = require('./OmniRouteAdapter');

// CLI Backend Components
const { NativeCLI, CLIStatus, CLICapability } = require('./NativeCLI');
const { CLIDetector } = require('./CLIDetector');
const CLIAdapter = require('./CLIAdapter');
const { CLIRegistry } = require('./CLIRegistry');
const { CLIRouter } = require('./CLIRouter');

// Managers
const GeminiManager = require('./GeminiManager');
const KimiManager = require('./KimiManager');

// Adapter registry
const adapters = {
  ollama: OllamaAdapter,
  openai: OpenAIAdapter,
  claude: ClaudeAdapter,
  gemini: GeminiAdapter,
  deepseek: DeepSeekAdapter,
  qwen: QwenAdapter,
  kimi: KimiAdapter,
  openrouter: OpenRouterAdapter,
  omniroute: OmniRouteAdapter
};

/**
 * Create a provider instance by ID
 */
function createProvider(providerId, config = {}) {
  const AdapterClass = adapters[providerId];
  if (!AdapterClass) {
    throw new Error(`Unknown provider: ${providerId}`);
  }
  return new AdapterClass(config);
}

/**
 * Get all available adapter IDs
 */
function getAvailableAdapters() {
  return Object.keys(adapters);
}

module.exports = {
  // Core classes
  NativeAIProvider,
  ProviderRegistry,
  ModelRegistry,
  CapabilityRegistry,
  AuthenticationManager,
  ProviderHealthManager,

  // CLI Backend Components
  NativeCLI,
  CLIDetector,
  CLIAdapter,
  CLIRegistry,
  CLIRouter,

  // Enums
  ProviderStatus,
  ModelCapability,
  CLIStatus,
  CLICapability,

  // Singleton getters
  getRegistry,
  getModelRegistry,
  getCapabilityRegistry,
  getAuthManager,
  getHealthManager,

  // Adapters
  OllamaAdapter,
  OpenAIAdapter,
  ClaudeAdapter,
  GeminiAdapter,
  DeepSeekAdapter,
  QwenAdapter,
  KimiAdapter,
  OpenRouterAdapter,
  OmniRouteAdapter,

  // Managers
  GeminiManager,
  KimiManager,

  // Helper functions
  createProvider,
  getAvailableAdapters,
  adapters
};
