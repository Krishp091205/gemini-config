from typing import Tuple, Dict, Any
from config.settings import settings
from db.models import TaskModel, AuditLogModel
from db.database import db_manager
from db.logger import audit_logger, logger

class GuardrailsEngine:
    def __init__(self, mode: str = None):
        self.mode = mode or settings.guardrails.mode
        self.blocked_processes = [p.lower() for p in settings.guardrails.blocked_processes]
        self.blocked_registry = [r.lower() for r in settings.guardrails.blocked_registry_paths]

    def validate_task(self, task: TaskModel) -> Tuple[bool, str]:
        """
        Validates task intent and payload against safety guardrails.
        Returns (is_allowed: bool, reason: str).
        """
        agent = task.target_agent
        payload = task.payload or {}
        action = payload.get("action", "")

        # 1. Process Kill Guardrails
        if agent == "ProcessManagerAgent" and action == "kill_process":
            pid = payload.get("pid")
            import psutil
            try:
                if pid:
                    proc = psutil.Process(int(pid))
                    pname = proc.name().lower()
                    if pname in self.blocked_processes:
                        reason = f"BLOCKED: Attempting to kill critical Windows system process '{pname}' (PID {pid})."
                        self._log_audit("KILL_PROCESS", f"PID {pid} ({pname})", "BLOCKED", {"reason": reason})
                        return False, reason
            except Exception:
                pass

        # 2. Registry Write Guardrails
        if agent == "RegistryAutomationAgent" and action == "write_value":
            path = str(payload.get("path", "")).lower()
            for b_path in self.blocked_registry:
                if b_path in path:
                    reason = f"BLOCKED: Attempting to modify protected Windows Registry key path '{path}'."
                    self._log_audit("REGISTRY_WRITE", path, "BLOCKED", {"reason": reason})
                    return False, reason

        # 3. System Power Guardrails
        if payload.get("action") in ["shutdown", "restart"] and not payload.get("confirm", False):
            reason = "BLOCKED: Power operations require explicit confirmation parameter (confirm=True)."
            self._log_audit("POWER_ACTION", payload.get("action"), "BLOCKED", {"reason": reason})
            return False, reason

        self._log_audit(f"EXECUTE_{agent}", action, "APPROVED", {"task_id": task.task_id})
        return True, "Task passed guardrails."

    def _log_audit(self, action: str, target: str, status: str, details: Dict[str, Any]):
        audit_entry = AuditLogModel(
            action=action,
            target=target,
            status=status,
            details=details
        )
        db_manager.save_audit(audit_entry)
        if status == "BLOCKED":
            audit_logger.warning(f"GUARDRAIL VIOLATION: Action={action} Target={target} Status={status}")
        else:
            audit_logger.info(f"Guardrail Check: Action={action} Target={target} Status={status}")

guardrails = GuardrailsEngine()
