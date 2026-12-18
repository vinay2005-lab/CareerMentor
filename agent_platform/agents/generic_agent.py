import subprocess
from .base_agent import BaseAgent
from typing import Dict, Any

class GenericAgent(BaseAgent):
    """
    Generic Executor Agent: Safely runs arbitrary user shell commands, bash scripts,
    and system commands when no specialized agent applies.
    """
    # Safeguard against destructive root actions
    BLOCKED_PATTERNS = [
        "rm -rf /",
        "rm -rf /*",
        ":(){ :|:& };:",
        "mkfs",
        "dd if=/dev/zero",
        "chmod -R 777 /"
    ]

    def __init__(self):
        super().__init__(
            name="generic_agent",
            description="Executes arbitrary scripts, shell commands, and system tasks safely."
        )

    def execute(self, params: Dict[str, Any]) -> Dict[str, Any]:
        raw_cmd = params.get("command") or params.get("script") or ""
        raw_cmd = raw_cmd.strip()

        if not raw_cmd:
            return {"error": "No command or script provided to execute."}

        for blocked in self.BLOCKED_PATTERNS:
            if blocked in raw_cmd:
                return {
                    "error": f"Security Guard: Command execution blocked due to forbidden pattern '{blocked}'."
                }

        try:
            res = subprocess.run(
                raw_cmd,
                shell=True,
                capture_output=True,
                text=True,
                timeout=45
            )
            return {
                "command": raw_cmd,
                "exit_code": res.returncode,
                "stdout": res.stdout.strip(),
                "stderr": res.stderr.strip(),
                "status": "SUCCESS" if res.returncode == 0 else "ERROR"
            }
        except subprocess.TimeoutExpired:
            return {"error": f"Command timed out after 45 seconds: '{raw_cmd}'"}
        except Exception as e:
            return {"error": f"Execution failed: {str(e)}"}
