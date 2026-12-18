import sys
import os
from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

# Ensure parent directory is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from orchestrator import CentralOrchestrator
import database

app = FastAPI(title="Agentic AI Platform API")
orchestrator = CentralOrchestrator()

class CommandPayload(BaseModel):
    command: str

@app.post("/api/execute")
def execute_command(payload: CommandPayload):
    """Executes a command and returns the JSON payload."""
    return orchestrator.process_command(payload.command)

@app.get("/api/tasks")
def list_tasks():
    """Returns the list of recent tasks."""
    return database.get_recent_tasks(limit=30)

@app.get("/", response_class=HTMLResponse)
def index_page():
    """Lightweight web dashboard styled with Tailwind CSS."""
    return """
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Agentic AI Control Center</title>
        <script src="https://cdn.tailwindcss.com"></script>
    </head>
    <body class="bg-slate-950 text-slate-100 min-h-screen p-6 font-sans">
        <div class="max-w-4xl mx-auto">
            <header class="border-b border-slate-800 pb-4 mb-6 flex justify-between items-center">
                <div>
                    <h1 class="text-2xl font-bold text-cyan-400">⚡ Agentic AI Control Center</h1>
                    <p class="text-xs text-slate-400">Powered by Ollama (Local Zero-Cost LLM)</p>
                </div>
                <span class="bg-emerald-950 text-emerald-400 border border-emerald-800 text-xs px-3 py-1 rounded-full">System Online</span>
            </header>

            <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 mb-8 shadow-xl">
                <label class="block text-sm font-medium text-slate-300 mb-2">Give any command to the agent orchestrator:</label>
                <div class="flex gap-3">
                    <input id="commandInput" type="text" placeholder="e.g., Analyze Apple stock, Check SEO for example.com, Summarize AI news..."
                           class="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-cyan-500 text-white" />
                    <button id="sendBtn" onclick="runCommand()" class="bg-cyan-600 hover:bg-cyan-500 font-semibold text-white px-6 py-3 rounded-lg text-sm transition">
                        Dispatch
                    </button>
                </div>
            </div>

            <div id="outputCard" class="hidden bg-slate-900 border border-slate-800 rounded-xl p-5 mb-8 shadow-xl">
                <div class="flex justify-between items-center mb-3">
                    <h2 class="font-bold text-md text-cyan-400" id="outputTitle">Agent Response</h2>
                    <span id="outputBadge" class="text-xs px-2 py-0.5 rounded font-mono"></span>
                </div>
                <pre id="outputContent" class="bg-slate-950 p-4 rounded-lg text-xs font-mono text-emerald-400 overflow-x-auto"></pre>
            </div>

            <div class="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <h2 class="font-bold text-md text-slate-200 mb-4">Task Execution History</h2>
                <div class="overflow-x-auto">
                    <table class="w-full text-left text-xs">
                        <thead>
                            <tr class="border-b border-slate-800 text-slate-400">
                                <th class="pb-2">Task ID</th>
                                <th class="pb-2">Agent</th>
                                <th class="pb-2">Status</th>
                                <th class="pb-2">Command</th>
                                <th class="pb-2">Time</th>
                            </tr>
                        </thead>
                        <tbody id="historyTable" class="divide-y divide-slate-800/50"></tbody>
                    </table>
                </div>
            </div>
        </div>

        <script>
            async function fetchHistory() {
                try {
                    const res = await fetch('/api/tasks');
                    const tasks = await res.json();
                    const table = document.getElementById('historyTable');
                    table.innerHTML = tasks.map(t => `
                        <tr>
                            <td class="py-2.5 font-mono text-cyan-400">${t.task_id}</td>
                            <td class="py-2.5 font-semibold text-yellow-400">${t.agent_name}</td>
                            <td class="py-2.5"><span class="px-2 py-0.5 rounded text-[10px] ${t.status === 'COMPLETED' ? 'bg-emerald-950 text-emerald-400' : 'bg-rose-950 text-rose-400'}">${t.status}</span></td>
                            <td class="py-2.5 text-slate-300">${t.raw_command}</td>
                            <td class="py-2.5 text-slate-500">${(t.created_at || '').substring(11, 19)}</td>
                        </tr>
                    `).join('');
                } catch(e){}
            }

            async function runCommand() {
                const input = document.getElementById('commandInput');
                const btn = document.getElementById('sendBtn');
                const val = input.value.trim();
                if (!val) return;

                btn.disabled = true;
                btn.innerText = "Executing...";

                const card = document.getElementById('outputCard');
                const title = document.getElementById('outputTitle');
                const badge = document.getElementById('outputBadge');
                const content = document.getElementById('outputContent');

                card.classList.remove('hidden');
                title.innerText = "Dispatching via Router...";
                badge.innerText = "RUNNING";
                badge.className = "bg-yellow-950 text-yellow-400 px-2 py-0.5 rounded font-mono text-xs";
                content.innerText = "Communicating with Ollama & specialized agents...";

                try {
                    const res = await fetch('/api/execute', {
                        method: 'POST',
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({command: val})
                    });
                    const data = await res.json();
                    title.innerText = `Agent: ${data.agent}`;
                    badge.innerText = data.status;
                    badge.className = data.status === 'COMPLETED' ? 'bg-emerald-950 text-emerald-400 px-2 py-0.5 rounded font-mono text-xs' : 'bg-rose-950 text-rose-400 px-2 py-0.5 rounded font-mono text-xs';
                    content.innerText = JSON.stringify(data.result || data.error, null, 2);
                    fetchHistory();
                } catch (e) {
                    badge.innerText = "FAILED";
                    content.innerText = String(e);
                } finally {
                    btn.disabled = false;
                    btn.innerText = "Dispatch";
                }
            }

            fetchHistory();
            setInterval(fetchHistory, 10000);
        </script>
    </body>
    </html>
    """
