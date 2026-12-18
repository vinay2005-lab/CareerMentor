import sqlite3
import json
from datetime import datetime
from typing import Optional, Dict, Any, List
from config import DATABASE_PATH

def get_connection():
    return sqlite3.connect(DATABASE_PATH)

def init_db():
    """Initializes SQLite tables for task tracking, agent execution history, and audit logs."""
    with get_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT UNIQUE,
                raw_command TEXT,
                agent_name TEXT,
                status TEXT, -- PENDING, RUNNING, COMPLETED, FAILED
                parameters TEXT,
                result TEXT,
                error TEXT,
                created_at TIMESTAMP,
                completed_at TIMESTAMP
            )
        """)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT,
                event_type TEXT,
                message TEXT,
                timestamp TIMESTAMP
            )
        """)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS scheduled_jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id TEXT UNIQUE,
                command TEXT,
                cron_expression TEXT,
                interval_minutes INTEGER,
                enabled INTEGER DEFAULT 1,
                last_run TIMESTAMP,
                next_run TIMESTAMP
            )
        """)
        conn.commit()

def create_task(task_id: str, raw_command: str, agent_name: str, parameters: Dict[str, Any]):
    with get_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO tasks (task_id, raw_command, agent_name, status, parameters, created_at)
            VALUES (?, ?, ?, 'PENDING', ?, ?)
        """, (task_id, raw_command, agent_name, json.dumps(parameters), datetime.utcnow().isoformat()))
        conn.commit()

def update_task_status(task_id: str, status: str, result: Optional[Any] = None, error: Optional[str] = None):
    with get_connection() as conn:
        cursor = conn.cursor()
        completed_at = datetime.utcnow().isoformat() if status in ["COMPLETED", "FAILED"] else None
        cursor.execute("""
            UPDATE tasks
            SET status = ?, result = ?, error = ?, completed_at = ?
            WHERE task_id = ?
        """, (status, json.dumps(result) if result is not None else None, error, completed_at, task_id))
        conn.commit()

def log_audit(task_id: str, event_type: str, message: str):
    with get_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO audit_logs (task_id, event_type, message, timestamp)
            VALUES (?, ?, ?, ?)
        """, (task_id, event_type, message, datetime.utcnow().isoformat()))
        conn.commit()

def get_task(task_id: str) -> Optional[Dict[str, Any]]:
    with get_connection() as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM tasks WHERE task_id = ?", (task_id,))
        row = cursor.fetchone()
        if not row:
            return None
        d = dict(row)
        if d.get("parameters"):
            d["parameters"] = json.loads(d["parameters"])
        if d.get("result"):
            d["result"] = json.loads(d["result"])
        return d

def get_recent_tasks(limit: int = 20) -> List[Dict[str, Any]]:
    with get_connection() as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM tasks ORDER BY id DESC LIMIT ?", (limit,))
        rows = cursor.fetchall()
        result = []
        for r in rows:
            d = dict(r)
            if d.get("parameters"):
                d["parameters"] = json.loads(d["parameters"])
            if d.get("result"):
                d["result"] = json.loads(d["result"])
            result.append(d)
        return result
