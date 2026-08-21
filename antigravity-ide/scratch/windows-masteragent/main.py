import sys
import uvicorn
from pathlib import Path
from config.settings import settings
from db.logger import logger
from core.master_agent import master_agent

def main():
    print("""
    ===============================================================
               Windows MasterAgent Framework v1.0.0               
         Intelligent Orchestrator & Autonomous Sub-Agents          
    ===============================================================
    """)
    logger.info("Initializing Windows MasterAgent Framework...")
    
    # Verify Sub-Agents Health
    status = master_agent.get_system_status()
    logger.info(f"MasterAgent online. Active sub-agents: {status['active_subagents']}")
    for agent_name, health in status['agents_health'].items():
        logger.info(f" - {agent_name}: {health['status']} (Healthy: {health['healthy']})")

    logger.info(f"Starting Dashboard Server at http://{settings.server.host}:{settings.server.port}")
    uvicorn.run(
        "dashboard.app:app",
        host=settings.server.host,
        port=settings.server.port,
        reload=settings.server.reload
    )

if __name__ == "__main__":
    main()
