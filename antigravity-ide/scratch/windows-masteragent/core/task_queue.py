import queue
from typing import List, Optional
from db.models import TaskModel
from db.database import db_manager
from db.logger import logger

class TaskQueueManager:
    def __init__(self):
        self._priority_queue = queue.PriorityQueue()
        self._active_tasks = {}

    def enqueue_task(self, task: TaskModel):
        # Priority Queue orders lowest item first, so negative priority gives higher priority first
        db_manager.save_task(task)
        self._priority_queue.put((-task.priority, task.created_at, task))
        logger.info(f"Enqueued Task ID={task.task_id} Agent={task.target_agent} Priority={task.priority}")

    def pop_next_task(self) -> Optional[TaskModel]:
        if self._priority_queue.empty():
            return None
        _, _, task = self._priority_queue.get()
        return task

    def update_task_status(self, task: TaskModel, status: str, result: dict = None, error: str = None):
        task.status = status
        if result is not None:
            task.result = result
        if error is not None:
            task.error = error
        import datetime
        task.updated_at = datetime.datetime.now().isoformat()
        db_manager.save_task(task)
        logger.info(f"Updated Task ID={task.task_id} Status={status}")

task_queue_manager = TaskQueueManager()
