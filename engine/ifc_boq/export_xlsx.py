"""
export_xlsx.py - BoqResult -> Excel workbook.

Sheets
  BoQ          priced-bill layout grouped by the first classification system; Rate is an
               input column (filled from `meta.rates` when a module sends them, D-60), Amount and
               subtotals are live formulas
  Calculation  every line with the formula, parameters and each element's contribution
  Lines        flat table of all lines with codes in every system (for filtering / pivots)
  Log          the calculation log
  Questions    open questions, warnings and the parser's verification checks
  Inputs       model, rule set (with parameter values), dictionaries, classifications, decisions
"""
from __future__ import annotations

import io
import json
import re
from collections.abc import Callable, Iterable, Sequence
from datetime import datetime, timezone
from typing import Any, cast
from zipfile import ZIP_DEFLATED, ZipFile

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.page import PageMargins
from openpyxl.worksheet.properties import PageSetupProperties
from openpyxl.writer.excel import ExcelWriter

from .overrides import line_notes
from .sheets.boq_import import annotate
from .sheets.cell_style import indent, styled
from .trace_steps import describe as describe_step

F = "Arial"
H_FONT = Font(name=F, size=10, bold=True, color="FFFFFF")
H_FILL = PatternFill("solid", fgColor="3B2A6B")
SEC_FILL = PatternFill("solid", fgColor="E9E4F5")
SUB_FILL = PatternFill("solid", fgColor="F2F2F2")
FLAG_FILL = PatternFill("solid", fgColor="FFF2CC")
IN_FILL = PatternFill("solid", fgColor="FFFF00")
NORMAL = Font(name=F, size=10)
BOLD = Font(name=F, size=10, bold=True)
INPUT = Font(name=F, size=10, color="0000FF")
TITLE = Font(name=F, size=14, bold=True)
SMALL = Font(name=F, size=9, italic=True, color="595959")
THIN = Side(style="thin", color="D0D0D0")
BOX = Border(top=THIN, bottom=THIN, left=THIN, right=THIN)
NUM = '#,##0.00;-#,##0.00;"-"'
WRAP = Alignment(wrap_text=True, vertical="top")


WATERMARK = "Made with boqlet (Free plan)"


def _hf(text: str) -> str:
    """Text for a header or footer: "&" starts a code there (&P is the page), so the text's own is doubled."""
    return text.replace("&", "&&")


def plan_watermark(meta: dict[str, Any]) -> str | None:
    """The plan's mark for a file's printed pages (`meta.watermark`: true, or its text), or None."""
    if not meta.get("watermark"):
        return None
    return meta["watermark"] if isinstance(meta["watermark"], str) else WATERMARK


def print_setup(ws: Any, title_rows: str | None, columns: int, footer: str, watermark: str | None) -> None:
    """Review C-21 (CAS-003, QS-016): every sheet prints without page setup by hand: landscape, one page wide
    (as many pages down as it needs), its header row on every page, only the columns it shows, and a footer
    with the bill and "Page x of y". The paper size is the printer's (no country's default). The Free plan's
    watermark is the header of every printed page (PRD-026), not a cell that can be deleted."""
    ws.page_setup.orientation = "landscape"
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
    ws.page_margins = PageMargins(left=0.4, right=0.4, top=0.6, bottom=0.6, header=0.25, footer=0.25)
    ws.print_options.horizontalCentered = True
    if title_rows:
        ws.print_title_rows = title_rows
    ws.print_area = f"A1:{get_column_letter(columns)}{max(ws.max_row, 1)}"
    ws.oddFooter.left.text, ws.oddFooter.left.size = _hf(footer)[:200], 8
    ws.oddFooter.right.text, ws.oddFooter.right.size = "Page &P of &N", 8
    if watermark:
        ws.oddHeader.center.text, ws.oddHeader.center.size = _hf(watermark)[:200], 9


def _header(ws: Any, row: int, cols: list[str], widths: list[int]) -> None:
    for i, (c, w) in enumerate(zip(cols, widths), 1):
        x = ws.cell(row=row, column=i, value=c)
        x.font, x.fill, x.border = H_FONT, H_FILL, BOX
        x.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = w


def decision_note(d: dict[str, Any]) -> str:
    """A decision an element rests on, for the Calculation sheet (A-06): "per decision contradiction:...= geometry (A. Person, 2026-11-23)"."""
    who = ", ".join(x for x in (d.get("by"), (d.get("at") or "")[:10]) if x)
    return f"per decision {d['questionId']} = {json.dumps(d.get('answer'))}" + (f" ({who})" if who else "")


def to_confirm_note(c: dict[str, Any]) -> str:
    """Why a line with a quantity is yellow (review A-05): "To confirm: 2 of 3 elements measured"."""
    parts = []
    if c["measured"] < c["elements"]:
        parts.append(f"{c['measured']} of {c['elements']} elements measured")
    if c.get("questions"):
        n = len(c["questions"])
        parts.append(f"rests on {n} open question{'s' if n > 1 else ''} about the file's quantities")
    return "To confirm: " + "; ".join(parts)


# What `BoqRevision.pendingChanges` names (BoqInputs.changes in the API), in the workbook's words.
PENDING_WORDS = {
    "inputs.models": "models", "inputs.ruleSet": "rule set", "inputs.classifications": "classifications",
    "inputs.dictionaries": "dictionaries", "inputs.federation": "federation settings",
    "inputs.resolution": "resolution settings", "decisions": "answers", "adjustments": "line edits",
}


def pending_note(meta: dict[str, Any]) -> str | None:
    """Review A-41 (CAS-002): the Cover's note when the run is exported with changes waiting for the next run."""
    pending = [str(key) for key in meta.get("pendingChanges") or []]
    if not pending:
        return None
    when = f" ({meta['generatedAt']})" if meta.get("generatedAt") else ""
    return (f"Changes made after this run{when}: {', '.join(PENDING_WORDS.get(key, key) for key in pending)}. "
            "Generate the BoQ again to include them.")


def has_cover(meta: dict[str, Any]) -> bool:
    """Review C-22 (DEC-40): the issue profile always has a Cover; the working one when it has a project, a bill, a
    version label or a watermark to show. The PDF follows the workbook (review E-22)."""
    return meta.get("profile") == "issue" or bool(meta.get("project") or meta.get("boq") or meta.get("revision")
                                                  or meta.get("watermark"))


def has_calculation(meta: dict[str, Any]) -> bool:
    """The Calculation sheet (and the PDF's Calculation pages, review E-22): in the issue profile when asked; in the
    working profile always, except a public share without line detail."""
    if meta.get("profile") == "issue":
        return bool(meta.get("calculation"))
    return not (meta.get("publicShare") and not meta.get("publicLineDetail"))


AUDIT_SHEETS = ("Calculation", "Lines", "Log", "Questions", "Inputs")


def audit_sheets(meta: dict[str, Any]) -> set[str]:
    """Which of the audit sheets a workbook carries. The issue profile (review C-22, DEC-40): the Calculation when
    asked, nothing else. A public share: no Questions and no Inputs, the Log when the link shows it, the Calculation
    and the Lines with the line detail. The working workbook: all of them. A sheet a profile leaves out is not made
    (QA BUG-047: every one was written and the unwanted deleted, on a large BoQ most of the work)."""
    if meta.get("profile") == "issue":
        return {"Calculation"} if has_calculation(meta) else set()
    if meta.get("publicShare"):
        return {*(("Calculation", "Lines") if has_calculation(meta) else ()), *(("Log",) if meta.get("publicLog") else ())}
    return set(AUDIT_SHEETS)


def cover_details(meta: dict[str, Any], grouping_name: str | None, generated: str) -> list[tuple[str, Any]]:
    """The Cover's rows, empty ones left out: in the issue profile what the recipient reads (firm, client, project,
    bill, version, date, grouping, note); in the working profile what the team checks (model, run time, who saved it,
    locale, number format)."""
    label, status = meta.get("revision"), meta.get("status")
    working = status in {"working", "draft", "review", "approved"}
    left_out = pending_note(meta)
    if meta.get("profile") == "issue":
        issue_rows = [
            ("Firm", meta.get("firm")), ("Client", meta.get("client")), ("Project", meta.get("project")),
            ("Bill", meta.get("boq")), ("Version", label), ("Status", "WORKING" if working else None),
            ("Date", meta.get("date") or generated[:10]), ("Grouping", grouping_name), ("Note", meta.get("issueNote")),
            ("Not included", left_out),
        ]
        return [(name, data) for name, data in issue_rows if data]
    working_rows = [
        ("Project", meta.get("project")), ("Bill", meta.get("boq")), ("Version", label),
        ("Status", "WORKING" if working else status), ("Model", meta.get("modelName")),
        ("Grouping", grouping_name), ("Generated", meta.get("generatedAt")),
        ("Not included", left_out),
        ("Saved by", meta.get("issuedBy")), ("Saved at", meta.get("issuedAt")), ("Note", meta.get("issueNote")),
        ("Locale", meta.get("locale")), ("Number format", _number_format(meta["numberFormat"])
         if meta.get("numberFormat") else None),
    ]
    return [(name, data) for name, data in working_rows if data is not None]


def calculation_rows(lines: list[dict[str, Any]], issue: bool, decimal: str = ".") -> list[tuple[str, list[Any]]]:
    """The Calculation sheet's rows as data (the PDF prints the same, review E-22): per line ("line") its description,
    quantity, unit and formula with its parameters, then its steps ("step"), each element's contribution
    ("element": name, quantity, unit, note, GUID) and the line it is derived from ("source"). The answers an element
    rests on name internal question ids: the working profile's only."""
    rows: list[tuple[str, list[Any]]] = []
    for l in lines:
        params = ", ".join(f"{k}={json.dumps(v)}" for k, v in l["trace"].get("params", {}).items())
        rows.append(("line", [l["description"], l["quantity"], l["unit"],
                              f"{l['trace']['formula']}" + (f"   [{params}]" if params else ""), ""]))
        for item in l["trace"].get("steps", []):
            rows.append(("step", ["    " + describe_step(item, decimal), item["value"], item.get("unit"), "", ""]))
        for e in l["trace"]["elements"]:
            note = "; ".join(x for x in [e.get("note"), *(() if issue else map(decision_note, e.get("decisions") or ()))] if x)
            rows.append(("element", ["    " + (e.get("name") or e["guid"]), e["quantity"], l["unit"], note, e["guid"]]))
        if l.get("trace", {}).get("sourceLine"):
            rows.append(("source", ["    derived from line: " + l["trace"]["sourceLine"], "", "", "", ""]))
    return rows


def _row(ws: Any, row: int, values: Sequence[Any], font: Any = NORMAL, fill: Any = None, wrap_cols: tuple[int, ...] = (),
         formula_cols: tuple[int, ...] = ()) -> None:
    for i, v in enumerate(values, 1):
        x = ws.cell(row=row, column=i, value=v)
        if x.data_type == "f":
            if i in formula_cols:
                vars(ws.parent).setdefault("boqlet_formulas", set()).add((ws.title, x.coordinate))
            else:
                x.data_type = "s"
        # One style per combination, not per cell (QA BUG-047, `sheets/cell_style.py`).
        styled(x, font=font, fill=fill or None, border=BOX, alignment=WRAP if i in wrap_cols else None)


def _decimals(value: Any) -> int:
    """The decimals a quantity has (up to 6, as the sheet shows them: sheet.tsx)."""
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return 2
    text = f"{round(value, 6):.6f}".rstrip("0")
    return len(text.split(".")[1])


def _text_only(wb: Any) -> None:
    """Every formula the workbook didn't write on purpose becomes text (TF-040, security.md "no formulas
    evaluated"): openpyxl makes any string starting with "=" a formula, wherever user text lands."""
    own: set[tuple[str, str]] = getattr(wb, "boqlet_formulas", set())
    for ws in wb:
        for row in ws.iter_rows():
            for cell in row:
                if cell.data_type == "f" and (ws.title, cell.coordinate) not in own:
                    cell.data_type = "s"


def _qfmt(value: Any, decimals: int | None = None) -> str:
    """A quantity's number format with the decimals it has: 0.4 item is not "0", 12.345 m3 is not 12.35 (TF-055)."""
    d = _decimals(value) if decimals is None else decimals
    base = "#,##0" + ("." + "0" * d if d else "")
    return f'{base};-{base};"-"'


def _natural(code: str) -> list[tuple[int, int, str]]:
    """Codes in the sheet's order: digit runs compare as numbers, "2" before "10" (model.ts byCode)."""
    return [(0, int(part), "") if part.isdigit() else (1, 0, part.lower()) for part in re.findall(r"\d+|\D+", code)]


SEPARATORS = {".": "point", ",": "comma", " ": "space", "\u00a0": "space", "\u202f": "space", "'": "apostrophe", "": "none"}


def _number_format(fmt: dict[str, Any]) -> str:
    """The org's number format in words with a sample (TF-108), e.g. "1 234 567,89 (decimal comma, thousands space)"."""
    decimal, thousands = fmt.get("decimal", "."), fmt.get("thousands", "")
    sample = f"1{thousands}234{thousands}567{decimal}89"
    return f"{sample} (decimal {SEPARATORS.get(decimal, repr(decimal))}, thousands {SEPARATORS.get(thousands, repr(thousands))})"


# Built-in groupings (review C-07, DEC-58): a view of the lines without a classification, so a BoQ with no code
# list still reads in sections. The values can't be classification ids the app offers (they start with "~").
GROUP_STOREY, GROUP_RULE = "~storey", "~rule"
BUILT_IN = {GROUP_STOREY: "Storey", GROUP_RULE: "Measured as"}
# Sections a built-in grouping adds besides storeys and rules; "~" is the "none" section (Unclassified, No storey).
SEVERAL_STOREYS, MANUAL_LINES = "~several", "~manual"


class _Group:
    """A section of the BoQ sheet: one level of the grouping code's path, or a storey or a rule."""

    children: dict[str, _Group]
    lines: list[dict[str, Any]]

    def __init__(self, code: str, title: str, seq: int = 0, order: float | None = None) -> None:
        self.code, self.title, self.seq, self.children, self.lines = code, title, seq, {}, []
        self.order = order            # a storey's elevation (review E-17): storeys bottom to top

    def child(self, code: str, title: str, order: float | None = None) -> _Group:
        group = self.children.setdefault(code, _Group(code, title, len(self.children), order))
        if order is not None and (group.order is None or order < group.order):
            group.order = order
        return group

    def all_lines(self) -> list[dict[str, Any]]:
        return [*self.lines, *(line for child in self.children.values() for line in child.all_lines())]

    def sorted_children(self, grouping: str | None = None) -> list[_Group]:
        """Codes in natural order, or in their list's order when it is kept (review E-21); storeys bottom to top by
        elevation (review E-17; those without one after, in natural order); rules in the order their lines come (the rule set's order); the built-in extra sections
        ("Several storeys", "Added by hand") next to last, the "none" section last."""
        def key(g: _Group) -> tuple[bool, bool, int, bool, float, list[tuple[int, int, str]]]:
            special = g.code.startswith("~")
            return (g.code == "~", special, g.seq if grouping == GROUP_RULE else 0, g.order is None, g.order or 0.0,
                    _natural(g.code))
        return sorted(self.children.values(), key=key)


def section_path(line: dict[str, Any], grouping: str | None, primary: str | None,
                 rule_labels: dict[str, Any]) -> list[dict[str, Any]]:
    """The sections a line goes under: its code path in the grouping classification, or one storey or rule
    section for a built-in grouping (the sheet's `groupPath`, `features/boq-sheet/model.ts`). Empty: the
    "none" section."""
    if grouping == GROUP_STOREY:
        location = line.get("location") or {}
        # review D-43: elements with no storey are located by their facility part (a bridge or road part)
        storeys = location.get("storeys") or ([location["part"]] if location.get("part") else location.get("parts") or [])
        storey = location.get("storey") or (storeys[0] if len(storeys) == 1 else None)
        if storey:
            return [{"code": str(storey), "title": str(storey), "order": location.get("elevation")}]
        return [{"code": SEVERAL_STOREYS, "title": "Several storeys"}] if storeys else []
    if grouping == GROUP_RULE:
        if line.get("ruleKind") == "manual":
            return [{"code": MANUAL_LINES, "title": "Added by hand"}]
        return [{"code": line["ruleId"], "title": rule_labels.get(line["ruleId"]) or line["ruleId"]}]
    c = line["codes"].get(primary) if primary else None
    return [{"code": str(step["code"]), "title": step["title"], **({"order": step["order"]} if "order" in step else {})}
            for step in c["path"]] if c and c.get("path") else []


def _rule_labels(rule_set: dict[str, Any]) -> dict[str, Any]:
    return {rule["id"]: rule.get("label") for kind in ("items", "derived") for rule in rule_set.get(kind) or [] if rule.get("id")}


def subtotal(lines: Iterable[dict[str, Any]]) -> dict[str, Any]:
    """A group's subtotal (BR-63, the same definition as the sheet and the grouped `/lines` view): the count
    of the lines in the totals, their unit when they share one, and the sum of their quantities when they
    share a unit and at least one is measured. Excluded lines are out of all three. The workbook writes the
    sum as a SUBTOTAL formula over the same lines; this is its value. Vectors: `fixtures/subtotals.json`."""
    included = [line for line in lines if not line.get("excluded")]
    units = {line["unit"] for line in included}
    unit = next(iter(units)) if len(units) == 1 else None
    measured = [line["quantity"] for line in included if line["quantity"] is not None]
    return {"count": len(included), "unit": unit, "quantity": sum(measured) if unit is not None and measured else None}


def position_numbers(lines: list[dict[str, Any]], system: str | None, separator: str = ".") -> dict[str, str]:
    """Each line's position number, the sheet's rule (`positions.ts`, the backend's `BoqExports.numbering`): the
    line's code in the grouping system and a running number in the order given, with the code list's separator;
    lines without a code count under "0"; with no system 1, 2, 3; excluded lines get none. The API sends the
    numbers it shows (`meta.positionNumbers`); the engine's own exports (CLI, tools) number the same way."""
    out: dict[str, str] = {}
    counts: dict[str, int] = {}
    for line in lines:
        if line.get("excluded"):
            continue
        if not system:
            out[line["key"]] = str(len(out) + 1)
            continue
        code = str((line["codes"].get(system) or {}).get("code") or "0")
        counts[code] = counts.get(code, 0) + 1
        out[line["key"]] = f"{code}{separator or '.'}{counts[code]}"
    return out


def shown(line: dict[str, Any]) -> dict[str, Any]:
    """The line as the BoQ shows it (review D-09): in an imperial project its `display` unit and quantity, else as
    measured. The BoQ sheet (lines and subtotals) and the excluded lines show this; the Calculation sheet stays in
    the units lines are measured, rounded and keyed in (DEC-191), and the Lines sheet has both."""
    d = line.get("display")
    return {**line, "unit": d["unit"], "quantity": d["quantity"]} if d else line


def shown_rate(line: dict[str, Any], view: dict[str, Any], rates: dict[str, Any]) -> float | None:
    """The line's rate from `meta.rates` (a module's, per the unit the line is measured in, D-60) in the unit the row
    shows (D-09), so Amount = Quantity x Rate stays the line's amount; none without a rate or a quantity to convert by."""
    rate = rates.get(line["key"])
    if rate is None:
        return None
    value = float(rate)
    if view is line or view.get("unit") == line.get("unit"):
        return value
    if not line.get("quantity") or not view.get("quantity"):
        return None
    return cast(float, value * line["quantity"] / view["quantity"])


def _shown_decimals(line: dict[str, Any]) -> int:
    """A shown quantity's decimals: a converted one keeps at least two, or the measured line's when it has more
    (2,400 mm is 94.49 in, not 94); its cell keeps the full value, so sums stay exact."""
    if "display" not in line:
        return _decimals(line["quantity"])
    return min(_decimals(line["display"]["quantity"]), max(2, _decimals(line["quantity"])))


def _ref(position: str | None) -> int | str:
    """Review C-23 (QS-016): Ref is the item number, a number where it is one ("12"), text where it is a dotted code."""
    if position and position.isdigit() and not (len(position) > 1 and position.startswith("0")):
        return int(position)
    return position or ""


def _description(line: dict[str, Any], primary: str | None) -> str:
    if "description" in line.get("overridden", {}).get("fields", []):
        return cast(str, line["description"])
    return cast(str, line.get("codes", {}).get(primary, {}).get("text") or line["description"])


# How far the workbook is, for `export`'s `progress` (QA BUG-047). Cells are the unit: a BoQ row has 9 and, with the
# round-trip snapshot, 6 more; a Lines row about 14; the rows are made (`MAKING` of the time: a third, measured on a
# 25,000-line BoQ with every sheet) and then written to the file, sheet by sheet.
BOQ_ROW, LINES_ROW, MAKING = 15, 14, 0.35


class _Steps:
    """The share of the work done, told to `progress` each time it reaches a further whole percent."""

    def __init__(self, progress: Callable[[float], None] | None, cells: int) -> None:
        self.progress, self.cells, self.made, self.written, self.told = progress, max(cells, 1), 0, 0, 0

    def tell(self, share: float) -> None:
        percent = min(int(100 * share), 100)
        if percent > self.told:
            self.told = percent
            if self.progress:
                self.progress(percent / 100)

    def make(self, cells: int) -> None:
        self.made += cells
        self.tell(MAKING * min(self.made / self.cells, 1.0))

    def write(self, cells: int, of: int) -> None:
        self.written += cells
        self.tell(MAKING + (1 - MAKING) * min(self.written / max(of, 1), 1.0))


class _Writer(ExcelWriter):  # type: ignore[misc]
    """openpyxl's writer, telling after each sheet how many cells are in the file."""

    def __init__(self, workbook: Any, archive: ZipFile, written: Callable[[int], None]) -> None:
        super().__init__(workbook, archive)
        self._written = written

    def write_worksheet(self, ws: Any) -> None:
        super().write_worksheet(ws)
        self._written(len(ws._cells))


def _save(wb: Any, written: Callable[[int], None]) -> bytes:
    """`wb.save` into memory (the same writer, the same file), with `written` told after each sheet."""
    buf = io.BytesIO()
    wb.properties.modified = datetime.now(tz=timezone.utc).replace(tzinfo=None)
    _Writer(wb, ZipFile(buf, "w", ZIP_DEFLATED, allowZip64=True), written).save()
    return buf.getvalue()


def export(result: dict[str, Any], meta: dict[str, Any], progress: Callable[[float], None] | None = None) -> bytes:
    """The workbook's bytes. `progress`, when given, is told the share of the work done (0 to 1) as it grows, a
    whole percent at a time (a 25,000-line BoQ takes long enough for a bar to matter, QA BUG-047)."""
    wb = Workbook()
    systems = meta.get("classifications", [])          # [{id, name}]
    group_by = meta.get("groupBy")
    grouping = group_by if group_by in BUILT_IN else None
    if group_by and not grouping:
        systems = sorted(systems, key=lambda system: system["id"] != group_by)
    # Ref and the item texts always come from a classification: the grouping one, else the first (C-07).
    primary = systems[0]["id"] if systems else None
    grouping_name = BUILT_IN[grouping] if grouping else (systems[0]["name"] if systems else None)
    lines = result["lines"]
    if order := meta.get("lineOrder"):
        # The sheet's order (F06 §13, BR-28): reorders and placed manual lines live in the backend's
        # index, not in the engine result. Lines it doesn't list keep the engine's order after them (TF-049).
        rank = {key: index for index, key in enumerate(order)}
        lines = sorted(lines, key=lambda line: rank.get(line["key"], len(rank)))
    text_systems = {system for line in lines for system, code in line["codes"].items() if code.get("text")}
    # Review C-22 (DEC-40): "issue" is the workbook a firm sends: Cover, BoQ and, when asked, Calculation;
    # no Log, Questions, Inputs, Lines or internal ids. "working" (the default) is the audit workbook.
    # Both keep the hidden line keys and `_boqlet`, so either imports back.
    issue = meta.get("profile") == "issue"
    sheets = audit_sheets(meta)
    calculation = (calculation_rows(lines, issue, (meta.get("numberFormat") or {}).get("decimal", "."))
                   if "Calculation" in sheets else [])
    steps = _Steps(progress, BOQ_ROW * len(lines) + 5 * len(calculation) + (LINES_ROW * len(lines) if "Lines" in sheets else 0)
                   + (7 * len(result["log"]) if "Log" in sheets else 0))
    made = steps.make

    # ------------------------------------------------------------------ BoQ
    ws = wb.active
    ws.title = "BoQ"
    label = meta.get("revision")
    status = meta.get("status")
    working = status in {"working", "draft", "review", "approved"} if status else False
    title = meta.get("boq") or meta.get("modelName", "")
    ws["A1"] = f"Bill of Quantities - {title}" + (f" ({label})" if label else "") + (" (WORKING)" if working else "")
    ws["A1"].font = TITLE
    rule_meta = result["ruleSet"].get("meta") or {}
    left_out = pending_note(meta)
    generated = meta.get("generatedAt") or datetime.now().isoformat(timespec="seconds")
    if issue:
        ws["A2"] = (f"Grouping: {grouping_name or 'none'}  |  Date: {meta.get('date') or generated[:10]}"
                    + ("  |  Changes after this run are not included (see Cover)" if left_out else ""))
    else:
        ws["A2"] = (f"Rules: {rule_meta.get('chainLabel') or result['ruleSet']['name']}  |  "
                    f"Grouping: {grouping_name or 'none'}  |  Status: {result['status']}  |  Generated {generated}"
                    + ("  |  Changes after this run are not included (see Cover)" if left_out else ""))
    ws["A2"].font = SMALL
    ws["A3"] = "Enter rates in the yellow column. Amounts and totals are formulas. Yellow rows are flagged: quantity to be confirmed."
    ws["A3"].font = SMALL
    # The BoQ's own manual lines (the app's count), not the rule set's preliminaries (TF-108); F12's wording (TF-058).
    manual_count = sum(l["ruleId"].startswith("boq.") and not l.get("excluded") for l in lines)
    ws["A4"] = ("Quantities are taken from the models only. Work not modelled as objects is included only where "
                f"derived or added by hand ({manual_count} manual line{'' if manual_count == 1 else 's'}).")
    ws["A4"].font = SMALL
    _header(ws, 5, ["Ref", "Description", "Unit", "Quantity", "Rate", "Amount", "Source", "Notes"],
            [10, 75, 7, 12, 11, 14, 9, 30])
    ws.freeze_panes = "A6"
    # Groups nest by the grouping code's path, every level, in the sheet's numeric order (F06 §3, TF-054).
    # A built-in grouping (C-07) puts each line under its storey or its rule, one level.
    root = _Group("", "")
    rule_labels = _rule_labels(result.get("ruleSet") or {}) if grouping == GROUP_RULE else {}
    none_title = "No storey" if grouping == GROUP_STOREY else "Unclassified"
    for l in lines:
        if l.get("excluded"):
            continue
        node = root
        for step in section_path(l, grouping, primary, rule_labels) or [{"code": "~", "title": none_title}]:
            node = node.child(step["code"], step["title"], step.get("order"))
        node.lines.append(l)
    roundtrip_rows: list[tuple[int, str, str, str | None]] = []
    # Review C-23: Ref is each line's position number (the group rows keep their codes); it was the group code
    # on every line, with the number in an extra "No." column as text.
    separator = str(meta.get("separator") or next((s.get("separator") for s in systems if s["id"] == primary and s.get("separator")), "."))
    positions = meta.get("positionNumbers") or position_numbers(lines, primary, separator)
    rates = {} if issue else (meta.get("rates") or {})     # D-60: never in the workbook that goes out to be priced

    def write_line(r: int, l: dict[str, Any], section: str) -> None:
        flagged = l["quantity"] is None or bool(l.get("toConfirm"))
        notes = [*([to_confirm_note(l["toConfirm"])] if l.get("toConfirm") else []), *line_notes(l, meta.get("numberFormat"))]
        description = _description(l, primary)
        if issue:
            # The team's notes, edit reasons and the rule set's wording stay in the working workbook;
            # the recipient sees why a quantity is to be confirmed.
            notes = [to_confirm_note(l["toConfirm"])] if l.get("toConfirm") else []
        elif description != l["description"] and l["description"] not in description:
            # An item text that wraps the measured description (C-23) already says it.
            notes = [*notes, f"Measured as: {l['description']}"]
        if not issue and (measured := l.get("overridden", {}).get("engineDescription")):
            notes = [*notes, f"Measured as: {measured}"]
        if not issue and (reason := l.get("overridden", {}).get("reason")):
            if not any(reason in note for note in notes):
                notes = [*notes, "Reason: " + reason]
        view = shown(l)                     # D-09: the display unit in an imperial project; rates are per that unit
        _row(ws, r, [_ref(positions.get(l["key"])), description, view["unit"], view["quantity"], shown_rate(l, view, rates),
                     f"=IF(OR(D{r}=\"\",E{r}=\"\"),0,D{r}*E{r})", l["source"], "; ".join(notes)],
             NORMAL, FLAG_FILL if flagged else None, wrap_cols=(2, 8), formula_cols=(6,))
        styled(ws.cell(row=r, column=4), number_format=_qfmt(view["quantity"], _shown_decimals(l)))
        styled(ws.cell(row=r, column=5), fill=IN_FILL, font=INPUT, number_format=NUM)
        styled(ws.cell(row=r, column=6), number_format=NUM)
        # D-09: a row shown in a display unit records the unit the line is measured in, so the import converts back
        roundtrip_rows.append((r, l["key"], section, l["unit"] if view is not l else None))
        made(BOQ_ROW)

    def write_group(group: _Group, r: int, depth: int) -> int:
        """A section's heading, its lines, its sub-sections and its subtotal. SUBTOTAL skips the nested
        subtotals, so every level sums its lines once; the quantity only when the unit is shared, as the sheet."""
        # A built-in section has no code of its own: its Ref stays empty (the lines keep theirs).
        _row(ws, r, [group.code if group.code != "~" and not grouping else "", group.title, "", "", "", "", "", ""], BOLD, SEC_FILL)
        styled(ws.cell(row=r, column=2), alignment=indent(depth))
        r += 1
        first = r
        for l in group.lines:
            # The section a line was exported under: what the edits import compares a moved row with. Under a built-in
            # grouping there is none (a storey is no code), so only a changed Ref moves a line.
            write_line(r, l, group.code if group.code != "~" and not grouping else "")
            r += 1
        for child in group.sorted_children(grouping):
            r = write_group(child, r, depth + 1)
        members = group.all_lines()
        total = subtotal([shown(l) for l in members])     # in the units the lines show (D-09)
        # The unit only beside a sum: with nothing measured the cell would label an empty quantity.
        shared = total["unit"] if total["quantity"] is not None else None
        count = total["count"]
        _row(ws, r, ["", f"Subtotal {group.title}", shared or "", f"=SUBTOTAL(9,D{first}:D{r - 1})" if shared else "", "",
                     f"=SUBTOTAL(9,F{first}:F{r - 1})", "", f"{count} line{'' if count == 1 else 's'}"],
             BOLD, SUB_FILL, formula_cols=(4, 6))
        styled(ws.cell(row=r, column=2), alignment=indent(depth))
        if shared:
            styled(ws.cell(row=r, column=4), number_format=_qfmt(None, max(_shown_decimals(l) for l in members)))
        styled(ws.cell(row=r, column=6), number_format=NUM)
        return r + 2

    r = 6
    for group in root.sorted_children(grouping):
        r = write_group(group, r, 0)
    _row(ws, r, ["", "TOTAL", "", "", "", f"=SUBTOTAL(9,F6:F{max(r - 1, 6)})", "", ""],
         Font(name=F, size=11, bold=True), formula_cols=(6,))
    ws.cell(row=r, column=6).number_format = NUM
    if meta.get("boqId"):
        annotate(wb, str(meta["boqId"]), primary, roundtrip_rows, grouping, separator)

    if has_cover(meta):
        cover = wb.create_sheet("Cover", 0)
        cover["A1"] = "Bill of Quantities"
        cover["A1"].font = TITLE
        cover.column_dimensions["A"].width = 24
        cover.column_dimensions["B"].width = 82
        for row, (heading, value) in enumerate(cover_details(meta, grouping_name, generated), 3):
            _row(cover, row, [heading, value], wrap_cols=(2,))
        wb.active = cover

    excluded = [line for line in lines if line.get("excluded")]
    if excluded and not issue:
        we = wb.create_sheet("Excluded lines")
        _header(we, 1, ["Key", "Description", "Unit", "Quantity", "Reason"], [34, 60, 10, 14, 58])
        we.freeze_panes = "A2"
        for i, line in enumerate(excluded, start=2):
            view = shown(line)
            _row(we, i, [line["key"], line["description"], view["unit"], view["quantity"],
                         line.get("overridden", {}).get("reason")])

    # ------------------------------------------------------------------ Calculation
    if "Calculation" in sheets:
        wc = wb.create_sheet("Calculation")
        wc["A1"] = "How every quantity was calculated"
        wc["A1"].font = TITLE
        wc["A2"] = "Each line: its formula and parameters, then every element's contribution with the values used."
        wc["A2"].font = SMALL
        _header(wc, 4, ["Line / element", "Quantity", "Unit", "Formula / explanation", "Element GUID"], [60, 12, 7, 110, 26])
        wc.freeze_panes = "A5"
        r = 5
        for kind, values in calculation:
            if kind == "line":
                _row(wc, r, values, BOLD, SEC_FILL, wrap_cols=(1, 4))
                styled(wc.cell(row=r, column=2), number_format=_qfmt(values[1]))
            elif kind == "element":
                _row(wc, r, values, NORMAL, None, wrap_cols=(1, 4))
                styled(wc.cell(row=r, column=2), number_format=_qfmt(values[1]))
            else:
                _row(wc, r, values, SMALL)
            r += 1
            made(5)

    # ------------------------------------------------------------------ Lines
    if "Lines" in sheets:
        wl = wb.create_sheet("Lines")
        cols = ["Key", "Rule", "Kind", "Description", "Unit", "Quantity", "Source"]
        widths = [40, 18, 9, 60, 7, 12, 10]
        # Review D-09: the audit sheet keeps each line as measured (as the Calculation sheet and the line keys), and
        # in an imperial project adds the unit and quantity the BoQ sheet shows beside them.
        displayed = any("display" in l for l in lines)
        if displayed:
            cols[6:6] = ["Unit (shown)", "Quantity (shown)"]
            widths[6:6] = [9, 14]
        for s in systems:
            cols += [f"{s['name']} code", f"{s['name']} title"]
            widths += [12, 30]
            if s["id"] in text_systems:
                cols.append(f"{s['name']} item text")
                widths.append(50)
        cols.append("Measured as")
        widths.append(60)
        cols += ["Formula", "Elements", "Storey", "Notes"]
        widths += [50, 9, 16, 40]
        _header(wl, 1, cols, widths)
        wl.freeze_panes = "A2"
        for i, l in enumerate(lines, 2):
            vals = [l["key"], l["ruleId"], l["ruleKind"], _description(l, primary), l["unit"], l["quantity"], l["source"]]
            if displayed:
                vals[6:6] = [shown(l)["unit"], shown(l)["quantity"]]
            for s in systems:
                c = l["codes"].get(s["id"])
                vals += [c["code"] if c else "", c["title"] if c else ""]
                if s["id"] in text_systems:
                    vals.append(c.get("text", "") if c else "")
            vals.append(l.get("overridden", {}).get("engineDescription", l["description"]))
            loc = l.get("location") or {}
            vals += [l["trace"]["formula"], len(l["trace"]["elements"]), loc.get("storey") or ", ".join(loc.get("storeys", [])),
                     "; ".join([*([to_confirm_note(l["toConfirm"])] if l.get("toConfirm") else []), *line_notes(l, meta.get("numberFormat"))])]
            _row(wl, i, vals)
            styled(wl.cell(row=i, column=6), number_format=_qfmt(l["quantity"]))
            if displayed:
                styled(wl.cell(row=i, column=8), number_format=_qfmt(shown(l)["quantity"], _shown_decimals(l)))
            made(LINES_ROW)
        wl.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{len(lines) + 1}"

    # ------------------------------------------------------------------ Log
    if "Log" in sheets:
        wg = wb.create_sheet("Log")
        _header(wg, 1, ["#", "Stage", "Level", "Message", "Rule", "Line", "Element"], [6, 10, 9, 120, 18, 30, 24])
        wg.freeze_panes = "A2"
        for i, e in enumerate(result["log"], 2):
            _row(wg, i, [e["seq"], e["stage"], e["level"], e["message"], e.get("ruleId"), e.get("lineKey"), e.get("guid")],
                 NORMAL, FLAG_FILL if e["level"] == "warning" else None)
            made(7)
        wg.auto_filter.ref = f"A1:G{len(result['log']) + 1}"

    # ------------------------------------------------------------------ Questions
    if "Questions" in sheets:
        wq = wb.create_sheet("Questions")
        _header(wq, 1, ["Type", "Id / code", "Blocking", "Message", "Elements"], [16, 40, 9, 110, 10])
        r = 2
        for q in result["questions"]:
            _row(wq, r, ["question: " + q["kind"], q["id"], "yes" if q["blocking"] else "no", q["message"], len(q.get("guids") or [])],
                 NORMAL, FLAG_FILL if q["blocking"] else None, wrap_cols=(4,))
            r += 1
        for w in result["warnings"]:
            _row(wq, r, ["warning", w["code"], "", w["message"], len(w.get("guids") or [])], NORMAL, None, wrap_cols=(4,))
            r += 1
        for c in result["checks"]:
            _row(wq, r, ["check: " + c["severity"], c["code"], "", c["message"], len(c.get("elementIds") or [])], NORMAL, None, wrap_cols=(4,))
            r += 1

    # ------------------------------------------------------------------ Inputs
    if "Inputs" in sheets:
        wi = wb.create_sheet("Inputs")
        wi["A1"] = "Inputs of this run"
        wi["A1"].font = TITLE
        rs = result["ruleSet"]
        info = [("Model", meta.get("modelName")), ("Model id (sha256)", meta.get("modelId")),
                ("Rule set", f"{rs['name']} ({rs['id']} v{rs['version']})"), ("Rule set chain", rs["meta"].get("chainLabel") or rs["meta"].get("chain")),
                ("Dictionaries", ", ".join(meta.get("dictionaries", []))),
                ("Classifications", ", ".join(s["name"] for s in systems)),
                ("Decisions applied", result["stats"]["decisionsApplied"]),
                ("Elements", result["stats"]["elements"]), ("Measured", result["stats"]["measuredElements"]),
                ("Excluded", result["stats"]["excludedElements"]), ("Unmatched", result["stats"]["unmatchedElements"]),
                ("Engine time (ms)", result["stats"]["durationMs"])]
        for i, (k, v) in enumerate(info, 3):
            wi.cell(row=i, column=1, value=k).font = BOLD
            wi.cell(row=i, column=2, value=v).font = NORMAL
        r = 4 + len(info)
        _header(wi, r, ["Parameter", "Value", "Unit", "Label"], [28, 40, 8, 70])
        for name, p in rs["params"].items():
            r += 1
            _row(wi, r, [name, json.dumps(p.get("value")) if not isinstance(p.get("value"), (int, float, str)) else p.get("value"),
                         p.get("unit", ""), p.get("label", "")])
        if len(result.get("models", [])) > 1:
            r += 2
            _header(wi, r, ["Model (federation)", "Discipline", "Taken", "Of elements / left to others / duplicates / excluded / taken without owner"],
                    [28, 40, 8, 70])
            for m in result["models"]:
                r += 1
                _row(wi, r, [m["fileName"], m["discipline"], m["taken"],
                             f"{m['elements']} / {m['leftToOthers']} / {m['duplicates']} / {m['excludedByScope']} / {m['takenWithoutOwner']}"])
        if meta.get("decisions"):
            r += 2
            _header(wi, r, ["Decision (question id)", "Answer", "", ""], [28, 40, 8, 70])
            for d in meta["decisions"]:
                r += 1
                _row(wi, r, [d["questionId"], json.dumps(d.get("answer")), "", d.get("note", "")])

    watermark = plan_watermark(meta)
    footer = " · ".join(str(x) for x in (meta.get("project"), meta.get("boq"), label) if x) or str(title)
    footer += " · WORKING" if working else ""
    titles = {"BoQ": "5:5", "Calculation": "4:4", "Excluded lines": "1:1", "Lines": "1:1", "Log": "1:1", "Questions": "1:1"}
    for sheet in wb.worksheets:
        sheet.sheet_view.showGridLines = False
        # The BoQ prints Ref to Notes: its hidden line key (I) stays off the page.
        columns = 8 if sheet.title == "BoQ" else max(sheet.max_column, 1)
        print_setup(sheet, titles.get(sheet.title), columns, footer, watermark)
    _text_only(wb)
    cells = sum(len(sheet._cells) for sheet in wb.worksheets)
    return _save(wb, lambda written: steps.write(written, cells))
