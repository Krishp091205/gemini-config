from typing import Optional, Dict, Any, List
from pydantic import BaseModel, Field
from datetime import datetime
import uuid

class TaskModel(BaseModel):
    task_id: str = Field(default_factory=lambda: str(uuid.uuid4())[:8])
    goal: str
    target_agent: str = "MasterAgent"
    payload: Dict[str, Any] = Field(default_factory=dict)
    status: str = "PENDING"  # PENDING, RUNNING, COMPLETED, FAILED, GUARDRAIL_BLOCKED
    priority: int = 1  # 1 (low) to 5 (critical)
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now().isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now().isoformat())

class LogModel(BaseModel):
    id: Optional[int] = None
    task_id: Optional[str] = None
    agent_name: str
    level: str
    message: str
    timestamp: str = Field(default_factory=lambda: datetime.now().isoformat())

class SystemMetricModel(BaseModel):
    id: Optional[int] = None
    cpu_percent: float
    memory_percent: float
    memory_used_mb: float
    disk_percent: float
    process_count: int
    timestamp: str = Field(default_factory=lambda: datetime.now().isoformat())

class AuditLogModel(BaseModel):
    id: Optional[int] = None
    action: str
    target: str
    status: str  # APPROVED, BLOCKED, EXECUTED, FAILED
    details: Dict[str, Any] = Field(default_factory=dict)
    timestamp: str = Field(default_factory=lambda: datetime.now().isoformat())
