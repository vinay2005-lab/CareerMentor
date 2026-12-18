# Autonomous Agentic AI Platform (Ollama Powered)

A complete, zero-cost, Python-based agentic AI platform. It routes natural language commands to specialized agents capable of real system actions (market analysis, Git commits, test debugging, SEO checks, cloud deploys, and generic script executions) with full audit logging in SQLite.

---

## 📁 Project Architecture & Components

```text
agent_platform/
├── config.py                 # Configuration loader (.env, Ollama settings)
├── database.py               # SQLite state store, tasks, and audit log tables
├── router.py                 # Ollama LLM natural-language command classifier
├── orchestrator.py           # Central task engine, state machine, and dispatcher
├── scheduler.py              # APScheduler cron and recurring interval execution
├── notifications.py          # Telegram bot and SMTP email dispatcher
├── requirements.txt          # 100% free and open-source dependencies
├── agents/                   # Specialized agent implementations
│   ├── base_agent.py         # Abstract base agent class
│   ├── seo_agent.py          # Technical SEO audits & Google PageSpeed
│   ├── deployment_agent.py   # Health check monitoring & Render deploys
│   ├── bug_agent.py          # Pytest & Ruff analysis with Ollama AI fixes
│   ├── github_agent.py       # Git status, commits, and pushes
│   ├── news_agent.py         # RSS & news summaries with Ollama
│   ├── stock_agent.py        # Yahoo Finance ticker & trend analysis
│   └── generic_agent.py      # Sandboxed shell script executor
├── interfaces/
│   ├── cli.py                # Rich terminal UI & interactive REPL
│   └── web_server.py         # FastAPI backend & Tailwind CSS web dashboard
└── main.py                   # Platform entry point (CLI/Web/REPL)
```

---

## 🚀 Quickstart Guide

### 1. Prerequisites
- **Python 3.10+** installed
- **Ollama** installed on your system ([ollama.com](https://ollama.com))

### 2. Download and Run Ollama Local Model
```bash
# Pull the default lightweight model
ollama pull llama3.2

# Start Ollama service (if not already running)
ollama serve
```

### 3. Install Dependencies
```bash
cd agent_platform
pip install -r requirements.txt
```

### 4. Configure Environment (Optional)
```bash
cp .env.example .env
# Edit .env with optional Telegram / Render keys if desired
```

---

## 💻 Running the Platform

### Option A: Interactive CLI Terminal (Default)
```bash
python main.py
```
Or directly via the CLI module:
```bash
python interfaces/cli.py repl
```

**Try Example Commands inside the REPL:**
- `agent> Analyze Apple stock` $\rightarrow$ Routes to `stock_agent`
- `agent> Summarize today's tech news` $\rightarrow$ Routes to `news_agent`
- `agent> Check SEO for example.com` $\rightarrow$ Routes to `seo_agent`
- `agent> Run my test suite` $\rightarrow$ Routes to `bug_agent`
- `agent> Check git status` $\rightarrow$ Routes to `github_agent`
- `agent> ls -la` $\rightarrow$ Routes to `generic_agent`

### Option B: Single Command Execution
```bash
python interfaces/cli.py run "Analyze TSLA and NVDA stocks"
```

### Option C: View Task History
```bash
python interfaces/cli.py history
```

### Option D: Launch the Web Dashboard
```bash
python main.py --mode web --port 8000
```
Open [http://localhost:8000](http://localhost:8000) in your browser.

---

## ⏰ Scheduling Workflows (Cron / Recurring)

You can schedule recurring commands programmatically via `scheduler.py`:

```python
from scheduler import WorkflowScheduler

scheduler = WorkflowScheduler()
scheduler.start()

# Check deployment status every 10 minutes
scheduler.add_interval_job("health_check", "Check service health at https://example.com", minutes=10)

# Run daily news summary every morning at 8:00 AM
scheduler.add_cron_job("daily_brief", "Summarize today's headlines", "0 8 * * *")
```
