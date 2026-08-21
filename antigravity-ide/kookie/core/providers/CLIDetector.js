/**
 * ============================================================================
 * CLI DETECTOR — Dynamic Detection of AI CLI Backends
 *
 * Scans the system for installed AI CLI tools and returns structured
 * detection results. Each CLI adapter defines its own binary names,
 * environment variables, config paths, and custom detection logic.
 *
 * Design rules:
 *   • Never fabricate support.
 *   • Never assume installation.
 *   • Never hard-code executable paths.
 *   • Detect dynamically via PATH probing and common install locations.
 * ============================================================================
 */

'use strict';

const { NativeCLI, CLIStatus, CLICapability } = require('./NativeCLI');
const { execSync } = require('child_process');
const os = require('os');
const path = require('path');

// ==========================================================================
// BUILT-IN CLI ADAPTERS
// ==========================================================================

/**
 * Claude CLI — Anthropic's Claude Code CLI
 */
class ClaudeCLIDetector extends NativeCLI {
  constructor(config = {}) {
    super({
      id: 'claude-cli',
      name: 'Claude CLI',
      binaryNames: ['claude', 'claude-cli'],
      envVars: ['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY'],
      configPaths: ['.claude/config.json', '.config/claude/config.json'],
      ...config,
    });
  }

  async _detectCapabilities() {
    const caps = await super._detectCapabilities();
    caps.add(CLICapability.COMPLETION);
    caps.add(CLICapability.STREAMING);
    caps.add(CLICapability.INTERACTIVE);
    caps.add(CLICapability.NON_INTERACTIVE);
    caps.add(CLICapability.TOOLS);
    caps.add(CLICapability.CODE_GENERATION);
    caps.add(CLICapability.FILE_EDITING);

    if (this.authenticated) {
      caps.add(CLICapability.SYSTEM_PROMPT);
    }

    return caps;
  }

  _detectStreamingSupport() {
    return this.installed; // Claude CLI supports streaming
  }

  _detectMCPSupport() {
    return this.installed; // Claude CLI has MCP support
  }
}

/**
 * Gemini CLI — Google's Gemini CLI
 */
class GeminiCLIDetector extends NativeCLI {
  constructor(config = {}) {
    super({
      id: 'gemini-cli',
      name: 'Gemini CLI',
      binaryNames: ['gemini', 'gemini-cli', 'gcloud'],
      envVars: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
      configPaths: ['.gemini/config.json', '.config/gemini/config.json'],
      ...config,
    });
  }

  async _detectCapabilities() {
    const caps = await super._detectCapabilities();
    caps.add(CLICapability.COMPLETION);
    caps.add(CLICapability.STREAMING);
    caps.add(CLICapability.INTERACTIVE);
    caps.add(CLICapability.NON_INTERACTIVE);

    if (this.authenticated) {
      caps.add(CLICapability.VISION);
      caps.add(CLICapability.SYSTEM_PROMPT);
    }

    return caps;
  }

  _detectStreamingSupport() {
    return this.installed;
  }
}

/**
 * Codex CLI — OpenAI's Codex CLI
 */
class CodexCLIDetector extends NativeCLI {
  constructor(config = {}) {
    super({
      id: 'codex-cli',
      name: 'Codex CLI',
      binaryNames: ['codex', 'codex-cli', 'openai-codex'],
      envVars: ['OPENAI_API_KEY'],
      configPaths: ['.codex/config.json', '.config/codex/config.json'],
      ...config,
    });
  }

  async _detectCapabilities() {
    const caps = await super._detectCapabilities();
    caps.add(CLICapability.COMPLETION);
    caps.add(CLICapability.STREAMING);
    caps.add(CLICapability.INTERACTIVE);
    caps.add(CLICapability.NON_INTERACTIVE);
    caps.add(CLICapability.CODE_GENERATION);
    caps.add(CLICapability.FILE_EDITING);

    if (this.authenticated) {
      caps.add(CLICapability.TOOLS);
      caps.add(CLICapability.SYSTEM_PROMPT);
    }

    return caps;
  }

  _detectStreamingSupport() {
    return this.installed;
  }
}

/**
 * Kimi CLI — Moonshot Kimi CLI
 */
class KimiCLIDetector extends NativeCLI {
  constructor(config = {}) {
    super({
      id: 'kimi-cli',
      name: 'Kimi CLI',
      binaryNames: ['kimi', 'kimi-cli'],
      envVars: ['MOONSHOT_API_KEY', 'KIMI_API_KEY', 'MOONSHOT_SECRET_KEY'],
      configPaths: ['.kimi/config.json', '.config/kimi/config.json'],
      ...config,
    });
  }

  async _detectCapabilities() {
    const caps = await super._detectCapabilities();
    caps.add(CLICapability.COMPLETION);
    caps.add(CLICapability.INTERACTIVE);
    caps.add(CLICapability.NON_INTERACTIVE);

    if (this.authenticated) {
      caps.add(CLICapability.STREAMING);
      caps.add(CLICapability.VISION);
      caps.add(CLICapability.SYSTEM_PROMPT);
    }

    return caps;
  }
}

/**
 * Cline — VS Code AI assistant (CLI interface)
 */
class ClineCLIDetector extends NativeCLI {
  constructor(config = {}) {
    super({
      id: 'cline-cli',
      name: 'Cline',
      binaryNames: ['cline', 'cline-cli'],
      envVars: ['CLINE_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'],
      configPaths: ['.cline/config.json', '.vscode/cline.json'],
      versionFlag: '--version',
      ...config,
    });
  }

  async _detectCapabilities() {
    const caps = await super._detectCapabilities();
    caps.add(CLICapability.COMPLETION);
    caps.add(CLICapability.INTERACTIVE);

    if (this.authenticated) {
      caps.add(CLICapability.STREAMING);
      caps.add(CLICapability.TOOLS);
      caps.add(CLICapability.CODE_GENERATION);
      caps.add(CLICapability.FILE_EDITING);
    }

    return caps;
  }
}

/**
 * Continue — Open-source AI code assistant
 */
class ContinueCLIDetector extends NativeCLI {
  constructor(config = {}) {
    super({
      id: 'continue-cli',
      name: 'Continue',
      binaryNames: ['continue', 'continue-cli'],
      envVars: ['CONTINUE_API_KEY'],
      configPaths: ['.continue/config.json', '.config/continue/config.json'],
      ...config,
    });
  }

  async _detectCapabilities() {
    const caps = await super._detectCapabilities();
    caps.add(CLICapability.COMPLETION);
    caps.add(CLICapability.INTERACTIVE);
    caps.add(CLICapability.CODE_GENERATION);
    caps.add(CLICapability.FILE_EDITING);

    if (this.authenticated) {
      caps.add(CLICapability.STREAMING);
      caps.add(CLICapability.TOOLS);
    }

    return caps;
  }

  _detectMCPSupport() {
    return this.installed; // Continue supports MCP
  }
}

/**
 * OpenCode — Open-source AI coding assistant
 */
class OpenCodeCLIDetector extends NativeCLI {
  constructor(config = {}) {
    super({
      id: 'opencode-cli',
      name: 'OpenCode',
      binaryNames: ['opencode', 'opencode-cli', 'oc'],
      envVars: ['OPENCODE_API_KEY', 'OPENAI_API_KEY'],
      configPaths: ['.opencode/config.json', '.config/opencode/config.json'],
      ...config,
    });
  }

  async _detectCapabilities() {
    const caps = await super._detectCapabilities();
    caps.add(CLICapability.COMPLETION);
    caps.add(CLICapability.INTERACTIVE);
    caps.add(CLICapability.NON_INTERACTIVE);
    caps.add(CLICapability.CODE_GENERATION);

    if (this.authenticated) {
      caps.add(CLICapability.STREAMING);
      caps.add(CLICapability.TOOLS);
    }

    return caps;
  }
}

/**
 * Ollama CLI — Ollama's command-line interface
 */
class OllamaCLIDetector extends NativeCLI {
  constructor(config = {}) {
    super({
      id: 'ollama-cli',
      name: 'Ollama CLI',
      binaryNames: ['ollama'],
      envVars: [],
      configPaths: [],
      ...config,
    });
  }

  async _detectCapabilities() {
    const caps = await super._detectCapabilities();
    caps.add(CLICapability.COMPLETION);
    caps.add(CLICapability.INTERACTIVE);
    caps.add(CLICapability.NON_INTERACTIVE);

    // Ollama CLI supports local models — always available when installed
    caps.add(CLICapability.STREAMING);
    caps.add(CLICapability.SYSTEM_PROMPT);

    return caps;
  }

  _detectAuthentication() {
    // Ollama runs locally — no API key needed
    if (this.installed) {
      return { authenticated: true, method: 'local' };
    }
    return { authenticated: false, method: null };
  }

  _detectStreamingSupport() {
    return this.installed;
  }

  /**
   * Override to detect Ollama's specific version format.
   */
  _parseVersion(output) {
    if (!output) return null;
    const trimmed = output.trim();
    const match = trimmed.match(/version\s*(\d+\.\d+\.\d+)/i);
    return match ? match[1] : trimmed.split('\n')[0].trim() || null;
  }

  _getCommonInstallPaths() {
    const paths = super._getCommonInstallPaths();
    const home = os.homedir();

    if (process.platform === 'win32') {
      paths.push(
        path.join(home, 'AppData', 'Local', 'Programs', 'Ollama', 'ollama.exe'),
        'C:\\Program Files\\Ollama\\ollama.exe',
      );
    } else if (process.platform === 'darwin') {
      paths.push('/usr/local/bin/ollama', '/opt/homebrew/bin/ollama');
    } else {
      paths.push('/usr/local/bin/ollama', '/usr/bin/ollama');
    }

    return paths;
  }
}

// ==========================================================================
// CLI DETECTOR
// ==========================================================================

/**
 * CLIDetector — Scans the system for installed AI CLI tools.
 *
 * Usage:
 *   const detector = new CLIDetector();
 *   const results = await detector.detectAll();
 *   const available = detector.getAvailable();
 */
class CLIDetector {
  constructor(config = {}) {
    /** @type {Map<string, NativeCLI>} CLI id → detector instance */
    this._detectors = new Map();

    /** @type {Map<string, Object>} CLI id → detection result */
    this._results = new Map();

    /** @type {boolean} Whether detection has been run */
    this._detected = false;

    // Register built-in detectors
    this._registerBuiltInDetectors();
  }

  /**
   * Register all built-in CLI detectors.
   */
  _registerBuiltInDetectors() {
    const detectors = [
      new ClaudeCLIDetector(),
      new GeminiCLIDetector(),
      new CodexCLIDetector(),
      new KimiCLIDetector(),
      new ClineCLIDetector(),
      new ContinueCLIDetector(),
      new OpenCodeCLIDetector(),
      new OllamaCLIDetector(),
    ];

    for (const detector of detectors) {
      this._detectors.set(detector.id, detector);
    }
  }

  /**
   * Register a custom CLI detector.
   * @param {NativeCLI} detector
   */
  registerDetector(detector) {
    if (!detector || !detector.id) {
      throw new Error('Invalid detector: must have an id');
    }
    this._detectors.set(detector.id, detector);
  }

  /**
   * Detect all registered CLIs.
   * @returns {Promise<Map<string, Object>>} Map of CLI id → detection result
   */
  async detectAll() {
    this._results.clear();
    this._detected = true;

    const detectionPromises = Array.from(this._detectors.entries()).map(
      async ([id, detector]) => {
        try {
          const result = await detector.detect();
          this._results.set(id, { detector, result });
          return { id, available: result.available };
        } catch (error) {
          this._results.set(id, {
            detector,
            result: { available: false, error: error.message },
          });
          return { id, available: false, error: error.message };
        }
      }
    );

    await Promise.allSettled(detectionPromises);
    return this._results;
  }

  /**
   * Detect a specific CLI by id.
   * @param {string} cliId
   * @returns {Promise<Object|null>}
   */
  async detectOne(cliId) {
    const detector = this._detectors.get(cliId);
    if (!detector) return null;

    try {
      const result = await detector.detect();
      this._results.set(cliId, { detector, result });
      return result;
    } catch (error) {
      this._results.set(cliId, {
        detector,
        result: { available: false, error: error.message },
      });
      return { available: false, error: error.message };
    }
  }

  /**
   * Get all detected CLIs.
   * @returns {Object[]}
   */
  getAll() {
    return Array.from(this._results.entries()).map(([id, { detector, result }]) => ({
      id,
      ...result.details,
      available: result.available,
    }));
  }

  /**
   * Get only available (installed) CLIs.
   * @returns {Object[]}
   */
  getAvailable() {
    return this.getAll().filter((cli) => cli.available);
  }

  /**
   * Get a specific CLI detection result.
   * @param {string} cliId
   * @returns {Object|null}
   */
  get(cliId) {
    const entry = this._results.get(cliId);
    if (!entry) return null;
    return { id: cliId, ...entry.result.details, available: entry.result.available };
  }

  /**
   * Get a detector instance by id.
   * @param {string} cliId
   * @returns {NativeCLI|null}
   */
  getDetector(cliId) {
    return this._detectors.get(cliId) || null;
  }

  /**
   * Get all registered CLI ids.
   * @returns {string[]}
   */
  getRegisteredIds() {
    return Array.from(this._detectors.keys());
  }

  /**
   * Check if a specific CLI is available.
   * @param {string} cliId
   * @returns {boolean}
   */
  isAvailable(cliId) {
    const result = this._results.get(cliId);
    return result ? result.result.available : false;
  }

  /**
   * Get summary of detection results.
   * @returns {Object}
   */
  getSummary() {
    const all = this.getAll();
    return {
      totalDetectors: this._detectors.size,
      detected: this._detected,
      available: all.filter((c) => c.available).length,
      unavailable: all.filter((c) => !c.available).length,
      cliIds: all.map((c) => ({ id: c.id, available: c.available })),
    };
  }
}

module.exports = {
  CLIDetector,
  ClaudeCLIDetector,
  GeminiCLIDetector,
  CodexCLIDetector,
  KimiCLIDetector,
  ClineCLIDetector,
  ContinueCLIDetector,
  OpenCodeCLIDetector,
  OllamaCLIDetector,
};
