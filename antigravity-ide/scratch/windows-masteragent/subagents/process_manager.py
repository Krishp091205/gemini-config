from typing import Dict, Any
from subagents.base_agent import BaseSubAgent
from windows_modules.win_process import WinProcessModule
from db.models import TaskModel
from db.logger import logger

class ProcessManagerAgent(BaseSubAgent):
    def __init__(self):
        super().__init__(
            agent_name="ProcessManagerAgent",
            description="Inspects, launches, suspends, and terminates Windows processes."
        )

    def execute(self, task: TaskModel) -> Dict[str, Any]:
        self.status = "BUSY"
        self.tasks_executed += 1
        action = task.payload.get("action", "list_processes")

        try:
            if action == "list_processes":
                limit = task.payload.get("limit", 100)
                procs = WinProcessModule.get_process_list(limit=limit)
                self.status = "IDLE"
                return {"processes": procs, "count": len(procs)}

            elif action == "get_process_details":
                pid = task.payload.get("pid")
                if not pid:
                    self.status = "IDLE"
                    return {"error": "Missing 'pid' parameter"}
                details = WinProcessModule.get_process_details(int(pid))
                self.status = "IDLE"
                return {"details": details}

            elif action == "kill_process":
                pid = task.payload.get("pid")
                force = task.payload.get("force", False)
                if not pid:
                    self.status = "IDLE"
                    return {"error": "Missing 'pid' parameter"}
                res = WinProcessModule.terminate_process(int(pid), force=force)
                self.status = "IDLE"
                return res

            elif action == "launch_app":
                cmd = task.payload.get("command")
                if not cmd:
                    self.status = "IDLE"
                    return {"error": "Missing 'command' parameter"}
                res = WinProcessModule.launch_process(cmd, background=True)
                self.status = "IDLE"
                return res

            else:
                self.status = "IDLE"
                return {"error": f"Unknown action '{action}' for ProcessManagerAgent"}

        except Exception as e:
            self.status = "ERROR"
            logger.error(f"ProcessManagerAgent error: {e}")
            return {"error": str(e)}
