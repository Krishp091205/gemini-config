import psutil
import platform
import os
import socket
import datetime
from typing import Dict, Any, List

class WinSystemInfoModule:
    @staticmethod
    def get_system_summary() -> Dict[str, Any]:
        boot_time = datetime.datetime.fromtimestamp(psutil.boot_time())
        uptime_seconds = int((datetime.datetime.now() - boot_time).total_seconds())
        
        # Disk partitions
        disks = []
        for part in psutil.disk_partitions(all=False):
            try:
                usage = psutil.disk_usage(part.mountpoint)
                disks.append({
                    "device": part.device,
                    "mountpoint": part.mountpoint,
                    "fstype": part.fstype,
                    "total_gb": round(usage.total / (1024**3), 2),
                    "used_gb": round(usage.used / (1024**3), 2),
                    "free_gb": round(usage.free / (1024**3), 2),
                    "percent": usage.percent
                })
            except PermissionError:
                continue

        # Network Interfaces
        net_addrs = psutil.net_if_addrs()
        net_stats = psutil.net_if_stats()
        interfaces = []
        for iface_name, addrs in net_addrs.items():
            is_up = net_stats[iface_name].isup if iface_name in net_stats else False
            ip_address = next((a.address for a in addrs if a.family == socket.AF_INET), "N/A")
            interfaces.append({
                "name": iface_name,
                "ip_address": ip_address,
                "is_up": is_up
            })

        # Memory
        mem = psutil.virtual_memory()

        return {
            "os_platform": platform.system(),
            "os_release": platform.release(),
            "os_version": platform.version(),
            "architecture": platform.machine(),
            "hostname": socket.gethostname(),
            "username": os.getlogin() if hasattr(os, 'getlogin') else os.environ.get('USERNAME', 'N/A'),
            "cpu_name": platform.processor(),
            "cpu_physical_cores": psutil.cpu_count(logical=False),
            "cpu_total_cores": psutil.cpu_count(logical=True),
            "cpu_current_frequency_mhz": round(psutil.cpu_freq().current, 2) if psutil.cpu_freq() else 0,
            "memory_total_gb": round(mem.total / (1024**3), 2),
            "memory_available_gb": round(mem.available / (1024**3), 2),
            "memory_used_percent": mem.percent,
            "uptime_seconds": uptime_seconds,
            "boot_time": boot_time.isoformat(),
            "disks": disks,
            "interfaces": interfaces
        }
