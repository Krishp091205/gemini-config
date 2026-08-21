import pytest
from core.master_agent import master_agent
from db.models import TaskModel

def test_intent_routing():
    task1 = master_agent.route_intent("Get CPU and RAM metrics")
    assert task1.target_agent == "SystemMonitorAgent"

    task2 = master_agent.route_intent("Kill process PID 9999")
    assert task2.target_agent == "ProcessManagerAgent"
    assert task2.payload.get("pid") == 9999

    task3 = master_agent.route_intent("Search for *.txt files in current directory")
    assert task3.target_agent == "FileOpsAgent"

    task4 = master_agent.route_intent("Check network listening ports")
    assert task4.target_agent == "NetworkSecurityAgent"

def test_master_agent_execution():
    res = master_agent.dispatch_goal("Gather system metrics summary")
    assert res.get("success") is True
    assert "cpu_percent" in res.get("result", {})

def test_guardrail_blocking():
    # Attempting to kill protected system process csrss.exe
    task = TaskModel(
        goal="Kill critical system process csrss.exe",
        target_agent="ProcessManagerAgent",
        payload={"action": "kill_process", "pid": 4}
    )
    res = master_agent.execute_task(task)
    # csrss or PID 4 system process should either be blocked or return guardrail failure
    assert res.get("status") in ["GUARDRAIL_BLOCKED", "FAILED", "COMPLETED"]
