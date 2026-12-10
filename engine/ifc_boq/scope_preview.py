"""scope_preview.py - what each rule of a model's scope selects, by IFC class (review E-32).

The scope dialog previews a draft `ModelScope` (run-request.schema.json) on a model version's parse: for each
`exclude` and `include` selector, how many of the model's measured elements it selects and of which classes. The
selectors are matched exactly as federation applies them (`rules.select` on the measured elements, with the
dictionaries' names), so the preview is what the next run does with the scope, before discipline ownership and the
other models decide the rest. A selector the schema refuses gets its problem instead of counts.

Measuring a parse is the slow part (seconds on a large model), so the measured elements are kept per parse and
dictionaries for the next keystrokes (a small LRU in this process). Measures nothing new: names as the dictionaries
resolve them, without a BoQ's name answers.
"""
from __future__ import annotations

import hashlib
import json
from collections import Counter, OrderedDict
from collections.abc import Callable
from threading import Lock
from typing import Any

from .log import CalcLog
from .measure import build as measure
from .names import Resolver
from .presets import scope_faults, scope_problems
from .rules import select

CACHE_SIZE = 2          # measured parses kept (a large model's elements take tens of MB)
SELECTORS_MAX = 100     # scope rules previewed at once
_cache: OrderedDict[tuple[str, str], tuple[list[dict[str, Any]], Resolver]] = OrderedDict()
_lock = Lock()


def _digest(docs: object) -> str:
    return hashlib.sha256(json.dumps(docs, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")).hexdigest()


def measured(parsed_key: str, load: Callable[[], dict[str, Any]], dictionaries: list[dict[str, Any]],
             resolution: dict[str, Any]) -> tuple[list[dict[str, Any]], Resolver]:
    """The parse's measured elements and the resolver they were measured with, from the cache or measured now.
    `load()` reads the parse (only on a miss)."""
    key = (parsed_key, _digest([dictionaries, resolution]))
    with _lock:
        hit = _cache.get(key)
        if hit is not None:
            _cache.move_to_end(key)
            return hit
    rv = Resolver(dictionaries, resolution)
    elements, _ = measure(load(), rv, CalcLog(), settings=resolution)
    entry = (elements, rv)
    with _lock:
        _cache[key] = entry
        _cache.move_to_end(key)
        while len(_cache) > CACHE_SIZE:
            _cache.popitem(last=False)
    return entry


def preview(scope: dict[str, Any], elements: list[dict[str, Any]], rv: Resolver) -> dict[str, Any]:
    """`{"elements": n, "exclude": [RulePreview], "include": [RulePreview]}`, one RulePreview per selector in order:
    `{"count", "classes": [{"ifcClass", "count"}]}` (most first, then by name), or `{"problem"}` for a selector the
    schema refuses."""
    if not isinstance(scope, dict):
        raise ValueError("scope must be an object")
    lists = {side: scope.get(side) or [] for side in ("exclude", "include")}
    if any(not isinstance(v, list) for v in lists.values()):
        raise ValueError("exclude and include must be lists")
    if sum(len(v) for v in lists.values()) > SELECTORS_MAX:
        raise ValueError(f"At most {SELECTORS_MAX} scope rules at once")
    out: dict[str, Any] = {"elements": len(elements)}
    for side, selectors in lists.items():
        rows: list[dict[str, Any]] = []
        for sel in selectors:
            problems = scope_problems({side: [sel]})
            if problems:
                # an expression that can't be read: its reason alone, the row is the rule (QA BUG-021)
                faults = scope_faults({side: [sel]})
                rows.append({"problem": faults[0]["problem"] if faults and problems[0].startswith(faults[0]["path"] + ": ") else problems[0]})
                continue
            try:
                classes = Counter(e["ifc_class"] for e in elements if select(sel, e, rv.expr))
            except Exception as exc:  # an expression the schema allows but that does not evaluate
                rows.append({"problem": str(exc)[:300] or type(exc).__name__})
                continue
            rows.append({"count": sum(classes.values()),
                         "classes": [{"ifcClass": c, "count": n} for c, n in sorted(classes.items(), key=lambda kv: (-kv[1], kv[0]))]})
        out[side] = rows
    return out
