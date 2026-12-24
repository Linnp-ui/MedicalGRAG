"""Webhook-based alerting for errors and health events."""

import time
import json
import threading
from typing import Optional, Dict, Any
from loguru import logger

from .config import get_settings

# Dedup: {alert_key: last_sent_timestamp}
_alert_history: Dict[str, float] = {}
_alert_lock = threading.Lock()


def _should_send(alert_key: str) -> bool:
    """Check if alert should be sent (dedup within configured window)."""
    settings = get_settings()
    dedup_seconds = settings.alert_dedup_seconds or 300

    now = time.time()
    with _alert_lock:
        # Bound memory: forget keys whose dedup window has already passed
        if len(_alert_history) > 1000:
            cutoff = now - dedup_seconds
            for key in [k for k, v in _alert_history.items() if v < cutoff]:
                del _alert_history[key]
        last_sent = _alert_history.get(alert_key, 0)
        if now - last_sent < dedup_seconds:
            return False
        _alert_history[alert_key] = now
    return True


def send_alert(
    severity: str,
    title: str,
    message: str,
    context: Optional[Dict[str, Any]] = None,
) -> bool:
    """
    Send an alert via webhook. Returns True if sent, False if skipped/disabled.

    Severity: info, warning, error, critical
    Compatible with Slack/DingTalk/Feishu webhook format.
    """
    settings = get_settings()
    webhook_url = settings.alert_webhook_url

    if not webhook_url:
        return False  # Alerting disabled

    alert_key = f"{severity}:{title}"
    if not _should_send(alert_key):
        return False  # Deduplicated

    # Build payload - compatible with multiple webhook formats
    payload = {
        "msg_type": "text",
        "content": {
            "text": f"[{severity.upper()}] {title}\n{message}"
        },
        # Slack-compatible fields
        "text": f"[{severity.upper()}] {title}\n{message}",
        "severity": severity,
        "title": title,
        "message": message,
        "context": context or {},
        "timestamp": time.time(),
        "service": "MedicalGraphRAG",
    }

    def _post() -> None:
        try:
            import httpx

            resp = httpx.post(webhook_url, json=payload, timeout=5.0)
            if resp.status_code == 200:
                logger.info(f"Alert sent: [{severity}] {title}")
            else:
                logger.warning(f"Alert webhook returned {resp.status_code}: {resp.text[:200]}")
        except Exception as e:
            logger.warning(f"Failed to send alert: {e}")

    # Webhook latency must not stall the request that triggered the alert
    threading.Thread(target=_post, daemon=True).start()
    return True


def alert_error(title: str, message: str, context: Optional[Dict[str, Any]] = None) -> bool:
    """Convenience: send an error-level alert."""
    return send_alert("error", title, message, context)


def alert_warning(title: str, message: str, context: Optional[Dict[str, Any]] = None) -> bool:
    """Convenience: send a warning-level alert."""
    return send_alert("warning", title, message, context)


def alert_critical(title: str, message: str, context: Optional[Dict[str, Any]] = None) -> bool:
    """Convenience: send a critical-level alert."""
    return send_alert("critical", title, message, context)
