# Kookie Desktop

Kookie is a local Electron desktop companion for Windows 11. It presents an
original electric-mouse character in a transparent, always-on-top window and
routes natural-language requests to focused local helpers for code, files,
cleanup, and desktop information.

The character art and synthesized sounds are original. Kookie does not use
Pokemon artwork, character assets, or a copied character voice.

## Requirements

- Windows 11
- Node.js 20 or newer
- npm

## Run in VS Code

Open `kookie-desktop` in VS Code, then run the following in its integrated
PowerShell terminal:

```powershell
npm install
npm start
```

Alternatively, double-click `start_kookie.bat` after installing dependencies.

## Controls

- `Ctrl+Shift+K`: wake Kookie and open the chat panel.
- Type `kookie` anywhere: wake Kookie when the optional native keyword hook is
  available.
- Click the system tray icon: wake Kookie.
- Say "Kookie" through the chat microphone when Chromium speech recognition is
  available and microphone permission is granted.

The companion is click-through while idle. Wake it with the shortcut, tray
menu, keyword, or voice activation to interact with it.

## Privacy and safety

Kookie runs locally. The optional keyboard listener only keeps a short
in-memory rolling buffer to recognize the wake word; it does not save typed
text. The app uses a narrow IPC bridge, does not enable Node.js in renderer
pages, and does not execute arbitrary shell input.

Potentially destructive file and cleanup actions produce a preview and need an
explicit confirmation. Theme, registry, driver, security, overclocking, and
administrative changes are not automated.

## Development checks

```powershell
npm test
npm run check
```

The tests exercise the local agent layer without starting Electron. `npm run
check` performs JavaScript syntax checks for the main modules.

## Project layout

- `main.js`: Electron lifecycle, windows, and IPC coordination.
- `preload.js`: allowlisted renderer-to-main bridge.
- `renderer/`: transparent character canvas, motion, voice, and chat UI.
- `agents/`: intent orchestration and safe local helper modules.
- `tests/`: Node built-in test runner coverage for core helpers.

## Adding an agent

Create a module under `agents/` that exposes an async operation with structured
results (`ok`, `message`, and optional `data`). Register a route in
`agents/orchestrator.js`. Keep any side-effecting operation preview-first and
explicitly confirmed before execution.
