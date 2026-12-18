import argparse
import uvicorn
from interfaces.cli import app as cli_app

def main():
    parser = argparse.ArgumentParser(description="Autonomous Agentic AI Platform (Ollama)")
    parser.add_argument("--mode", choices=["cli", "web", "repl"], default="repl", help="Execution mode")
    parser.add_argument("--port", type=int, default=8000, help="Web server port")
    parser.add_argument("--host", type=str, default="0.0.0.0", help="Web server host")

    args, unknown = parser.parse_known_args()

    if args.mode == "web":
        print(f"Starting Web Control Center on http://{args.host}:{args.port}")
        uvicorn.run("interfaces.web_server:app", host=args.host, port=args.port, reload=True)
    elif args.mode == "cli":
        cli_app()
    else:
        # Default to REPL interactive shell
        from interfaces.cli import repl
        repl()

if __name__ == "__main__":
    main()
