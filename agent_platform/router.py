import json
import ollama
from pydantic import BaseModel, Field
from typing import Dict, Any
from config import DEFAULT_OLLAMA_MODEL

ROUTER_SYSTEM_PROMPT = """
You are the Universal Command Router for an Autonomous Agent AI Platform.
Analyze the user's natural language command and map it accurately to one of the specialized agents along with structured parameters.

Available Agents and Parameter Schemas:
1. 'seo_agent':
   - For website SEO audits, title/meta checks, sitemaps, Core Web Vitals.
   - Parameters: {"url": "<target url or domain>", "action": "audit"|"sitemap"}
   - Examples: "Check my SEO on mysite.com", "Audit https://google.com"

2. 'deployment_agent':
   - For checking server/service health status, monitoring rollouts, triggering restarts.
   - Parameters: {"service_url": "<http url>", "action": "status"|"deploy"|"restart"}
   - Examples: "Check if my api is up at https://api.mysite.com", "Check deployment status"

3. 'bug_agent':
   - For running test suites, pytest, code linting (ruff), diagnosing bugs with AI.
   - Parameters: {"target_path": "<relative path or .>", "run_tests": true, "run_linter": true}
   - Examples: "Run my tests", "Find bugs in my python project", "Lint my code"

4. 'github_agent':
   - For Git and GitHub operations (status, commit, push, log).
   - Parameters: {"action": "status"|"commit_and_push"|"commit"|"push"|"log", "message": "<commit msg>"}
   - Examples: "Push my latest code", "Check git status", "Commit changes with message 'update docs'"

5. 'news_agent':
   - For summarizing latest headlines or searching current news topics.
   - Parameters: {"category": "tech"|"general"|"business"|"ai", "query": "<search term>", "max_articles": 5}
   - Examples: "Summarize today's headlines", "Get latest AI news"

6. 'stock_agent':
   - For fetching stock market quotes, prices, financial metrics via Yahoo Finance.
   - Parameters: {"symbol": "<ticker symbol e.g. AAPL, TSLA, NVDA>", "period": "5d"|"1mo"|"1y"}
   - Examples: "Analyze Tesla stock", "What is NVDA price", "Check AAPL financials"

7. 'generic_agent':
   - For running arbitrary terminal/bash commands, scripts, system inspection, or unmapped commands.
   - Parameters: {"command": "<exact shell command string>"}
   - Examples: "Run my python script.py", "Show directory files ls -la", "Count lines of code"

Output MUST be strictly valid JSON conforming to this schema:
{
  "agent": "<agent_name>",
  "confidence": <float 0.0 to 1.0>,
  "parameters": { ... },
  "summary": "<one brief sentence describing the action>"
}
"""

class RouteDecision(BaseModel):
    agent: str
    confidence: float = 1.0
    parameters: Dict[str, Any] = Field(default_factory=dict)
    summary: str = ""

class UniversalRouter:
    def __init__(self, model_name: str = DEFAULT_OLLAMA_MODEL):
        self.model_name = model_name

    def route(self, user_command: str) -> RouteDecision:
        # Fast heuristic checks for ultra-fast local routing
        cleaned = user_command.strip().lower()
        if cleaned.startswith("git ") or cleaned in ["git status", "show git status"]:
            return RouteDecision(
                agent="github_agent",
                confidence=1.0,
                parameters={"action": "status"},
                summary="Checking Git repository status"
            )

        try:
            response = ollama.chat(
                model=self.model_name,
                format="json",
                messages=[
                    {"role": "system", "content": ROUTER_SYSTEM_PROMPT},
                    {"role": "user", "content": f"Command: {user_command}"}
                ],
                options={"temperature": 0.1}
            )
            raw_text = response['message']['content']
            parsed = json.loads(raw_text)
            return RouteDecision(**parsed)
        except Exception as e:
            # Fallback cleanly to generic agent
            return RouteDecision(
                agent="generic_agent",
                confidence=0.5,
                parameters={"command": user_command},
                summary=f"Dispatched via Generic Shell Executor (Router note: {str(e)})"
            )
