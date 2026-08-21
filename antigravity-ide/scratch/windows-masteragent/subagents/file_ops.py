import os
import glob
import hashlib
from typing import Dict, Any, List
from pathlib import Path
from subagents.base_agent import BaseSubAgent
from db.models import TaskModel
from db.logger import logger

class FileOpsAgent(BaseSubAgent):
    def __init__(self):
        super().__init__(
            agent_name="FileOpsAgent",
            description="Performs intelligent file search, size analysis, checksum verification, and duplicate detection."
        )

    def execute(self, task: TaskModel) -> Dict[str, Any]:
        self.status = "BUSY"
        self.tasks_executed += 1
        action = task.payload.get("action", "search_files")

        try:
            if action == "search_files":
                directory = task.payload.get("directory", ".")
                pattern = task.payload.get("pattern", "*.*")
                max_results = task.payload.get("max_results", 50)
                
                search_path = Path(directory)
                if not search_path.exists():
                    self.status = "IDLE"
                    return {"error": f"Directory '{directory}' does not exist."}

                matches = []
                for p in search_path.rglob(pattern):
                    if len(matches) >= max_results:
                        break
                    try:
                        stat = p.stat()
                        matches.append({
                            "path": str(p.resolve()),
                            "filename": p.name,
                            "size_bytes": stat.st_size,
                            "size_kb": round(stat.st_size / 1024, 2),
                            "is_dir": p.is_dir(),
                            "modified": stat.st_mtime
                        })
                    except Exception:
                        continue

                self.status = "IDLE"
                return {"matches": matches, "count": len(matches)}

            elif action == "calculate_hash":
                file_path = task.payload.get("file_path")
                if not file_path or not Path(file_path).exists():
                    self.status = "IDLE"
                    return {"error": f"File '{file_path}' not found."}

                sha256 = hashlib.sha256()
                with open(file_path, "rb") as f:
                    for chunk in iter(lambda: f.read(4096), b""):
                        sha256.update(chunk)

                self.status = "IDLE"
                return {
                    "file_path": file_path,
                    "sha256": sha256.hexdigest(),
                    "size_bytes": os.path.getsize(file_path)
                }

            elif action == "get_folder_size":
                directory = task.payload.get("directory", ".")
                p = Path(directory)
                if not p.exists():
                    self.status = "IDLE"
                    return {"error": f"Folder '{directory}' not found."}

                total_size = sum(f.stat().st_size for f in p.glob('**/*') if f.is_file())
                self.status = "IDLE"
                return {
                    "directory": str(p.resolve()),
                    "total_size_bytes": total_size,
                    "total_size_mb": round(total_size / (1024 * 1024), 2)
                }

            else:
                self.status = "IDLE"
                return {"error": f"Unknown action '{action}' for FileOpsAgent"}

        except Exception as e:
            self.status = "ERROR"
            logger.error(f"FileOpsAgent error: {e}")
            return {"error": str(e)}
