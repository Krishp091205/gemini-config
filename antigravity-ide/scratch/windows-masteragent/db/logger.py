import os
import sys
import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path
from config.settings import settings

def setup_logger(name: str = "MasterAgent") -> logging.Logger:
    log_dir = Path(settings.logging.log_dir)
    log_dir.mkdir(parents=True, exist_ok=True)
    
    logger = logging.getLogger(name)
    logger.setLevel(getattr(logging, settings.logging.level.upper(), logging.INFO))
    
    # Avoid duplicate handlers if already configured
    if logger.handlers:
        return logger

    # Formatting
    formatter = logging.Formatter(
        "[%(asctime)s] [%(levelname)s] [%(name)s] - %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S"
    )

    # Console Handler
    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setFormatter(formatter)
    logger.addHandler(console_handler)

    # Main Log File Handler
    log_file = log_dir / "masteragent.log"
    file_handler = RotatingFileHandler(
        log_file,
        maxBytes=settings.logging.max_bytes,
        backupCount=settings.logging.backup_count,
        encoding="utf-8"
    )
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)

    # Audit Log File Handler
    audit_file = log_dir / "audit.log"
    audit_handler = RotatingFileHandler(
        audit_file,
        maxBytes=settings.logging.max_bytes,
        backupCount=settings.logging.backup_count,
        encoding="utf-8"
    )
    audit_handler.setFormatter(formatter)
    
    audit_logger = logging.getLogger("AuditLogger")
    audit_logger.setLevel(logging.INFO)
    if not audit_logger.handlers:
        audit_logger.addHandler(audit_handler)
        audit_logger.addHandler(console_handler)

    return logger

logger = setup_logger("MasterAgent")
audit_logger = logging.getLogger("AuditLogger")
