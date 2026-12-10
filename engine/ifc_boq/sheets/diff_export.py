"""Render the stored worker change report into an Excel workbook."""
from __future__ import annotations

from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from ..export_xlsx import print_setup
from .cell_style import styled

HEAD = PatternFill("solid", fgColor="EDEAE3")
FILLS = {"added": "BFCDEE", "removed": "EDBEBD", "changed": "F8D2B8"}
SUMMARY = {
    "linesAdded": "Lines added", "linesRemoved": "Lines removed", "linesChanged": "Lines changed",
    "linesUnchanged": "Lines unchanged", "elementsAdded": "Elements added", "elementsRemoved": "Elements removed",
    "elementsChanged": "Elements changed", "questionsNew": "New questions", "questionsResolved": "Resolved questions",
    "guidChurnWarning": "GlobalId churn warning",
}


def _append(sheet: Any, row: list[Any]) -> list[Any]:
    """The values as the sheet's next row, text staying text; answers the row's cells. The rows are counted here:
    `sheet[sheet.max_row]` after an `append` looks through every cell of the sheet, twice, for every row (QA
    BUG-047: minutes for a change report of 25,000 lines)."""
    at = vars(sheet)["boqlet_rows"] = vars(sheet).get("boqlet_rows", 0) + 1
    cells = [sheet.cell(at, column, value) for column, value in enumerate(row, 1)]
    for cell in cells:
        if cell.data_type == "f":
            cell.data_type = "s"
    return cells


def _table(sheet: Any, columns: list[str], widths: list[int]) -> None:
    _append(sheet, columns)
    for cell in sheet[1]:
        cell.font = Font(bold=True)
        cell.fill = HEAD
    sheet.freeze_panes = "A2"
    for position, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(position)].width = width


def render(diff: dict[str, Any], meta: dict[str, Any]) -> bytes:
    wb = Workbook()
    summary = wb.active
    summary.title = "Summary"
    _append(summary, [meta.get("title", "BoQ change report")])
    summary["A1"].font = Font(bold=True, size=14)
    _append(summary, [meta.get("fromLabel", "Before"), meta.get("toLabel", "After")])
    for key, label in SUMMARY.items():
        _append(summary, [label, diff["summary"][key]])
    _append(summary, ["Inputs changed", ", ".join(diff["summary"]["inputsChanged"])])
    summary.column_dimensions["A"].width = 34
    summary.column_dimensions["B"].width = 60

    lines = wb.create_sheet("Lines")
    _table(lines, ["Group", "Line key", "Description", "Unit", "Change", "Before", "After", "Delta", "Delta %", "Causes",
                   "Engine before", "Engine after"],
           [28, 40, 48, 8, 10, 14, 14, 14, 10, 40, 14, 14])
    group_by = meta.get("groupBy")
    fills = {change: PatternFill("solid", fgColor=colour) for change, colour in FILLS.items()}
    for line in diff["lines"]:
        before, after = line.get("before") or {}, line.get("after") or {}
        shown = after or before
        group = shown.get("codes", {}).get(group_by, {}).get("path", [])
        cells = _append(lines, [" / ".join(node["title"] for node in group), line["lineKey"], shown["description"],
                                shown["unit"], line["change"], before.get("quantity"), after.get("quantity"),
                                line["delta"], line["deltaPct"], ", ".join(line["causes"]),
                                # an edited quantity: the engine's value under the edit (BR-09)
                                before.get("engineQuantity"), after.get("engineQuantity")])
        styled(cells[4], fill=fills[line["change"]])
        for cell in (*cells[5:9], *cells[10:12]):
            styled(cell, number_format="#,##0.000")
    lines.auto_filter.ref = lines.dimensions

    elements = wb.create_sheet("Elements")
    _table(elements, ["GlobalId", "Model", "Change", "Changed fields", "Lines affected"], [26, 28, 10, 36, 60])
    for element in diff["elements"]:
        cells = _append(elements, [element["guid"], element["model"], element["change"], ", ".join(element["fields"]),
                                   ", ".join(element["lineKeys"])])
        styled(cells[2], fill=fills[element["change"]])
    elements.auto_filter.ref = elements.dimensions
    # Review E-12 (N-54): the change report is sent to clients, so it prints as the BoQ workbook does (C-21):
    # landscape, one page wide, its header row on every page, a footer naming the report and the two versions.
    footer = " · ".join(str(x) for x in (meta.get("title", "BoQ change report"),
                                         f"{meta.get('fromLabel', 'Before')} → {meta.get('toLabel', 'After')}"))
    for sheet, titles in ((summary, None), (lines, "1:1"), (elements, "1:1")):
        print_setup(sheet, titles, max(sheet.max_column, 1), footer, None)
    output = BytesIO()
    wb.save(output)
    return output.getvalue()
