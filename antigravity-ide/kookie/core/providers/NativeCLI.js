/**
 * ============================================================================
 * NATIVE CLI — Base Interface for AI CLI Backends
 *
 * Universal interface that all AI CLI adapters must implement.
 * Provides dynamic detection of installation, version, path, authentication,
 * capabilities, interactive/non-interactive support, streaming, ACP, MCP,
 * and health.
 *
 * Design rules:
 *   • Never fabricate support.
 *   • Never assume installation.
 *   • Never hard-code executable paths.
 *   • Always resolve paths dynamically via PATH, common locations, or
 *     platform-specific detection.
 * ============================================================================
 */

'use strict';

const { execSync, spawn } = require('child_process');
const os = require('os');
const path = require('path');

// ---------------------------------------------------------------------------
// CLI Status enum
// ---------------------------------------------------------------------------
const CLIStatus = {
  UNKNOWN: 'unknown',
  DETECTING: 'detecting',
  INSTALLED: 'installed',
  AVAILABLE: 'available',
  AUTHENTICATED: 'authenticated',
  UNAVAILABLE: 'unavailable',
  ERROR: 'error',
};

// ---------------------------------------------------------------------------
// CLI Capability enum
// ---------------------------------------------------------------------------
const CLICapability = {
  COMPLETION: 'completion',
  STREAMING: 'streaming',
  INTERACTIVE: 'interactive',
  NON_INTERACTIVE: 'non_interactive',
  ACP: 'acp',
  MCP: 'mcp',
  TOOLS: 'tools',
  VISION: 'vision',
  SYSTEM_PROMPT: 'system_prompt',
  JSON_MODE: 'json_mode',
  FILE_EDITING: 'file_editing',
  CODE_GENERATION: 'code_generation',
  CHAT: 'chat',
};

// ---------------------------------------------------------------------------
// Platform detection
// ---------------------------------------------------------------------------
const IS_WINDOWS = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const IS_LINUX = process.platform === 'linux';

// ---------------------------------------------------------------------------
// NativeCLI — Abstract base class
// ---------------------------------------------------------------------------
class NativeCLI {
  /**
   * @param {Object} config
   * @param {string} config.id - Unique CLI identifier (e.g. 'claude-cli')
   * @param {string} config.name - Human-readable name (e.g. 'Claude CLI')
   * @param {string} config.version - Adapter version
   * @param {string[]} config.binaryNames - Possible binary names to search for
   * @param {string[]} config.envVars - Environment variables that may contain auth
   * @param {string[]} config.configPaths - Relative config file paths to check
   * @param {string} config.versionFlag - Flag to get version (default: '--version')
   * @param {number} config.versionTimeout - Timeout for version check in ms
   */
  constructor(config = {}) {
    if (new.target === NativeCLI) {
      throw new Error('NativeCLI is an abstract class and cannot be instantiated directly.');
    }

    this.id = config.id || 'unknown-cli';
    this.name = config.name || 'Unknown CLI';
    this.version = config.version || '1.0.0';

    /** @type {string[]} Possible binary names (e.g. ['claude', 'claude-cli']) */
    this._binaryNames = config.binaryNames || [this.id];

    /** @type {string[]} Env vars that may contain API keys/tokens */
    this._envVars = config.envVars || [];

    /** @type {string[]} Relative config file paths to check */
    this._configPaths = config.configPaths || [];

    /** @type {string} Flag to get version */
    this._versionFlag = config.versionFlag || '--version';

    /** @type {number} Timeout for version check */
    this._versionTimeout = config.versionTimeout || 3000;

    // ── Detection state ───────────────────────────────────────────────
    /** @type {CLIStatus} */
    this._status = CLIStatus.UNKNOWN;

    /** @type {boolean} Whether the binary is installed */
    this.installed = false;

    /** @type {string|null} Resolved binary path */
    this.binaryPath = null;

    /** @type {string|null} Detected version string */
    this.cliVersion = null;

    /** @type {boolean} Whether authentication is configured */
    this.authenticated = false;

    /** @type {string|null} Auth method detected (e.g. 'api_key', 'token', 'oauth') */
    this.authMethod = null;

    /** @type {Set<string>} Detected capabilities */
    this.capabilities = new Set();

    /** @type {boolean} Supports interactive mode */
    this.supportsInteractive = false;

    /** @type {boolean} Supports non-interactive (pipe/stdin) mode */
    this.supportsNonInteractive = false;

    /** @type {boolean} Supports streaming output */
    this.supportsStreaming = false;

    /** @type {boolean} Supports Agent Communication Protocol */
    this.supportsACP = false;

    /** @type {boolean} Supports Model Context Protocol */
    this.supportsMCP = false;

    /** @type {Object|null} Last health check result */
    this.lastHealth = null;

    /** @type {number} Detection timestamp */
    this.detectedAt = null;
  }

  // ========================================================================
  // LIFECYCLE — Detection
  // ========================================================================

  /**
   * Full detection pipeline: installation → version → auth → capabilities.
   * @returns {Promise<Object>} Detection result
   */
  async detect() {
    this._status = CLIStatus.DETECTING;
    const details = {
      id: this.id,
      name: this.name,
      installed: false,
      binaryPath: null,
      version: null,
      authenticated: false,
      authMethod: null,
      capabilities: [],
      supportsInteractive: false,
      supportsNonInteractive: false,
      supportsStreaming: false,
      supportsACP: false,
      supportsMCP: false,
    };

    // --- 1. Installation detection ------------------------------------
    const installed = this._detectInstallation();
    details.installed = installed;
    details.binaryPath = this.binaryPath;
    details.version = this.cliVersion;

    if (!installed) {
      this._status = CLIStatus.UNAVAILABLE;
      return { available: false, details, reason: `${this.name} not installed` };
    }

    // --- 2. Authentication detection ----------------------------------
    const auth = this._detectAuthentication();
    details.authenticated = auth.authenticated;
    details.authMethod = auth.method;
    this.authenticated = auth.authenticated;
    this.authMethod = auth.method;

    // --- 3. Capability detection --------------------------------------
    const caps = await this._detectCapabilities();
    details.capabilities = [...caps];
    this.capabilities = caps;

    // --- 4. Mode support detection ------------------------------------
    details.supportsInteractive = this._detectInteractiveSupport();
    details.supportsNonInteractive = this._detectNonInteractiveSupport();
    details.supportsStreaming = this._detectStreamingSupport();
    details.supportsACP = this._detectACPSupport();
    details.supportsMCP = this._detectMCPSupport();

    this.supportsInteractive = details.supportsInteractive;
    this.supportsNonInteractive = details.supportsNonInteractive;
    this.supportsStreaming = details.supportsStreaming;
    this.supportsACP = details.supportsACP;
    this.supportsMCP = details.supportsMCP;

    // --- 5. Health check ----------------------------------------------
    const health = await this.healthCheck();
    details.health = health;

    this.installed = true;
    this.detectedAt = Date.now();
    this._status = auth.authenticated ? CLIStatus.AUTHENTICATED : CLIStatus.AVAILABLE;

    return {
      available: true,
      details,
    };
  }

  // ========================================================================
  // INSTALLATION DETECTION (override in subclass for custom logic)
  // ========================================================================

  /**
   * Detect if this CLI is installed. Sets binaryPath and cliVersion.
   * @returns {boolean}
   */
  _detectInstallation() {
    // Try each binary name
    for (const binaryName of this._binaryNames) {
      const result = this._probeBinary(binaryName);
      if (result.found) {
        this.binaryPath = result.path;
        this.cliVersion = result.version;
        return true;
      }
    }

    // Try platform-specific common install paths
    const commonPaths = this._getCommonInstallPaths();
    for (const p of commonPaths) {
      const result = this._probeBinary(p);
      if (result.found) {
        this.binaryPath = p;
        this.cliVersion = result.version;
        return true;
      }
    }

    this.installed = false;
    this.binaryPath = null;
    this.cliVersion = null;
    return false;
  }

  /**
   * Probe a binary name/path to see if it exists and get its version.
   * @param {string} binaryNameOrPath
   * @returns {{found: boolean, path: string|null, version: string|null}}
   */
  _probeBinary(binaryNameOrPath) {
    // Fast path: try running with version flag directly
    try {
      const out = execSync(`${binaryNameOrPath} ${this._versionFlag}`, {
        encoding: 'utf8',
        timeout: 1500,
      });
      const version = this._parseVersion(out);
      const resolvedPath = this._resolvePath(binaryNameOrPath);
      return { found: true, path: resolvedPath, version };
    } catch (_e) {
      /* not found or not runnable */
    }

    // On Windows, try with .cmd extension
    if (IS_WINDOWS) {
      try {
        const out = execSync(`${binaryNameOrPath}.cmd ${this._versionFlag}`, {
          encoding: 'utf8',
          timeout: 1500,
        });
        const version = this._parseVersion(out);
        return { found: true, path: `${binaryNameOrPath}.cmd`, version };
      } catch (_e) {
        /* not found */
      }
    }

    return { found: false, path: null, version: null };
  }

  /**
   * Quick path resolution via 'where' (Windows) or 'which' (Unix).
   * Returns the resolved path or null if not found.
   * @param {string} binaryName
   * @returns {string|null}
   */
  _quickResolve(binaryName) {
    const cmd = IS_WINDOWS ? 'where' : 'which';
    try {
      const result = execSync(`${cmd} ${binaryName}`, {
        encoding: 'utf8',
        timeout: 1000,
      });
      return result.trim().split('\n')[0].trim() || null;
    } catch (_e) {
      return null;
    }
  }

  /**
   * Resolve the full path of a binary.
   * @param {string} binaryName
   * @returns {string}
   */
  _resolvePath(binaryName) {
    // Try 'where' on Windows, 'which' on Unix
    const cmd = IS_WINDOWS ? 'where' : 'which';
    try {
      const result = execSync(`${cmd} ${binaryName}`, {
        encoding: 'utf8',
        timeout: 1500,
        windowsHide: true,
      });
      return result.trim().split('\n')[0].trim();
    } catch (_e) {
      return binaryName; // Return name-only as fallback
    }
  }

  /**
   * Parse version string from CLI output.
   * @param {string} output
   * @returns {string|null}
   */
  _parseVersion(output) {
    if (!output) return null;
    const trimmed = output.trim();
    // Match common version patterns: v1.2.3, 1.2.3, version 1.2.3
    const match = trimmed.match(/v?(\d+\.\d+\.\d+[\w.-]*)/);
    return match ? match[1] : trimmed.split('\n')[0].trim() || null;
  }

  /**
   * Get platform-specific common install paths.
   * Override in subclass for CLI-specific paths.
   * @returns {string[]}
   */
  _getCommonInstallPaths() {
    const home = os.homedir();
    const username = os.userInfo().username;

    const paths = [];

    if (IS_WINDOWS) {
      paths.push(
        path.join(home, 'AppData', 'Roaming', 'npm', `${this.id}.cmd`),
        path.join(home, 'AppData', 'Roaming', 'npm', `${this.id}`),
        path.join('C:', 'Program Files', this.name, `${this.id}.exe`),
        path.join('C:', 'Users', username, 'AppData', 'Local', 'Programs', this.name, `${this.id}.exe`),
      );
    } else if (IS_MAC) {
      paths.push(
        path.join(home, '.local', 'bin', this.id),
        path.join('/usr/local/bin', this.id),
        path.join(home, '.cargo', 'bin', this.id),
      );
    } else {
      // Linux
      paths.push(
        path.join(home, '.local', 'bin', this.id),
        path.join('/usr/local/bin', this.id),
        path.join('/usr/bin', this.id),
        path.join(home, '.cargo', 'bin', this.id),
      );
    }

    return paths;
  }

  // ========================================================================
  // AUTHENTICATION DETECTION (override in subclass)
  // ========================================================================

  /**
   * Detect if authentication is configured.
   * @returns {{authenticated: boolean, method: string|null}}
   */
  _detectAuthentication() {
    // Check environment variables
    for (const envVar of this._envVars) {
      const val = process.env[envVar];
      if (val && typeof val === 'string' && val.length > 0) {
        return { authenticated: true, method: 'api_key' };
      }
    }

    // Check config files
    for (const configPath of this._configPaths) {
      const fullPath = path.join(os.homedir(), configPath);
      try {
        const fs = require('fs');
        if (fs.existsSync(fullPath)) {
          return { authenticated: true, method: 'config_file' };
        }
      } catch (_e) {
        /* file not accessible */
      }
    }

    return { authenticated: false, method: null };
  }

  // ========================================================================
  // CAPABILITY DETECTION (override in subclass for custom logic)
  // ========================================================================

  /**
   * Detect capabilities by probing the CLI.
   * @returns {Promise<Set<string>>}
   */
  async _detectCapabilities() {
    const caps = new Set();

    // Base capabilities — most CLIs support these
    if (this.supportsNonInteractive || this._detectNonInteractiveSupport()) {
      caps.add(CLICapability.NON_INTERACTIVE);
    }
    if (this.supportsInteractive || this._detectInteractiveSupport()) {
      caps.add(CLICapability.INTERACTIVE);
    }

    // Try --help to discover capabilities
    try {
      const out = execSync(`"${this.binaryPath}" --help`, {
        encoding: 'utf8',
        timeout: 1500,
      });
      const lower = out.toLowerCase();

      if (lower.includes('stream') || lower.includes('--stream')) {
        caps.add(CLICapability.STREAMING);
      }
      if (lower.includes('mcp') || lower.includes('model context protocol')) {
        caps.add(CLICapability.MCP);
      }
      if (lower.includes('acp') || lower.includes('agent communication')) {
        caps.add(CLICapability.ACP);
      }
      if (lower.includes('tool') || lower.includes('--tools')) {
        caps.add(CLICapability.TOOLS);
      }
      if (lower.includes('vision') || lower.includes('--image')) {
        caps.add(CLICapability.VISION);
      }
      if (lower.includes('system') || lower.includes('--system')) {
        caps.add(CLICapability.SYSTEM_PROMPT);
      }
      if (lower.includes('json') || lower.includes('--json')) {
        caps.add(CLICapability.JSON_MODE);
      }
      if (lower.includes('chat') || lower.includes('--chat')) {
        caps.add(CLICapability.CHAT);
      }
      if (lower.includes('code') || lower.includes('edit') || lower.includes('file')) {
        caps.add(CLICapability.CODE_GENERATION);
        caps.add(CLICapability.FILE_EDITING);
      }
      if (lower.includes('completion') || lower.includes('--prompt')) {
        caps.add(CLICapability.COMPLETION);
      }
    } catch (_e) {
      /* --help not available */
    }

    return caps;
  }

  // ========================================================================
  // MODE DETECTION (override in subclass)
  // ========================================================================

  /**
   * Detect if interactive mode is supported.
   * @returns {boolean}
   */
  _detectInteractiveSupport() {
    // Default: check if binary exists and has --interactive or similar flag
    return this.installed && this.binaryPath !== null;
  }

  /**
   * Detect if non-interactive (pipe/stdin) mode is supported.
   * @returns {boolean}
   */
  _detectNonInteractiveSupport() {
    return this.installed && this.binaryPath !== null;
  }

  /**
   * Detect if streaming output is supported.
   * @returns {boolean}
   */
  _detectStreamingSupport() {
    return this.capabilities.has(CLICapability.STREAMING);
  }

  /**
   * Detect if ACP is supported.
   * @returns {boolean}
   */
  _detectACPSupport() {
    return this.capabilities.has(CLICapability.ACP);
  }

  /**
   * Detect if MCP is supported.
   * @returns {boolean}
   */
  _detectMCPSupport() {
    return this.capabilities.has(CLICapability.MCP);
  }

  // ========================================================================
  // HEALTH CHECK
  // ========================================================================

  /**
   * Perform a health check on the CLI.
   * @returns {Promise<Object>}
   */
  async healthCheck() {
    const start = Date.now();
    try {
      if (!this.installed || !this.binaryPath) {
        this.lastHealth = { healthy: false, latency: 0, error: 'Not installed' };
        return this.lastHealth;
      }

      // Try running with --version as a health check
      execSync(`"${this.binaryPath}" ${this._versionFlag}`, {
        encoding: 'utf8',
        timeout: 2000,
      });

      const latency = Date.now() - start;
      this.lastHealth = { healthy: true, latency };
      return this.lastHealth;
    } catch (err) {
      const latency = Date.now() - start;
      this.lastHealth = { healthy: false, latency, error: err.message };
      return this.lastHealth;
    }
  }

  // ========================================================================
  // EXECUTION — Override in subclass for actual CLI invocation
  // ========================================================================

  /**
   * Execute a prompt through the CLI (non-interactive mode).
   * @param {Object} request
   * @param {string} request.prompt - User prompt
   * @param {string} [request.systemPrompt] - System prompt
   * @param {string} [request.model] - Model to use
   * @param {number} [request.maxTokens] - Max tokens
   * @returns {Promise<Object>}
   */
  async execute(request) {
    throw new Error(`${this.name}: execute() must be implemented by subclass`);
  }

  /**
   * Stream a response through the CLI.
   * @param {Object} request
   * @param {Function} onChunk - Callback for each chunk
   * @returns {Promise<Object>}
   */
  async stream(request, onChunk) {
    throw new Error(`${this.name}: stream() must be implemented by subclass`);
  }

  // ========================================================================
  // STATUS
  // ========================================================================

  /**
   * Get current CLI status.
   * @returns {Object}
   */
  getStatus() {
    return {
      id: this.id,
      name: this.name,
      status: this._status,
      installed: this.installed,
      binaryPath: this.binaryPath,
      cliVersion: this.cliVersion,
      authenticated: this.authenticated,
      authMethod: this.authMethod,
      capabilities: [...this.capabilities],
      supportsInteractive: this.supportsInteractive,
      supportsNonInteractive: this.supportsNonInteractive,
      supportsStreaming: this.supportsStreaming,
      supportsACP: this.supportsACP,
      supportsMCP: this.supportsMCP,
      lastHealth: this.lastHealth,
      detectedAt: this.detectedAt,
    };
  }

  /**
   * Set status.
   * @param {CLIStatus} status
   */
  setStatus(status) {
    this._status = status;
  }

  /**
   * Check if this CLI is available for use.
   * @returns {boolean}
   */
  isAvailable() {
    return this.installed && this._status !== CLIStatus.UNAVAILABLE && this._status !== CLIStatus.ERROR;
  }

  /**
   * Check if this CLI has a specific capability.
   * @param {string} capability
   * @returns {boolean}
   */
  hasCapability(capability) {
    return this.capabilities.has(capability);
  }
}

module.exports = { NativeCLI, CLIStatus, CLICapability, IS_WINDOWS, IS_MAC, IS_LINUX };
