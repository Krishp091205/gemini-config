# Windows MasterAgent Framework

An autonomous, multi-agent AI system architecture built specifically for Microsoft Windows environments. The framework features an intelligent **Core MasterAgent** orchestrator, specialized autonomous sub-agents, native Windows system modules, safety guardrails, a real-time web dashboard, SQLite task & audit telemetry, and a complete automated test suite.

---

## 🏛️ System Architecture Overview

```
                        +----------------------------+
                        |      Core MasterAgent      |
                        |   (Orchestrator, Router,   |
                        |   Guardrails, Memory)      |
                        +--------------+-------------+
                                       |
       +-------------------------------+-------------------------------+
       |               |               |               |               |
+------+------+ +------+------+ +------+------+ +------+------+ +------+------+
| SystemMonitor| |ProcessManager| |  FileOps    | |NetworkSec   | | Registry    |
|   Sub-Agent | |  Sub-Agent  | |  Sub-Agent  | |  Sub-Agent  | |  Sub-Agent  |
+------+------+ +------+------+ +------+------+ +------+------+ +------+------+
       |               |               |               |               |
       +-------------------------------+-------------------------------+
                                       |
                        +--------------+-------------+
                        |  Windows System Modules    |
                        | (Process, Registry,        |
                        |  Services, Power, Info)    |
                        +--------------+-------------+
                                       |
           +---------------------------+---------------------------+
           |                                                       |
+----------+----------+                                 +----------+----------+
|  SQLite DB & Logs   |                                 |   FastAPI Dashboard  |
|  (Audit, Tasks,     |                                 |   (Glassmorphism UI, |
|   Metrics History)  |                                 |   WebSockets, Telemetry)
+---------------------+                                 +---------------------+
```

---

## 🚀 Key Phases & Modules

### 1. Phase 1 — Core MasterAgent (`core/`)
- **`master_agent.py`**: Intelligent goal router parsing natural language commands into target sub-agent actions.
- **`guardrails.py`**: Rule-based safety permission engine protecting critical Windows system processes (e.g. `csrss.exe`, `lsass.exe`) and sensitive registry branches.
- **`task_queue.py`**: Priority task queue with full state machine (`PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `GUARDRAIL_BLOCKED`).
- **`memory.py`**: Short-term and long-term execution context store.

### 2. Phase 2 — Sub-Agents (`subagents/`)
- **`SystemMonitorAgent`**: Real-time CPU, RAM, Disk utilization tracking and warning alerts.
- **`ProcessManagerAgent`**: Windows process listing, resource hog inspection, launch app, and safe process termination.
- **`FileOpsAgent`**: Directory file search, disk folder space analysis, SHA256 checksum calculation, file duplicate detection.
- **`NetworkSecurityAgent`**: Active socket connections audit, open ports, ping diagnostics, DNS host resolution.
- **`RegistryAutomationAgent`**: Startup applications inspection, registry key reading/writing with guardrail validation.
- **`TaskSchedulerAgent`**: Background timer execution and periodic job scheduler.

### 3. Phase 3 — Windows System Modules (`windows_modules/`)
- **`win_process.py`**: Process manipulation via `psutil` and Windows process APIs.
- **`win_registry.py`**: Native registry interaction using Python `winreg`.
- **`win_service.py`**: Windows Services controller (`net start`/`net stop`, status enumeration).
- **`win_system_info.py`**: OS release build, CPU specs, memory, disk partitions, network interfaces.
- **`win_power.py`**: Battery status, power scheme, shutdown/reboot controls with confirmation requirement.
- **`win_event_log.py`**: Querying Windows Event Log (System, Application, Security) for error diagnosis.

### 4. Phase 4 — Web Dashboard (`dashboard/`)
- **FastAPI Backend + WebSockets Telemetry**: Real-time streaming of metrics, active sub-agents status, and live logs.
- **Glassmorphism UI**: Custom CSS design system (`static/css/style.css`) featuring glowing cyan accents, progress bars, dark theme, and micro-animations.
- **Agent Command Center**: Live goal dispatcher input field.
- **Process Manager Table**: Interactive filterable list with process kill confirmation modals.

### 5. Phase 5 — Database & Logging (`db/`)
- **`database.py`**: SQLite database persistence (`data/masteragent.db`) storing task history, audit trails, and system telemetry metrics.
- **`logger.py`**: Rotating log files (`logs/masteragent.log`, `logs/audit.log`) with structured JSON formatting.

### 6. Phase 6 — Automated Test Suite (`tests/`)
- **`test_master_agent.py`**: Orchestrator task execution and guardrails testing.
- **`test_sub_agents.py`**: Unit tests for all 6 sub-agents.
- **`test_windows_modules.py`**: Native Windows API wrapper validation.
- **`test_database_logging.py`**: SQLite CRUD operations and log rotators.
- **`test_api_dashboard.py`**: FastAPI REST endpoints test client.

### 7. Phase 7 — Configuration (`config/`)
- **`config/config.yaml`**: Configurable guardrail strictness, server port, database path, sub-agent thresholds.
- **`config/settings.py`**: Typed Pydantic configuration loader.

---

## 🛠️ Quick Start Guide

### Prerequisites
- Windows 10 / 11 / Server 2016+
- Python 3.9+ installed

### Setup & Run
```bash
# Navigate to project directory
cd C:\Users\Krish\.gemini\antigravity-ide\scratch\windows-masteragent

# Install dependencies
pip install -r requirements.txt

# Run Automated Tests
python run_tests.py

# Launch MasterAgent & Web Dashboard
python main.py
```

Open your browser at **`http://127.0.0.1:8000`** to access the live dashboard.

---

## 🛡️ Guardrails & Safety Controls

The framework implements strict security policies to prevent accidental system instability:
- **System Process Protection**: Critical processes like `csrss.exe`, `smss.exe`, `lsass.exe`, `services.exe` cannot be killed via any agent goal.
- **Registry Protection**: Direct writes to `HKLM\SAM` or `HKLM\SYSTEM\CurrentControlSet\Control\Lsa` are automatically blocked.
- **Power Action Safeguards**: Reboot or shutdown actions require explicit parameter confirmation (`confirm=True`).
- **Audit Log Wall**: Every high-impact action is immutably recorded in `logs/audit.log` and the SQLite `audit_logs` table.
