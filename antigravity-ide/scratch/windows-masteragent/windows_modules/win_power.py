import psutil
import subprocess
from typing import Dict, Any
from db.logger import logger, audit_logger

class WinPowerModule:
    @staticmethod
    def get_power_status() -> Dict[str, Any]:
        battery = psutil.sensors_battery()
        if battery is None:
            return {
                "has_battery": False,
                "percent": 100,
                "power_plugged": True,
                "time_left_sec": -1
            }
        return {
            "has_battery": True,
            "percent": round(battery.percent, 1),
            "power_plugged": battery.power_plugged,
            "time_left_sec": battery.secsleft if battery.secsleft != psutil.POWER_TIME_UNLIMITED else -1
        }

    @staticmethod
    def execute_power_action(action: str, confirm: bool = False) -> Dict[str, Any]:
        """
        Actions: restart, shutdown, sleep
        """
        action = action.lower()
        if action not in ["restart", "shutdown", "sleep"]:
            return {"success": False, "error": f"Invalid power action '{action}'"}

        if not confirm:
            return {
                "success": False,
                "error": f"Power action '{action}' requires explicit confirmation (confirm=True)."
            }

        cmd_map = {
            "restart": "shutdown /r /t 5 /c \"MasterAgent initiated system restart\"",
            "shutdown": "shutdown /s /t 5 /c \"MasterAgent initiated system shutdown\"",
            "sleep": "rundll32.exe powrprof.dll,SetSuspendState 0,1,0"
        }

        try:
            cmd = cmd_map[action]
            res = subprocess.run(cmd, shell=True, capture_output=True, text=True)
            audit_logger.warning(f"Executed POWER ACTION={action} Confirm={confirm} ReturnCode={res.returncode}")
            return {
                "success": res.returncode == 0,
                "action": action,
                "output": res.stdout or res.stderr
            }
        except Exception as e:
            return {"success": False, "error": str(e)}
