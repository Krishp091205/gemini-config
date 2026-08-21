import pytest
from db.database import db_manager
from db.models import TaskModel, LogModel, SystemMetricModel, AuditLogModel

def test_database_task_crud():
    task = TaskModel(
        goal="Test DB Task Goal",
        target_agent="TestAgent",
        payload={"foo": "bar"}
    )
    db_manager.save_task(task)
    
    retrieved = db_manager.get_task(task.task_id)
    assert retrieved is not None
    assert retrieved.goal == "Test DB Task Goal"
    assert retrieved.payload == {"foo": "bar"}

def test_database_log_crud():
    log_entry = LogModel(
        agent_name="TestAgent",
        level="INFO",
        message="Testing log insertion"
    )
    db_manager.save_log(log_entry)
    
    logs = db_manager.get_logs(limit=5)
    assert len(logs) > 0
    assert logs[0].message == "Testing log insertion" or any(l.message == "Testing log insertion" for l in logs)

def test_database_metrics_crud():
    metric = SystemMetricModel(
        cpu_percent=45.2,
        memory_percent=60.1,
        memory_used_mb=4096.0,
        disk_percent=70.0,
        process_count=150
    )
    db_manager.save_metrics(metric)
    
    metrics = db_manager.get_latest_metrics(limit=5)
    assert len(metrics) > 0

def test_database_audit_crud():
    audit = AuditLogModel(
        action="TEST_ACTION",
        target="TEST_TARGET",
        status="APPROVED",
        details={"test": True}
    )
    db_manager.save_audit(audit)
    
    audits = db_manager.get_audit_logs(limit=5)
    assert len(audits) > 0
