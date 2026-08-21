import time
import threading
from typing import Dict, Any, List
from subagents.base_agent import BaseSubAgent
from db.models import TaskModel
from db.logger import logger

class TaskSchedulerAgent(BaseSubAgent):
    def __init__(self):
        super().__init__(
            agent_name="TaskSchedulerAgent",
            description="Executes scheduled background timers and interval jobs."
        )
        self.scheduled_jobs: List[Dict[str, Any]] = []

    def execute(self, task: TaskModel) -> Dict[str, Any]:
        self.status = "BUSY"
        self.tasks_executed += 1
        action = task.payload.get("action", "schedule_timer")

        try:
            if action == "schedule_timer":
                delay_sec = task.payload.get("delay_sec", 5)
                job_name = task.payload.get("job_name", "Anonymous Job")

                job_info = {
                    "job_name": job_name,
                    "delay_sec": delay_sec,
                    "status": "SCHEDULED",
                    "scheduled_at": time.time()
                }
                self.scheduled_jobs.append(job_info)

                def run_delayed():
                    time.sleep(delay_sec)
                    job_info["status"] = "COMPLETED"
                    logger.info(f"TaskSchedulerAgent: Job '{job_name}' completed after {delay_sec}s")

                t = threading.Thread(target=run_delayed, daemon=True)
                t.start()

                self.status = "IDLE"
                return {"success": True, "job_name": job_name, "delay_sec": delay_sec}

            elif action == "list_scheduled":
                self.status = "IDLE"
                return {"jobs": self.scheduled_jobs, "count": len(self.scheduled_jobs)}

            else:
                self.status = "IDLE"
                return {"error": f"Unknown action '{action}' for TaskSchedulerAgent"}

        except Exception as e:
            self.status = "ERROR"
            logger.error(f"TaskSchedulerAgent error: {e}")
            return {"error": str(e)}
