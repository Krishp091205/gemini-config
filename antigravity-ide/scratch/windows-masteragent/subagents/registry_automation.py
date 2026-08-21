from typing import Dict, Any
from subagents.base_agent import BaseSubAgent
from windows_modules.win_registry import WinRegistryModule
from db.models import TaskModel
from db.logger import logger

class RegistryAutomationAgent(BaseSubAgent):
    def __init__(self):
        super().__init__(
            agent_name="RegistryAutomationAgent",
            description="Queries startup entries and manages Windows Registry keys with guardrails."
        )

    def execute(self, task: TaskModel) -> Dict[str, Any]:
        self.status = "BUSY"
        self.tasks_executed += 1
        action = task.payload.get("action", "get_startup_apps")

        try:
            if action == "get_startup_apps":
                apps = WinRegistryModule.get_startup_apps()
                self.status = "IDLE"
                return {"startup_apps": apps, "count": len(apps)}

            elif action == "read_value":
                path = task.payload.get("path")
                value_name = task.payload.get("value_name", "")
                if not path:
                    self.status = "IDLE"
                    return {"error": "Missing 'path' parameter"}
                res = WinRegistryModule.read_value(path, value_name)
                self.status = "IDLE"
                return res

            elif action == "list_values":
                path = task.payload.get("path")
                if not path:
                    self.status = "IDLE"
                    return {"error": "Missing 'path' parameter"}
                res = WinRegistryModule.list_values(path)
                self.status = "IDLE"
                return res

            elif action == "write_value":
                path = task.payload.get("path")
                value_name = task.payload.get("value_name")
                value_data = task.payload.get("value_data")
                if not path or not value_name or value_data is None:
                    self.status = "IDLE"
                    return {"error": "Missing required parameters (path, value_name, value_data)"}
                res = WinRegistryModule.write_value(path, value_name, value_data)
                self.status = "IDLE"
                return res

            else:
                self.status = "IDLE"
                return {"error": f"Unknown action '{action}' for RegistryAutomationAgent"}

        except Exception as e:
            self.status = "ERROR"
            logger.error(f"RegistryAutomationAgent error: {e}")
            return {"error": str(e)}
