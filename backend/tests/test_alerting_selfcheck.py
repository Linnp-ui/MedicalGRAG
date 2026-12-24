"""Self-check for alerting module: dedup logic, disabled state."""

import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from src.core.alerting import send_alert, _should_send, _alert_history


def test_disabled_when_no_webhook():
    """With no webhook URL configured, send_alert returns False."""
    # Settings default alert_webhook_url is ""
    result = send_alert("error", "Test", "Test message")
    assert result is False, "Should return False when webhook URL is empty"
    print("PASS: alerting disabled when no webhook configured")


def test_dedup():
    """Same alert key within dedup window should be skipped."""
    _alert_history.clear()
    key = "error:DedupTest"
    first = _should_send(key)
    second = _should_send(key)
    assert first is True, "First send should pass"
    assert second is False, "Second send within window should be deduplicated"
    print("PASS: dedup within window")


def test_different_keys_not_deduped():
    """Different alert keys should each pass."""
    _alert_history.clear()
    a = _should_send("error:Alpha")
    b = _should_send("error:Beta")
    assert a is True and b is True, "Different keys should both pass"
    print("PASS: different keys not deduplicated")


if __name__ == "__main__":
    test_disabled_when_no_webhook()
    test_dedup()
    test_different_keys_not_deduped()
    print("\nAll alerting self-checks passed.")
