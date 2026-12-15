"""PostgreSQL queue consumer. IFC work runs in a child process for each lease."""
from __future__ import annotations

import argparse
import json
import logging
import multiprocessing
import os
import signal
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from threading import Event
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

import psycopg
from psycopg.types.json import Jsonb

from . import error_tracking
from .worker import JOB_TYPES

if TYPE_CHECKING:
    from multiprocessing.connection import _ConnectionBase

LOG = logging.getLogger(__name__)
JOB_FIELDS = ("jobId", "jobType", "attempt", "jobStatus", "durationMs", "orgId")


class JsonLogFormatter(logging.Formatter):
    """One JSON object per line (`ENGINE_LOG_FORMAT=json`, pilot.md "Observability"): time,
    level, logger, message and the job fields a record carries (`extra=`), so the worker's lines join
    the API's by `jobId`."""

    def format(self, record: logging.LogRecord) -> str:
        line = {"@timestamp": self.formatTime(record, "%Y-%m-%dT%H:%M:%S") + f".{int(record.msecs):03d}Z",
                "log.level": record.levelname, "log.logger": record.name, "message": record.getMessage()}
        line.update({key: getattr(record, key) for key in JOB_FIELDS if hasattr(record, key)})
        if record.exc_info:
            line["error.stack_trace"] = self.formatException(record.exc_info)
        return json.dumps(line, ensure_ascii=False, default=str)


def configure_logging() -> None:
    handler = logging.StreamHandler()
    if os.environ.get("ENGINE_LOG_FORMAT", "").lower() == "json":
        formatter = JsonLogFormatter()
        formatter.converter = time.gmtime
        handler.setFormatter(formatter)
    else:
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    logging.basicConfig(level=logging.INFO, handlers=[handler], force=True)
HEARTBEAT_SECONDS = 3
# A new stage is reported this soon after the last report instead of at the next heartbeat, so a job that
# ends within one heartbeat still shows where it is (a warm parse of the Duplex takes about 3 s, TF-192).
STAGE_SECONDS = 0.5


def _process(envelope: dict[str, Any], send: _ConnectionBase[Any, Any]) -> None:
    os.environ.pop("ENGINE_QUEUE_DSN", None)
    from .worker import execute
    from .worker_http import storage

    def progress(stage: str, pct: float, message: str) -> None:
        send.send({"stage": stage, "pct": pct, "message": message})

    error_tracking.init("queue-job")          # the job's own process: its ERROR lines are where engine failures are
    try:
        with send:
            send.send(execute(envelope, storage(), progress))
    finally:
        error_tracking.flush()


@lru_cache(maxsize=1)
def _job_context() -> Any:
    """Each job runs in a process of its own. Spawning one imported the engine again for every job (about
    2.7 s in the engine container, more than the Duplex preview itself, TF-134). Where the platform can
    fork, a fork server that has imported the engine once starts every job: still one fresh process per job."""
    if "forkserver" in multiprocessing.get_all_start_methods():
        context = multiprocessing.get_context("forkserver")
        context.set_forkserver_preload(["ifc_boq.worker", "ifc_boq.worker_http"])
        return context
    return multiprocessing.get_context("spawn")


def _failure(envelope: dict[str, Any], code: str, message: str, retryable: bool = True) -> dict[str, Any]:
    return {"jobId": envelope["jobId"], "status": "failed",
            "error": {"code": code, "message": message, "retryable": retryable}}


def _timeout(envelope: dict[str, Any]) -> dict[str, Any]:
    """A parse over the limit is `parse_timeout`, retried once (a model that always times out isn't parsed
    three times; state-machines.md, jobs-and-worker.md); other jobs keep `engine_timeout` (TF-037)."""
    if envelope.get("type") == "parse":
        return _failure(envelope, "parse_timeout", "Parsing the model exceeded the configured time limit.",
                        retryable=int(envelope.get("attempt") or 1) < 2)
    return _failure(envelope, "engine_timeout", "The worker exceeded the configured time limit.")


def _execute(connection: psycopg.Connection[Any], worker: UUID, envelope: dict[str, Any], stopping: Event,
             timeout: float) -> None:
    context = _job_context()
    receive, send = context.Pipe(duplex=False)
    child = context.Process(target=_process, args=(envelope, send), daemon=True)
    job_id, attempt = envelope["jobId"], envelope["attempt"]
    fields = {"jobId": job_id, "jobType": envelope["type"], "attempt": attempt, "orgId": envelope.get("orgId")}
    started = time.monotonic()
    deadline = time.monotonic() + timeout
    heartbeat = 0.0
    renewed = 0.0
    stage = None
    progress = None
    result = None
    try:
        child.start()
    except Exception:                       # the job fails with a result instead of leaving the slot (G-056)
        LOG.exception("Could not start the engine process for job %s", job_id, extra=fields)
        result = _failure(envelope, "engine_process_failed", "The engine process could not be started.")
    finally:
        send.close()
    try:
        with receive:
            while result is None and not stopping.is_set():
                now = time.monotonic()
                if now >= heartbeat:
                    state = connection.execute(  # type: ignore[index]  # a SELECT of a function: always one row
                        "SELECT public.queue_renew(%s, %s::uuid, %s, %s)",
                        (worker, job_id, attempt, None if progress is None else Jsonb(progress)),
                    ).fetchone()[0]
                    if state == "lost":
                        return
                    if state == "cancel":
                        result = {"jobId": job_id, "status": "cancelled"}
                        break
                    renewed, heartbeat = now, now + HEARTBEAT_SECONDS
                    progress = None
                if now >= deadline:
                    result = _timeout(envelope)
                    break
                try:
                    update = receive.recv() if receive.poll(min(0.25, deadline - now)) else None
                except (EOFError, OSError):         # the child closed its end, or the pipe broke
                    break
                if update is None:
                    # A child that exits before it takes its end of the pipe (a spawned child unpickles it from a
                    # handle this process duplicated for it) leaves that end open here: no EOF ever comes, and the
                    # slot waited out the job's time limit (G-056). Whatever it sent before exiting is read first.
                    if child.exitcode is not None and not receive.poll():
                        LOG.warning("The engine process for job %s exited with code %s before returning a result",
                                    job_id, child.exitcode, extra=fields)
                        break
                    continue
                if "status" in update:
                    result = update
                    break
                progress = update
                if update.get("stage") != stage:
                    stage = update.get("stage")
                    heartbeat = min(heartbeat, renewed + STAGE_SECONDS)
        if stopping.is_set():
            return
        if result is None:
            result = _failure(envelope, "engine_process_failed", "The engine process exited before returning a result.")
        accepted = connection.execute(  # type: ignore[index]  # a SELECT of a function: always one row
            "SELECT public.queue_finish(%s, %s::uuid, %s, %s)", (worker, job_id, attempt, Jsonb(result)),
        ).fetchone()[0]
        took = int((time.monotonic() - started) * 1000)
        LOG.info("Job %s %s %s after %s ms", envelope["type"], job_id, result.get("status"), took,
                 extra={**fields, "jobStatus": result.get("status"), "durationMs": took})
        if not accepted:
            LOG.info("Result for job %s attempt %s no longer owns the lease", job_id, attempt, extra=fields)
    finally:
        if child.is_alive():
            child.join(0.2)
        if child.is_alive():
            child.terminate()
            child.join(2)
        if child.is_alive():
            child.kill()
            child.join()
        child.close()


def _work(dsn: str, pool: str, types: list[str], stopping: Event, timeout: float, poll_seconds: float) -> None:
    worker = uuid4()
    while not stopping.is_set():
        try:
            with psycopg.connect(dsn, autocommit=True, connect_timeout=5,
                                 options="-c statement_timeout=8000") as connection:
                while not stopping.is_set():
                    envelope = connection.execute(  # type: ignore[index]  # a SELECT of a function: always one row
                        "SELECT public.queue_claim(%s, %s, %s)", (worker, pool, types),
                    ).fetchone()[0]
                    if envelope is None:
                        stopping.wait(poll_seconds)
                    else:
                        LOG.info("Working on %s job %s (attempt %s)", envelope["type"], envelope["jobId"], envelope["attempt"],
                                 extra={"jobId": envelope["jobId"], "jobType": envelope["type"], "attempt": envelope["attempt"],
                                        "orgId": envelope.get("orgId")})
                        _execute(connection, worker, envelope, stopping, timeout)
        except (psycopg.Error, OSError) as failure:
            LOG.warning("Queue worker unavailable (%s); retrying", type(failure).__name__)
            stopping.wait(2)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pool", default=os.environ.get("ENGINE_QUEUE_POOL", "default"))
    parser.add_argument("--types", default=os.environ.get("ENGINE_QUEUE_TYPES", ",".join(sorted(JOB_TYPES))))
    parser.add_argument("--concurrency", type=int, default=os.environ.get("ENGINE_QUEUE_CONCURRENCY", "1"))
    parser.add_argument("--timeout-seconds", type=float, default=os.environ.get("ENGINE_QUEUE_JOB_TIMEOUT_SECONDS", "1800"))
    parser.add_argument("--poll-seconds", type=float, default=os.environ.get("ENGINE_QUEUE_POLL_SECONDS", "1"))
    config = parser.parse_args()
    dsn = os.environ.get("ENGINE_QUEUE_DSN")
    types = sorted(set(value.strip() for value in config.types.split(",") if value.strip()))
    if not dsn or not config.pool or not types or set(types) - JOB_TYPES:
        parser.error("Set ENGINE_QUEUE_DSN and use a valid pool and job type list.")
    if config.concurrency < 1 or config.timeout_seconds <= 0 or config.poll_seconds <= 0:
        parser.error("Concurrency, timeout and poll interval must be positive.")

    configure_logging()
    error_tracking.init("queue")
    stopping = Event()
    for name in (signal.SIGINT, signal.SIGTERM):
        signal.signal(name, lambda signum, frame: stopping.set())
    with ThreadPoolExecutor(max_workers=config.concurrency) as slots:
        tasks = [slots.submit(_work, dsn, config.pool, types, stopping, config.timeout_seconds, config.poll_seconds)
                 for _ in range(config.concurrency)]
        try:
            while not stopping.wait(0.5):
                for task in tasks:
                    if task.done():
                        task.result()
                        raise RuntimeError("A queue worker slot stopped unexpectedly.")
        finally:
            stopping.set()


if __name__ == "__main__":
    main()
