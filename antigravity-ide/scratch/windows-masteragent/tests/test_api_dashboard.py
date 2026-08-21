from fastapi.testclient import TestClient
from dashboard.app import app

client = TestClient(app)

def test_api_status_endpoint():
    response = client.get("/api/status")
    assert response.status_code == 200
    data = response.json()
    assert data.get("master_agent") == "ONLINE"
    assert "active_subagents" in data

def test_api_system_summary_endpoint():
    response = client.get("/api/system-summary")
    assert response.status_code == 200
    data = response.json()
    assert "hostname" in data

def test_api_processes_endpoint():
    response = client.get("/api/processes?limit=10")
    assert response.status_code == 200
    data = response.json()
    assert "processes" in data

def test_api_task_dispatch_endpoint():
    response = client.post(
        "/api/task/dispatch",
        json={"goal": "Get CPU metrics"}
    )
    assert response.status_code == 200
    data = response.json()
    assert data.get("success") is True
