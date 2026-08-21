import asyncio
import json
from pathlib import Path
from typing import Dict, Any, List
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from config.settings import settings
from core.master_agent import master_agent
from db.database import db_manager
from db.models import TaskModel
from windows_modules.win_process import WinProcessModule
from windows_modules.win_system_info import WinSystemInfoModule
from db.logger import logger

app = FastAPI(
    title=settings.app.name,
    version=settings.app.version
)

BASE_DIR = Path(__file__).resolve().parent
app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))

# --- WebSocket Connection Manager ---
class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message: dict):
        for connection in list(self.active_connections):
            try:
                await connection.send_json(message)
            except Exception:
                self.disconnect(connection)

ws_manager = ConnectionManager()

# --- Background Telemetry Broadcast Loop ---
@app.on_event("startup")
async def start_telemetry_broadcast():
    async def broadcast_loop():
        while True:
            try:
                # Dispatch background metric gathering
                metric_task = master_agent.dispatch_goal("System metrics update", {"target_agent": "SystemMonitorAgent", "action": "get_metrics"})
                recent_logs = db_manager.get_logs(limit=10)
                recent_audit = db_manager.get_audit_logs(limit=10)
                
                telemetry_data = {
                    "type": "TELEMETRY_UPDATE",
                    "metrics": metric_task.get("result", {}),
                    "agents": master_agent.get_system_status().get("agents_health", {}),
                    "logs": [l.dict() for l in recent_logs],
                    "audit": [a.dict() for a in recent_audit]
                }
                await ws_manager.broadcast(telemetry_data)
            except Exception as e:
                logger.error(f"Telemetry broadcast error: {e}")
            await asyncio.sleep(2.0)

    asyncio.create_task(broadcast_loop())

# --- Routes ---
@app.get("/", response_class=HTMLResponse)
async def index_page(request: Request):
    return templates.TemplateResponse("index.html", {"request": request, "app_name": settings.app.name})

@app.get("/api/status")
async def get_status():
    return JSONResponse(master_agent.get_system_status())

@app.get("/api/system-summary")
async def get_system_summary():
    summary = WinSystemInfoModule.get_system_summary()
    return JSONResponse(summary)

@app.get("/api/processes")
async def get_processes(limit: int = 50):
    procs = WinProcessModule.get_process_list(limit=limit)
    return JSONResponse({"processes": procs, "count": len(procs)})

@app.post("/api/task/dispatch")
async def dispatch_task(request: Request):
    data = await request.json()
    goal = data.get("goal")
    payload = data.get("payload", {})
    if not goal:
        raise HTTPException(status_code=400, detail="Missing 'goal' parameter")
    
    result = master_agent.dispatch_goal(goal, payload)
    return JSONResponse(result)

@app.post("/api/process/kill")
async def kill_process(request: Request):
    data = await request.json()
    pid = data.get("pid")
    force = data.get("force", False)
    if not pid:
        raise HTTPException(status_code=400, detail="Missing 'pid' parameter")
    
    result = master_agent.dispatch_goal(
        f"Kill process PID {pid}",
        {"target_agent": "ProcessManagerAgent", "action": "kill_process", "pid": pid, "force": force}
    )
    return JSONResponse(result)

@app.get("/api/logs")
async def get_logs(limit: int = 50):
    logs = db_manager.get_logs(limit=limit)
    return JSONResponse([l.dict() for l in logs])

@app.get("/api/audit")
async def get_audit(limit: int = 50):
    audit = db_manager.get_audit_logs(limit=limit)
    return JSONResponse([a.dict() for a in audit])

@app.websocket("/ws/telemetry")
async def websocket_endpoint(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            # Keep socket alive and receive client commands if any
            data = await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
