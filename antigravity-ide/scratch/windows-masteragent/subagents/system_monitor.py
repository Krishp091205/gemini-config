import psutil
from typing import Dict, Any
from subagents.base_agent import BaseSubAgent
from windows_modules.win_system_info import WinSystemInfoModule
from db.models import TaskModel, SystemMetricModel
from db.database import db_manager
from db.logger import logger

class SystemMonitorAgent(BaseSubAgent):
    def __init__(self):
        super().__init__(
            agent_name="SystemMonitorAgent",
            description="Monitors real-time CPU, RAM, Disk, and Process resource metrics."
        )

    def execute(self, task: TaskModel) -> Dict[str, Any]:
        self.status = "BUSY"
        self.tasks_executed += 1
        action = task.payload.get("action", "get_metrics")

        try:
            if action == "get_metrics":
                cpu_p = psutil.cpu_percent(interval=0.1)
                mem = psutil.virtual_memory()
                disk = psutil.disk_usage("/")
                procs = len(psutil.pids())

                metric = SystemMetricModel(
                    cpu_percent=cpu_p,
                    memory_percent=mem.percent,
                    memory_used_mb=round((mem.total - mem.available) / (1024 * 1024), 2),
                    disk_percent=disk.percent,
                    process_count=procs
                )
                db_manager.save_metrics(metric)

                result = {
                    "cpu_percent": cpu_p,
                    "memory_percent": mem.percent,
                    "memory_used_mb": metric.memory_used_mb,
                    "disk_percent": disk.percent,
                    "process_count": procs,
                    "warnings": []
                }
                if cpu_p > 85:
                    result["warnings"].append(f"High CPU Usage: {cpu_p}%")
                if mem.percent > 90:
                    result["warnings"].append(f"High RAM Usage: {mem.percent}%")

                self.status = "IDLE"
                return result

            elif action == "get_system_summary":
                summary = WinSystemInfoModule.get_system_summary()
                self.status = "IDLE"
                return summary

            else:
                self.status = "IDLE"
                return {"error": f"Unknown action '{action}' for SystemMonitorAgent"}

        except Exception as e:
            self.status = "ERROR"
            logger.error(f"SystemMonitorAgent error: {e}")
            return {"error": str(e)}
