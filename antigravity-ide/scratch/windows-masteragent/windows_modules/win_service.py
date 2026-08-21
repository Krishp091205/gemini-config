import psutil
import subprocess
from typing import List, Dict, Any, Optional
from db.logger import logger, audit_logger

class WinServiceModule:
    @staticmethod
    def list_services(limit: int = 100) -> List[Dict[str, Any]]:
        services = []
        try:
            for s in psutil.win_service_iter():
                try:
                    sinfo = s.as_dict()
                    services.append({
                        "name": sinfo.get("name"),
                        "display_name": sinfo.get("display_name"),
                        "status": sinfo.get("status"),
                        "start_type": sinfo.get("start_type"),
                        "pid": sinfo.get("pid")
                    })
                except Exception:
                    continue
        except Exception as e:
            logger.error(f"Error enumerating Windows services: {e}")
        return services[:limit]

    @staticmethod
    def get_service_details(service_name: str) -> Optional[Dict[str, Any]]:
        try:
            srv = psutil.win_service_get(service_name)
            return srv.as_dict()
        except Exception as e:
            logger.error(f"Error fetching service '{service_name}': {e}")
            return None

    @staticmethod
    def control_service(service_name: str, action: str) -> Dict[str, Any]:
        """
        Actions: start, stop, restart
        """
        action = action.lower()
        if action not in ["start", "stop", "restart"]:
            return {"success": False, "error": f"Invalid service action '{action}'"}

        try:
            if action == "restart":
                cmd = f"net stop {service_name} && net start {service_name}"
            else:
                cmd = f"net {action} {service_name}"
            
            res = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=15)
            audit_logger.info(f"Service control Name={service_name} Action={action} ReturnCode={res.returncode}")
            return {
                "success": res.returncode == 0,
                "service_name": service_name,
                "action": action,
                "output": res.stdout or res.stderr
            }
        except Exception as e:
            return {"success": False, "error": str(e)}
