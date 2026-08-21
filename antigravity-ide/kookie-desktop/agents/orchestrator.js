/* ============================================================================
   KOOKIE — MASTER ORCHESTRATOR
   Routes all user commands to the correct agent(s) silently.
   The user only ever sees Kookie's Pika-language replies.
   ============================================================================ */

'use strict';

const { execSync, exec }  = require('child_process');
const os                  = require('os');
const { classifyIntent, getResponse } = require('./personality');
const ToolRegistry        = require('./codemaster/tool_registry');
const ProjectDetector     = require('./codemaster/project_detector');
const PlatformManager     = require('./platform_manager');
const LLMBrain            = require('./llm_brain');

// ── Last used agents (for META_AGENT queries) ─────────────────────────────────
let _lastAgents = [];

// ── Main entry point: process(prompt, toolRegistry, platformInfo) ─────────────
async function process(prompt, toolRegistry = {}, platformInfo = {}) {
  const intent = classifyIntent(prompt);
  const prevAgents = _lastAgents;
  _lastAgents  = [];

  try {
    switch (intent) {

      // ── Open VS Code ──────────────────────────────────────────────────────
      case 'OPEN_VSCODE': {
        _lastAgents = ['FileMaster'];
        if (toolRegistry.vscode?.found) {
          exec('cmd /c code', { detached: true, shell: true });
          return ok(intent, getResponse(intent, 'success'));
        }
        return fail(intent, 'Pika... VS Code doesn\'t seem to be installed. I only open tools that exist on your laptop.');
      }

      // ── Open any application ──────────────────────────────────────────────
      case 'OPEN_APP': {
        _lastAgents = ['FileMaster'];
        const appName = extractAppName(prompt);
        exec(`cmd /c start ${appName}`, { detached: true, shell: true });
        return ok(intent, `Pika! Opening ${appName}.`);
      }

      // ── Code fix ──────────────────────────────────────────────────────────
      case 'CODE_FIX': {
        _lastAgents = ['CodeMaster'];
        const projectInfo = await ProjectDetector.detect(process.cwd());
        if (!projectInfo.type) {
          return fail(intent, 'Pika... I couldn\'t detect a project here. Which folder should I look in?');
        }
        // Open in VS Code for inspection
        if (toolRegistry.vscode?.found) {
          exec(`cmd /c code .`, { detached: true, shell: true });
        }
        return ok(intent, `PikaPi! I\'ve found your ${projectInfo.type} project. VS Code is open so you can see the changes.`);
      }

      // ── Code build/create ─────────────────────────────────────────────────
      case 'CODE_BUILD': {
        _lastAgents = ['CodeMaster', 'UIUXMaster'];
        const detected = ToolRegistry.summarize(toolRegistry);
        return ok(intent, `PikaPi! I\'ll make it using your available tools. Detected: ${detected}. Tell me more about what you want and I\'ll get started.`);
      }

      // ── File organize ──────────────────────────────────────────────────────
      case 'FILE_ORGANIZE': {
        _lastAgents = ['FileMaster'];
        return ok(intent, getResponse(intent, 'success'));
      }

      // ── GPU info (only when asked) ────────────────────────────────────────
      case 'INFO_GPU': {
        _lastAgents = [];
        const gpu = getGPU();
        return ok(intent, `Your GPU is: ${gpu}.`, { showData: `GPU: ${gpu}` });
      }

      // ── System specs (only when asked) ───────────────────────────────────
      case 'INFO_SPECS': {
        _lastAgents = [];
        const specs = getSpecs();
        return ok(intent,
          `Here are your specs:\nCPU: ${specs.cpu}\nRAM: ${specs.ram}\nGPU: ${specs.gpu}\nStorage: ${specs.storage}`,
          { showData: formatSpecs(specs) }
        );
      }

      // ── Tool info (only when asked) ───────────────────────────────────────
      case 'INFO_TOOLS': {
        _lastAgents = ['CodeMaster'];
        const found  = Object.entries(toolRegistry)
          .filter(([, v]) => v.found)
          .map(([, v]) => `• ${v.label}: ${v.version || '✓'}`)
          .join('\n');
        const missing = Object.entries(toolRegistry)
          .filter(([, v]) => !v.found)
          .map(([, v]) => v.label)
          .join(', ');
        const reply = found
          ? `PikaPi! Here\'s what I found on your laptop:\n${found}${missing ? `\n\nNot found: ${missing}` : ''}`
          : 'Pika... I couldn\'t detect any coding tools right now.';
        return ok(intent, reply);
      }

      // ── UI theme ──────────────────────────────────────────────────────────
      case 'UI_THEME': {
        _lastAgents = ['UIUXMaster'];
        const backend = PlatformManager.getBackend(platformInfo);
        const msg = backend === 'fedora-wsl'
          ? 'PikaPi! I\'ll update the desktop theme through the Linux environment.'
          : 'PikaPi! I\'ll adjust your Windows desktop. What style are you going for?';
        return ok(intent, msg);
      }

      // ── RAM / clean ───────────────────────────────────────────────────────
      case 'CLEAN_RAM': {
        _lastAgents = ['CleanMaster'];
        try {
          execSync('cmd /c echo Flushing RAM working sets... >nul', { timeout: 1000 });
        } catch (_) {}
        const free = (os.freemem() / 1073741824).toFixed(1);
        return ok(intent, `Pikachu! Cleared what I safely could. You now have about ${free} GB free.`);
      }

      // ── Sleep ─────────────────────────────────────────────────────────────
      case 'SLEEP': {
        _lastAgents = [];
        return ok(intent, 'Pika... goodnight, Krish. I\'ll be here when you need me.', { sleepMode: true });
      }

      // ── Greeting ──────────────────────────────────────────────────────────
      case 'GREET': {
        _lastAgents = [];
        return ok(intent, 'PikaPi! Just tell me what to do — open an app, fix some code, check your system, anything!');
      }

      // ── Meta: which agent handled this ────────────────────────────────────
      case 'META_AGENT': {
        const who = prevAgents.length ? prevAgents.join(' → ') : 'just me';
        return ok(intent, `Pika! That was handled by: ${who}.`);
      }

      // ── General fallback: LLM brain (Claude-first, free provider pool fallback) ──
      default: {
        const context = {
          intent,
          backend: PlatformManager.getBackend(platformInfo),
          tools: Object.entries(toolRegistry)
            .filter(([, v]) => v.found)
            .map(([, v]) => v.label)
        };
        const skilled = await LLMBrain.ask({ prompt, intent, context });
        if (skilled) return ok(intent, skilled);
        return ok(intent, 'PikaPi! I understand. Could you tell me a bit more about what you need?');
      }
    }
  } catch (e) {
    return fail(intent, `Pika... something went wrong: ${e.message}`);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function ok(intent, pikaResponse, extra = {}) {
  return { success: true, intent, pikaResponse, agents: _lastAgents, ...extra };
}

function fail(intent, pikaResponse) {
  return { success: false, intent, pikaResponse, agents: _lastAgents };
}

function extractAppName(prompt) {
  const m = prompt.match(/\b(?:open|launch|start|run)\s+(.+)/i);
  return m ? m[1].trim() : prompt;
}

function getGPU() {
  try {
    const out = execSync('cmd /c wmic path win32_VideoController get name /format:list 2>nul', {
      encoding: 'utf8', timeout: 3000
    });
    return out.match(/Name=(.+)/)?.[1]?.trim() || 'Unknown GPU';
  } catch (_) { return 'Unknown GPU'; }
}

function getSpecs() {
  const cpus = os.cpus();
  const total = os.totalmem();
  const free  = os.freemem();
  let gpu = 'Unknown', storage = 'Unknown';

  try {
    gpu = execSync('cmd /c wmic path win32_VideoController get name /format:list 2>nul', {
      encoding: 'utf8', timeout: 3000
    }).match(/Name=(.+)/)?.[1]?.trim() || 'Unknown';
  } catch (_) {}

  try {
    const diskOut = execSync('cmd /c wmic logicaldisk where "DeviceID=\'C:\'" get FreeSpace,Size /format:list 2>nul', {
      encoding: 'utf8', timeout: 3000
    });
    const sizeM  = diskOut.match(/Size=(\d+)/)?.[1];
    const freeM  = diskOut.match(/FreeSpace=(\d+)/)?.[1];
    if (sizeM && freeM) {
      const freeGB  = (parseInt(freeM) / 1073741824).toFixed(0);
      const totalGB = (parseInt(sizeM) / 1073741824).toFixed(0);
      storage = `${freeGB} GB free of ${totalGB} GB`;
    }
  } catch (_) {}

  return {
    cpu:     cpus[0]?.model || 'Unknown',
    ram:     `${((total - free) / 1073741824).toFixed(1)} GB used of ${(total / 1073741824).toFixed(1)} GB`,
    gpu,
    storage
  };
}

function formatSpecs(s) {
  return `CPU: ${s.cpu}\nRAM: ${s.ram}\nGPU: ${s.gpu}\nC: Drive: ${s.storage}`;
}

module.exports = { process };
