import winreg
import json
from typing import Dict, Any, List, Optional
from db.logger import logger, audit_logger

ROOT_KEYS = {
    "HKCU": winreg.HKEY_CURRENT_USER,
    "HKEY_CURRENT_USER": winreg.HKEY_CURRENT_USER,
    "HKLM": winreg.HKEY_LOCAL_MACHINE,
    "HKEY_LOCAL_MACHINE": winreg.HKEY_LOCAL_MACHINE,
    "HKU": winreg.HKEY_USERS,
    "HKEY_USERS": winreg.HKEY_USERS,
    "HKCR": winreg.HKEY_CLASSES_ROOT,
    "HKEY_CLASSES_ROOT": winreg.HKEY_CLASSES_ROOT,
}

class WinRegistryModule:
    @staticmethod
    def _parse_key_path(full_path: str):
        parts = full_path.replace('/', '\\').split('\\', 1)
        root_str = parts[0].upper()
        sub_path = parts[1] if len(parts) > 1 else ""
        if root_str not in ROOT_KEYS:
            raise ValueError(f"Invalid root key '{root_str}'. Valid keys: {list(ROOT_KEYS.keys())}")
        return ROOT_KEYS[root_str], sub_path

    @classmethod
    def read_value(cls, full_path: str, value_name: str) -> Dict[str, Any]:
        try:
            root_key, sub_path = cls._parse_key_path(full_path)
            with winreg.OpenKey(root_key, sub_path, 0, winreg.KEY_READ) as key:
                val, val_type = winreg.QueryValueEx(key, value_name)
                return {"success": True, "path": full_path, "value_name": value_name, "value": val, "type": val_type}
        except FileNotFoundError:
            return {"success": False, "error": "Registry key or value not found."}
        except Exception as e:
            return {"success": False, "error": str(e)}

    @classmethod
    def list_values(cls, full_path: str) -> Dict[str, Any]:
        try:
            root_key, sub_path = cls._parse_key_path(full_path)
            values = []
            with winreg.OpenKey(root_key, sub_path, 0, winreg.KEY_READ) as key:
                num_values = winreg.QueryInfoKey(key)[1]
                for i in range(num_values):
                    name, val, val_type = winreg.EnumValue(key, i)
                    values.append({"name": name, "value": str(val), "type": val_type})
            return {"success": True, "path": full_path, "values": values}
        except Exception as e:
            return {"success": False, "error": str(e)}

    @classmethod
    def write_value(cls, full_path: str, value_name: str, value_data: Any, value_type: int = winreg.REG_SZ) -> Dict[str, Any]:
        try:
            root_key, sub_path = cls._parse_key_path(full_path)
            with winreg.CreateKey(root_key, sub_path) as key:
                winreg.SetValueEx(key, value_name, 0, value_type, value_data)
            audit_logger.info(f"Wrote Registry Path={full_path} Name={value_name} Data={value_data}")
            return {"success": True, "path": full_path, "value_name": value_name, "written_data": str(value_data)}
        except Exception as e:
            logger.error(f"Registry write failed for {full_path}: {e}")
            return {"success": False, "error": str(e)}

    @classmethod
    def get_startup_apps(cls) -> List[Dict[str, Any]]:
        startup_apps = []
        locations = [
            ("HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "HKCU Run"),
            ("HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "HKLM Run"),
        ]
        for path, loc_name in locations:
            res = cls.list_values(path)
            if res.get("success"):
                for v in res.get("values", []):
                    startup_apps.append({
                        "name": v["name"],
                        "command": v["value"],
                        "location": loc_name,
                        "path": path
                    })
        return startup_apps
