# Windows MasterAgent Framework — Implementation Plan

Build a multi-agent system architecture tailored for Windows environments, featuring an intelligent Core MasterAgent orchestrator, specialized sub-agents, Windows OS integration modules, a real-time web dashboard, structured logging & SQLite persistence, automated test suite, and configuration management.

---

## Architecture Overview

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

## User Review Required

> [!IMPORTANT]
> - The framework will be created in `C:\Users\Krish\.gemini\antigravity-ide\scratch\windows-masteragent`.
> - All Windows System Operations (process suspension/termination, registry key modifications, power management) include strict safety guardrails and audit logging.
> - The Dashboard runs locally on Python FastAPI (standard port `8000`) with live WebSockets for real-time system resource gauges and task execution streaming.

---

## Proposed Phases & Key Components

### Phase 1 — Core MasterAgent (`core/`)
- `master_agent.py`: MasterAgent class coordinating sub-agents, task lifecycle, goal decomposition, and retry policies.
- `guardrails.py`: Safety permission checker preventing unauthorized system actions (e.g. system file deletion, critical process termination).
- `task_queue.py`: Priority queue with dependency resolution and task state machine (`PENDING`, `RUNNING`, `COMPLETED`, `FAILED`).
- `memory.py`: Short-term task context store and execution history.

### Phase 2 — Sub-Agents (`subagents/`)
- `base_agent.py`: Abstract Base Agent class with standard interface (`execute()`, `status()`, `health_check()`).
- `system_monitor.py`: Real-time tracking of CPU, RAM, Disk, GPU/thermal, process top consumers.
- `process_manager.py`: Inspection, priority adjustment, launching, suspending, and safely killing processes.
- `file_ops.py`: Pattern search, file indexing, space cleanup, duplicate detector, file metadata inspector.
- `network_security.py`: Active connections audit, open ports inspector, listening sockets, ping latency diagnostics.
- `registry_automation.py`: Registry key query, key backup/export, key write guardrail, auto-run apps scanner.
- `task_scheduler.py`: Recurring task execution, timer management, scheduled background jobs.

### Phase 3 — Windows System Modules (`windows_modules/`)
- `win_process.py`: Windows process manipulation using `psutil` + `wmi`/PowerShell fallback.
- `win_registry.py`: Native Windows Registry wrapper using Python `winreg`.
- `win_service.py`: Windows Service status query and control (Start, Stop, Restart).
- `win_system_info.py`: OS details, uptime, hardware specs, logged-in users, environment variables.
- `win_power.py`: Battery status, power plan settings, shutdown/reboot controls.
- `win_event_log.py`: Querying Windows Event Log (System, Application, Security) for errors/warnings.

### Phase 4 — Dashboard (`dashboard/`)
- `app.py`: FastAPI server serving REST endpoints, HTML Web UI, and WebSockets.
- `templates/index.html`: Responsive dashboard UI featuring glassmorphism design, resource gauges, live logs stream, task launcher, and process manager.
- `static/css/style.css`: Custom CSS design system with dark mode, glowing accents, smooth transitions, and glass cards.
- `static/js/dashboard.js`: Real-time dashboard JavaScript connecting to WebSocket telemetry streams and API endpoints.

### Phase 5 — Database & Logging (`db/`)
- `database.py`: SQLite database manager for task state, audit history, system metrics, and logs.
- `models.py`: Database schemas and data models.
- `logger.py`: Structured JSON and human-readable logger with file rotators (`masteragent.log`, `audit.log`).

### Phase 6 — Automated Tests (`tests/`)
- Unit and integration tests covering:
  - `test_master_agent.py`: MasterAgent orchestration and guardrails.
  - `test_sub_agents.py`: All 6 sub-agents functionality.
  - `test_windows_modules.py`: System info, process control, registry operations.
  - `test_database_logging.py`: Persistence and audit trail.
  - `test_api_dashboard.py`: FastAPI web endpoints and status API.
- `run_tests.py`: CLI test runner reporting coverage and test results.

### Phase 7 — Configuration & README (`config/`, `README.md`)
- `config/config.yaml`: Core agent options, security guardrail strictness, dashboard port, database path.
- `config/settings.py`: Configuration parser and validator.
- `requirements.txt`: Python package dependencies (`fastapi`, `uvicorn`, `psutil`, `pydantic`, `pyyaml`, `pytest`).
- `README.md`: Comprehensive documentation with setup instructions, usage examples, architectural diagrams, and API docs.

---

## Verification Plan

### Automated Tests
- Run `pytest` / `python run_tests.py` to verify unit and integration tests for all 7 components.

### Manual & UI Verification
- Start the MasterAgent & Dashboard via `python main.py`.
- Open dashboard at `http://127.0.0.1:8000` in browser.
- Verify live CPU/RAM/Disk metrics updates, task dispatching to sub-agents, process inspection, and audit logging.
