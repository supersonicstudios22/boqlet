"""Error tracking for the engine's workers (pilot.md "Observability"): Sentry, off unless `BOQLET_SENTRY_DSN` is set.

`sentry_sdk` is imported only when a DSN is set, so the engine runs without it installed (the `sentry` extra; the
engine image has it from requirements.lock). Only ERROR log lines and unhandled exceptions are sent, never a model's
data: no local variables, no request, no user, exception texts and log arguments replaced (they can quote an IFC
line or an element's name), URLs without their query (signed storage URLs). The log line's template, the exception
type, the stack trace and the job's ids stay; the full text is in the worker's own log, found by `jobId`.
"""
from __future__ import annotations

import logging
import os
import re
from typing import Any

DSN_ENV = "BOQLET_SENTRY_DSN"
LOG = logging.getLogger(__name__)
# Log fields kept on an event (worker_queue.JOB_FIELDS): ids and counters, never content.
KEPT_EXTRA = ("jobId", "jobType", "attempt", "jobStatus", "durationMs", "orgId")
_ID = re.compile(r"^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|-?\d+(?:\.\d+)?)$")
_CODE = re.compile(r"^[a-z_]{1,24}$")      # a job type or status ("parse", "failed"), only in the kept fields
_URL_QUERY = re.compile(r"(https?://[^\s?#'\"]+)[?#][^\s'\"]*")
_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
REMOVED = "[removed]"
_enabled = False


def _sample_rate(value: str | None) -> float:
    try:
        rate = float(value or "1")
    except ValueError:
        return 1.0
    return 1.0 if rate != rate else min(1.0, max(0.0, rate))


def mask(text: str) -> str:
    """A text without URL queries or email addresses."""
    return _EMAIL.sub("[email]", _URL_QUERY.sub(r"\1?[redacted]", text))


def _param(value: Any, codes: bool = False) -> Any:
    """A log argument is kept only when it is an id or a number (or, for the kept fields, a short code); anything
    else may be model data."""
    if value is None or isinstance(value, bool | int | float):
        return value
    text = str(value)
    return text if _ID.match(text) or (codes and _CODE.match(text)) else REMOVED


def scrub_event(event: Any, hint: Any = None) -> Any:
    """`before_send`: what may leave the worker."""
    for key in ("request", "user", "server_name", "modules"):
        event.pop(key, None)
    entry = event.get("logentry")
    if isinstance(entry, dict):
        params = entry.get("params")
        if isinstance(params, tuple | list):
            entry["params"] = [_param(value) for value in params]
        elif isinstance(params, dict):
            entry["params"] = {key: _param(value) for key, value in params.items()}
        else:
            entry["params"] = []
        template = mask(str(entry.get("message") or ""))
        entry["message"] = template
        try:
            entry["formatted"] = template % tuple(entry["params"]) if isinstance(entry["params"], list) else template
        except (TypeError, ValueError):
            entry["formatted"] = template
    if "message" in event and isinstance(event["message"], str):
        event["message"] = mask(event["message"])
    for section in ("exception", "threads"):
        values = event.get(section)
        for item in values.get("values") or [] if isinstance(values, dict) else []:
            if section == "exception" and item.get("value"):
                item["value"] = REMOVED
            for frame in (item.get("stacktrace") or {}).get("frames") or []:
                frame.pop("vars", None)
    extra = event.get("extra")
    kept = {key: _param(value, codes=True) for key, value in extra.items() if key in KEPT_EXTRA} if isinstance(extra, dict) else {}
    event["extra"] = kept
    tags = event.get("tags")
    tags = tags if isinstance(tags, dict) else {}
    tags.update({key: kept[key] for key in ("jobId", "jobType") if kept.get(key) not in (None, REMOVED)})
    event["tags"] = tags
    event.pop("breadcrumbs", None)
    return event


def scrub_breadcrumb(crumb: Any, hint: Any = None) -> Any:
    """`before_breadcrumb`: none are kept (a log breadcrumb is a formatted line, which may quote the model)."""
    return None


def init(component: str) -> bool:
    """Starts error tracking in this process when `BOQLET_SENTRY_DSN` is set; returns whether it did. A missing SDK
    or a bad DSN logs a warning and leaves the worker running as before."""
    global _enabled
    dsn = (os.environ.get(DSN_ENV) or "").strip()
    if not dsn:
        return False
    if _enabled:
        return True
    try:
        import sentry_sdk
        from sentry_sdk.integrations.dedupe import DedupeIntegration
        from sentry_sdk.integrations.excepthook import ExcepthookIntegration
        from sentry_sdk.integrations.logging import LoggingIntegration
    except ImportError:
        LOG.warning("%s is set but sentry-sdk is not installed; errors are not tracked", DSN_ENV)
        return False
    options: dict[str, Any] = {
        "environment": (os.environ.get("BOQLET_SENTRY_ENVIRONMENT") or "production").strip(),
        "release": (os.environ.get("BOQLET_SENTRY_RELEASE") or "").strip() or None,
        "sample_rate": _sample_rate(os.environ.get("BOQLET_SENTRY_SAMPLE_RATE")),
        # Only what is listed: ERROR lines as events (no breadcrumbs, no Sentry logs), uncaught exceptions.
        "default_integrations": False,
        "auto_enabling_integrations": False,
        "integrations": [LoggingIntegration(level=None, event_level=logging.ERROR, breadcrumb_level=None),
                         ExcepthookIntegration(), DedupeIntegration()],
        "data_collection": {"user_info": False, "http_bodies": [], "cookies": {"mode": "off"},
                            "url_query_params": {"mode": "off"}, "stack_frame_variables": False,
                            "database_query_data": False, "queues": False},
        "max_request_body_size": "never",
        "attach_stacktrace": False,
        "before_send": scrub_event,
        "before_breadcrumb": scrub_breadcrumb,
        "in_app_include": ["ifc_boq"],
    }
    try:
        sentry_sdk.init(dsn=dsn, **options)
        sentry_sdk.set_tag("component", component)
    except Exception as failure:            # an optional service never stops the worker
        LOG.warning("Error tracking could not start (%s); errors are not tracked", type(failure).__name__)
        return False
    _enabled = True
    return True


def flush(timeout: float = 2.0) -> None:
    """Sends what is queued; a job's process exits without the interpreter's exit hooks."""
    if not _enabled:
        return
    try:
        import sentry_sdk
        sentry_sdk.flush(timeout=timeout)
    except Exception:                       # never fail a job over error tracking
        pass
