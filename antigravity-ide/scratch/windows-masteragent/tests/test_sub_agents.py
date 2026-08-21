import pytest
from subagents import (
    SystemMonitorAgent,
    ProcessManagerAgent,
    FileOpsAgent,
    NetworkSecurityAgent,
    RegistryAutomationAgent,
    TaskSchedulerAgent
)
from db.models import TaskModel

def test_system_monitor_agent():
    agent = SystemMonitorAgent()
    task = TaskModel(goal="metrics", target_agent="SystemMonitorAgent", payload={"action": "get_metrics"})
    res = agent.execute(task)
    assert "cpu_percent" in res
    assert "memory_percent" in res

def test_process_manager_agent():
    agent = ProcessManagerAgent()
    task = TaskModel(goal="list", target_agent="ProcessManagerAgent", payload={"action": "list_processes", "limit": 10})
    res = agent.execute(task)
    assert "processes" in res
    assert len(res["processes"]) > 0

def test_file_ops_agent():
    agent = FileOpsAgent()
    task = TaskModel(goal="search", target_agent="FileOpsAgent", payload={"action": "search_files", "directory": ".", "pattern": "*.py"})
    res = agent.execute(task)
    assert "matches" in res
    assert res["count"] > 0

def test_network_security_agent():
    agent = NetworkSecurityAgent()
    task = TaskModel(goal="ping", target_agent="NetworkSecurityAgent", payload={"action": "ping", "host": "127.0.0.1"})
    res = agent.execute(task)
    assert res.get("success") is True

def test_registry_automation_agent():
    agent = RegistryAutomationAgent()
    task = TaskModel(goal="startup", target_agent="RegistryAutomationAgent", payload={"action": "get_startup_apps"})
    res = agent.execute(task)
    assert "startup_apps" in res

def test_task_scheduler_agent():
    agent = TaskSchedulerAgent()
    task = TaskModel(goal="timer", target_agent="TaskSchedulerAgent", payload={"action": "schedule_timer", "delay_sec": 1, "job_name": "Test Job"})
    res = agent.execute(task)
    assert res.get("success") is True
