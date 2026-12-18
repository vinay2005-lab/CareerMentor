import subprocess
from .base_agent import BaseAgent
from typing import Dict, Any

class GitHubAgent(BaseAgent):
    """
    GitHub & Git Agent: Automates staging, commits, branches, pushing to remotes,
    and retrieving git repository telemetry.
    """
    def __init__(self):
        super().__init__(
            name="github_agent",
            description="Manages Git repository actions, commit generation, branch status, and pushing code."
        )

    def execute(self, params: Dict[str, Any]) -> Dict[str, Any]:
        action = params.get("action", "status").lower()
        message = params.get("message") or "Auto-update from Agentic AI Platform"

        try:
            if action in ["status", "check"]:
                status_res = subprocess.run(["git", "status", "--short"], capture_output=True, text=True, check=True)
                branch_res = subprocess.run(["git", "branch", "--show-current"], capture_output=True, text=True)
                log_res = subprocess.run(["git", "log", "-n", "3", "--oneline"], capture_output=True, text=True)

                changed_files = [line.strip() for line in status_res.stdout.splitlines() if line.strip()]
                return {
                    "action": "status",
                    "current_branch": branch_res.stdout.strip() or "main",
                    "dirty": len(changed_files) > 0,
                    "changed_files_count": len(changed_files),
                    "changed_files": changed_files[:10],
                    "recent_commits": log_res.stdout.strip().splitlines()
                }

            elif action in ["commit", "commit_and_push", "push"]:
                # Stage all
                subprocess.run(["git", "add", "."], check=True)
                # Commit
                commit_res = subprocess.run(["git", "commit", "-m", message], capture_output=True, text=True)
                
                push_output = "Push skipped (no remote or dry-run)"
                if action in ["commit_and_push", "push"]:
                    try:
                        push_res = subprocess.run(["git", "push"], capture_output=True, text=True, timeout=20)
                        push_output = push_res.stdout.strip() or push_res.stderr.strip()
                    except Exception as pe:
                        push_output = f"Push warning: {str(pe)}"

                return {
                    "action": action,
                    "commit_message": message,
                    "commit_output": commit_res.stdout.strip() or commit_res.stderr.strip(),
                    "push_output": push_output
                }

            elif action == "log":
                log_res = subprocess.run(["git", "log", "-n", "5", "--pretty=format:%h - %an, %ar : %s"], capture_output=True, text=True)
                return {"action": "log", "commits": log_res.stdout.strip().splitlines()}

            return {"error": f"Unsupported GitHub action '{action}'"}
        except Exception as e:
            return {"error": f"Git operation failed: {str(e)}"}
