from typing import Dict, Any, List
from db.models import TaskModel

class AgentMemory:
    def __init__(self, capacity: int = 100):
        self.capacity = capacity
        self.history: List[Dict[str, Any]] = []

    def record_execution(self, task: TaskModel, result: Dict[str, Any]):
        entry = {
            "task_id": task.task_id,
            "goal": task.goal,
            "agent": task.target_agent,
            "status": task.status,
            "result": result,
            "timestamp": task.updated_at
        }
        self.history.append(entry)
        if len(self.history) > self.capacity:
            self.history.pop(0)

    def get_recent_context(self, limit: int = 10) -> List[Dict[str, Any]]:
        return list(reversed(self.history[-limit:]))

agent_memory = AgentMemory()
