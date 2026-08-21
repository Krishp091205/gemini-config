/* ============================================================================
   CODEMASTER — TOOL REGISTRY
   Discovers all dev tools actually installed on this laptop.
   Never assumes. Never installs. Only reads.
   ============================================================================ */

'use strict';

const { execSync } = require('child_process');
const fs           = require('fs');
const path         = require('path');
const os           = require('os');

// ── Tool definitions: what to check and where ─────────────────────────────────
const TOOL_CHECKS = [
  // IDEs / Editors
  { key: 'vscode',        label: 'VS Code',          cmd: 'code --version',      pathCheck: 'Microsoft VS Code' },
  { key: 'notepadpp',     label: 'Notepad++',         cmd: 'notepad++ --version', pathCheck: 'Notepad++' },
  { key: 'sublimetext',   label: 'Sublime Text',      cmd: 'subl --version',      pathCheck: 'Sublime Text' },
  { key: 'intellij',      label: 'IntelliJ IDEA',     cmd: 'idea64 --version',    pathCheck: 'JetBrains\\IntelliJ' },
  { key: 'pycharm',       label: 'PyCharm',           cmd: 'pycharm64 --version', pathCheck: 'JetBrains\\PyCharm' },
  { key: 'webstorm',      label: 'WebStorm',          cmd: 'webstorm64 --version',pathCheck: 'JetBrains\\WebStorm' },
  { key: 'androidstudio', label: 'Android Studio',    cmd: 'studio64 --version',  pathCheck: 'Android\\Android Studio' },
  { key: 'eclipse',       label: 'Eclipse',           cmd: 'eclipse --version',   pathCheck: 'Eclipse' },

  // Runtimes
  { key: 'python',    label: 'Python',    cmd: 'python --version' },
  { key: 'python3',   label: 'Python3',   cmd: 'python3 --version' },
  { key: 'node',      label: 'Node.js',   cmd: 'node --version' },
  { key: 'dotnet',    label: '.NET',      cmd: 'dotnet --version' },
  { key: 'java',      label: 'Java',      cmd: 'java --version' },
  { key: 'rustup',    label: 'Rust',      cmd: 'rustup --version' },
  { key: 'go',        label: 'Go',        cmd: 'go version' },
  { key: 'flutter',   label: 'Flutter',   cmd: 'flutter --version' },
  { key: 'php',       label: 'PHP',       cmd: 'php --version' },
  { key: 'ruby',      label: 'Ruby',      cmd: 'ruby --version' },

  // Package managers / tools
  { key: 'npm',    label: 'npm',         cmd: 'npm --version' },
  { key: 'pip',    label: 'pip',         cmd: 'pip --version' },
  { key: 'cargo',  label: 'Cargo',       cmd: 'cargo --version' },
  { key: 'git',    label: 'Git',         cmd: 'git --version' },
  { key: 'gh',     label: 'GitHub CLI',  cmd: 'gh --version' },
  { key: 'docker', label: 'Docker',      cmd: 'docker --version' },
  { key: 'wsl',    label: 'WSL',         cmd: 'wsl --version' },
  { key: 'yarn',   label: 'Yarn',        cmd: 'yarn --version' },
  { key: 'pnpm',   label: 'pnpm',        cmd: 'pnpm --version' },
];

// ── Common install base directories to check ──────────────────────────────────
const BASE_DIRS = [
  path.join(os.homedir(), 'AppData', 'Local', 'Programs'),
  path.join(os.homedir(), 'AppData', 'Roaming'),
  'C:\\Program Files',
  'C:\\Program Files (x86)',
];

// ── Discover all tools ────────────────────────────────────────────────────────
async function discover() {
  const registry = {};

  for (const tool of TOOL_CHECKS) {
    let found = false;
    let version = '';
    let location = '';

    // 1. Try running the command
    try {
      version = execSync(`cmd /c ${tool.cmd} 2>nul`, {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true
      }).split('\n')[0].trim();
      found = true;
    } catch (_) {}

    // 2. If cmd failed, check common install dirs by path substring
    if (!found && tool.pathCheck) {
      for (const base of BASE_DIRS) {
        try {
          const entries = fs.readdirSync(base);
          const match   = entries.find(e => e.toLowerCase().includes(tool.pathCheck.toLowerCase().split('\\').pop().toLowerCase()));
          if (match) {
            found    = true;
            location = path.join(base, match);
            break;
          }
        } catch (_) {}
      }
    }

    registry[tool.key] = {
      found,
      label: tool.label,
      version: version || (found ? '(installed)' : ''),
      location
    };
  }

  return registry;
}

// ── Summarize found tools as a human-readable string ─────────────────────────
function summarize(registry) {
  const found = Object.values(registry)
    .filter(t => t.found)
    .map(t => t.label);
  if (!found.length) return 'no tools detected';
  return found.join(', ');
}

// ── Get tools grouped by category ────────────────────────────────────────────
function categorize(registry) {
  const ides     = ['vscode','notepadpp','sublimetext','intellij','pycharm','webstorm','androidstudio','eclipse'];
  const runtimes = ['python','python3','node','dotnet','java','rustup','go','flutter','php','ruby'];
  const tools    = ['npm','pip','cargo','git','gh','docker','wsl','yarn','pnpm'];

  const r = {};
  for (const [k, v] of Object.entries(registry)) {
    if (!v.found) continue;
    if (ides.includes(k))     { (r.ides     = r.ides     || []).push(v.label); }
    else if (runtimes.includes(k)) { (r.runtimes = r.runtimes || []).push(v.label); }
    else                      { (r.tools    = r.tools    || []).push(v.label); }
  }
  return r;
}

module.exports = { discover, summarize, categorize };
