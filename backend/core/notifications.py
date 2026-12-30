"""Notification events and optional Telegram delivery for the demo."""

import json
import os
import threading
import uuid
import urllib.error
import urllib.request
from collections import deque
from datetime import datetime, timezone
from typing import Any, Optional


_events = deque(maxlen=100)
_lock = threading.RLock()


def telegram_configured() -> bool:
    return bool(os.getenv("TELEGRAM_BOT_TOKEN") and os.getenv("TELEGRAM_CHAT_ID"))


def _send_telegram(message: str, timeout: float = 3.0) -> bool:
    token = os.getenv("TELEGRAM_BOT_TOKEN")
    chat_id = os.getenv("TELEGRAM_CHAT_ID")
    if not token or not chat_id:
        return False
    payload = json.dumps({"chat_id": chat_id, "text": message}).encode("utf-8")
    request = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendMessage",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return 200 <= response.status < 300
    except (urllib.error.URLError, TimeoutError, OSError):
        return False


def emit(
    *,
    event_key: str,
    event_type: str,
    title: str,
    subtitle: str,
    zone_id: Optional[str] = None,
    to_zone: Optional[str] = None,
    density: Optional[int] = None,
    status: Optional[str] = None,
    telegram_message: Optional[str] = None,
) -> dict[str, Any]:
    """Store an event once and attempt Telegram delivery when configured."""
    with _lock:
        for existing in _events:
            if existing["event_key"] == event_key:
                return dict(existing)
        telegram_sent = _send_telegram(telegram_message) if telegram_message else False
        event = {
            "id": uuid.uuid4().hex,
            "event_key": event_key,
            "type": event_type,
            "zone_id": zone_id,
            "to_zone": to_zone,
            "title": title,
            "subtitle": subtitle,
            "density": density,
            "status": status,
            "created_at": datetime.now(timezone.utc),
            "telegram_sent": telegram_sent,
        }
        _events.appendleft(event)
        return dict(event)


def list_events(limit: int = 50) -> list[dict[str, Any]]:
    with _lock:
        return [dict(event) for event in list(_events)[: max(1, min(limit, 100))]]


def clear_events() -> None:
    """Clear in-memory events; intended for tests and local demo resets."""
    with _lock:
        _events.clear()
