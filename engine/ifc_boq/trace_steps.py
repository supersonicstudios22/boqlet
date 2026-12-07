"""Structured quantities recorded alongside the original calculation."""
from __future__ import annotations

import json
from collections.abc import Iterable
from typing import Any

ORDER = {"start": 0, "derive": 0, "deduct": 1, "add": 2, "factor": 3, "round": 4, "edit": 5}


def slot(spec: Any) -> Any:
    return spec.get("param") if isinstance(spec, dict) else None


def step(kind: str, code: str, value: float | None, params: dict[str, Any] | None = None,
         param: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"kind": kind, "code": f"trace.{code}", "params": params or {}, "value": value}
    if param:
        out["param"] = param
    return out


def collect(line: dict[str, Any], part_steps: Iterable[dict[str, Any]], guid: str | None = None) -> None:
    """Group like contributions so a large take-off still has a compact explanation."""
    grouped = line.setdefault("_steps", {})
    for item in part_steps:
        params = item["params"]
        counts = {k: v for k, v in params.items() if k in {"count", "kept", "missing"}}
        signature = (item["kind"], item["code"], item.get("param"),
                     json.dumps({k: v for k, v in params.items() if k not in counts}, sort_keys=True))
        if signature not in grouped:
            entry = dict(item, params=dict(params), elements={})
            grouped[signature] = entry
        else:
            entry = grouped[signature]
            if item["value"] is not None:
                entry["value"] = (entry["value"] or 0) + item["value"]
            for key, value in counts.items():
                entry["params"][key] = entry["params"].get(key, 0) + value
        if guid:
            entry["elements"][guid] = None


def quantity_delta(before: float | None, after: float | None, kind: str, code: str,
                   params: dict[str, Any] | None = None, param: str | None = None) -> list[dict[str, Any]]:
    if before is None or after is None or before == after:
        return []
    return [step(kind, code, after - before, params, param)]


def finish(line: dict[str, Any]) -> None:
    measured = line.pop("_steps", {})
    trace = line["trace"]
    edit = line.get("overridden", {})
    edited = "quantity" in edit.get("fields", [])
    unit = line["unit"]
    original_unit = edit.get("engineUnit", unit)
    original = edit.get("engineQuantity") if edited else line["quantity"]
    quantity = line["quantity"]
    merged: list[dict[str, Any]] = []
    for item in sorted(measured.values(), key=lambda item: ORDER[item["kind"]]):
        if item["elements"]:
            item["elements"] = list(item["elements"])
        else:
            item.pop("elements")
        item["unit"] = original_unit
        merged.append(item)
    if original is not None:
        subtotal = sum(item["value"] or 0 for item in merged)
        if abs(original - subtotal) > 1e-7:
            merged.append(dict(step("round", "round", original - subtotal), unit=original_unit))
    if edited:
        params = {"engineQuantity": original, "quantity": quantity}
        if original_unit != unit:
            params["engineUnit"] = original_unit
        if edit.get("reason"):
            params["reason"] = edit["reason"]
        delta = None if quantity is None else quantity - (original or 0)
        merged.append(dict(step("edit", "edit.flagged" if quantity is None else "edit.quantity", delta, params), unit=unit))
    trace["steps"] = [*merged, dict(step("result", "result", quantity), unit=unit)]


def describe(item: dict[str, Any], decimal: str = ".") -> str:
    """A step in words. `decimal`: the decimal mark of the file it is written into (QA BUG-080)."""
    kind, value = item["kind"], item["value"]
    params = item["params"]
    unit = item.get("unit", "")

    def number(v: Any) -> str:
        return (f"{v:g}" if kind != "edit" else str(v)).replace(".", decimal) if isinstance(v, (int, float)) else str(v)
    amount = "quantity to be confirmed" if value is None else f"{number(value)} {unit}".strip()
    if kind == "derive":
        return f"Derived from {params.get('sourceDescription', params.get('sourceLine', 'source'))}: {amount}"
    if kind == "deduct":
        threshold = f" above {number(params['threshold'])} by {params['compareBy']}" if "threshold" in params else ""
        return f"Deduct {params['count']} {params['what']}{threshold}: {amount}"
    if kind == "edit":
        if params.get("quantity") is None:            # an edit that takes the quantity away (BUG-129: "None m2")
            return "Edited: quantity to be confirmed"
        return f"Edited quantity: {number(params.get('quantity'))} {unit}".strip()
    labels = {"start": "Starting quantity", "add": "Add", "factor": "Factor adjustment", "round": "Rounding", "result": "Result"}
    return f"{labels[kind]}: {amount}"
