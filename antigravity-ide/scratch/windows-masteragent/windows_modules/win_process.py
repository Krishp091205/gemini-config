import psutil
import subprocess
import os
from typing import List, Dict, Any, Optional
from db.logger import logger, audit_logger

class WinProcessModule:
    @staticmethod
    def get_process_list(limit: int = 100) -> List[Dict[str, Any]]:
        processes = []
        for proc in psutil.process_iter(['pid', 'name', 'username', 'cpu_percent', 'memory_percent', 'memory_info', 'status']):
            try:
                pinfo = proc.info
                mem_mb = round(pinfo['memory_info'].rss / (1024 * 1024), 2) if pinfo.get('memory_info') else 0.0
                processes.append({
                    "pid": pinfo['pid'],
                    "name": pinfo['name'],
                    "username": pinfo.get('username') or "N/A",
                    "cpu_percent": pinfo.get('cpu_percent') or 0.0,
                    "memory_percent": round(pinfo.get('memory_percent') or 0.0, 2),
                    "memory_mb": mem_mb,
                    "status": pinfo.get('status') or "unknown"
                })
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue
        # Sort by CPU usage by default
        processes.sort(key=lambda x: (x['cpu_percent'], x['memory_mb']), reverse=True)
        return processes[:limit]

    @staticmethod
    def get_process_details(pid: int) -> Optional[Dict[str, Any]]:
        try:
            proc = psutil.Process(pid)
            with proc.oneshot():
                return {
                    "pid": proc.pid,
                    "name": proc.name(),
                    "exe": proc.exe(),
                    "cwd": proc.cwd(),
                    "cmdline": proc.cmdline(),
                    "create_time": proc.create_time(),
                    "num_threads": proc.num_threads(),
                    "cpu_percent": proc.cpu_percent(),
                    "memory_mb": round(proc.memory_info().rss / (1024 * 1024), 2),
                    "status": proc.status()
                }
        except Exception as e:
            logger.error(f"Error fetching process details for PID {pid}: {e}")
            return None

    @staticmethod
    def terminate_process(pid: int, force: bool = False) -> Dict[str, Any]:
        try:
            proc = psutil.Process(pid)
            name = proc.name()
            if force:
                proc.kill()
            else:
                proc.terminate()
            audit_logger.info(f"Terminated process PID={pid} Name={name} Force={force}")
            return {"success": True, "pid": pid, "name": name, "action": "kill" if force else "terminate"}
        except psutil.NoSuchProcess:
            return {"success": False, "error": f"Process PID {pid} not found."}
        except psutil.AccessDenied:
            return {"success": False, "error": f"Access denied when terminating PID {pid}."}
        except Exception as e:
            return {"success": False, "error": str(e)}

    @staticmethod
    def launch_process(command: str, background: bool = True) -> Dict[str, Any]:
        try:
            if background:
                proc = subprocess.Popen(command, shell=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                audit_logger.info(f"Launched background process PID={proc.pid} Command={command}")
                return {"success": True, "pid": proc.pid, "command": command}
            else:
                res = subprocess.run(command, shell=True, capture_output=True, text=True, timeout=30)
                audit_logger.info(f"Executed command: {command} ExitCode={res.returncode}")
                return {
                    "success": res.returncode == 0,
                    "stdout": res.stdout,
                    "stderr": res.stderr,
                    "returncode": res.returncode
                }
        except Exception as e:
            return {"success": False, "error": str(e)}
