import pytest
from windows_modules.win_process import WinProcessModule
from windows_modules.win_registry import WinRegistryModule
from windows_modules.win_service import WinServiceModule
from windows_modules.win_system_info import WinSystemInfoModule
from windows_modules.win_power import WinPowerModule

def test_win_system_info():
    info = WinSystemInfoModule.get_system_summary()
    assert "hostname" in info
    assert "os_platform" in info
    assert info["os_platform"] == "Windows" or info["os_platform"] != ""

def test_win_process_list():
    procs = WinProcessModule.get_process_list(limit=5)
    assert len(procs) > 0
    assert "pid" in procs[0]
    assert "name" in procs[0]

def test_win_registry_read():
    res = WinRegistryModule.read_value("HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer", "Logon User Name")
    # Should either succeed or return not found without crash
    assert "success" in res

def test_win_services_list():
    services = WinServiceModule.list_services(limit=5)
    assert isinstance(services, list)

def test_win_power_status():
    status = WinPowerModule.get_power_status()
    assert "has_battery" in status
