import os
import yaml
from pathlib import Path
from typing import Dict, Any, List
from pydantic import BaseModel, Field

class AppConfig(BaseModel):
    name: str = "Windows MasterAgent Framework"
    version: str = "1.0.0"
    environment: str = "production"

class ServerConfig(BaseModel):
    host: str = "127.0.0.1"
    port: int = 8000
    reload: bool = False

class GuardrailsConfig(BaseModel):
    mode: str = "STRICT"
    require_confirmation_for_kill: bool = True
    require_confirmation_for_registry_write: bool = True
    blocked_processes: List[str] = Field(default_factory=lambda: [
        "csrss.exe", "smss.exe", "wininit.exe", "services.exe", "lsass.exe"
    ])
    blocked_registry_paths: List[str] = Field(default_factory=lambda: [
        "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa", "HKLM\\SAM"
    ])

class DatabaseConfig(BaseModel):
    db_path: str = "data/masteragent.db"
    echo: bool = False

class LoggingConfig(BaseModel):
    level: str = "INFO"
    log_dir: str = "logs"
    max_bytes: int = 10485760
    backup_count: int = 5

class Settings(BaseModel):
    app: AppConfig = Field(default_factory=AppConfig)
    server: ServerConfig = Field(default_factory=ServerConfig)
    guardrails: GuardrailsConfig = Field(default_factory=GuardrailsConfig)
    database: DatabaseConfig = Field(default_factory=DatabaseConfig)
    logging: LoggingConfig = Field(default_factory=LoggingConfig)

def load_settings(config_path: str = None) -> Settings:
    if config_path is None:
        base_dir = Path(__file__).resolve().parent
        config_path = base_dir / "config.yaml"
    
    config_file = Path(config_path)
    if not config_file.exists():
        return Settings()
    
    with open(config_file, "r", encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    
    return Settings(**data)

# Global settings instance
settings = load_settings()
