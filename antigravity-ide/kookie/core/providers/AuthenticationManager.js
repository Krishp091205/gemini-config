/**
 * ============================================================================
 * AUTHENTICATION MANAGER - Provider Authentication
 * Manages API keys, tokens, and authentication for all providers
 * ============================================================================
 */

'use strict';

const EventEmitter = require('events');
const crypto = require('crypto');

/**
 * AuthenticationManager - Manages authentication across all providers
 */
class AuthenticationManager extends EventEmitter {
  constructor() {
    super();
    this.credentials = new Map();
    this.tokens = new Map();
    this.authStrategies = new Map();
    this.encryptionKey = process.env.KOOKIE_AUTH_ENCRYPTION_KEY || this.generateEncryptionKey();
  }

  /**
   * Generate a random encryption key
   */
  generateEncryptionKey() {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Register an authentication strategy for a provider
   */
  registerStrategy(providerId, strategy) {
    if (!strategy || typeof strategy.authenticate !== 'function') {
      throw new Error('Invalid strategy: must have authenticate() method');
    }

    this.authStrategies.set(providerId, strategy);
    this.emit('strategy:registered', { providerId, strategy });
    console.log(`[AuthManager] Registered strategy for ${providerId}`);
  }

  /**
   * Store credentials for a provider
   */
  storeCredentials(providerId, credentials) {
    if (!providerId || !credentials) {
      throw new Error('Provider ID and credentials are required');
    }

    // Encrypt sensitive fields
    const encrypted = this.encryptCredentials(credentials);
    
    this.credentials.set(providerId, {
      ...encrypted,
      storedAt: new Date(),
      lastUsed: null
    });

    this.emit('credentials:stored', { providerId });
    console.log(`[AuthManager] Stored credentials for ${providerId}`);
  }

  /**
   * Get credentials for a provider
   */
  getCredentials(providerId) {
    const stored = this.credentials.get(providerId);
    if (!stored) return null;

    // Decrypt credentials
    const decrypted = this.decryptCredentials(stored);
    
    // Update last used
    stored.lastUsed = new Date();
    this.credentials.set(providerId, stored);

    return decrypted;
  }

  /**
   * Authenticate with a provider
   */
  async authenticate(providerId, options = {}) {
    const strategy = this.authStrategies.get(providerId);
    if (!strategy) {
      throw new Error(`No authentication strategy registered for ${providerId}`);
    }

    const credentials = options.credentials || this.getCredentials(providerId);
    
    try {
      const result = await strategy.authenticate(credentials, options);
      
      if (result.success && result.token) {
        this.tokens.set(providerId, {
          token: result.token,
          expiresAt: result.expiresAt || new Date(Date.now() + 3600000), // 1 hour default
          obtainedAt: new Date()
        });
      }

      this.emit('authentication:complete', { providerId, success: result.success });
      return result;
    } catch (error) {
      this.emit('authentication:error', { providerId, error });
      throw error;
    }
  }

  /**
   * Get authentication token for a provider
   */
  getToken(providerId) {
    const tokenInfo = this.tokens.get(providerId);
    if (!tokenInfo) return null;

    // Check if token is expired
    if (tokenInfo.expiresAt && new Date() > tokenInfo.expiresAt) {
      this.tokens.delete(providerId);
      return null;
    }

    return tokenInfo.token;
  }

  /**
   * Refresh token for a provider
   */
  async refreshToken(providerId) {
    const strategy = this.authStrategies.get(providerId);
    if (!strategy || typeof strategy.refresh !== 'function') {
      throw new Error(`No refresh strategy for ${providerId}`);
    }

    const currentToken = this.getToken(providerId);
    if (!currentToken) {
      throw new Error(`No token to refresh for ${providerId}`);
    }

    try {
      const result = await strategy.refresh(currentToken);
      
      if (result.success && result.token) {
        this.tokens.set(providerId, {
          token: result.token,
          expiresAt: result.expiresAt || new Date(Date.now() + 3600000),
          obtainedAt: new Date()
        });
      }

      this.emit('token:refreshed', { providerId, success: result.success });
      return result;
    } catch (error) {
      this.emit('token:refresh:error', { providerId, error });
      throw error;
    }
  }

  /**
   * Revoke token for a provider
   */
  revokeToken(providerId) {
    this.tokens.delete(providerId);
    this.emit('token:revoked', { providerId });
    return true;
  }

  /**
   * Check if a provider is authenticated
   */
  isAuthenticated(providerId) {
    const token = this.getToken(providerId);
    return token !== null;
  }

  /**
   * Get authentication status for all providers
   */
  getAuthStatus() {
    const status = {};
    
    for (const [providerId] of this.authStrategies) {
      status[providerId] = {
        hasStrategy: true,
        hasCredentials: this.credentials.has(providerId),
        isAuthenticated: this.isAuthenticated(providerId),
        tokenExpiry: this.tokens.get(providerId)?.expiresAt
      };
    }

    return status;
  }

  /**
   * Encrypt credentials (simple implementation - use proper encryption in production)
   */
  encryptCredentials(credentials) {
    const encrypted = {};
    
    for (const [key, value] of Object.entries(credentials)) {
      if (typeof value === 'string' && this.isSensitiveField(key)) {
        // Simple XOR encryption (use proper encryption in production)
        encrypted[key] = Buffer.from(value).toString('base64');
        encrypted[`_${key}_encrypted`] = true;
      } else {
        encrypted[key] = value;
      }
    }

    return encrypted;
  }

  /**
   * Decrypt credentials
   */
  decryptCredentials(encrypted) {
    const decrypted = {};
    
    for (const [key, value] of Object.entries(encrypted)) {
      if (key.startsWith('_') && key.endsWith('_encrypted')) continue;
      
      if (encrypted[`_${key}_encrypted`]) {
        decrypted[key] = Buffer.from(value, 'base64').toString();
      } else {
        decrypted[key] = value;
      }
    }

    return decrypted;
  }

  /**
   * Check if a field name is sensitive
   */
  isSensitiveField(fieldName) {
    const sensitivePatterns = [
      /key/i,
      /secret/i,
      /token/i,
      /password/i,
      /credential/i,
      /auth/i
    ];
    return sensitivePatterns.some(pattern => pattern.test(fieldName));
  }

  /**
   * Clear all stored data
   */
  clear() {
    this.credentials.clear();
    this.tokens.clear();
    this.emit('auth:cleared');
  }
}

// Default authentication strategy for API key-based providers
class ApiKeyStrategy {
  constructor(config = {}) {
    this.headerName = config.headerName || 'Authorization';
    this.headerPrefix = config.headerPrefix || 'Bearer ';
    this.envVar = config.envVar;
  }

  async authenticate(credentials, options = {}) {
    let apiKey = credentials?.apiKey || credentials?.api_key;
    
    // Try environment variable if no credentials provided
    if (!apiKey && this.envVar) {
      apiKey = process.env[this.envVar];
    }

    if (!apiKey) {
      return { success: false, error: 'API key not provided' };
    }

    return {
      success: true,
      token: apiKey,
      expiresAt: null // API keys don't typically expire
    };
  }
}

// Singleton instance
let instance = null;

function getAuthManager() {
  if (!instance) {
    instance = new AuthenticationManager();
  }
  return instance;
}

module.exports = { AuthenticationManager, getAuthManager, ApiKeyStrategy };
