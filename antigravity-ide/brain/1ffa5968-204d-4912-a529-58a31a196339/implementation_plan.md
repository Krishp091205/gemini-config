# ⚡ KOOKIE — Live Desktop AI Agent
## Implementation Plan

### What We're Building

A real transparent animated desktop companion named **Kookie** that lives on your Windows 11 screen. Kookie is an original electric-mouse character (Pikachu-inspired) that physically walks around the desktop, wakes up when you say "kookie", speaks in cute Pika-style vocalizations, and silently orchestrates all sub-agents (CodeMaster, FileMaster, UIUXMaster, CleanMaster, GameMaster) without exposing any technical details.

---

## Environment Discovery Results

| Tool | Status |
|------|--------|
| **Python** | ✅ 3.15.0b4 |
| **Node.js** | ✅ v24.18.1 |
| **npm** | ✅ 11.16.0 |
| **Git** | ✅ 2.55.0 |
| **VS Code** | ✅ Installed |
| **WSL** | ✅ Available |
| **Docker** | ❌ Not installed |
| **Electron** | ⬇️ Will install locally |

---

## Architecture

```
kookie-desktop/          ← NEW Electron desktop app
│
├── main.js              ← Electron main: transparent frameless always-on-top window
├── preload.js           ← Secure IPC bridge
├── package.json
│
├── renderer/
│   ├── kookie.html      ← Transparent companion window (Canvas + CSS)
│   ├── kookie-engine.js ← Character animation state machine
│   ├── movement.js      ← Movement physics engine
│   ├── voice.js         ← STT / Pikachu TTS voice synthesizer
│   └── chat-panel.html  ← Floating chat panel (appears on activation)
│
├── agents/              ← All sub-agents (preserved + upgraded)
│   ├── orchestrator.js  ← Kookie master orchestrator
│   ├── filemaster.js
│   ├── codemaster/
│   │   ├── code_agent.js
│   │   ├── tool_registry.js   ← Discovers all installed dev tools
│   │   └── project_detector.js
│   ├── uiuxmaster/
│   │   ├── ui_agent.js
│   │   └── platform_manager.js  ← Windows / FedoraLinux backend router
│   └── cleanmaster.js
│
└── voice/
    └── pikachu_synth.js ← Web Audio API voice synthesizer
```

---

## What's New vs Existing

| Existing | After Upgrade |
|----------|---------------|
| Web dashboard in browser | **Transparent Electron window directly on desktop** |
| Static PNG mascot | **Animated canvas character with 18 states** |
| No movement | **Full movement engine: walk, sit, sleep, react** |
| Text chat only | **Voice in/out with Pika-style voice synthesis** |
| Runs in browser tab | **Runs as native desktop app, always on top** |
| Manual agent selection | **Kookie orchestrates all agents automatically** |
| CodeMaster: mock generator | **CodeMaster: discovers real installed tools** |

---

## Phase-by-Phase Breakdown

### PHASE 1 — Electron Desktop Companion (Days 1-2)

**New project: `kookie-desktop/`**

- `main.js`: Creates a frameless, transparent, always-on-top window at bottom-right of screen. No taskbar icon. Click-through when idle.
- `kookie.html`: Canvas element with transparent background. Renders Kookie character.
- `movement.js`: Physics engine — smooth lerp, acceleration, deceleration, boundary detection, idle wandering behavior.
- `kookie-engine.js`: State machine with all 18 animation states. CSS/Canvas sprites.

**Character design approach:**
- SVG-based animated character (no PNG imports needed — fully code-generated)
- Original electric mouse design: round yellow body, pointed ears with dark tips, red cheek circles with electric spark effects, expressive dot eyes, small mouth, lightning-bolt tail
- Each state is a different CSS/Canvas animation profile

---

### PHASE 2 — Character Animation & States

All 18 states implemented via CSS keyframe animations + canvas rendering:

| State | Behavior |
|-------|----------|
| `idle` | Slow breathing animation, occasional blink |
| `walking` | Body sway left-right, legs animate |
| `running` | Fast version of walking |
| `sitting` | Body lower, legs fold |
| `standing` | Upright, slight sway |
| `looking` | Head turn left/right, eyes shift |
| `blinking` | Eyes close briefly |
| `sleeping` | Closed eyes, zzz particles |
| `waking` | Stretching animation |
| `listening` | Ears perk up, lean forward |
| `thinking` | Head tilt, small question mark |
| `working` | Fast movements, sparks |
| `excited` | Bounce, electric sparks burst |
| `happy` | Spin, cheeks glow |
| `confused` | Head scratch, ? bubble |
| `sad` | Drooped ears, downcast eyes |
| `error` | Shaking animation |
| `speaking` | Mouth flap sync with TTS |

---

### PHASE 3 — Movement Engine

```
moveTo(x, y)
  → accelerate toward target
  → decelerate as approaching
  → stop with natural overshoot damping
  → trigger onArrived callback

idleWander()
  → random timer (15-60s)
  → pick random screen position within boundary
  → walk there at random speed
  → sit or look around on arrival
  → repeat
```

Movement is always smooth — never teleported.

---

### PHASE 4 — Activation & Voice

**Keyword detection:**
- Monitor global keyboard input for `kookie` typed anywhere
- Web Speech API for voice "Kookie" detection (continuous listening, low CPU)

**Pikachu Voice Synthesizer** (Web Audio API, zero external files):
- Custom oscillator chain producing creature-like tones
- Different chord/frequency profiles per emotion
- Short syllable synthesis: "Pi-ka", "Pi-ka-Pi", "Chu!"
- Harmonics layered to produce organic non-robotic sound
- TTS for actual sentences: SpeechSynthesis at pitch 1.8, rate 0.9, with pre/post Pika vocalizations

---

### PHASE 5 — Kookie Orchestrator

All commands flow through `orchestrator.js`:

```js
// Kookie receives intent
const intent = classifyIntent(userMessage);

// Routes to correct agent(s) silently
const plan = planner.createPlan(intent);

// Executes agents in sequence/parallel
const result = await agentManager.execute(plan);

// Translates result into Kookie's voice
return personality.speak(result);
```

User never sees internal routing. Kookie's reply is always natural Pika-language.

---

### PHASE 6 — CodeMaster Tool Discovery

Real-time tool scanner on startup:

```js
// Scans PATH, common install dirs, registry
const tools = await ToolRegistry.discover({
  ides: ['code', 'idea64', 'pycharm64', 'studio64', 'notepad++', 'subl'],
  runtimes: ['python', 'python3', 'node', 'java', 'dotnet', 'go', 'rustup', 'flutter'],
  tools: ['git', 'gh', 'docker', 'wsl', 'npm', 'pip', 'cargo'],
  terminals: ['wt', 'powershell', 'cmd', 'bash']
});
```

Confirmed detected on this laptop: `code`, `python`, `node`, `git`, `wsl`

---

### PHASE 7 — UIUXMaster + Platform Manager

```
PlatformManager.detect()
  → checks: os.platform(), wsl availability, fedora in wsl
  → returns: 'windows' | 'wsl-fedora' | 'wsl-ubuntu'

WindowsBackend:
  → wallpaper, window styles, taskbar, registry (read-only by default)

FedoraUIAgent (via WSL):
  → GNOME config, themes, panels, widgets
  → Only activates if Fedora detected in WSL
```

---

## Open Questions (No Action Needed — Documenting Choices)

> [!IMPORTANT]
> **Character rendering method**: I'll use SVG + CSS animations rendered in Canvas for the Kookie character. This is fully code-generated, requires no assets, and produces smooth 60fps animation. No sprite sheets or external image files needed.

> [!NOTE]
> **Global keyboard hook**: Electron's `globalShortcut` API will capture the `kookie` trigger. For free-form text (not a hotkey), a custom global keyboard listener via `uiohook-napi` (no admin required) will be used.

> [!NOTE]
> **Voice**: The Pikachu exact voice cannot be legally replicated. I'll create an original synthesized creature voice using the Web Audio API — layered oscillators, formant synthesis, and emotion-mapped frequency profiles. Combined with SpeechSynthesis (high-pitched) for actual language, this will sound distinctly cute and non-robotic.

> [!IMPORTANT]
> **Existing server.js / index.html**: These stay intact as a separate web dashboard. Kookie desktop is a separate Electron app that communicates with the same backend server.

---

## Files to Create

```
C:\Users\Krish\.gemini\antigravity-ide\kookie-desktop\
├── package.json
├── main.js                    ← Electron: transparent always-on-top window
├── preload.js                 ← IPC bridge
├── renderer\
│   ├── kookie.html            ← Main companion canvas window
│   ├── kookie-engine.js       ← 18-state animation machine
│   ├── movement.js            ← Physics/movement engine
│   ├── voice.js               ← Audio synthesizer + STT/TTS
│   └── chat-panel.html        ← Chat overlay (shows on activation)
├── agents\
│   ├── orchestrator.js        ← Central intent router
│   ├── personality.js         ← Pika language + conversation context
│   ├── codemaster\
│   │   ├── tool_registry.js   ← Real tool detection
│   │   └── project_detector.js
│   └── platform_manager.js    ← Windows/Fedora backend router
└── start_kookie.bat           ← One-click launcher
```

---

## Verification Plan

1. Run `npm install` in `kookie-desktop/`
2. Run `npm start` — Kookie window appears transparently on desktop
3. Type `kookie` in any app — Kookie wakes up with animation + sound
4. Say "Kookie" via mic — voice activation works
5. Say "Open VS Code" — VS Code opens, Kookie returns to idle
6. Say "What's my GPU?" — only then does Kookie report GPU
7. CodeMaster tool registry scan — VS Code, Python, Node.js, Git, WSL detected
