import re
from typing import Dict, Any, List, Optional
from subagents import (
    SystemMonitorAgent,
    ProcessManagerAgent,
    FileOpsAgent,
    NetworkSecurityAgent,
    RegistryAutomationAgent,
    TaskSchedulerAgent
)
from core.guardrails import guardrails
from core.task_queue import task_queue_manager
from core.memory import agent_memory
from db.models import TaskModel, LogModel
from db.database import db_manager
from db.logger import logger

class MasterAgent:
    def __init__(self):
        self.subagents = {
            "SystemMonitorAgent": SystemMonitorAgent(),
            "ProcessManagerAgent": ProcessManagerAgent(),
            "FileOpsAgent": FileOpsAgent(),
            "NetworkSecurityAgent": NetworkSecurityAgent(),
            "RegistryAutomationAgent": RegistryAutomationAgent(),
            "TaskSchedulerAgent": TaskSchedulerAgent()
        }
        logger.info(f"MasterAgent initialized with {len(self.subagents)} sub-agents.")

    def route_intent(self, goal: str, payload: Optional[Dict[str, Any]] = None) -> TaskModel:
        """
        Parses goal intent and selects appropriate sub-agent and payload action.
        """
        payload = payload or {}
        goal_lower = goal.lower()
        target_agent = "SystemMonitorAgent"

        # Routing Logic
        if any(w in goal_lower for w in ["process", "kill", "launch", "pid", "exe", "app"]):
            target_agent = "ProcessManagerAgent"
            if "kill" in goal_lower and "pid" not in payload:
                # Extract PID from goal if present
                pids = re.findall(r'\b\d{2,6}\b', goal)
                if pids:
                    payload["pid"] = int(pids[0])
                    payload["action"] = "kill_process"

        elif any(w in goal_lower for w in ["file", "folder", "search", "hash", "directory", "disk size"]):
            target_agent = "FileOpsAgent"

        elif any(w in goal_lower for w in ["network", "ping", "port", "dns", "connection", "socket"]):
            target_agent = "NetworkSecurityAgent"

        elif any(w in goal_lower for w in ["registry", "startup", "hkcu", "hklm", "reg"]):
            target_agent = "RegistryAutomationAgent"

        elif any(w in goal_lower for w in ["schedule", "timer", "cron", "delay"]):
            target_agent = "TaskSchedulerAgent"

        elif any(w in goal_lower for w in ["metrics", "cpu", "ram", "memory", "system summary"]):
            target_agent = "SystemMonitorAgent"

        # Explicit payload override
        if "target_agent" in payload:
            target_agent = payload["target_agent"]

        task = TaskModel(
            goal=goal,
            target_agent=target_agent,
            payload=payload,
            status="PENDING",
            priority=payload.get("priority", 2)
        )
        return task

    def execute_task(self, task: TaskModel) -> Dict[str, Any]:
        """
        Executes a task through guardrails and the designated subagent.
        """
        task_queue_manager.update_task_status(task, "RUNNING")
        self._log(task.task_id, "MasterAgent", "INFO", f"Processing task goal: {task.goal}")

        # Guardrail Validation
        allowed, reason = guardrails.validate_task(task)
        if not allowed:
            task_queue_manager.update_task_status(task, "GUARDRAIL_BLOCKED", error=reason)
            self._log(task.task_id, "MasterAgent", "WARNING", f"Guardrail blocked: {reason}")
            return {"success": False, "status": "GUARDRAIL_BLOCKED", "error": reason}

        # Sub-agent Dispatch
        agent_instance = self.subagents.get(task.target_agent)
        if not agent_instance:
            error_msg = f"Unknown target agent '{task.target_agent}'"
            task_queue_manager.update_task_status(task, "FAILED", error=error_msg)
            return {"success": False, "error": error_msg}

        try:
            self._log(task.task_id, task.target_agent, "INFO", f"Dispatching payload: {task.payload}")
            res = agent_instance.execute(task)
            
            if "error" in res and res["error"]:
                task_queue_manager.update_task_status(task, "FAILED", result=res, error=str(res["error"]))
                self._log(task.task_id, task.target_agent, "ERROR", f"Execution error: {res['error']}")
                return {"success": False, "result": res, "error": res["error"]}

            task_queue_manager.update_task_status(task, "COMPLETED", result=res)
            agent_memory.record_execution(task, res)
            self._log(task.task_id, task.target_agent, "INFO", f"Task executed successfully.")
            return {"success": True, "status": "COMPLETED", "result": res}

        except Exception as e:
            error_msg = str(e)
            task_queue_manager.update_task_status(task, "FAILED", error=error_msg)
            self._log(task.task_id, task.target_agent, "ERROR", f"Exception during execution: {error_msg}")
            return {"success": False, "error": error_msg}

    def dispatch_goal(self, goal: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """
        High-level entry point to process natural language goal or structured payload.
        """
        task = self.route_intent(goal, payload)
        task_queue_manager.enqueue_task(task)
        
        # Immediate synchronous processing from queue
        next_task = task_queue_manager.pop_next_task()
        if next_task:
            return self.execute_task(next_task)
        return {"success": False, "error": "Failed to dequeue task."}

    def get_system_status(self) -> Dict[str, Any]:
        agent_health = {name: agent.health_check() for name, agent in self.subagents.items()}
        recent_tasks = db_manager.list_tasks(limit=10)
        return {
            "master_agent": "ONLINE",
            "active_subagents": len(self.subagents),
            "agents_health": agent_health,
            "recent_tasks": [t.dict() for t in recent_tasks]
        }

    def _log(self, task_id: str, agent_name: str, level: str, message: str):
        log_entry = LogModel(
            task_id=task_id,
            agent_name=agent_name,
            level=level,
            message=message
        )
        db_manager.save_log(log_entry)

master_agent = MasterAgent()
