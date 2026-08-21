import psutil
import socket
import subprocess
from typing import Dict, Any, List
from subagents.base_agent import BaseSubAgent
from db.models import TaskModel
from db.logger import logger

class NetworkSecurityAgent(BaseSubAgent):
    def __init__(self):
        super().__init__(
            agent_name="NetworkSecurityAgent",
            description="Audits active sockets, listening ports, network latency, and DNS resolutions."
        )

    def execute(self, task: TaskModel) -> Dict[str, Any]:
        self.status = "BUSY"
        self.tasks_executed += 1
        action = task.payload.get("action", "list_connections")

        try:
            if action == "list_connections":
                conns = []
                for c in psutil.net_connections(kind='inet'):
                    laddr = f"{c.laddr.ip}:{c.laddr.port}" if c.laddr else "N/A"
                    raddr = f"{c.raddr.ip}:{c.raddr.port}" if c.raddr else "N/A"
                    conns.append({
                        "fd": c.fd,
                        "family": "IPv4" if c.family == socket.AF_INET else "IPv6",
                        "type": "TCP" if c.type == socket.SOCK_STREAM else "UDP",
                        "local_address": laddr,
                        "remote_address": raddr,
                        "status": c.status,
                        "pid": c.pid
                    })
                self.status = "IDLE"
                return {"connections": conns[:100], "total_count": len(conns)}

            elif action == "ping":
                host = task.payload.get("host", "127.0.0.1")
                cmd = f"ping -n 3 {host}"
                res = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=10)
                self.status = "IDLE"
                return {
                    "host": host,
                    "success": res.returncode == 0,
                    "output": res.stdout
                }

            elif action == "resolve_dns":
                hostname = task.payload.get("hostname")
                if not hostname:
                    self.status = "IDLE"
                    return {"error": "Missing 'hostname' parameter"}
                try:
                    ip = socket.gethostbyname(hostname)
                    self.status = "IDLE"
                    return {"hostname": hostname, "ip": ip}
                except Exception as e:
                    self.status = "IDLE"
                    return {"hostname": hostname, "error": str(e)}

            else:
                self.status = "IDLE"
                return {"error": f"Unknown action '{action}' for NetworkSecurityAgent"}

        except Exception as e:
            self.status = "ERROR"
            logger.error(f"NetworkSecurityAgent error: {e}")
            return {"error": str(e)}
