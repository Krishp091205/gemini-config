# Kookie-Kenpachi OS Architecture Reference

## System Topology & Flow

```mermaid
flowchart TD
    User([USER]) --> MB[MAIN BRAIN]
    MB --> IM[IDENTITY MANAGER]
    
    subgraph Identities [Dual Persona Layer]
        IM --> Kookie["KOOKIE<br/>• Cyan Energy Orb<br/>• Soft AI Voice<br/>• Everyday Mode"]
        IM --> Kenpachi["KENPACHI<br/>• Purple Energy Orb<br/>• Deep AI Voice<br/>• Advanced Mode"]
    end

    Kookie --> Core[SHARED AI CORE]
    Kenpachi --> Core

    subgraph CoreEngine [Shared Engine Layer]
        Core --> MR["MODEL ROUTER<br/>(Cloud + Local)"]
        Core --> AS["AGENT SYSTEM<br/>(Agent Factory)"]
        Core --> TR["TOOL REGISTRY<br/>(System Tools)"]
    end

    MR --> SM[SHARED MEMORY]
    AS --> SM
    TR --> SM

    SM --> PS[PERMISSION SYSTEM]
    PS --> SS[SECURITY SYSTEM]
    SS --> DM[DEVICE MANAGER]

    subgraph Devices [Connected Device Mesh]
        DM --> Laptop[LAPTOP]
        DM --> Mobile[MOBILE]
    end

    Laptop --> Obs[OBSERVATORY]
    Mobile --> Obs
    Obs --> WebUI["LOCALHOST UI (Kookie Server)"]
```

---

## ASCII Architecture Reference

```text
USER
│
┌─────────▼─────────┐
│     MAIN BRAIN    │
└─────────┬─────────┘
          │
┌─────────▼─────────┐
│ IDENTITY MANAGER  │
└─────────┬─────────┘
          │
┌─────────┴─────────┐
│                   │
KOOKIE              KENPACHI
│                   │
CYAN ENERGY ORB      PURPLE ENERGY ORB
│                   │
SOFT AI VOICE        DEEP AI VOICE
│                   │
EVERYDAY MODE         ADVANCED MODE
│                   │
└─────────┬─────────┘
          │
    SHARED AI CORE
          │
┌──────────────────┼──────────────────┐
│                  │                  │
MODEL ROUTER       AGENT SYSTEM       TOOL REGISTRY
│                  │                  │
CLOUD + LOCAL     AGENT FACTORY       SYSTEM TOOLS
│                  │                  │
└──────────────────┼──────────────────┘
          │
    SHARED MEMORY
          │
  PERMISSION SYSTEM
          │
   SECURITY SYSTEM
          │
   DEVICE MANAGER
   /             \
LAPTOP          MOBILE
   \             /
     OBSERVATORY
          │
     LOCALHOST UI
```

---

## Subsystem Breakdown

| Layer / Component | Location | Responsibility |
| :--- | :--- | :--- |
| **Main Brain** | [`core/main-brain.js`](file:///c:/Users/Krish/.gemini/core/main-brain.js) | Central intent parser, context coordinator, and task orchestrator |
| **Identity Manager** | [`core/identity/identity-manager.js`](file:///c:/Users/Krish/.gemini/core/identity/identity-manager.js) | Dynamic persona switching between **Kookie** (Everyday/Cyan) and **Kenpachi** (Advanced/Purple) |
| **Model Router** | [`core/models/model-router.js`](file:///c:/Users/Krish/.gemini/core/models/model-router.js) | Multi-provider routing (Gemini, Ollama, Anthropic, OpenAI-compatible) |
| **Agent System** | [`core/agents/agent-manager.js`](file:///c:/Users/Krish/.gemini/core/agents/agent-manager.js) | Agent factory for spawning dynamic subagents and specialized workers |
| **Tool Registry** | [`core/tools/tool-registry.js`](file:///c:/Users/Krish/.gemini/core/tools/tool-registry.js) | System tool execution, MCP tool bridging, and dynamic capability dispatch |
| **Shared Memory** | [`core/memory/memory-manager.js`](file:///c:/Users/Krish/.gemini/core/memory/memory-manager.js) | Unified semantic memory, short-term session state, and persistent storage |
| **Security & Permissions** | [`core/security/`](file:///c:/Users/Krish/.gemini/core/security/) | Two-tier security with fine-grained access control and permission prompts |
| **Device Manager** | [`core/system/device-manager.js`](file:///c:/Users/Krish/.gemini/core/system/device-manager.js) | Multi-device coordination across Laptop, Mobile, and external nodes |
| **Observatory & UI** | [`kookie-observatory.html`](file:///c:/Users/Krish/.gemini/kookie-observatory.html), [`kookie-server.js`](file:///c:/Users/Krish/.gemini/kookie-server.js) | Local web interface, cinematic orb renderer, and live telemetry hub |
