"""Workbook round-trip metadata and read-only proposals for edits from Excel."""
from __future__ import annotations

import json
import math
import re
from collections.abc import Sequence
from contextlib import closing
from hashlib import sha256
from typing import Any
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

from openpyxl.styles import Protection
from openpyxl.utils.exceptions import InvalidFileException

from ..units import DIMENSION, PER_SI, unit_of
from .cell_style import styled
from .xlsx_guard import JOB_LIMIT, UNCACHED, WorkbookRefused, open_workbook, uncached_formulas

UNLOCKED = Protection(locked=False)
KEY_COL = 9  # I, after Ref, Description, Unit, Quantity, Rate, Amount, Source, Notes
FIRST = 6
COLS = {"ref": "A", "description": "B", "unit": "C", "quantity": "D"}
Report = dict[str, list[dict[str, Any]]]


def annotate(wb: Any, boq_id: str, primary: str | None, rows: Sequence[Sequence[Any]], grouping: str | None = None,
             separator: str | None = None) -> None:
    ws = wb["BoQ"]
    ws.cell(row=FIRST - 1, column=KEY_COL, value="Line key")
    snap = wb.create_sheet("_boqlet")
    # `grouping`: a built-in grouping (by storey or rule, review C-07), whose section rows carry no code.
    # `refs positions` (review C-23): a line's Ref is its position number (code, separator, number), not its code.
    snap.append(["boqId", boq_id, "primary", primary or "", *(["grouping", grouping] if grouping else []),
                 *(["refs", "positions", "separator", separator] if separator is not None else [])])
    # Review D-09: in an imperial project the BoQ sheet shows lines in their display unit; each such row records the
    # unit its line is measured in ("measuredUnit"), and an edited quantity is read back into it. A workbook whose
    # rows all show their own unit (any metric one) has no such column, as before.
    shown = any(len(row) > 3 and row[3] for row in rows)
    snap.append(["key", "ref", "description", "unit", "quantity", "top", *(["measuredUnit"] if shown else [])])
    # QA BUG-047: the snapshot's rows are numbered here. `snap[snap.max_row]` after each `append` looked through
    # every cell of the sheet twice (the last row, the last column) for every line: minutes at 25,000 lines.
    for at, (row, key, top, *measured) in enumerate(rows, 3):
        ws.cell(row, KEY_COL, key).data_type = "s"
        cells = [ws.cell(row, column) for column in range(1, 6)]
        values = [key, *(cell.value for cell in cells[:4]), top,
                  *([measured[0] if measured else None] if shown else [])]
        for column, value in enumerate(values, 1):
            if snap.cell(at, column, value).data_type == "f":
                snap.cell(at, column).data_type = "s"
        for cell in cells:
            styled(cell, protection=UNLOCKED)
    ws.column_dimensions["I"].hidden = True
    ws.protection.sheet = True
    ws.protection.insertRows = False
    ws.protection.deleteRows = False
    ws.protection.sort = False
    snap.sheet_state = "veryHidden"


SPACES = (" ", "\u00a0", "\u202f", "\u2009")
GROUPED = re.compile(r"[+-]?\d{1,3}(?:[.,]\d{3})+")


def parse_number(v: Any, number_format: dict[str, Any] | None = None) -> tuple[float | None, str | None]:
    """A quantity a person typed (review A-30, ENG-018): (value, None), or (None, why not). Number cells are taken as
    they are. Text is read with the firm's separators (`OrgSettings.numberFormat`, sent by the API): "1,234" is
    1234 where "," separates thousands and 1.234 where it is the decimal mark; a thousands mark that does not
    group three digits, or the other separator, is refused rather than guessed. Without a format, text with both
    separators, or one separator before exactly three digits ("1,234": 1234 or 1.234?), is refused."""
    if v is None or v == "":
        return None, None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return (float(v), None) if math.isfinite(v) else (None, f"\"{v}\" is not a number.")
    s = str(v).strip()
    for space in SPACES:
        s = s.replace(space, "")
    if number_format and number_format.get("decimal") in (".", ","):
        dec = number_format["decimal"]
        thousands = number_format.get("thousands")
        other = "," if dec == "." else "."
        if thousands == "'":
            s = s.replace("'", "")
        if thousands == other:
            whole, _, fraction = s.partition(dec)
            groups = whole.lstrip("+-").split(other)
            if other in fraction or (len(groups) > 1 and (not 1 <= len(groups[0]) <= 3 or any(len(g) != 3 for g in groups[1:]))):
                return None, (f"\"{v}\" is not a number in this firm's format (\"{other}\" groups thousands, "
                              f"\"{dec}\" is the decimal mark).")
            s = s.replace(other, "")
        elif other in s:
            return None, f"\"{v}\": the decimal mark is \"{dec}\" in this firm's numbers, not \"{other}\"."
        s = s.replace(dec, ".")
    else:
        if "," in s and "." in s or GROUPED.fullmatch(s):
            return None, (f"\"{v}\" could be read two ways (thousands or decimals); type it as a number cell or "
                          f"without a thousands mark.")
        s = s.replace(",", ".")
    try:
        parsed = float(s)
    except (ValueError, OverflowError):
        return None, f"\"{v}\" is not a number."
    return (parsed, None) if math.isfinite(parsed) else (None, f"\"{v}\" is not a number.")


QUANTITY_LIMIT = 1e12      # the API's bound when the edits are applied (Adjustments.QUANTITY_LIMIT, QA BUG-073)


def quantity_problem(v: Any, q: float | None) -> str | None:
    """The bounds the apply holds for a typed quantity (QA BUG-116): zero or more, and below 10^12. The preview says
    so on the row; the apply would refuse the whole batch."""
    if q is not None and q < 0:
        return f"\"{v}\": enter a quantity of zero or more."
    if q is not None and q >= QUANTITY_LIMIT:
        return f"\"{v}\": enter a number below 1,000,000,000,000."
    return None


def parse_quantity(v: Any, number_format: dict[str, Any] | None = None) -> tuple[float | None, str | None]:
    """`parse_number` with `quantity_problem`: a new row's quantity."""
    q, why = parse_number(v, number_format)
    why = why or quantity_problem(v, q)
    return (None, why) if why else (q, None)


def number(v: Any) -> tuple[float | None, bool]:
    """A value boqlet itself wrote into the workbook's hidden snapshot (a number; text from older exports)."""
    if v is None or v == "":
        return None, True
    try:
        parsed = float(str(v).replace(" ", "").replace(" ", "").replace(",", "."))
        if math.isfinite(parsed):
            return parsed, True
    except (ValueError, OverflowError):
        pass
    return None, False


def read(src: bytes, info: dict[str, Any]) -> Report:
    report: Report = {"overrides": [], "manualItems": [], "problems": []}
    try:
        with closing(open_workbook(src, JOB_LIMIT)) as wb:
            return _read(wb, info, report)
    except WorkbookRefused as exc:
        return {"overrides": [], "manualItems": [], "problems": [{"row": 0, "message": str(exc)}]}
    except (BadZipFile, InvalidFileException, ParseError, ValueError, KeyError, IndexError, OSError):
        return {"overrides": [], "manualItems": [], "problems": [{"row": 0, "message": "This file is not an Excel workbook."}]}




def _as_measured(q: float, was: dict[str, Any], line: dict[str, Any]) -> float:
    """A quantity typed in the unit its row showed, in the line's own (review D-09): an imperial project's BoQ sheet
    shows a line in its display unit (ft2 for a line measured in m2) and records the measured unit in `_boqlet`; the
    edit is stored in the line's unit, the inverse of `units.display` (exact via PER_SI, 6 decimals as a line).
    A row that showed its own unit (no measured unit recorded: every metric workbook) is taken as typed, as before."""
    shown, measured = str(was["unit"]).strip(), str(was.get("measuredUnit") or "").strip()
    own = line.get("unit") or measured            # the line's unit now: an edit since the export moved it
    if not measured or shown == own or own not in PER_SI or shown not in PER_SI or DIMENSION[shown] != DIMENSION[own]:
        return q
    return round(float(q * PER_SI[own] / PER_SI[shown]), 6)


def position_code(ref: str, separator: str) -> str | None:
    """The code part of a position number "<code><separator><digits>" ("C.02.3" -> "C.02"), or None. The same
    answer `re.fullmatch("(.+)" + re.escape(separator) + r"\\d+", ref)` gave, found in linear time (review G-047):
    the separator comes from the uploaded workbook, and that pattern backtracked quadratically ("1" * 32,767 + "x"
    with separator "1" took 10 s per row). The last separator that leaves digits only after it and no line break
    before it wins, as the greedy group did; digits are Unicode decimals, as `\\d` matched."""
    n, width = len(ref), len(separator)
    digits = n                                   # where the run of decimals at the end starts
    while digits > 0 and ref[digits - 1].isdecimal():
        digits -= 1
    at = ref.rfind(separator, 1, n - 1)          # a code of one character or more, a digit or more after it
    newline = ref.find("\n")                     # `.` stops at a line break: the code can't hold one
    if at != -1 and newline != -1 and newline < at:
        at = ref.rfind(separator, 1, min(n - 1, newline + width))
    if at == -1 or at + width < digits:
        return None
    return ref[:at]


def _problem(report: Report, row: int, column: str, message: str) -> None:
    report["problems"].append({"sheet": "BoQ", "row": row, "column": column, "message": message})


def _unit(report: Report, row: int, text: str) -> str | None:
    """The registry unit a typed unit cell means ("m²" -> "m2"), or None with a problem on its row: a line's unit is
    one of the unit registry's (review A-28), as the sheet and the API take it (QA BUG-031)."""
    unit = unit_of(text)
    if unit is None:
        _problem(report, row, COLS["unit"], f"\"{text}\" is not a unit boqlet knows." if text else "The row needs a unit.")
    return unit


def _read(wb: Any, info: dict[str, Any], report: Report) -> Report:
    if "BoQ" not in wb.sheetnames or "_boqlet" not in wb.sheetnames:
        report["problems"].append({"row": 0, "message": "This workbook wasn't exported from boqlet (its BoQ sheet or line keys are missing)."})
        return report
    snap = wb["_boqlet"]
    head = next(snap.iter_rows(min_row=1, max_row=1, max_col=10, values_only=True), [None] * 10)
    head = [*head, *[None] * (10 - len(head))]
    if head[0] != "boqId" or str(head[1] or "") != info["boqId"]:
        report["problems"].append({"sheet": "BoQ", "row": 0, "message": "This workbook was exported from another BoQ."})
        return report
    primary = head[3] or info.get("primary")
    # Exported grouped by storey or rule (review C-07): a row without a key, unit and quantity is a section
    # heading, and a section is no code, so only a changed Ref moves a line.
    built_in = head[4] == "grouping" and bool(head[5])
    options = {str(head[i]): head[i + 1] for i in range(4, len(head) - 1, 2) if head[i]}
    position_refs = options.get("refs") == "positions"
    separator = str(options.get("separator") or ".")
    ws = wb["BoQ"]
    if any(sheet.max_row is None or sheet.max_row > 250_000 for sheet in (ws, snap)):
        report["problems"].append({"sheet": "BoQ", "row": 0, "message": "The workbook exceeds the maximum row count."})
        return report
    exported: dict[str, dict[str, Any]] = {}
    for row in snap.iter_rows(min_row=3, max_col=7, values_only=True):
        if row[0]:
            exported[str(row[0])] = {"ref": row[1] or "", "description": row[2] or "", "unit": row[3] or "", "quantity": row[4], "top": row[5] or "",
                                     "measuredUnit": (row[6] if len(row) > 6 else None) or ""}
    current = {line["key"]: line for line in info["lines"]}
    # The section rows the export writes: each level of the grouping code's path, and "Unclassified".
    headings = {("", "Unclassified")}
    for line in info["lines"]:
        for node in ((line.get("codes") or {}).get(primary) or {}).get("path", []) if primary else []:
            headings.add((str(node["code"]).strip(), str(node["title"]).strip()))
    # The grouping code list's codes, when the caller sends them: a Ref outside it is that row's problem.
    known = set(info["codes"]) if info.get("codes") is not None else None
    sections = {code for code, _ in headings if code}

    def section_of(ref_s: str, exported_ref: str | None = None) -> str:
        """The code a Ref names. A workbook whose Ref holds position numbers (review C-23) names the section by the
        number's code ("C.02.3" -> "C.02", "0.4" -> none); a Ref that is a code itself stays one, as before. A line's
        Ref typed with fewer or more separators than its position had ("B.99" for "B.02.1") is a code typed in."""
        if not position_refs or not ref_s or (known is not None and ref_s in known) or ref_s in sections:
            return ref_s
        if exported_ref is not None and ref_s.count(separator) != exported_ref.count(separator):
            return ref_s
        code = position_code(ref_s, separator)
        if code == "0" and (known is None or "0" not in known):
            return ""
        if code is not None and (known is None or code in known or code in sections):
            return code
        return ref_s

    ids: dict[str, int] = {}
    seen = set()
    heading = ""
    # A formula typed into a read column without a saved value reads as empty: report it, skip the row (TF-177).
    # The export's own subtotal formulas (quantity and amount, TF-054) are not edits.
    blank: dict[int, list[str]] = {}
    for _, row, column in uncached_formulas(wb, sheets={"BoQ"}, columns={*COLS.values(), "I"}, limit=1000):
        blank.setdefault(row, []).append(column)
    for r, row in enumerate(ws.iter_rows(min_row=FIRST, max_col=KEY_COL, values_only=True), FIRST):
        if r in blank:
            label = str(row[1] or "").strip()
            if not row[KEY_COL - 1] and (label.startswith("Subtotal") or label == "TOTAL"):
                continue
            for column in blank[r]:
                _problem(report, r, column, UNCACHED)
            seen.add(str(row[KEY_COL - 1] or ""))      # a line on such a row is not proposed as excluded either
            continue
        ref, desc, unit, qty = row[:4]
        key = row[KEY_COL - 1]
        desc_s = str(desc or "").strip()
        if key and not any(v not in (None, "") for v in (ref, desc, unit, qty)):
            continue
        if not key:
            if not any(v not in (None, "") for v in (ref, desc, unit, qty)):
                continue
            if desc_s.startswith("Subtotal") or desc_s == "TOTAL":
                continue
            ref_s = str(ref or "").strip()
            if qty in (None, "") and not unit:
                if built_in and not ref_s:
                    heading = ""
                elif (ref_s, desc_s) in headings or (known is not None and ref_s in known):
                    heading = ref_s
                else:
                    _problem(report, r, COLS["unit"], "A new row needs a unit (and a quantity, or leave that empty to confirm later).")
                continue
            q, why = parse_quantity(qty, info.get("numberFormat"))
            if why:
                _problem(report, r, COLS["quantity"], why)
                continue
            if not desc_s:
                _problem(report, r, COLS["description"], "A new row needs a description.")
                continue
            code = section_of(ref_s) or heading
            if primary and ref_s and known is not None and code not in known:
                _problem(report, r, COLS["ref"], f"\"{ref_s}\" is not a code of the grouping classification.")
                continue
            unit_s = _unit(report, r, str(unit or "item").strip())
            if unit_s is None:
                continue
            # The id comes from the row's content, so another workbook's new row on the same row number can't
            # collide with it (TF-051); a repeat of the same row in one file gets a suffix.
            base = "xlsx-" + sha256(json.dumps([desc_s, unit_s, q, code], ensure_ascii=False).encode("utf-8")).hexdigest()[:12]
            ids[base] = ids.get(base, 0) + 1
            item = {"id": base if ids[base] == 1 else f"{base}-{ids[base]}", "kind": "other", "description": desc_s,
                    "unit": unit_s, **({"quantity": q} if q is not None else {})}
            report["manualItems"].append({"item": {"item": item, **({"codes": {primary: code}} if primary and code else {})}, "row": r})
            continue
        key = str(key)
        if key not in current or key not in exported:
            _problem(report, r, "I", "This line isn't in this BoQ any more.")
            continue
        if key in seen:
            _problem(report, r, "I", "This line key appears more than once.")
            continue
        seen.add(key)
        was = exported[key]
        edit: dict[str, Any] = {"lineKey": key}
        changes = []
        q, why = parse_number(qty, info.get("numberFormat"))
        if why:
            _problem(report, r, COLS["quantity"], why)
            continue
        before, _ = number(was["quantity"])
        if (q is None) != (before is None) or (q is not None and before is not None and abs(q - before) > 1e-9):
            if why := quantity_problem(qty, q):         # only a typed quantity: the row's own is the engine's
                _problem(report, r, COLS["quantity"], why)
                continue
            edit["quantity"] = q
            changes.append("quantity")
        if desc_s != str(was["description"]).strip():
            edit["description"] = desc_s
            changes.append("description")
        unit_s = str(unit or "").strip()
        if unit_s != str(was["unit"]).strip():
            unit_s = _unit(report, r, unit_s)
            if unit_s is None:
                continue
        if unit_s != str(was["unit"]).strip():
            edit["unit"] = unit_s
            if "quantity" not in edit:
                edit["quantity"] = q
            changes.append("unit")
        elif "quantity" in edit and q is not None:
            edit["quantity"] = _as_measured(q, was, current[key])
        ref_s = str(ref or "").strip()
        if primary and (ref_s != str(was["ref"]).strip() or (heading and heading != str(was["top"]))):
            code = section_of(ref_s, str(was["ref"]).strip()) if ref_s != str(was["ref"]).strip() else heading
            # A position renumbered within its own section is no move.
            if code and code == str((((current[key].get("codes") or {}).get(primary)) or {}).get("code") or ""):
                code = ""
            if code and known is not None and code not in known:
                _problem(report, r, COLS["ref"], f"\"{code}\" is not a code of the grouping classification.")
            elif code:
                edit["codes"] = {primary: code}
                changes.append("moved")
        if changes:
            kind = changes[0] if len(changes) == 1 else "mixed"
            report["overrides"].append({"edit": edit, "change": kind, "row": r})
    for key in exported:
        if key not in seen and key in current and not current[key].get("excluded"):
            report["overrides"].append({"edit": {"lineKey": key, "excluded": True}, "change": "excluded"})
    return report
