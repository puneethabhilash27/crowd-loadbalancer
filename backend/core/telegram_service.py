"""Telegram notification service for Crowd Load Balancer.

Sends alerts when zones reach critical (RED) density and recovery
notifications when they return to safe levels. Includes per-zone
throttling to prevent message spam.
"""

import logging
import os
import time
import urllib.error
import urllib.request
import json
from typing import Dict, Optional

logger = logging.getLogger(__name__)

# Per-zone cooldown: minimum seconds between alerts for the same zone.
# Prevents spam when density fluctuates around the threshold.
ALERT_COOLDOWN_SECONDS = 60

# Track per-zone alert state for throttling and transition detection.
_zone_state: Dict[str, Dict] = {}


def _get_config() -> tuple[Optional[str], Optional[str]]:
    """Read Telegram credentials from environment variables."""
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip() or None
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip() or None
    return token, chat_id


def is_configured() -> bool:
    """Return True if both Telegram bot token and chat ID are set."""
    token, chat_id = _get_config()
    return token is not None and chat_id is not None


def _send_message(text: str) -> bool:
    """Send a text message via Telegram Bot API. Returns True on success."""
    token, chat_id = _get_config()
    if not token or not chat_id:
        return False

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = json.dumps({
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
    }).encode("utf-8")

    request = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            response.read()
        return True
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        logger.warning("Telegram send failed: %s", error)
        return False


def _should_alert(zone_id: str, new_status: str) -> bool:
    """Determine if an alert should be sent based on zone transition and cooldown.

    Alert rules:
    - GREEN -> RED: send alert
    - YELLOW -> RED: send alert
    - RED -> RED (cooldown expired): do NOT re-alert (throttled)
    - GREEN/YELLOW -> GREEN/YELLOW: no alert
    """
    now = time.monotonic()
    prev = _zone_state.get(zone_id)

    if prev is None:
        # First time seeing this zone. Alert only if it starts RED.
        if new_status == "red":
            _zone_state[zone_id] = {"status": new_status, "last_alert": now}
            return True
        _zone_state[zone_id] = {"status": new_status, "last_alert": 0}
        return False

    prev_status = prev["status"]
    last_alert = prev["last_alert"]

    # Transition to RED from non-RED
    if new_status == "red" and prev_status != "red":
        if now - last_alert >= ALERT_COOLDOWN_SECONDS:
            _zone_state[zone_id] = {"status": new_status, "last_alert": now}
            return True
        _zone_state[zone_id]["status"] = new_status
        return False

    # Stayed RED but cooldown has expired — still don't re-alert.
    # Only alert on fresh transitions.
    if new_status == "red" and prev_status == "red":
        _zone_state[zone_id]["status"] = new_status
        return False

    # Recovery: RED -> GREEN or RED -> YELLOW
    if prev_status == "red" and new_status != "red":
        _zone_state[zone_id] = {"status": new_status, "last_alert": now}
        return True  # Signal recovery; caller decides which message to send

    # Normal transition between GREEN and YELLOW — no alert
    _zone_state[zone_id]["status"] = new_status
    return False


def send_critical_alert(zone_id: str, zone_name: str, density: int, capacity: int, recommended_zone: Optional[str] = None) -> bool:
    """Send a critical crowd alert for a zone that reached RED status."""
    rec_line = ""
    if recommended_zone:
        rec_line = (
            f"\n\n<b>Recommended Action:</b>\n"
            f"Redirect incoming people toward {recommended_zone}."
        )

    text = (
        f"\U0001f6a8 <b>CROWD ALERT \u2014 CRITICAL</b>\n\n"
        f"Zone: {zone_name}\n"
        f"Density: {density} people\n"
        f"Status: RED\n"
        f"Capacity: {capacity}\n\n"
        f"\u26a0\ufe0f Immediate crowd management recommended."
        f"{rec_line}\n\n"
        f"<i>Crowd Load Balancer</i>"
    )
    return _send_message(text)


def send_recovery_notification(zone_id: str, zone_name: str, density: int, new_status: str) -> bool:
    """Send a recovery notification when a zone leaves RED status."""
    status_label = new_status.upper()

    text = (
        f"\u2705 <b>CROWD CONDITION NORMALIZED</b>\n\n"
        f"Zone: {zone_name}\n"
        f"Current Density: {density} people\n"
        f"Status: {status_label}\n\n"
        f"The crowd level has returned to a safe range.\n\n"
        f"<i>Crowd Load Balancer</i>"
    )
    return _send_message(text)


def check_and_notify(zone_id: str, zone_name: str, density: int, capacity: int, new_status: str) -> Optional[str]:
    """Main entry point: evaluate a zone's new status and send Telegram messages if needed.

    Returns one of:
    - "alert" if a critical alert was sent
    - "recovery" if a recovery notification was sent
    - None if no message was sent

    The caller (main.py) is responsible for getting recommendation data
    to pass into send_critical_alert when needed.
    """
    if not is_configured():
        return None

    should = _should_alert(zone_id, new_status)
    if not should:
        return None

    prev_status = _zone_state.get(zone_id, {}).get("status", "green")

    if new_status == "red":
        # The caller will need to fetch recommendation and call send_critical_alert
        return "alert"
    elif prev_status == "red" and new_status != "red":
        send_recovery_notification(zone_id, zone_name, density, new_status)
        return "recovery"

    return None


def get_status() -> Dict:
    """Return the current Telegram configuration status for the health endpoint."""
    configured = is_configured()
    return {
        "configured": configured,
        "status": "connected" if configured else "not_configured",
    }
