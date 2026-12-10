"""Line-level decisions applied by the engine."""
from __future__ import annotations

from collections.abc import Collection
from typing import Any

from .expr import fmt
from .log import CalcLog

#: How far the engine's quantity may move from its value at the edit before the edit is "stale" (review D-36, BR-09):
#: 0.5 % of that value, and never less than this absolute amount.
STALE_SHARE = 0.005
STALE_FLOOR = 1e-6


def from_decisions(decisions: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    overrides: dict[str, dict[str, Any]] = {}
    for decision in decisions:
        prefix, _, key = decision["questionId"].partition(":")
        if prefix != "override":
            continue
        edit = decision["answer"]
        if not key or not isinstance(edit, dict):
            raise ValueError("A line override needs a line key and an edit object")
        if "unit" in edit and ("quantity" not in edit or not edit["unit"].strip()):
            raise ValueError("Changing the line unit requires a quantity and a non-empty unit")
        if ("quantity" in edit or edit.get("excluded")) and not (edit.get("reason") or "").strip():
            raise ValueError("Changing a quantity or excluding a line requires a reason")
        overrides[key] = edit
    return overrides


def apply_quantity(line: dict[str, Any], edit: dict[str, Any]) -> None:
    if "quantity" in edit:
        line["overridden"] = {"fields": ["quantity"], "engineQuantity": line["quantity"], "quantity": edit["quantity"]}
        line["quantity"] = edit["quantity"]


def _moved(at: float | None, now: float | None) -> bool:
    if at is None or now is None:
        return (at is None) != (now is None)
    return bool(abs(now - at) > max(STALE_FLOOR, STALE_SHARE * abs(at)))


def stale_question_id(key: str, now: float | None) -> str:
    """Deterministic (rule 9): the line and the engine value the answer was given for, so "keep" holds until it moves."""
    return f"stale_override:{key}:{'none' if now is None else format(round(now, 6), 'g')}"


def _stale(line: dict[str, Any], edit: dict[str, Any], details: dict[str, Any],
           answered: Collection[str]) -> dict[str, Any] | None:
    """Review D-36: a quantity edit whose engine value moved since the edit, unless someone said the edit still holds."""
    if "quantity" not in details.get("fields", ()) or "engineQuantityAtEdit" not in edit:
        return None
    at, now = edit["engineQuantityAtEdit"], details.get("engineQuantity")
    details["engineQuantityAtEdit"] = at
    if not _moved(at, now):
        return None
    qid = stale_question_id(line["key"], now)
    if qid in answered:
        return None
    details["stale"] = True
    def shown(v: float | None) -> str:
        return "none" if v is None else f"{fmt(v)} {line['unit']}"
    edited = details.get("quantity")
    return {"id": qid, "kind": "stale_override", "blocking": False, "code": "question.stale_override",
            "params": {"lineKey": line["key"], "description": line["description"], "unit": line["unit"],
                       "atEdit": at, "now": now, "edited": edited},
            "message": (f"The model changed under the edit of '{line['description']}': the engine gave {shown(at)} when it "
                        f"was edited and gives {shown(now)} now. The edit ({shown(edited)}) still applies."),
            "answer": {"kind": "choice", "options": [{"value": "keep", "label": "Keep the edit"}]}}


QUANTITY_EDITED = "quantity edited: "


def edit_summary(details: dict[str, Any], unit: str, decimal: str = ".") -> str:
    """The note an edited line carries. `decimal`: the firm's decimal mark, for a file written for it (an export:
    QA BUG-080); the run's own note keeps the point."""
    fields = details["fields"]
    if "quantity" not in fields:
        return f"edited {', '.join(fields)}"

    def number(value: float | None) -> str:
        return fmt(value).replace(".", decimal) if value is not None else "to confirm"
    old, new = number(details["engineQuantity"]), number(details["quantity"])
    if "unit" in fields:                     # a unit edit: say from what to what (TF-108)
        old, new = f"{old} {details['engineUnit']}", f"{new} {unit}"
    return f"{QUANTITY_EDITED}{old} → {new}"


def line_notes(line: dict[str, Any], number_format: dict[str, Any] | None) -> list[str]:
    """A line's notes for a file written in the firm's number format: the edit note's numbers take its decimal mark,
    as the quantity cells beside it do (QA BUG-080). Every other note is as the run wrote it."""
    notes: list[str] = line.get("notes", [])
    decimal = (number_format or {}).get("decimal", ".")
    details = line.get("overridden") or {}
    if decimal == "." or "quantity" not in details.get("fields", ()) or "engineQuantity" not in details:
        return notes
    return [edit_summary(details, line["unit"], decimal) if note.startswith(QUANTITY_EDITED) else note for note in notes]


def _finish(line: dict[str, Any], edit: dict[str, Any], log: CalcLog) -> None:
    details = line.get("overridden", {})
    fields = details.setdefault("fields", [])
    for field in ("unit", "description"):
        if field in edit:
            fields.append(field)
            details["engine" + field.capitalize()] = line[field]
            line[field] = edit[field]
    if details.get("engineCodes"):
        fields.append("codes")
    if edit.get("excluded"):
        fields.append("excluded")
        line["excluded"] = True
    if not fields:
        return
    if edit.get("reason"):
        details["reason"] = edit["reason"]
    line["overridden"] = details
    summary = edit_summary(details, line["unit"])
    line["notes"] = [*line["notes"], summary]
    reason = f" ({edit['reason']})" if edit.get("reason") else ""
    log.info("decision", f"{line['description']}: {summary}{reason}", ruleId=line["ruleId"], lineKey=line["key"],
             code="log.decision.line_override", params={"description": line["description"], **details})


def apply_final(lines: list[dict[str, Any]], overrides: dict[str, dict[str, Any]], log: CalcLog,
                answered: Collection[str] = ()) -> list[dict[str, Any]]:
    """The edits' last step, and their questions: an edit whose line is gone (`orphan_override`) and a quantity edit
    whose engine value moved since the edit (`stale_override`, review D-36). `answered`: the question ids decided."""
    remaining = set(overrides)
    stale: list[dict[str, Any]] = []
    for line in lines:
        if line["key"] in remaining:
            _finish(line, overrides[line["key"]], log)
            question = _stale(line, overrides[line["key"]], line.get("overridden", {}), answered)
            if question:
                stale.append(question)
            remaining.remove(line["key"])
    return stale + [
        {"id": "orphan:" + key, "kind": "orphan_override", "blocking": False,
         "code": "question.orphan_override", "params": {"lineKey": key, "description": _named(key, overrides[key])},
         "message": f"The edit for '{_named(key, overrides[key])}' has no matching line in this run.",
         "answer": {"kind": "choice", "options": [{"value": "dismiss", "label": "Dismiss"}]}}
        for key in sorted(remaining)
    ]


def _named(key: str, edit: dict[str, Any]) -> str:
    """How an edit whose line is gone is named (QA BUG-076): as the sheet named the line, by the edit's own
    description or the line's description when the edit was made (`descriptionAtEdit`, kept by the backend). An
    edit that has neither (made on a key no run had) is named by its key. The question's id is the key's either way."""
    return edit.get("description") or edit.get("descriptionAtEdit") or key
