"""Error tracking in the engine's workers (pilot.md "Observability"): off without `BOQLET_SENTRY_DSN`, a worker
starts without the SDK installed, and an event carries no model data."""
from __future__ import annotations

import logging
import sys
from typing import Any

import pytest
from fastapi.testclient import TestClient

from ifc_boq import error_tracking, worker_queue

JOB = "3f1c2a9e-5b6d-4e7f-8a9b-0c1d2e3f4a5b"


@pytest.fixture(autouse=True)
def _reset(monkeypatch: pytest.MonkeyPatch) -> Any:
    monkeypatch.setattr(error_tracking, "_enabled", False)
    handlers, level = logging.root.handlers[:], logging.root.level
    yield
    logging.root.handlers[:], logging.root.level = handlers, level


def _without_sdk(monkeypatch: pytest.MonkeyPatch) -> None:
    """As if sentry-sdk were not installed: importing it fails."""
    for name in [name for name in sys.modules if name == "sentry_sdk" or name.startswith("sentry_sdk.")]:
        monkeypatch.delitem(sys.modules, name)
    monkeypatch.setitem(sys.modules, "sentry_sdk", None)


def _start_queue_worker(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Runs worker_queue.main with a slot that stops at once (no database); returns the pools it was started for."""
    started: list[str] = []

    def slot(dsn: str, pool: str, types: list[str], stopping: Any, timeout: float, poll: float) -> None:
        started.append(pool)
        stopping.set()

    monkeypatch.setattr(worker_queue, "_work", slot)
    monkeypatch.setattr(worker_queue.signal, "signal", lambda *args: None)     # keep pytest's own handlers
    monkeypatch.setattr(sys, "argv", ["boqlet-worker"])
    monkeypatch.setenv("ENGINE_QUEUE_DSN", "postgresql://nobody@127.0.0.1:1/none")
    worker_queue.main()
    return started


def test_without_a_dsn_nothing_starts_and_the_sdk_is_not_imported(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(error_tracking.DSN_ENV, raising=False)
    _without_sdk(monkeypatch)
    assert error_tracking.init("queue") is False
    error_tracking.flush()                                   # a no-op, never an import
    assert _start_queue_worker(monkeypatch) == ["default"]


def test_a_worker_starts_with_a_dsn_but_without_the_sdk(monkeypatch: pytest.MonkeyPatch,
                                                        caplog: pytest.LogCaptureFixture) -> None:
    monkeypatch.setenv(error_tracking.DSN_ENV, "https://key@o1.ingest.de.sentry.io/2")
    _without_sdk(monkeypatch)
    with caplog.at_level(logging.WARNING, logger="ifc_boq.error_tracking"):
        assert error_tracking.init("queue") is False
    assert "sentry-sdk is not installed" in caplog.text
    assert _start_queue_worker(monkeypatch) == ["default"]

    from ifc_boq.worker_http import app
    with TestClient(app) as client:                          # the HTTP worker's start (lifespan) too
        assert client.get("/health").status_code == 200


def test_an_event_keeps_no_model_data() -> None:
    event: dict[str, Any] = {
        "logentry": {"message": "Engine job %s failed on %s", "params": (JOB, "Wall Level 2 #45"),
                     "formatted": f"Engine job {JOB} failed on Wall Level 2 #45"},
        "exception": {"values": [{"type": "ValueError", "value": "#45=IFCWALL('2Hx',#12,'Wall Level 2')",
                                  "stacktrace": {"frames": [{"function": "parse", "vars": {"line": "#45=IFCWALL"}}]}}]},
        "extra": {"jobId": JOB, "jobType": "parse", "attempt": 1, "elementName": "Wall Level 2",
                  "url": "https://files.example.com/uploads/a.ifc?X-Amz-Signature=abc"},
        "request": {"url": "http://engine:8788/jobs/parse", "data": "{...}"},
        "user": {"ip_address": "10.0.0.1"},
        "server_name": "queue-1",
        "breadcrumbs": {"values": [{"message": "Parsed Wall Level 2"}]},
        "message": "see https://files.example.com/x.ifc?X-Amz-Signature=abc for ana@example.org",
    }
    sent = error_tracking.scrub_event(event)
    assert sent["logentry"] == {"message": "Engine job %s failed on %s", "params": [JOB, "[removed]"],
                                "formatted": f"Engine job {JOB} failed on [removed]"}
    exception = sent["exception"]["values"][0]
    assert exception["type"] == "ValueError" and exception["value"] == "[removed]"
    assert "vars" not in exception["stacktrace"]["frames"][0]
    assert sent["extra"] == {"jobId": JOB, "jobType": "parse", "attempt": 1}
    assert sent["tags"] == {"jobId": JOB, "jobType": "parse"}
    assert sent["message"] == "see https://files.example.com/x.ifc?[redacted] for [email]"
    for key in ("request", "user", "server_name", "breadcrumbs"):
        assert key not in sent
    assert error_tracking.scrub_breadcrumb({"message": "Parsed Wall Level 2"}) is None


def test_with_the_sdk_an_error_line_is_sent_scrubbed(monkeypatch: pytest.MonkeyPatch) -> None:
    sentry_sdk = pytest.importorskip("sentry_sdk")
    monkeypatch.setenv(error_tracking.DSN_ENV, "https://key@o1.ingest.de.sentry.io/2")
    monkeypatch.setenv("BOQLET_SENTRY_ENVIRONMENT", "test")
    monkeypatch.setenv("BOQLET_SENTRY_RELEASE", "abc123")
    events: list[dict[str, Any]] = []

    def capture(envelope: Any) -> None:                     # instead of sending: nothing leaves the test
        event = envelope.get_event()
        if event is not None:
            events.append(event)

    try:
        assert error_tracking.init("test") is True
        client = sentry_sdk.get_client()
        assert client.options["before_send"] is error_tracking.scrub_event
        monkeypatch.setattr(client.transport, "capture_envelope", capture)
        try:
            raise ValueError("#45=IFCWALL('2Hx',#12,'Wall Level 2')")
        except ValueError:
            logging.getLogger("ifc_boq.worker").exception("Engine job %s failed", JOB, extra={"jobId": JOB})
        logging.getLogger("ifc_boq.worker").warning("Element %s has no geometry", "Wall Level 2")   # not an event
        error_tracking.flush()
        assert len(events) == 1
        event = events[0]
        assert event["environment"] == "test" and event["release"] == "abc123"
        assert event["exception"]["values"][0]["value"] == "[removed]"
        assert event["tags"]["jobId"] == JOB and event["tags"]["component"] == "test"
        # The frames keep the engine's own source lines (here the test's), never the values in them.
        assert "Wall Level 2" not in repr({key: value for key, value in event.items() if key != "exception"})
        assert all("vars" not in frame for frame in event["exception"]["values"][0]["stacktrace"]["frames"])
    finally:
        sentry_sdk.get_client().close()
        sentry_sdk.get_global_scope().set_client(None)
