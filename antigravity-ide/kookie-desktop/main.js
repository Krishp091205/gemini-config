/* ============================================================================
   KOOKIE DESKTOP — ELECTRON MAIN PROCESS
   Transparent, Frameless, Always-On-Top Desktop Companion for Krish
   ============================================================================ */

const { app, BrowserWindow, ipcMain, screen, globalShortcut, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const { execSync, exec } = require('child_process');
const os = require('os');
const fs = require('fs');

// ─── State ────────────────────────────────────────────────────────────────────
let companionWindow = null;
let chatWindow = null;
let tray = null;
let isKookieAwake = false;
let isDev = process.argv.includes('--dev');

// ─── Tool Registry (loaded once at boot) ──────────────────────────────────────
let toolRegistry = {};
let platformInfo = {};

// ─── Auto-Launch Claude Code (Claude-first agent) ─────────────────────────────
// Ensures the Claude Code agent runs automatically on boot via OmniRoute so the
// user never has to open a cmd window manually. Idempotent: skips if a claude
// process is already alive.
// GATED: only launches when the build is marked ready (a `.build-ready` marker
// exists in the project root), so Kookie never auto-starts a half-built agent.
function buildReady() {
  try {
    return fs.existsSync(path.join(__dirname, '.build-ready'));
  } catch (_) {
    return false;
  }
}

function ensureClaudeAgent() {
  if (!buildReady()) {
    console.log('⚡ KOOKIE — Build not marked ready (no .build-ready); skipping Claude auto-launch.');
    return;
  }
  const profile = process.env.KOOKIE_CLAUDE_PROFILE || 'auto-best-coding-fast';
  const skip = process.env.KOOKIE_CLAUDE_AUTO;
  if (skip === '0' || skip === 'false') {
    console.log('⚡ KOOKIE — Claude auto-launch disabled (KOOKIE_CLAUDE_AUTO=0).');
    return;
  }

  try {
    const alive = execSync('cmd /c tasklist /FI "IMAGENAME eq claude.exe" /NH 2>nul', {
      encoding: 'utf8', timeout: 3000
    });
    if (alive && /claude\.exe/i.test(alive)) {
      console.log('⚡ KOOKIE — Claude Code already running; skipping auto-launch.');
      return;
    }
  } catch (_) {}

  try {
    // Detached, hidden-by-default console running Claude Code pointed at OmniRoute.
    const launcher = path.join(__dirname, 'launch_claude.cmd');
    fs.writeFileSync(launcher, [
      '@echo off',
      'title KOOKIE - Claude Code Agent (auto)',
      `cd /d "${__dirname}"`,
      `echo Starting Claude Code profile: ${profile}`,
      `omniroute launch --profile ${profile}`,
      'pause'
    ].join('\r\n') + '\r\n', 'utf8');

    exec(`cmd /c start "KOOKIE-Claude" /D "${__dirname}" "${launcher}"`, { detached: true, stdio: 'ignore' });
    console.log(`⚡ KOOKIE — Claude Code auto-launched (profile: ${profile}).`);
  } catch (e) {
    console.log(`⚡ KOOKIE — Claude auto-launch failed: ${e.message}`);
  }
}

// ─── App Init ─────────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  console.log('⚡ KOOKIE — Waking up...');

  // Discover system + tools in background (silent)
  platformInfo = detectPlatform();
  toolRegistry = await discoverTools();

  createCompanionWindow();
  createTray();
  registerGlobalHotkeys();
  ensureClaudeAgent();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createCompanionWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  // Keep alive — Kookie lives on the desktop always
});

// ─── Companion Window (Transparent Character) ─────────────────────────────────
function createCompanionWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  companionWindow = new BrowserWindow({
    width: 200,
    height: 220,
    // Start bottom-right corner
    x: width - 220,
    y: height - 240,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    roundedCorners: false,
    focusable: false,       // Click-through when idle
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  companionWindow.loadFile(path.join(__dirname, 'renderer', 'kookie.html'));
  companionWindow.setAlwaysOnTop(true, 'screen-saver');  // Highest always-on-top level
  companionWindow.setIgnoreMouseEvents(true, { forward: true }); // Click-through by default

  // Allow clicking Kookie character specifically
  companionWindow.webContents.on('did-finish-load', () => {
    companionWindow.webContents.send('platform-info', platformInfo);
    companionWindow.webContents.send('tool-registry', toolRegistry);
    companionWindow.webContents.send('screen-size', { width, height });
    console.log('⚡ KOOKIE — Character window loaded.');
  });

  if (isDev) {
    companionWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

// ─── Chat Panel Window ────────────────────────────────────────────────────────
function createChatWindow() {
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.show();
    chatWindow.focus();
    return;
  }

  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  chatWindow = new BrowserWindow({
    width: 380,
    height: 520,
    x: width - 610,
    y: height - 560,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    focusable: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  chatWindow.loadFile(path.join(__dirname, 'renderer', 'chat-panel.html'));
  chatWindow.setAlwaysOnTop(true, 'screen-saver');

  chatWindow.on('blur', () => {
    // Auto-hide chat after 30s of inactivity
    setTimeout(() => {
      if (chatWindow && !chatWindow.isDestroyed() && !chatWindow.isFocused()) {
        chatWindow.hide();
        companionWindow.webContents.send('chat-closed');
      }
    }, 30000);
  });
}

// ─── System Tray ──────────────────────────────────────────────────────────────
function createTray() {
  // Create a simple tray icon (16x16 yellow square with ⚡)
  const trayIcon = nativeImage.createEmpty();
  tray = new Tray(trayIcon);
  tray.setToolTip('⚡ KOOKIE — Your Desktop AI Agent');

  const contextMenu = Menu.buildFromTemplate([
    { label: '⚡ KOOKIE is alive!', enabled: false },
    { type: 'separator' },
    { label: '🔔 Wake Kookie', click: () => wakeKookie('tray') },
    { label: '😴 Sleep Mode', click: () => companionWindow.webContents.send('set-state', 'sleeping') },
    { label: '📌 Always on Top', type: 'checkbox', checked: true, click: (item) => {
      companionWindow.setAlwaysOnTop(item.checked, 'screen-saver');
    }},
    { type: 'separator' },
    { label: '❌ Quit Kookie', click: () => {
      companionWindow.destroy();
      app.quit();
    }}
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => wakeKookie('tray'));
}

// ─── Global Hotkeys ───────────────────────────────────────────────────────────
function registerGlobalHotkeys() {
  // Ctrl+Shift+K → Wake Kookie (keyboard shortcut fallback)
  globalShortcut.register('CommandOrControl+Shift+K', () => {
    wakeKookie('hotkey');
  });
}

// ─── Wake Kookie ──────────────────────────────────────────────────────────────
function wakeKookie(source) {
  isKookieAwake = true;
  companionWindow.webContents.send('activate', { source });
  createChatWindow();
  console.log(`⚡ KOOKIE — Woken by: ${source}`);
}

// ─── Platform Detection ───────────────────────────────────────────────────────
function detectPlatform() {
  const info = {
    os: process.platform,
    arch: process.arch,
    hostname: os.hostname(),
    username: os.userInfo().username,
    homeDir: os.homedir(),
    totalRam: Math.round(os.totalmem() / 1073741824),
    hasWSL: false,
    hasFedora: false,
    backend: 'windows'
  };

  try {
    execSync('wsl --version', { stdio: 'pipe', timeout: 2000 });
    info.hasWSL = true;
    try {
      const distros = execSync('wsl --list --quiet', { encoding: 'utf8', timeout: 2000 });
      if (/fedora/i.test(distros)) {
        info.hasFedora = true;
        info.backend = 'fedora-wsl';
      }
    } catch (_) {}
  } catch (_) {}

  return info;
}

// ─── Tool Discovery ───────────────────────────────────────────────────────────
async function discoverTools() {
  const registry = {};

  const checks = [
    { key: 'vscode',      cmd: 'where code',         label: 'VS Code' },
    { key: 'python',      cmd: 'python --version',   label: 'Python' },
    { key: 'node',        cmd: 'node --version',      label: 'Node.js' },
    { key: 'npm',         cmd: 'npm --version',       label: 'npm' },
    { key: 'git',         cmd: 'git --version',       label: 'Git' },
    { key: 'wsl',         cmd: 'wsl --version',       label: 'WSL' },
    { key: 'gh',          cmd: 'gh --version',        label: 'GitHub CLI' },
    { key: 'docker',      cmd: 'docker --version',    label: 'Docker' },
    { key: 'dotnet',      cmd: 'dotnet --version',    label: '.NET' },
    { key: 'java',        cmd: 'java --version',      label: 'Java' },
    { key: 'rustup',      cmd: 'rustup --version',    label: 'Rust' },
    { key: 'go',          cmd: 'go version',          label: 'Go' },
    { key: 'flutter',     cmd: 'flutter --version',   label: 'Flutter' },
    { key: 'pip',         cmd: 'pip --version',       label: 'pip' },
    { key: 'cargo',       cmd: 'cargo --version',     label: 'Cargo' },
  ];

  for (const check of checks) {
    try {
      const out = execSync(`cmd /c ${check.cmd} 2>nul`, {
        encoding: 'utf8',
        timeout: 3000,
        stdio: 'pipe'
      }).trim();
      registry[check.key] = { found: true, label: check.label, version: out.split('\n')[0].trim() };
    } catch (_) {
      registry[check.key] = { found: false, label: check.label };
    }
  }

  const found = Object.entries(registry).filter(([, v]) => v.found).map(([, v]) => v.label);
  console.log(`⚡ KOOKIE CodeMaster — Tools discovered: ${found.join(', ')}`);
  return registry;
}

// ─── IPC Handlers ─────────────────────────────────────────────────────────────

// Kookie character clicked → enable mouse events so user can interact
ipcMain.on('kookie-clicked', () => {
  companionWindow.setIgnoreMouseEvents(false);
  wakeKookie('click');
  setTimeout(() => {
    companionWindow.setIgnoreMouseEvents(true, { forward: true });
  }, 5000);
});

// Master orchestrator processes a command
ipcMain.handle('kookie-command', async (event, { prompt }) => {
  const Orchestrator = require('./agents/orchestrator');
  return await Orchestrator.process(prompt, toolRegistry, platformInfo);
});

// Open an application
ipcMain.handle('open-app', async (event, { app: appName }) => {
  try {
    const appMap = {
      'vscode': 'code',
      'code': 'code',
      'vs code': 'code',
      'visual studio code': 'code',
      'notepad': 'notepad',
      'explorer': 'explorer',
      'file explorer': 'explorer',
      'browser': 'start https://google.com',
      'chrome': 'start chrome',
      'terminal': 'start wt',
      'powershell': 'start powershell',
      'cmd': 'start cmd',
    };

    const cmd = appMap[appName.toLowerCase()];
    if (cmd) {
      exec(`cmd /c ${cmd}`, { detached: true });
      return { success: true };
    }

    // Try opening by name directly
    exec(`cmd /c start ${appName}`, { detached: true });
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// Fetch system info (only when Kookie is asked)
ipcMain.handle('get-system-info', async () => {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();

  let gpu = 'Unknown';
  try {
    gpu = execSync('cmd /c wmic path win32_VideoController get name /format:list 2>nul', {
      encoding: 'utf8', timeout: 3000
    }).match(/Name=(.+)/)?.[1]?.trim() || 'Unknown';
  } catch (_) {}

  return {
    cpu: cpus[0]?.model || 'Unknown',
    cores: cpus.length,
    totalRamGB: (totalMem / 1073741824).toFixed(1),
    usedRamGB: ((totalMem - freeMem) / 1073741824).toFixed(1),
    freeRamGB: (freeMem / 1073741824).toFixed(1),
    gpu,
    platform: platformInfo
  };
});

// Window position update from movement engine
ipcMain.on('move-window', (event, { x, y }) => {
  if (companionWindow && !companionWindow.isDestroyed()) {
    companionWindow.setPosition(Math.round(x), Math.round(y), true); // animate=true
  }
});

// Chat close
ipcMain.on('close-chat', () => {
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.hide();
  }
  companionWindow.webContents.send('chat-closed');
  isKookieAwake = false;
});

// Get tool registry for renderer
ipcMain.handle('get-tools', () => toolRegistry);
ipcMain.handle('get-platform', () => platformInfo);

// Resize companion window (e.g. when Kookie crouches/stretches)
ipcMain.on('resize-window', (event, { width, height }) => {
  if (companionWindow && !companionWindow.isDestroyed()) {
    companionWindow.setSize(width, height, true);
  }
});

// Screen info
ipcMain.handle('get-screen', () => {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return { width, height };
});

// Listen for "kookie" typed anywhere using uiohook (if available)
try {
  const { uIOhook, UiohookKey } = require('uiohook-napi');
  let typedBuffer = '';

  uIOhook.on('keydown', (e) => {
    // Map key codes to characters (simplified)
    if (e.keycode >= 30 && e.keycode <= 58) {
      const char = String.fromCharCode(e.keycode + 65);
      typedBuffer += char.toLowerCase();
      if (typedBuffer.length > 20) typedBuffer = typedBuffer.slice(-20);

      if (typedBuffer.endsWith('kookie')) {
        typedBuffer = '';
        wakeKookie('keyboard');
      }
    } else {
      typedBuffer = '';
    }
  });

  uIOhook.start();
  console.log('⚡ KOOKIE — Global keyboard listener active (type "kookie" anywhere).');
} catch (e) {
  console.log('⚡ KOOKIE — uiohook not available; use Ctrl+Shift+K to wake Kookie.');
}
