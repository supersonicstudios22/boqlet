"""
export_formats.py - the BoQ's other export formats (review D-40) behind one registry, beside the Excel workbook:

  xlsx      the workbook (export_xlsx.py; issue and working profiles, C-21/C-22)
  csv       the BoQ's lines, one row each, in the sheet's order: numbers in the firm's format (a ";" separator
            where "," is the decimal mark, so Excel opens it in columns), UTF-8 with a BOM
  pdf       the BoQ on landscape A4 pages as the workbook of the same profile (review E-22): a Cover page, the bill
            (sections, lines and subtotals) and the Calculation pages where the workbook has those sheets; a header
            (firm, project, BoQ, version, date) and "page n of m" on every page, the watermark when the plan sets one;
            in Noto Sans (data/fonts, SIL OFL 1.1), so Latin, Greek and Cyrillic text prints as text
  dimsheet  a dimension sheet for a second QS's check (QS-016): per line, each element's timesing, dimensions (its
            measured inputs) and squaring, the line's total and the elements' sum

Every format reads the same layout (`layout`): the lines in the sheet's order, grouped as the workbook groups them,
with the workbook's position numbers, shown units (D-09) and subtotals (BR-63). Only numbers the engine computed
are written; nothing here measures or rounds again (rule 4).
"""
from __future__ import annotations

import csv
import io
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from .export_xlsx import (
    BUILT_IN,
    GROUP_RULE,
    GROUP_STOREY,
    _decimals,
    _description,
    _Group,
    _rule_labels,
    _shown_decimals,
    calculation_rows,
    cover_details,
    has_calculation,
    has_cover,
    plan_watermark,
    position_numbers,
    print_setup,
    section_path,
    shown,
    subtotal,
    to_confirm_note,
)
from .export_xlsx import (
    export as export_xlsx,
)
from .overrides import line_notes


@dataclass
class Row:
    """One row of the BoQ as every format lays it out."""
    kind: str                      # "section" | "line" | "subtotal"
    depth: int
    ref: str = ""
    description: str = ""
    unit: str = ""
    quantity: float | None = None
    decimals: int = 2
    source: str = ""
    note: str = ""
    section: str = ""              # the line's sections, "B · B.01 Walls"
    line: dict[str, Any] = field(default_factory=dict)


@dataclass
class Layout:
    title: str
    header: list[str]
    rows: list[Row]
    primary: str | None
    grouping_name: str | None


def layout(result: dict[str, Any], meta: dict[str, Any]) -> Layout:
    """The BoQ sheet's rows in order: what `export_xlsx.export` writes on its BoQ sheet, as data."""
    systems = list(meta.get("classifications") or [])
    group_by = meta.get("groupBy")
    grouping = group_by if group_by in BUILT_IN else None
    if group_by and not grouping:
        systems = sorted(systems, key=lambda system: system["id"] != group_by)
    primary = systems[0]["id"] if systems else None
    grouping_name = BUILT_IN[grouping] if grouping else (systems[0]["name"] if systems else None)
    lines = list(result["lines"])
    if order := meta.get("lineOrder"):
        rank = {key: index for index, key in enumerate(order)}
        lines.sort(key=lambda line: rank.get(line["key"], len(rank)))
    root = _Group("", "")
    labels = _rule_labels(result.get("ruleSet") or {}) if grouping == GROUP_RULE else {}
    none_title = "No storey" if grouping == GROUP_STOREY else "Unclassified"
    for line in lines:
        if line.get("excluded"):
            continue
        node = root
        for step in section_path(line, grouping, primary, labels) or [{"code": "~", "title": none_title}]:
            node = node.child(step["code"], step["title"], step.get("order"))
        node.lines.append(line)
    separator = str(meta.get("separator") or next((s.get("separator") for s in systems if s["id"] == primary and s.get("separator")), "."))
    positions = meta.get("positionNumbers") or position_numbers(lines, primary, separator)
    issue = meta.get("profile") == "issue"
    rows: list[Row] = []

    def walk(group: _Group, depth: int, trail: list[str]) -> None:
        code = group.code if group.code != "~" and not grouping else ""
        name = f"{code} {group.title}".strip()
        rows.append(Row("section", depth, ref=code, description=group.title))
        here = [*trail, name]
        for line in group.lines:
            view = shown(line)
            notes = [to_confirm_note(line["toConfirm"])] if line.get("toConfirm") else []
            if not issue:
                notes += line_notes(line, meta.get("numberFormat"))
            rows.append(Row("line", depth, ref=str(positions.get(line["key"]) or ""), description=_description(line, primary),
                            unit=view["unit"], quantity=view["quantity"], decimals=_shown_decimals(line), source=line["source"],
                            note="; ".join(notes), section=" · ".join(here), line=line))
        for child in group.sorted_children(grouping):
            walk(child, depth + 1, here)
        members = group.all_lines()
        total = subtotal([shown(line) for line in members])
        rows.append(Row("subtotal", depth, description=f"Subtotal {group.title}",
                        unit=total["unit"] or "" if total["quantity"] is not None else "", quantity=total["quantity"],
                        decimals=max((_shown_decimals(line) for line in members), default=2),
                        note=f"{total['count']} line{'' if total['count'] == 1 else 's'}"))

    for group in root.sorted_children(grouping):
        walk(group, 0, [])
    label = meta.get("revision")
    title = (meta.get("boq") or meta.get("modelName") or "") + (f" ({label})" if label else "")
    head = [meta.get("firm") or "", meta.get("client") or "", meta.get("project") or "", title, meta.get("date") or ""]
    return Layout(title, [h for h in head if h], rows, primary, grouping_name)


# ---------------------------------------------------------------------------- numbers
def number_text(value: float | None, decimals: int, number_format: dict[str, Any] | None, thousands: bool = False) -> str:
    """A quantity as the firm writes it (OrgSettings.numberFormat): its decimal mark, and its thousands mark only
    when asked (a PDF; a CSV cell must stay a number Excel reads)."""
    if value is None:
        return ""
    fmt = number_format or {}
    text = f"{value:,.{decimals}f}" if thousands else f"{value:.{decimals}f}"
    dec, sep = fmt.get("decimal", "."), fmt.get("thousands", ",")
    return text.replace(",", "\0").replace(".", dec).replace("\0", sep if thousands else "")


# ---------------------------------------------------------------------------- csv
BOM = "\ufeff"


def export_csv(result: dict[str, Any], meta: dict[str, Any]) -> bytes:
    """The BoQ's lines, one row each, in the sheet's order (sections and subtotals are left to the reader)."""
    lay = layout(result, meta)
    fmt = meta.get("numberFormat") or {}
    delimiter = ";" if fmt.get("decimal") == "," else ","
    out = io.StringIO()
    writer = csv.writer(out, delimiter=delimiter, lineterminator="\r\n")
    columns = ["Ref", "Section", "Description", "Unit", "Quantity", "Source", "Notes", "Line key"]
    writer.writerow(columns)
    for row in lay.rows:
        if row.kind != "line":
            continue
        writer.writerow([row.ref, row.section, row.description, row.unit,
                         number_text(row.quantity, row.decimals, fmt), row.source, row.note, row.line.get("key", "")])
    return (BOM + out.getvalue()).encode("utf-8")


# ---------------------------------------------------------------------------- pdf
# Review E-22: Noto Sans (SIL Open Font License 1.1, its licence in data/fonts/OFL.txt), embedded as a subset, so
# Latin, Greek and Cyrillic text prints as text; the built-in Helvetica has Latin-1 only.
FONT_DIR = Path(__file__).parent / "data" / "fonts"
REGULAR, BOLD = "NotoSans", "NotoSans-Bold"


@lru_cache(maxsize=1)
def register_fonts() -> tuple[str, str]:
    """Noto Sans regular and bold registered with ReportLab once per process; their names."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    pdfmetrics.registerFont(TTFont(REGULAR, str(FONT_DIR / "NotoSans-Regular.ttf")))
    pdfmetrics.registerFont(TTFont(BOLD, str(FONT_DIR / "NotoSans-Bold.ttf")))
    pdfmetrics.registerFontFamily(REGULAR, normal=REGULAR, bold=BOLD, italic=REGULAR, boldItalic=BOLD)
    return REGULAR, BOLD


def export_pdf(result: dict[str, Any], meta: dict[str, Any]) -> bytes:
    """The BoQ on landscape A4 pages with a header and page numbers on each page, laid out as the workbook of the
    same profile (review E-22): a Cover page where the workbook has a Cover sheet, the bill, and the Calculation pages
    where the workbook has a Calculation sheet (issue: when asked; working: always)."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        BaseDocTemplate,
        Frame,
        LongTable,
        NextPageTemplate,
        PageBreak,
        PageTemplate,
        Paragraph,
        Table,
        TableStyle,
    )

    regular, bold_font = register_fonts()
    meta = {**meta, "profile": meta.get("profile") or "issue"}
    issue = meta["profile"] == "issue"
    lay = layout(result, meta)
    fmt = dict(meta.get("numberFormat") or {})
    status = meta.get("status")
    working = status in {"working", "draft", "review", "approved"}
    watermark = "WORKING" if working else ("SAMPLE" if meta.get("watermark") else None)
    plan_mark = plan_watermark(meta)       # the Free plan's text, on every page whatever the stamp (QA BUG-041)
    body = ParagraphStyle("body", fontName=regular, fontSize=8, leading=10)
    bold = ParagraphStyle("bold", parent=body, fontName=bold_font)
    small = ParagraphStyle("small", parent=body, fontSize=7, leading=9, textColor=colors.HexColor("#595959"))
    page_w, page_h = landscape(A4)
    story: list[Any] = []

    # Cover: the workbook's Cover sheet as a page
    cover = has_cover(meta)
    if cover:
        generated = meta.get("generatedAt") or datetime.now().isoformat(timespec="seconds")
        title_style = ParagraphStyle("title", parent=bold, fontSize=20, leading=26, spaceAfter=8 * mm)
        details = [[Paragraph(_escape(name), bold), Paragraph(_escape(str(value)), body)]
                   for name, value in cover_details(meta, lay.grouping_name, generated)]
        story.append(Paragraph("Bill of Quantities", title_style))
        if details:
            story.append(Table(details, colWidths=[50 * mm, 180 * mm], hAlign="LEFT", style=TableStyle([
                ("FONTNAME", (0, 0), (-1, -1), regular), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 0), (-1, -1), 0.3, colors.HexColor("#D0D0D0")),
                ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])))
        story.append(PageBreak())

    # BoQ: sections, lines and subtotals as the workbook's BoQ sheet
    widths = [22 * mm, 150 * mm, 14 * mm, 28 * mm, 22 * mm, 28 * mm]
    data: list[list[Any]] = [["Ref", "Description", "Unit", "Quantity", "Rate", "Amount"]]
    style: list[tuple[Any, ...]] = [
        ("FONTNAME", (0, 0), (-1, -1), regular), ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("FONTNAME", (0, 0), (-1, 0), bold_font), ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.black),
        ("VALIGN", (0, 0), (-1, -1), "TOP"), ("ALIGN", (3, 0), (3, -1), "RIGHT")]
    for row in lay.rows:
        indent = "&nbsp;" * 3 * row.depth
        if row.kind == "section":
            data.append([row.ref, Paragraph(indent + _escape(row.description), bold), "", "", "", ""])
            style.append(("BACKGROUND", (0, len(data) - 1), (-1, len(data) - 1), colors.HexColor("#EEF1F4")))
        elif row.kind == "subtotal":
            data.append(["", Paragraph(indent + _escape(row.description), bold), row.unit,
                         number_text(row.quantity, row.decimals, fmt, thousands=True) if row.unit else "", "", ""])
            style.append(("LINEABOVE", (3, len(data) - 1), (3, len(data) - 1), 0.4, colors.grey))
        else:
            text = _escape(row.description) + (f"<br/><font size=7 color='#8A5A00'>{_escape(row.note)}</font>" if row.note else "")
            data.append([row.ref, Paragraph(indent + text, body), row.unit,
                         number_text(row.quantity, row.decimals, fmt, thousands=True) if row.quantity is not None else "to confirm",
                         "", ""])
            if row.quantity is None or row.line.get("toConfirm"):
                style.append(("BACKGROUND", (3, len(data) - 1), (3, len(data) - 1), colors.HexColor("#FFF4CC")))
    story.append(LongTable(data, colWidths=widths, repeatRows=1, style=TableStyle(style)))

    # Calculation: the workbook's Calculation sheet, its lines in the sheet's order. Its heading and column titles are
    # drawn on each of its pages (the "calc" page template); the rows go in tables of a few dozen rows, as one table
    # of every element is re-measured at each page break (minutes for a large BoQ).
    calc_widths = [78 * mm, 22 * mm, 14 * mm, 102 * mm, 46 * mm]
    calc_titles = ["Line / element", "Quantity", "Unit", "Formula / explanation", "Element GUID"]
    if has_calculation(meta):
        lines = list(result["lines"])
        if order := meta.get("lineOrder"):
            rank = {key: index for index, key in enumerate(order)}
            lines.sort(key=lambda line: rank.get(line["key"], len(rank)))
        calc_body = ParagraphStyle("calc", parent=body, fontSize=7.5, leading=9)
        calc_bold = ParagraphStyle("calc-bold", parent=calc_body, fontName=bold_font)
        rows: list[tuple[str, list[Any]]] = []
        for kind, (text, quantity, unit, explanation, guid) in calculation_rows(lines, issue, fmt.get("decimal", ".")):
            amount = number_text(quantity, _decimals(quantity), fmt, thousands=True) if isinstance(quantity, (int, float)) else ""
            if kind == "line":
                rows.append((kind, [_cell(text, calc_bold, calc_widths[0]), amount, unit or "",
                                    _cell(explanation, calc_body, calc_widths[3]), ""]))
            else:
                rows.append((kind, [_cell(text.strip(), calc_body if kind == "element" else small, calc_widths[0], indent=1),
                                    amount, unit or "", _cell(explanation, calc_body, calc_widths[3]), guid]))
        story += [NextPageTemplate("calc"), PageBreak()]
        for start in range(0, len(rows), 40):
            part = rows[start:start + 40]
            part_style: list[tuple[Any, ...]] = [
                ("FONTNAME", (0, 0), (-1, -1), regular), ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("VALIGN", (0, 0), (-1, -1), "TOP"), ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5)]
            for i, (kind, _) in enumerate(part):
                if kind == "line":
                    part_style += [("BACKGROUND", (0, i), (-1, i), colors.HexColor("#EEF1F4")), ("FONTNAME", (0, i), (2, i), bold_font)]
                elif kind != "element":
                    part_style += [("TEXTCOLOR", (0, i), (-1, i), colors.HexColor("#595959")), ("FONTSIZE", (0, i), (-1, i), 7)]
            story.append(Table([cells for _, cells in part], colWidths=calc_widths, hAlign="LEFT", style=TableStyle(part_style)))

    page_heading = " · ".join(lay.header) or lay.title
    from reportlab.pdfgen.canvas import Canvas

    class Numbered(Canvas):  # type: ignore[misc]
        """Every page's header, footer and watermark, drawn once the page count is known."""

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, **kwargs)
            self._pages: list[dict[str, Any]] = []

        def showPage(self) -> None:            # noqa: N802 (reportlab's name)
            self._pages.append(dict(self.__dict__))
            self._startPage()

        def save(self) -> None:
            for state in self._pages:
                self.__dict__.update(state)
                self._decorate(len(self._pages))
                super().showPage()
            super().save()

        def _decorate(self, pages: int) -> None:
            self.saveState()
            if not (cover and self._pageNumber == 1):      # the Cover page says it already
                self.setFont(bold_font, 10)
                self.drawString(15 * mm, page_h - 12 * mm, f"Bill of Quantities - {lay.title}")
                self.setFont(regular, 8)
                self.drawString(15 * mm, page_h - 17 * mm, page_heading)
                if lay.grouping_name:
                    self.drawRightString(page_w - 15 * mm, page_h - 12 * mm, f"Grouping: {lay.grouping_name}")
            self.setFont(regular, 8)
            self.drawRightString(page_w - 15 * mm, 8 * mm, f"Page {self._pageNumber} of {pages}")
            if plan_mark:
                self.drawString(15 * mm, 8 * mm, plan_mark)
            if watermark:
                self.setFont(bold_font, 60)
                self.setFillColor(colors.Color(0.85, 0.85, 0.85, alpha=0.35))
                self.translate(page_w / 2, page_h / 2)
                self.rotate(30)
                self.drawCentredString(0, 0, watermark)
            self.restoreState()

    left, top, bottom, calc_head = 15 * mm, 22 * mm, 14 * mm, 17 * mm

    def calculation_head(canv: Any, _doc: Any) -> None:
        """The Calculation's heading and column titles at the top of each of its pages."""
        x, y = left + 6, page_h - top          # a table's left edge in the frame (its 6 pt padding)
        canv.saveState()
        canv.setFont(bold_font, 11)
        canv.drawString(x, y - 4 * mm, "How every quantity was calculated")
        canv.setFont(regular, 7)
        canv.setFillColor(colors.HexColor("#595959"))
        canv.drawString(x, y - 8 * mm, "Each line: its formula and parameters, then every element's contribution with the values used.")
        head = Table([calc_titles], colWidths=calc_widths, style=TableStyle([
            ("FONTNAME", (0, 0), (-1, -1), bold_font), ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("ALIGN", (1, 0), (1, 0), "RIGHT"), ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.black)]))
        _, height = head.wrapOn(canv, sum(calc_widths), calc_head)
        head.drawOn(canv, x, y - 10 * mm - height)
        canv.restoreState()

    buf = io.BytesIO()
    doc = BaseDocTemplate(buf, pagesize=landscape(A4), leftMargin=left, rightMargin=left, topMargin=top,
                          bottomMargin=bottom, title=f"Bill of Quantities - {lay.title}", author=meta.get("firm") or "",
                          creator="boqlet", initialFontName=regular)      # no text object falls back to Helvetica
    width, height = page_w - 2 * left, page_h - top - bottom
    doc.addPageTemplates([PageTemplate("bill", [Frame(left, bottom, width, height, id="bill")]),
                          PageTemplate("calc", [Frame(left, bottom, width, height - calc_head, id="calc")],
                                       onPage=calculation_head)])
    doc.build(story, canvasmaker=Numbered)
    return buf.getvalue()


def _cell(text: str, style: Any, width: float, indent: int = 0) -> Any:
    """A table cell: plain text when it fits on one line of the column (a large Calculation has a row per element, and
    a Paragraph per cell is slow), else a Paragraph that wraps. The plain text takes the cell's font: set it to the
    style's."""
    from reportlab.pdfbase.pdfmetrics import stringWidth
    from reportlab.platypus import Paragraph

    if not text:
        return ""
    plain = " " * 3 * indent + text
    if "\n" not in text and stringWidth(plain, style.fontName, style.fontSize) <= width - 12:   # 6 pt padding each side
        return plain
    return Paragraph("&nbsp;" * 3 * indent + _escape(text), style)


def _escape(text: str) -> str:
    """Text for a PDF paragraph. Noto Sans has no arrow (it printed as nothing, QA BUG-080): the note's "→" is "›"."""
    return text.replace("→", "›").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\n", "<br/>")


# ---------------------------------------------------------------------------- dimension sheet
FIELD_WORDS = {"net_area": "area", "gross_area": "area", "length": "length", "height": "height", "width": "width",
               "thickness": "thickness", "net_volume": "volume", "gross_volume": "volume"}


def export_dimsheet(result: dict[str, Any], meta: dict[str, Any]) -> bytes:
    """A dimension sheet (QS-016): each line, then one row per element with its timesing, its dimensions (the
    measured inputs the line's formula read, with where they came from) and its squaring (the element's share), the
    line's quantity and the elements' sum, so a checker ticks them off. Values as the engine measured them."""
    lay = layout(result, {**meta, "profile": "working"})
    wb = Workbook()
    ws = wb.active
    ws.title = "Dimensions"
    title_font, head_font, small = Font(size=12, bold=True), Font(bold=True), Font(size=9, color="555555")
    ws["A1"] = f"Dimension sheet - {lay.title}"
    ws["A1"].font = title_font
    ws["A2"] = " · ".join(lay.header)
    ws["A2"].font = small
    ws["A3"] = ("Per line: each element's timesing, dimensions (the measured inputs, SI units) and squaring; the line's "
                "quantity after rounding and edits, and the elements' sum before them.")
    ws["A3"].font = small
    heads = ["Ref", "Description / element", "Timesing", "Dimensions", "Squaring", "Unit", "Note"]
    for col, (text, width) in enumerate(zip(heads, [10, 60, 10, 50, 14, 7, 50], strict=True), start=1):
        cell = ws.cell(row=5, column=col, value=text)
        cell.font = head_font
        ws.column_dimensions[cell.column_letter].width = width
    ws.freeze_panes = "A6"
    r = 6
    band = PatternFill("solid", fgColor="EEF1F4")
    for row in lay.rows:
        if row.kind != "line":
            continue
        line = row.line
        for col, value in enumerate([row.ref, row.description, None, None, line["quantity"], line["unit"],
                                     "; ".join(line_notes(line, meta.get("numberFormat")))], start=1):
            cell = ws.cell(row=r, column=col, value=value)
            cell.font = head_font
            cell.fill = band
        ws.cell(row=r, column=2).alignment = Alignment(wrap_text=True)
        r += 1
        elements = line["trace"].get("elements") or []
        for element in elements:
            dims = "; ".join(f"{FIELD_WORDS.get(i['field'], i['field'])} {i['value']:g}"
                             + (f" ({i['provenance']})" if i.get("provenance") else "") for i in element.get("inputs") or [])
            name = element.get("name") or element.get("guid") or ""
            for col, value in enumerate(["", f"  {name}" + (f" [{element['guid']}]" if element.get("guid") and element.get("name") else ""),
                                         1, dims or element.get("note", ""), element.get("quantity"), line["unit"],
                                         element.get("note", "") if dims else ""], start=1):
                ws.cell(row=r, column=col, value=value)
            r += 1
        if elements:
            measured = [e["quantity"] for e in elements if e.get("quantity") is not None]
            ws.cell(row=r, column=2, value="  Sum of the elements").font = small
            ws.cell(row=r, column=5, value=round(sum(measured), 6) if measured else None).font = small
            ws.cell(row=r, column=7, value=f"{len(measured)} of {len(elements)} measured").font = small
            r += 1
        elif line.get("trace", {}).get("formula"):
            ws.cell(row=r, column=2, value=f"  {line['trace']['formula']}").font = small
            r += 1
        r += 1
    # As the BoQ workbook's sheets (QA BUG-041): it prints landscape, one page wide, its column titles on every page,
    # a footer with the bill and the page, and the Free plan's mark as the header.
    print_setup(ws, "5:5", len(heads), lay.title, plan_watermark(meta))
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------- registry
@dataclass(frozen=True)
class Format:
    render: Callable[..., bytes]      # (result, meta), and a third argument where `progress` is set
    extension: str
    media_type: str
    progress: bool = False            # the renderer tells how far it is (QA BUG-047): `render(result, meta, told)`


XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
FORMATS: dict[str, Format] = {
    "xlsx": Format(export_xlsx, "xlsx", XLSX, progress=True),
    "csv": Format(export_csv, "csv", "text/csv; charset=utf-8"),
    "pdf": Format(export_pdf, "pdf", "application/pdf"),
    "dimsheet": Format(export_dimsheet, "xlsx", XLSX),
}


def _ifc(result: dict[str, Any], meta: dict[str, Any]) -> bytes:
    from .export_ifc_cost import export_ifc  # review D-41: imports this module's layout
    return export_ifc(result, meta)


FORMATS["ifc"] = Format(_ifc, "ifc", "application/x-step")
