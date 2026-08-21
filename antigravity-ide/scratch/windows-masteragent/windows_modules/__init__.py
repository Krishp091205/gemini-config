from .win_process import WinProcessModule
from .win_registry import WinRegistryModule
from .win_service import WinServiceModule
from .win_system_info import WinSystemInfoModule
from .win_power import WinPowerModule
from .win_event_log import WinEventLogModule

__all__ = [
    "WinProcessModule",
    "WinRegistryModule",
    "WinServiceModule",
    "WinSystemInfoModule",
    "WinPowerModule",
    "WinEventLogModule"
]
