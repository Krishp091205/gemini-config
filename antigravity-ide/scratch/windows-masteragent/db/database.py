import sqlite3
import json
from pathlib import Path
from typing import List, Optional, Dict, Any
from config.settings import settings
from db.models import TaskModel, LogModel, SystemMetricModel, AuditLogModel

class DatabaseManager:
    def __init__(self, db_path: str = None):
        if db_path is None:
            db_path = settings.database.db_path
        
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _get_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            
            # Tasks Table
            cursor.execute("""
            CREATE TABLE IF NOT EXISTS tasks (
                task_id TEXT PRIMARY KEY,
                goal TEXT NOT NULL,
                target_agent TEXT NOT NULL,
                payload TEXT,
                status TEXT NOT NULL,
                priority INTEGER NOT NULL,
                result TEXT,
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """)

            # Logs Table
            cursor.execute("""
            CREATE TABLE IF NOT EXISTS logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT,
                agent_name TEXT NOT NULL,
                level TEXT NOT NULL,
                message TEXT NOT NULL,
                timestamp TEXT NOT NULL
            )
            """)

            # System Metrics Telemetry Table
            cursor.execute("""
            CREATE TABLE IF NOT EXISTS system_metrics (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                cpu_percent REAL NOT NULL,
                memory_percent REAL NOT NULL,
                memory_used_mb REAL NOT NULL,
                disk_percent REAL NOT NULL,
                process_count INTEGER NOT NULL,
                timestamp TEXT NOT NULL
            )
            """)

            # Guardrails Audit Log Table
            cursor.execute("""
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                action TEXT NOT NULL,
                target TEXT NOT NULL,
                status TEXT NOT NULL,
                details TEXT,
                timestamp TEXT NOT NULL
            )
            """)
            conn.commit()

    # --- Task Operations ---
    def save_task(self, task: TaskModel):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
            INSERT OR REPLACE INTO tasks (task_id, goal, target_agent, payload, status, priority, result, error, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                task.task_id,
                task.goal,
                task.target_agent,
                json.dumps(task.payload),
                task.status,
                task.priority,
                json.dumps(task.result) if task.result is not None else None,
                task.error,
                task.created_at,
                task.updated_at
            ))
            conn.commit()

    def get_task(self, task_id: str) -> Optional[TaskModel]:
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM tasks WHERE task_id = ?", (task_id,))
            row = cursor.fetchone()
            if not row:
                return None
            return TaskModel(
                task_id=row["task_id"],
                goal=row["goal"],
                target_agent=row["target_agent"],
                payload=json.loads(row["payload"]) if row["payload"] else {},
                status=row["status"],
                priority=row["priority"],
                result=json.loads(row["result"]) if row["result"] else None,
                error=row["error"],
                created_at=row["created_at"],
                updated_at=row["updated_at"]
            )

    def list_tasks(self, limit: int = 50) -> List[TaskModel]:
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?", (limit,))
            rows = cursor.fetchall()
            return [
                TaskModel(
                    task_id=row["task_id"],
                    goal=row["goal"],
                    target_agent=row["target_agent"],
                    payload=json.loads(row["payload"]) if row["payload"] else {},
                    status=row["status"],
                    priority=row["priority"],
                    result=json.loads(row["result"]) if row["result"] else None,
                    error=row["error"],
                    created_at=row["created_at"],
                    updated_at=row["updated_at"]
                )
                for row in rows
            ]

    # --- Log Operations ---
    def save_log(self, log_entry: LogModel):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
            INSERT INTO logs (task_id, agent_name, level, message, timestamp)
            VALUES (?, ?, ?, ?, ?)
            """, (
                log_entry.task_id,
                log_entry.agent_name,
                log_entry.level,
                log_entry.message,
                log_entry.timestamp
            ))
            conn.commit()

    def get_logs(self, limit: int = 100) -> List[LogModel]:
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM logs ORDER BY id DESC LIMIT ?", (limit,))
            rows = cursor.fetchall()
            return [
                LogModel(
                    id=row["id"],
                    task_id=row["task_id"],
                    agent_name=row["agent_name"],
                    level=row["level"],
                    message=row["message"],
                    timestamp=row["timestamp"]
                )
                for row in rows
            ]

    # --- Metrics Operations ---
    def save_metrics(self, metrics: SystemMetricModel):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
            INSERT INTO system_metrics (cpu_percent, memory_percent, memory_used_mb, disk_percent, process_count, timestamp)
            VALUES (?, ?, ?, ?, ?, ?)
            """, (
                metrics.cpu_percent,
                metrics.memory_percent,
                metrics.memory_used_mb,
                metrics.disk_percent,
                metrics.process_count,
                metrics.timestamp
            ))
            conn.commit()

    def get_latest_metrics(self, limit: int = 30) -> List[SystemMetricModel]:
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM system_metrics ORDER BY id DESC LIMIT ?", (limit,))
            rows = cursor.fetchall()
            return [
                SystemMetricModel(
                    id=row["id"],
                    cpu_percent=row["cpu_percent"],
                    memory_percent=row["memory_percent"],
                    memory_used_mb=row["memory_used_mb"],
                    disk_percent=row["disk_percent"],
                    process_count=row["process_count"],
                    timestamp=row["timestamp"]
                )
                for row in reversed(rows)
            ]

    # --- Audit Operations ---
    def save_audit(self, audit: AuditLogModel):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
            INSERT INTO audit_logs (action, target, status, details, timestamp)
            VALUES (?, ?, ?, ?, ?)
            """, (
                audit.action,
                audit.target,
                audit.status,
                json.dumps(audit.details),
                audit.timestamp
            ))
            conn.commit()

    def get_audit_logs(self, limit: int = 50) -> List[AuditLogModel]:
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?", (limit,))
            rows = cursor.fetchall()
            return [
                AuditLogModel(
                    id=row["id"],
                    action=row["action"],
                    target=row["target"],
                    status=row["status"],
                    details=json.loads(row["details"]) if row["details"] else {},
                    timestamp=row["timestamp"]
                )
                for row in rows
            ]

db_manager = DatabaseManager()
