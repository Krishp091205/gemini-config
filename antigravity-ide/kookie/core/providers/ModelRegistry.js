/**
 * ============================================================================
 * MODEL REGISTRY - Central Model Management
 * Tracks all available models across providers with metadata and capabilities
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');

/**
 * ModelRegistry - Manages model information across all providers
 */
class ModelRegistry extends EventEmitter {
  constructor() {
    super();
    this.models = new Map();
    this.modelsByProvider = new Map();
    this.modelsByCapability = new Map();
    this.aliases = new Map();
  }

  /**
   * Register a model from a provider
   */
  registerModel(model, providerId) {
    if (!model || !model.id) {
      throw new Error('Invalid model: must have an id');
    }

    const modelKey = `${providerId}/${model.id}`;
    
    const modelInfo = {
      ...model,
      provider: providerId,
      registeredAt: new Date(),
      lastSeen: new Date()
    };

    this.models.set(modelKey, modelInfo);

    // Index by provider
    if (!this.modelsByProvider.has(providerId)) {
      this.modelsByProvider.set(providerId, new Set());
    }
    this.modelsByProvider.get(providerId).add(modelKey);

    // Index by capabilities
    if (model.capabilities) {
      for (const cap of model.capabilities) {
        if (!this.modelsByCapability.has(cap)) {
          this.modelsByCapability.set(cap, new Set());
        }
        this.modelsByCapability.get(cap).add(modelKey);
      }
    }

    this.emit('model:registered', modelInfo);
    return modelInfo;
  }

  /**
   * Unregister a model
   */
  unregisterModel(modelKey) {
    const model = this.models.get(modelKey);
    if (!model) return false;

    // Remove from provider index
    const providerModels = this.modelsByProvider.get(model.provider);
    if (providerModels) {
      providerModels.delete(modelKey);
      if (providerModels.size === 0) {
        this.modelsByProvider.delete(model.provider);
      }
    }

    // Remove from capability index
    if (model.capabilities) {
      for (const cap of model.capabilities) {
        const capModels = this.modelsByCapability.get(cap);
        if (capModels) {
          capModels.delete(modelKey);
          if (capModels.size === 0) {
            this.modelsByCapability.delete(cap);
          }
        }
      }
    }

    this.models.delete(modelKey);
    this.emit('model:unregistered', modelKey);
    return true;
  }

  /**
   * Get a model by key (provider/modelId)
   */
  getModel(modelKey) {
    return this.models.get(modelKey);
  }

  /**
   * Get model by alias
   */
  getModelByAlias(alias) {
    const modelKey = this.aliases.get(alias);
    return modelKey ? this.models.get(modelKey) : null;
  }

  /**
   * Set an alias for a model
   */
  setAlias(alias, modelKey) {
    if (!this.models.has(modelKey)) {
      throw new Error(`Model ${modelKey} not found`);
    }
    this.aliases.set(alias, modelKey);
    this.emit('alias:set', { alias, modelKey });
  }

  /**
   * Get all models
   */
  getAllModels() {
    return Array.from(this.models.values());
  }

  /**
   * Get models by provider
   */
  getModelsByProvider(providerId) {
    const modelKeys = this.modelsByProvider.get(providerId) || new Set();
    return Array.from(modelKeys).map(key => this.models.get(key)).filter(Boolean);
  }

  /**
   * Get models by capability
   */
  getModelsByCapability(capability) {
    const modelKeys = this.modelsByCapability.get(capability) || new Set();
    return Array.from(modelKeys).map(key => this.models.get(key)).filter(Boolean);
  }

  /**
   * Search models by query
   */
  searchModels(query) {
    const queryLower = query.toLowerCase();
    return this.getAllModels().filter(model => 
      model.id.toLowerCase().includes(queryLower) ||
      (model.name && model.name.toLowerCase().includes(queryLower)) ||
      (model.description && model.description.toLowerCase().includes(queryLower))
    );
  }

  /**
   * Filter models by criteria
   */
  filterModels(criteria = {}) {
    return this.getAllModels().filter(model => {
      if (criteria.provider && model.provider !== criteria.provider) return false;
      if (criteria.minContextLength && (!model.contextLength || model.contextLength < criteria.minContextLength)) return false;
      if (criteria.capabilities) {
        const modelCaps = model.capabilities || [];
        if (!criteria.capabilities.every(cap => modelCaps.includes(cap))) return false;
      }
      if (criteria.maxPrice && model.pricing) {
        const price = model.pricing.prompt || 0;
        if (price > criteria.maxPrice) return false;
      }
      return true;
    });
  }

  /**
   * Get the best model for a given use case
   */
  selectModel(requirements = {}) {
    const candidates = this.filterModels({
      capabilities: requirements.capabilities || [],
      minContextLength: requirements.minContextLength || 0
    });

    if (candidates.length === 0) return null;

    // Sort by suitability (could be enhanced with scoring algorithm)
    candidates.sort((a, b) => {
      // Prefer models with more capabilities
      const aScore = (a.capabilities || []).length;
      const bScore = (b.capabilities || []).length;
      return bScore - aScore;
    });

    return candidates[0];
  }

  /**
   * Update model information
   */
  updateModel(modelKey, updates) {
    const model = this.models.get(modelKey);
    if (!model) return null;

    const updatedModel = { ...model, ...updates, lastSeen: new Date() };
    this.models.set(modelKey, updatedModel);
    this.emit('model:updated', updatedModel);
    return updatedModel;
  }

  /**
   * Get registry statistics
   */
  getStats() {
    const models = this.getAllModels();
    const providers = Array.from(this.modelsByProvider.keys());
    const capabilities = Array.from(this.modelsByCapability.keys());

    return {
      totalModels: models.length,
      providerCount: providers.length,
      capabilityCount: capabilities.length,
      providers: providers.map(p => ({
        id: p,
        modelCount: this.modelsByProvider.get(p).size
      })),
      capabilities: capabilities.map(c => ({
        name: c,
        modelCount: this.modelsByCapability.get(c).size
      }))
    };
  }

  /**
   * Clear all registered models
   */
  clear() {
    this.models.clear();
    this.modelsByProvider.clear();
    this.modelsByCapability.clear();
    this.aliases.clear();
    this.emit('registry:cleared');
  }
}

// Singleton instance
let instance = null;

function getModelRegistry() {
  if (!instance) {
    instance = new ModelRegistry();
  }
  return instance;
}

module.exports = { ModelRegistry, getModelRegistry };
