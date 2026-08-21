/**
 * ============================================================================
 * NATIVE AI PROVIDER - Base Interface
 * Universal interface that all AI provider adapters must implement
 * ============================================================================
 */

'use strict';

/**
 * Provider status enum
 */
const ProviderStatus = {
  UNKNOWN: 'unknown',
  DETECTING: 'detecting',
  AUTHENTICATING: 'authenticating',
  READY: 'ready',
  DEGRADED: 'degraded',
  UNAVAILABLE: 'unavailable',
  ERROR: 'error'
};

/**
 * Model capability enum
 */
const ModelCapability = {
  COMPLETION: 'completion',
  STREAMING: 'streaming',
  VISION: 'vision',
  TOOLS: 'tools',
  EMBEDDINGS: 'embeddings',
  FINE_TUNING: 'fine_tuning',
  JSON_MODE: 'json_mode',
  SYSTEM_PROMPT: 'system_prompt'
};

/**
 * NativeAIProvider - Base class for all AI provider adapters
 * Every detected AI provider must be treated as a first-class native backend
 */
class NativeAIProvider {
  constructor(config = {}) {
    if (new.target === NativeAIProvider) {
      throw new Error('NativeAIProvider is an abstract class and cannot be instantiated directly.');
    }

    this.id = config.id || 'unknown';
    this.name = config.name || 'Unknown Provider';
    this.version = config.version || '1.0.0';
    this._status = ProviderStatus.UNKNOWN;
    this.config = config;
    this.authenticated = false;
    this.lastHealthCheck = null;
    this.healthStatus = null;
    this.models = new Map();
    this.supportedCapabilities = new Set();
  }

  /**
   * Detect if this provider is available on the system
   * @returns {Promise<{available: boolean, details?: object}>}
   */
  async detect() {
    throw new Error('detect() must be implemented by subclass');
  }

  /**
   * Authenticate with the provider
   * @param {object} credentials - Authentication credentials
   * @returns {Promise<{success: boolean, token?: string, error?: string}>}
   */
  async authenticate(credentials) {
    throw new Error('authenticate() must be implemented by subclass');
  }

  /**
   * Perform health check on the provider
   * @returns {Promise<{healthy: boolean, latency?: number, error?: string}>}
   */
  async healthCheck() {
    throw new Error('healthCheck() must be implemented by subclass');
  }

  /**
   * List available models from this provider
   * @returns {Promise<ModelInfo[]>}
   */
  async listModels() {
    throw new Error('listModels() must be implemented by subclass');
  }

  /**
   * Get detailed information about a specific model
   * @param {string} modelId - The model identifier
   * @returns {Promise<ModelInfo>}
   */
  async getModelInfo(modelId) {
    throw new Error('getModelInfo() must be implemented by subclass');
  }

  /**
   * Execute a completion request
   * @param {CompletionRequest} request
   * @returns {Promise<CompletionResponse>}
   */
  async execute(request) {
    throw new Error('execute() must be implemented by subclass');
  }

  /**
   * Stream a completion response
   * @param {CompletionRequest} request
   * @param {function} onChunk - Callback for each chunk
   * @returns {Promise<StreamResponse>}
   */
  async stream(request, onChunk) {
    throw new Error('stream() must be implemented by subclass');
  }

  /**
   * Cancel an ongoing request
   * @param {string} requestId - The request to cancel
   * @returns {Promise<boolean>}
   */
  async cancel(requestId) {
    throw new Error('cancel() must be implemented by subclass');
  }

  /**
   * Get provider capabilities
   * @returns {Promise<CapabilityInfo>}
   */
  async getCapabilities() {
    throw new Error('getCapabilities() must be implemented by subclass');
  }

  /**
   * Get usage statistics
   * @returns {Promise<UsageInfo>}
   */
  async usage() {
    throw new Error('usage() must be implemented by subclass');
  }

  /**
   * Get current provider status
   * @returns {Promise<StatusInfo>}
   */
  async status() {
    return {
      id: this.id,
      name: this.name,
      version: this.version,
      status: this._status,
      authenticated: this.authenticated,
      lastHealthCheck: this.lastHealthCheck,
      healthStatus: this.healthStatus,
      modelCount: this.models.size,
      capabilities: Array.from(this.supportedCapabilities)
    };
  }

  /**
   * Helper method to set provider status
   */
  setStatus(status) {
    this._status = status;
  }

  /**
   * Helper method to add a model to the registry
   */
  addModel(model) {
    this.models.set(model.id, model);
  }

  /**
   * Helper method to add a capability
   */
  addCapability(capability) {
    this.supportedCapabilities.add(capability);
  }

  /**
   * Validate that required config fields are present
   */
  validateConfig(requiredFields = []) {
    const missing = requiredFields.filter(field => !this.config[field]);
    if (missing.length > 0) {
      throw new Error(`Missing required config fields: ${missing.join(', ')}`);
    }
    return true;
  }
}

// Type definitions (for documentation purposes)
/**
 * @typedef {Object} ModelInfo
 * @property {string} id - Model identifier
 * @property {string} name - Human-readable name
 * @property {string} provider - Provider ID
 * @property {number} contextLength - Maximum context length
 * @property {number} maxOutput - Maximum output tokens
 * @property {string[]} capabilities - List of capabilities
 * @property {object} pricing - Pricing information
 * @property {object} metadata - Additional metadata
 */

/**
 * @typedef {Object} CompletionRequest
 * @property {string} model - Model identifier
 * @property {Message[]} messages - Array of messages
 * @property {number} temperature - Temperature parameter
 * @property {number} maxTokens - Maximum tokens to generate
 * @property {boolean} stream - Whether to stream the response
 * @property {object} tools - Available tools
 */

/**
 * @typedef {Object} Message
 * @property {string} role - Message role (system, user, assistant)
 * @property {string} content - Message content
 */

/**
 * @typedef {Object} CompletionResponse
 * @property {string} id - Response ID
 * @property {string} model - Model used
 * @property {Message} choice - Generated choice
 * @property {UsageInfo} usage - Token usage
 */

/**
 * @typedef {Object} UsageInfo
 * @property {number} promptTokens - Tokens in prompt
 * @property {number} completionTokens - Tokens in completion
 * @property {number} totalTokens - Total tokens
 */

/**
 * @typedef {Object} CapabilityInfo
 * @property {string[]} supported - Supported capabilities
 * @property {object} limits - Capability limits
 */

/**
 * @typedef {Object} StatusInfo
 * @property {string} id - Provider ID
 * @property {string} name - Provider name
 * @property {string} version - Provider version
 * @property {ProviderStatus} status - Current status
 * @property {boolean} authenticated - Whether authenticated
 * @property {Date} lastHealthCheck - Last health check time
 * @property {object} healthStatus - Health check result
 * @property {number} modelCount - Number of available models
 * @property {string[]} capabilities - Available capabilities
 */

module.exports = { NativeAIProvider, ProviderStatus, ModelCapability };
