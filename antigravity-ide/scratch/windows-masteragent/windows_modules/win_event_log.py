import subprocess
from typing import List, Dict, Any
from db.logger import logger

class WinEventLogModule:
    @staticmethod
    def query_recent_events(log_name: str = "System", level: str = "Error", limit: int = 25) -> List[Dict[str, Any]]:
        """
        Query Windows Event Log via PowerShell Get-WinEvent or wevtutil.
        log_name: System, Application, Security
        level: Error, Warning, Information
        """
        events = []
        ps_cmd = (
            f"Get-WinEvent -LogName '{log_name}' -MaxEvents {limit} "
            f"| Where-Object {{ $_.LevelDisplayName -eq '{level}' }} "
            f"| Select-Object TimeCreated, Id, ProviderName, Message | ConvertTo-Json"
        )
        try:
            res = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_cmd],
                capture_output=True,
                text=True,
                timeout=15
            )
            if res.returncode == 0 and res.stdout.strip():
                import json
                parsed = json.loads(res.stdout.strip())
                if isinstance(parsed, dict):
                    parsed = [parsed]
                for item in parsed:
                    events.append({
                        "time_created": item.get("TimeCreated"),
                        "event_id": item.get("Id"),
                        "provider": item.get("ProviderName"),
                        "message": (item.get("Message") or "")[:200]
                    })
        except Exception as e:
            logger.warning(f"Could not query Windows event logs: {e}")
        return events
