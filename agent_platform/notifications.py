import smtplib
import requests
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from typing import Optional, Dict, Any
from config import (
    TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID,
    SMTP_SERVER,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASS,
    NOTIFICATION_EMAIL
)

class NotificationService:
    """
    Notification Layer: Dispatches alerts and execution summaries via Telegram Bot
    or SMTP Email without paid SaaS dependencies.
    """

    @staticmethod
    def send_telegram(message: str) -> bool:
        if not TELEGRAM_BOT_TOKEN or not TELEGRAM_CHAT_ID:
            return False
        try:
            url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
            payload = {
                "chat_id": TELEGRAM_CHAT_ID,
                "text": message,
                "parse_mode": "Markdown"
            }
            resp = requests.post(url, json=payload, timeout=8)
            return resp.status_code == 200
        except Exception:
            return False

    @staticmethod
    def send_email(subject: str, body_text: str, recipient: Optional[str] = None) -> bool:
        to_email = recipient or NOTIFICATION_EMAIL
        if not SMTP_USER or not SMTP_PASS or not to_email:
            return False

        try:
            msg = MIMEMultipart()
            msg["From"] = SMTP_USER
            msg["To"] = to_email
            msg["Subject"] = subject
            msg.attach(MIMEText(body_text, "plain"))

            with smtplib.SMTP(SMTP_SERVER, SMTP_PORT) as server:
                server.starttls()
                server.login(SMTP_USER, SMTP_PASS)
                server.send_message(msg)
            return True
        except Exception:
            return False

    @classmethod
    def notify_task_completion(cls, task_id: str, agent_name: str, status: str, summary: str):
        msg = f"🤖 *Agent Task Notification*\n• *Task ID:* `{task_id}`\n• *Agent:* `{agent_name}`\n• *Status:* `{status}`\n• *Details:* {summary}"
        cls.send_telegram(msg)
