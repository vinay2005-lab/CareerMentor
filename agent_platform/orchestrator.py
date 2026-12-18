import uuid
from typing import Dict, Any, Optional

import database
from config import DEFAULT_OLLAMA_MODEL
from router import UniversalRouter
from notifications import NotificationService
from agents.seo_agent import SeoAgent
from agents.deployment_agent import DeploymentAgent
from agents.bug_agent import BugAgent
from agents.github_agent import GitHubAgent
from agents.news_agent import NewsAgent
from agents.stock_agent import StockAgent
from agents.generic_agent import GenericAgent

class CentralOrchestrator:
    """
    Central Orchestrator:
    - Interprets commands via UniversalRouter + Ollama.
    - Manages task lifecycle, state machine, and SQLite persistence.
    - Dispatches execution to specialized domain agents.
    - Sends notifications and logs comprehensive audit trails.
    """
    def __init__(self, model_name: str = DEFAULT_OLLAMA_MODEL):
        database.init_db()
        self.model_name = model_name
        self.router = UniversalRouter(model_name=model_name)
        self.agents = {
            "seo_agent": SeoAgent(),
            "deployment_agent": DeploymentAgent(),
            "bug_agent": BugAgent(model_name=model_name),
            "github_agent": GitHubAgent(),
            "news_agent": NewsAgent(model_name=model_name),
            "stock_agent": StockAgent(model_name=model_name),
            "generic_agent": GenericAgent()
        }

    def process_command(self, raw_command: str) -> Dict[str, Any]:
        task_id = str(uuid.uuid4())[:8]
        database.log_audit(task_id, "COMMAND_RECEIVED", f"Raw: {raw_command}")

        # Step 1: Route Command via Universal Router (Ollama)
        route = self.router.route(raw_command)
        database.create_task(task_id, raw_command, route.agent, route.parameters)
        database.log_audit(task_id, "COMMAND_ROUTED", f"Mapped to {route.agent} ({route.summary})")

        # Step 2: Select and Dispatch Agent
        agent = self.agents.get(route.agent, self.agents["generic_agent"])
        database.update_task_status(task_id, "RUNNING")
        database.log_audit(task_id, "EXECUTION_STARTED", f"Invoking {agent.name}")

        # Step 3: Execute Action
        try:
            result = agent.execute(route.parameters)
            if "error" in result and len(result) == 1:
                database.update_task_status(task_id, "FAILED", error=result["error"])
                database.log_audit(task_id, "EXECUTION_FAILED", result["error"])
                NotificationService.notify_task_completion(task_id, agent.name, "FAILED", result["error"])
                return {
                    "task_id": task_id,
                    "agent": agent.name,
                    "status": "FAILED",
                    "summary": route.summary,
                    "parameters": route.parameters,
                    "error": result["error"]
                }

            database.update_task_status(task_id, "COMPLETED", result=result)
            database.log_audit(task_id, "EXECUTION_COMPLETED", f"Task {task_id} successfully executed.")
            NotificationService.notify_task_completion(task_id, agent.name, "COMPLETED", route.summary)

            return {
                "task_id": task_id,
                "agent": agent.name,
                "status": "COMPLETED",
                "summary": route.summary,
                "parameters": route.parameters,
                "result": result
            }

        except Exception as e:
            database.update_task_status(task_id, "FAILED", error=str(e))
            database.log_audit(task_id, "EXECUTION_CRASHED", str(e))
            NotificationService.notify_task_completion(task_id, agent.name, "CRASHED", str(e))
            return {
                "task_id": task_id,
                "agent": agent.name,
                "status": "FAILED",
                "summary": route.summary,
                "parameters": route.parameters,
                "error": str(e)
            }
