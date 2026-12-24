"""Webhook-based alerting for errors and health events."""

import time
import json
from typing import Optional, Dict, Any
from loguru import logger

from .config import get_settings

# Dedup: {alert_key: last_sent_timestamp}
_alert_history: Dict[str, float] = {}


def _should_send(alert_key: str) -> bool:
    """Check if alert should be sent (dedup within configured window)."""
    settings = get_settings()
    dedup_seconds = settings.alert_dedup_seconds or 300

    now = time.time()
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

    try:
        import httpx

        resp = httpx.post(webhook_url, json=payload, timeout=5.0)
        if resp.status_code == 200:
            logger.info(f"Alert sent: [{severity}] {title}")
            return True
        else:
            logger.warning(f"Alert webhook returned {resp.status_code}: {resp.text[:200]}")
            return False
    except Exception as e:
        logger.warning(f"Failed to send alert: {e}")
        return False


def alert_error(title: str, message: str, context: Optional[Dict[str, Any]] = None) -> bool:
    """Convenience: send an error-level alert."""
    return send_alert("error", title, message, context)


def alert_warning(title: str, message: str, context: Optional[Dict[str, Any]] = None) -> bool:
    """Convenience: send a warning-level alert."""
    return send_alert("warning", title, message, context)


def alert_critical(title: str, message: str, context: Optional[Dict[str, Any]] = None) -> bool:
    """Convenience: send a critical-level alert."""
    return send_alert("critical", title, message, context)
