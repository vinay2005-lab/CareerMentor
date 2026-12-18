import sys
import os
import json
import typer
from rich.console import Console
from rich.table import Table
from rich.panel import Panel
from rich.json import JSON

# Ensure parent directory is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from orchestrator import CentralOrchestrator
import database

app = typer.Typer(help="Autonomous Agentic AI Platform (Ollama Powered)")
console = Console()
orchestrator = CentralOrchestrator()

@app.command()
def run(command: str):
    """Executes a single natural language instruction across specialized agents."""
    with console.status(f"[bold green]Routing & Executing:[/bold green] '{command}'..."):
        res = orchestrator.process_command(command)

    table = Table(title="Execution Summary", show_header=True, header_style="bold magenta")
    table.add_column("Task ID", style="cyan", width=10)
    table.add_column("Agent", style="yellow")
    table.add_column("Status", style="green" if res["status"] == "COMPLETED" else "red")
    table.add_column("Action Summary", style="white")

    table.add_row(
        res.get("task_id", "-"),
        res.get("agent", "-"),
        res.get("status", "-"),
        res.get("summary", "") or res.get("error", "")
    )
    console.print(table)

    if "result" in res and res["result"]:
        console.print(
            Panel(
                JSON(json.dumps(res["result"])),
                title="[bold cyan]Structured Output[/bold cyan]",
                border_style="cyan"
            )
        )
    elif "error" in res:
        console.print(Panel(f"[bold red]Error:[/bold red] {res['error']}", border_style="red"))

@app.command()
def repl():
    """Starts an interactive live agent shell."""
    console.print(
        Panel(
            "[bold cyan]⚡ Autonomous Agentic AI Platform (Ollama Powered)[/bold cyan]\n"
            "Type any natural language command to execute.\n"
            "Type [bold red]'exit'[/bold red] or [bold red]'quit'[/bold red] to leave.",
            border_style="cyan"
        )
    )
    while True:
        try:
            cmd = console.input("\n[bold green]agent>[/bold green] ")
            if cmd.strip().lower() in ["exit", "quit", "q"]:
                console.print("[dim]Goodbye![/dim]")
                break
            if cmd.strip():
                run(cmd)
        except (KeyboardInterrupt, EOFError):
            break

@app.command()
def history(limit: int = 10):
    """Displays recent task execution logs from the database."""
    tasks = database.get_recent_tasks(limit=limit)
    if not tasks:
        console.print("[dim]No tasks recorded yet.[/dim]")
        return

    table = Table(title="Recent Task History", show_header=True, header_style="bold blue")
    table.add_column("Task ID", style="cyan", width=10)
    table.add_column("Agent", style="yellow")
    table.add_column("Status", style="green")
    table.add_column("Command", style="white")
    table.add_column("Created At", style="dim")

    for t in tasks:
        status_style = "green" if t["status"] == "COMPLETED" else ("yellow" if t["status"] == "RUNNING" else "red")
        table.add_row(
            t["task_id"],
            t["agent_name"],
            f"[{status_style}]{t['status']}[/{status_style}]",
            t["raw_command"][:40],
            t.get("created_at", "")[:19]
        )
    console.print(table)

if __name__ == "__main__":
    app()
