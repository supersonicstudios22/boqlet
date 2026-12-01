"""log.py - the calculation log (LogEntry in packages/types/src/engine.ts)."""
from __future__ import annotations

from typing import Any


class CalcLog:
    def __init__(self) -> None:
        self.entries: list[dict[str, Any]] = []

    def add(self, stage: str, message: str, level: str = "info", *, code: str, params: dict[str, Any], **kw: Any) -> None:
        e: dict[str, Any] = {"seq": len(self.entries) + 1, "stage": stage, "level": level, "message": message,
             "code": code, "params": params}
        for k in ("ruleId", "lineKey", "guid", "data"):
            if kw.get(k) is not None:
                e[k] = kw[k]
        self.entries.append(e)

    def info(self, stage: str, message: str, **kw: Any) -> None:
        self.add(stage, message, "info", **kw)

    def detail(self, stage: str, message: str, **kw: Any) -> None:
        self.add(stage, message, "detail", **kw)

    def warn(self, stage: str, message: str, **kw: Any) -> None:
        self.add(stage, message, "warning", **kw)
