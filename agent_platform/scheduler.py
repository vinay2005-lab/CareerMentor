import time
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from orchestrator import CentralOrchestrator
from typing import Optional

class WorkflowScheduler:
    """
    Workflow Automation & Scheduler Layer:
    Provides cron and interval task scheduling using APScheduler (zero-cost, lightweight).
    """
    def __init__(self, orchestrator: Optional[CentralOrchestrator] = None):
        self.orchestrator = orchestrator or CentralOrchestrator()
        self.scheduler = BackgroundScheduler()

    def start(self):
        if not self.scheduler.running:
            self.scheduler.start()

    def stop(self):
        if self.scheduler.running:
            self.scheduler.shutdown()

    def add_cron_job(self, job_id: str, command: str, cron_expr: str):
        """Adds a cron schedule (e.g. '0 9 * * 1-5' for weekdays at 9am)."""
        trigger = CronTrigger.from_crontab(cron_expr)
        self.scheduler.add_job(
            func=self._run_job,
            args=[command],
            trigger=trigger,
            id=job_id,
            replace_existing=True
        )

    def add_interval_job(self, job_id: str, command: str, minutes: int):
        """Adds an interval schedule (e.g. check status every 15 minutes)."""
        self.scheduler.add_job(
            func=self._run_job,
            args=[command],
            trigger=IntervalTrigger(minutes=minutes),
            id=job_id,
            replace_existing=True
        )

    def _run_job(self, command: str):
        print(f"[Scheduler] Executing scheduled command: '{command}'")
        self.orchestrator.process_command(command)

    def list_jobs(self):
        return [
            {"id": job.id, "next_run_time": str(job.next_run_time)}
            for job in self.scheduler.get_jobs()
        ]
