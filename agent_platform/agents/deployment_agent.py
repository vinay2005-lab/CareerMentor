import requests
import time
from .base_agent import BaseAgent
from typing import Dict, Any
from config import RENDER_API_KEY, RENDER_SERVICE_ID

class DeploymentAgent(BaseAgent):
    """
    Deployment Agent: Monitors cloud deployments, service health, and triggers
    restarts/deploys (supports Render API free tier and generic HTTP health endpoints).
    """
    def __init__(self):
        super().__init__(
            name="deployment_agent",
            description="Monitors deployment status, triggers rollouts/restarts, and checks service health endpoints."
        )

    def execute(self, params: Dict[str, Any]) -> Dict[str, Any]:
        action = params.get("action", "status").lower()
        service_url = params.get("service_url")
        service_id = params.get("service_id") or RENDER_SERVICE_ID
        api_key = params.get("api_key") or RENDER_API_KEY

        if action in ["status", "check", "health"]:
            if service_url:
                return self._check_http_health(service_url)
            elif service_id and api_key:
                return self._check_render_status(service_id, api_key)
            else:
                # Fallback to local service check or default URL
                return self._check_http_health("http://localhost:8000/health")

        elif action in ["deploy", "restart", "trigger"]:
            if service_id and api_key:
                return self._trigger_render_deploy(service_id, api_key)
            else:
                return {
                    "action": "deploy_simulation",
                    "status": "ready",
                    "note": "Provide RENDER_API_KEY and RENDER_SERVICE_ID in .env for direct live Render cloud triggers."
                }

        return {"error": f"Unknown deployment action: {action}"}

    def _check_http_health(self, url: str) -> Dict[str, Any]:
        if not url.startswith("http://") and not url.startswith("https://"):
            url = f"https://{url}"
        start_time = time.time()
        try:
            resp = requests.get(url, timeout=8)
            latency_ms = int((time.time() - start_time) * 1000)
            return {
                "service_url": url,
                "status": "HEALTHY" if resp.status_code < 400 else "DEGRADED",
                "status_code": resp.status_code,
                "latency_ms": latency_ms,
                "response_preview": resp.text[:200]
            }
        except Exception as e:
            return {
                "service_url": url,
                "status": "UNREACHABLE",
                "error": str(e)
            }

    def _check_render_status(self, service_id: str, api_key: str) -> Dict[str, Any]:
        headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
        url = f"https://api.render.com/v1/services/{service_id}"
        try:
            resp = requests.get(url, headers=headers, timeout=10)
            if resp.status_code == 200:
                data = resp.json()
                return {
                    "service_id": service_id,
                    "service_name": data.get("service", {}).get("name"),
                    "service_type": data.get("service", {}).get("type"),
                    "status": data.get("service", {}).get("suspended", False) and "SUSPENDED" or "ACTIVE",
                    "updated_at": data.get("service", {}).get("updatedAt")
                }
            return {"error": f"Render API responded with {resp.status_code}: {resp.text}"}
        except Exception as e:
            return {"error": f"Render API check failed: {str(e)}"}

    def _trigger_render_deploy(self, service_id: str, api_key: str) -> Dict[str, Any]:
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
        url = f"https://api.render.com/v1/services/{service_id}/deploys"
        try:
            resp = requests.post(url, headers=headers, json={"clearCache": "do_not_clear"}, timeout=10)
            if resp.status_code in [200, 201]:
                return {"status": "DEPLOYMENT_TRIGGERED", "deploy_info": resp.json()}
            return {"error": f"Deploy trigger failed ({resp.status_code}): {resp.text}"}
        except Exception as e:
            return {"error": f"Deploy request error: {str(e)}"}
