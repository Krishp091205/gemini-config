# ARCHITECTURE_AUDIT.md
## KOOKIE/KENPACHI System Architecture Audit
### Date: August 18, 2026

---

## 1. PROJECT ROOT STRUCTURE

```
C:\Users\Krish\.gemini\antigravity-ide\
├── app.js                    # Web frontend (HTML/CSS/JS dashboard)
├── index.html                # Main web UI
├── style.css                 # Styling
├── server.js                 # Localhost server (port 3000)
├── kookie.js                 # CLI engine (masterbot)
├── kookie.bat                # CLI launcher
├── master.js                 # Master orchestrator
├── master.bat                # Master launcher
├── package.json              # Dependencies (@google/genai)
├── start_masterbot.bat       # Server + web UI launcher
├── codemaster.bat            # CodeMaster agent CLI
├── filemaster.bat            # FileMaster agent CLI
├── gamemaster.bat            # GameMaster agent CLI
├── uiuxmaster.bat            # UIUXMaster agent CLI
├── cleanmaster.bat           # CleanMaster agent CLI
├── installation_id           # Unique installation identifier
├── KOOKIE_ARCHITECTURE.md    # Architecture specification (3085 lines)
│
├── kookie/                   # KENPACHI core module directory
│   ├── agents/               # EMPTY
│   ├── core/                 # EMPTY
│   ├── dashboard/            # EMPTY
│   ├── data/                 # EMPTY
│   ├── local_models/         # EMPTY
│   ├── models/               # EMPTY
│   ├── plugins/              # EMPTY
│   ├── tests/                # EMPTY
│   ├── tools/                # EMPTY
│   └── workspace/            # EMPTY
│
├── kookie-desktop/           # Electron desktop app
│   ├── main.js               # Electron main process
│   ├── preload.js            # Secure IPC bridge
│   ├── package.json          # Electron dependencies
│   ├── agents/               # Agent modules
│   │   ├── orchestrator.js   # Master orchestrator
│   │   ├── personality.js    # Intent classification + responses
│   │   ├── llm_brain.js      # LLM integration (OmniRoute)
│   │   ├── platform_manager.js  # Windows/WSL router
│   │   └── codemaster/
│   │       ├── tool_registry.js
│   │       └── project_detector.js
│   ├── renderer/             # Frontend
│   │   ├── kookie.html       # Character window
│   │   ├── chat-panel.html   # Chat UI
│   │   ├── kookie-engine.js  # 18-state animation engine
│   │   ├── voice.js          # Pikachu voice synthesizer
│   │   └── movement.js       # Desktop movement
│   └── tests/                # Test suite (29 tests, 28 pass, 1 fail)
│
├── agents/                   # External AI agents (vendored)
│   ├── omniroute/OmniRoute-release-v3.8.50/  # OmniRoute AI router
│   ├── prime/prime-agent-main/                # Prime agent
│   ├── ruflo/ruflo-main/                      # Ruflo agent
│   └── free-llm-apis/                         # Free LLM API references
│
├── builtin/                  # Built-in skills
│   └── skills/
│       ├── agy-customizations/
│       ├── antigravity_guide/
│       └── permissioned-github/
│
├── brain/                    # SQLite databases (11 .db files)
├── conversations/            # Conversation databases
├── implicit/                 # Implicit memory (.pb files)
├── knowledge/                # Knowledge store
├── scratch/                  # PowerShell scripts + Windows agent
├── mcp/                      # MCP data agent kit
├── bin/                      # Binary tools (webm_encoder.exe, agentapi.bat)
└── html_artifacts/           # Generated HTML
```

---

## 2. FRONTEND

### 2.1 Web Dashboard (`index.html` + `app.js` + `style.css`)
- **Type**: Vanilla HTML/CSS/JS single-page app
- **Served by**: `server.js` on port 3000
- **Features**: Multi-agent dashboard with CodeMaster, FileMaster, GameMaster, UIUXMaster, CleanMaster
- **Status**: EXISTS, functional web UI

### 2.2 Electron Desktop App (`kookie-desktop/`)
- **Type**: Electron 32.x frameless, transparent, always-on-top companion
- **Character**: Pikachu-inspired desktop companion (SVG animated)
- **Features**:
  - Transparent companion window (200x220px)
  - Chat panel window (380x520px)
  - System tray integration
  - Global hotkey (Ctrl+Shift+K)
  - Global keyboard listener (type "kookie" anywhere via uiohook-napi)
  - IPC bridge via preload.js
- **Status**: EXISTS, functional Electron app

### 2.3 Character Animation Engine (`kookie-engine.js`)
- **18 States**: idle, walking, running, sitting, standing, looking, blinking, sleeping, waking, listening, thinking, working, excited, happy, confused, sad, error, speaking
- **Features**: SVG animations, particle effects, eye tracking, ear perking, cheek sparks, speech bubbles
- **Status**: EXISTS, fully implemented

### 2.4 Voice System (`voice.js`)
- **Type**: Web Audio API synthesizer + SpeechSynthesis
- **Features**: Pikachu vocal phrases (pika, pikaPi, pikachu, etc.), STT via Web Speech API
- **Status**: EXISTS, fully implemented

---

## 3. BACKEND

### 3.1 Localhost Server (`server.js`)
- **Port**: 3000
- **Type**: Node.js HTTP server (no framework)
- **Endpoints**:
  - `/api/telemetry` - System hardware profile
  - `/api/masterbot/chat` - Central brain orchestrator API
  - `/api/codemaster/*` - Code analysis, generation, refactoring
  - `/api/filemaster/scan` - Duplicate file detection
  - `/api/gamemaster/*` - Process management, anti-lag purge
  - `/api/uiuxmaster/desktop` - Desktop audit
  - `/api/cleanmaster/*` - Junk file scanning/deletion, RAM monitoring
  - `/api/master/audit` - Full system audit
- **Status**: EXISTS, fully functional

### 3.2 OmniRoute AI Router (vendored)
- **Location**: `agents/omniroute/OmniRoute-release-v3.8.50/`
- **Port**: 20128 (default)
- **Status**: INSTALLED but NOT RUNNING (no response on port 20128)
- **Config**: Only has STORAGE_ENCRYPTION_KEY in .env

---

## 4. ELECTRON APP

### 4.1 Main Process (`kookie-desktop/main.js`)
- **Features**: Companion window, chat window, tray, global hotkeys, tool discovery, Claude auto-launch
- **IPC Handlers**: kookie-command, open-app, get-system-info, move-window, resize-window, etc.
- **Status**: EXISTS, functional

### 4.2 Preload Script (`kookie-desktop/preload.js`)
- **Type**: Secure contextBridge with ipcRenderer
- **API**: onActivate, onSetState, sendCommand, openApp, getSystemInfo, getTools, etc.
- **Status**: EXISTS, functional

---

## 5. AGENT SYSTEM

### 5.1 Orchestrator (`kookie-desktop/agents/orchestrator.js`)
- **Intents**: OPEN_VSCODE, OPEN_APP, CODE_FIX, CODE_BUILD, FILE_ORGANIZE, INFO_GPU, INFO_SPECS, INFO_TOOLS, UI_THEME, CLEAN_RAM, SLEEP, GREET, META_AGENT, GENERAL
- **Status**: EXISTS, functional (28/29 tests pass)

### 5.2 Personality Layer (`kookie-desktop/agents/personality.js`)
- **Type**: Intent classifier + Pika-language response generator
- **Status**: EXISTS, functional

### 5.3 LLM Brain (`kookie-desktop/agents/llm_brain.js`)
- **Type**: OmniRoute integration with Ollama-first fallback
- **Default Models**: ollama-local/llama3.2:latest, ollama-local/qwen3:latest, ollama-local/phi4-mini:latest, auto/fast, auto/claude-sonnet
- **Status**: EXISTS, functional (but OmniRoute not running)

### 5.4 Platform Manager (`kookie-desktop/agents/platform_manager.js`)
- **Type**: Windows/WSL-Fedora backend router
- **Features**: Wallpaper setting, theme detection, GNOME commands via WSL
- **Status**: EXISTS, functional

---

## 6. KOOKIE HEAD (Planned, NOT Implemented)

### 6.1 What's Defined in Architecture Spec
- Central persistent data, memory, orchestration, configuration, security
- Memory architecture (raw, structured, knowledge, secrets)
- Model registry, agent registry, tool registry
- Permission system, security architecture
- Agent factory, agent lifecycle, agent communication
- Task execution pipeline
- Agent observatory (monitoring dashboard)

### 6.2 What Actually Exists
- **`kookie/` directory**: ALL SUBDIRECTORIES ARE EMPTY
  - `kookie/core/` - EMPTY
  - `kookie/agents/` - EMPTY
  - `kookie/data/` - EMPTY
  - `kookie/models/` - EMPTY
  - `kookie/tools/` - EMPTY
  - `kookie/plugins/` - EMPTY
  - `kookie/tests/` - EMPTY
  - `kookie/workspace/` - EMPTY
  - `kookie/dashboard/` - EMPTY

- **`brain/` directory**: Contains 11 SQLite databases (UUID-named)
- **`conversations/` directory**: Contains conversation databases
- **`implicit/` directory**: Contains .pb files (protobuf?)
- **`knowledge/` directory**: Contains knowledge.lock only

**VERDICT**: The KOOKIE HEAD architecture is specified but NOT implemented. The `kookie/` directory structure exists but is completely empty.

---

## 7. DATA STORAGE

### 7.1 SQLite Databases
- **Location**: `brain/` directory
- **Files**: 11 UUID-named .db files + 3 WAL files
- **Purpose**: Unknown (no schema documentation)

### 7.2 Conversation Storage
- **Location**: `conversations/` directory
- **Files**: 11 UUID-named .db files + 3 WAL/SHM files
- **Purpose**: Conversation history storage

### 7.3 Implicit Memory
- **Location**: `implicit/` directory
- **Files**: 3 .pb files (protobuf)
- **Purpose**: Unknown

### 7.4 Knowledge Store
- **Location**: `knowledge/` directory
- **Files**: knowledge.lock only
- **Purpose**: Appears to be a lock file, no actual knowledge data

---

## 8. DEPENDENCIES

### 8.1 Root `package.json`
```json
{
  "dependencies": {
    "@google/genai": "^2.17.1"
  }
}
```

### 8.2 Kookie Desktop `package.json`
```json
{
  "dependencies": {
    "uiohook-napi": "^1.5.4",
    "node-fetch": "^3.3.2",
    "open": "^10.1.0"
  },
  "devDependencies": {
    "electron": "^32.0.0"
  }
}
```

---

## 9. INTEGRATION CONFLICTS

1. **OmniRoute not running**: LLM Brain tries to connect to `localhost:20128` but OmniRoute is not active
2. **Empty kookie/ directory**: Architecture spec defines extensive Head system but nothing is implemented
3. **Test failure**: `DEFAULT_MODELS is Claude-first` test expects `agy/claude` prefix but actual models use `ollama-local/` prefix
4. **WSL not installed**: Platform manager detects WSL but WSL is not actually installed on the system

---

## 10. RECOMMENDED INTEGRATION POINTS

1. **OmniRoute**: Must be started and configured with API keys for LLM Brain to work
2. **KOOKIE HEAD**: Must be implemented from scratch - `kookie/` directory is empty
3. **Voice System**: Working but could be enhanced with better TTS
4. **Electron App**: Functional but Claude auto-launch depends on `.build-ready` marker

---

## SUMMARY

| Component | Status | Notes |
|-----------|--------|-------|
| Web Dashboard | ✅ EXISTS | Vanilla HTML/CSS/JS on port 3000 |
| Electron App | ✅ EXISTS | Pikachu companion + chat |
| Character Engine | ✅ EXISTS | 18-state animation system |
| Voice System | ✅ EXISTS | Web Audio + SpeechSynthesis |
| Localhost Server | ✅ EXISTS | Full API on port 3000 |
| Orchestrator | ✅ EXISTS | Intent routing (28/29 tests pass) |
| LLM Brain | ⚠️ PARTIAL | Code exists, OmniRoute not running |
| KOOKIE HEAD | ❌ EMPTY | Directory structure only, no implementation |
| Memory System | ⚠️ UNKNOWN | SQLite DBs exist, schema unknown |
| Knowledge Store | ❌ EMPTY | Only lock file |
| OmniRoute | ⚠️ NOT RUNNING | Installed but not active |
| WSL Integration | ❌ NOT AVAILABLE | WSL not installed |
