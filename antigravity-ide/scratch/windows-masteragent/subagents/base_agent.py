from abc import ABC, abstractmethod
from typing import Dict, Any
from db.models import TaskModel
from db.logger import logger

class BaseSubAgent(ABC):
    def __init__(self, agent_name: str, description: str):
        self.agent_name = agent_name
        self.description = description
        self.status = "IDLE"
        self.tasks_executed = 0

    @abstractmethod
    def execute(self, task: TaskModel) -> Dict[str, Any]:
        """
        Execute a given task and return result dictionary.
        """
        pass

    def health_check(self) -> Dict[str, Any]:
        return {
            "agent_name": self.agent_name,
            "status": self.status,
            "tasks_executed": self.tasks_executed,
            "healthy": True
        }
