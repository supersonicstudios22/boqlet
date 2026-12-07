"""Review D-40: CSV, PDF and the dimension sheet beside the workbook, from one layout (export_formats.py)."""
import base64
import csv
import io
import re
import zlib

from openpyxl import load_workbook
from test_duplex import run

from ifc_boq.export_formats import FORMATS, layout, number_text

COMMA = {"decimal": ",", "thousands": "."}


def meta(result, **more):
    return {"classifications": [{"id": "acme-cost-codes", "name": "ACME cost codes"}], "firm": "Example Firm",
            "project": "Duplex", "boq": "Duplex BoQ", "revision": "A", "date": "30 November 2026", "status": "issued", **more}


def included(result):
    return [line for line in result["lines"] if not line.get("excluded")]


def test_number_text_follows_the_firms_format():
    assert number_text(1234.5, 2, COMMA) == "1234,50"
    assert number_text(1234.5, 2, COMMA, thousands=True) == "1.234,50"
    assert number_text(1234.5, 1, {"decimal": ".", "thousands": " "}, thousands=True) == "1 234.5"
    assert number_text(None, 2, COMMA) == ""


def test_csv_has_every_line_with_the_firms_decimals(duplex_parsed):
    result = run(duplex_parsed)
    data = FORMATS["csv"].render(result, meta(result, numberFormat=COMMA))
    assert data.startswith("\ufeff".encode())
    rows = list(csv.reader(io.StringIO(data.decode("utf-8-sig")), delimiter=";"))
    assert rows[0][:5] == ["Ref", "Section", "Description", "Unit", "Quantity"]
    assert len(rows) - 1 == len(included(result))
    by_key = {r[7]: r for r in rows[1:]}
    measured = next(l for l in included(result) if l["quantity"] and l["quantity"] % 1)
    assert "," in by_key[measured["key"]][4] and "." not in by_key[measured["key"]][4]
    assert float(by_key[measured["key"]][4].replace(",", ".")) == round(measured["quantity"], 6) or \
        abs(float(by_key[measured["key"]][4].replace(",", ".")) - measured["quantity"]) < 0.01
    dot = FORMATS["csv"].render(result, meta(result, numberFormat={"decimal": ".", "thousands": ","}))
    assert dot.decode("utf-8-sig").splitlines()[0].count(",") == 7


def test_pdf_is_landscape_with_a_header_on_every_page(duplex_parsed):
    result = run(duplex_parsed)
    data = FORMATS["pdf"].render(result, meta(result, numberFormat=COMMA))
    assert data.startswith(b"%PDF")
    boxes = re.findall(rb"/MediaBox \[ ?0 0 ([\d.]+) ([\d.]+) ?\]", data)
    assert boxes and all(float(w) > float(h) for w, h in boxes)          # landscape
    pages = pdf_pages(data)
    assert len(pages) >= 3                                                # the Cover and the bill
    assert all("Bill of Quantities - Duplex BoQ (A)" in page and f"of {len(pages)}" in page for page in pages[1:])
    lay = layout(result, meta(result))
    assert lay.header == ["Example Firm", "Duplex", "Duplex BoQ (A)", "30 November 2026"]
    assert [r.kind for r in lay.rows].count("line") == len(included(result))


def test_pdf_prints_cyrillic_and_greek_as_text(duplex_parsed):
    """Review E-22: Noto Sans is embedded, so text outside Latin-1 is text a reader copies and searches (the built-in
    Helvetica printed it as boxes); no text is left in Helvetica."""
    result = run(duplex_parsed)
    first, second = included(result)[:2]
    first["description"], second["description"] = "Зид од опеке", "Τοίχος από τούβλα"
    data = FORMATS["pdf"].render(result, meta(result, classifications=[], firm="Пример д.о.о.",
                                              numberFormat={"decimal": ",", "thousands": " "}))
    text = "\n".join(pdf_pages(data))
    assert "Зид од опеке" in text and "Τοίχος από τούβλα" in text
    assert "Пример д.о.о." in text                                         # the Cover and every page's header
    assert b"/FontFile2" in data and b"+NotoSans-Regular" in data and b"+NotoSans-Bold" in data
    assert b"/Helvetica" not in data


def test_the_issue_pdf_has_the_workbooks_cover_bill_and_calculation(duplex_parsed):
    """Review E-22: the PDF has the pages the workbook of its profile has sheets: issue with the calculation asked
    for has Cover, BoQ and Calculation (the Cover's rows as the workbook's); issue without it has no Calculation."""
    result = run(duplex_parsed)
    m = meta(result, profile="issue", calculation=True, client="Example Client", issueNote="For tender")
    assert load_workbook(io.BytesIO(FORMATS["xlsx"].render(result, m))).sheetnames == ["Cover", "BoQ", "Calculation"]
    cover_sheet = load_workbook(io.BytesIO(FORMATS["xlsx"].render(result, m)))["Cover"]
    pages = pdf_pages(FORMATS["pdf"].render(result, m))
    cover, rest = pages[0], pages[1:]
    for name, value in cover_sheet.iter_rows(min_row=3, max_col=2, values_only=True):
        assert name in cover and str(value) in cover
    assert "Example Client" in cover and "For tender" in cover and "Ref" not in cover
    boq = [i for i, page in enumerate(rest) if "Description" in page and "Subtotal" in page]
    calc = [i for i, page in enumerate(rest) if "Formula / explanation" in page]
    assert boq and calc and max(boq) < min(calc)                              # Cover, then the bill, then the Calculation
    assert "How every quantity was calculated" in rest[calc[0]]
    wall = next(l for l in included(result) if l["ruleId"] == "walls" and len(l["trace"]["elements"]) > 1)
    calculation = "\n".join(rest[i] for i in calc)
    assert wall["trace"]["formula"] in calculation
    assert all(e["guid"] in calculation for e in wall["trace"]["elements"])
    without = pdf_pages(FORMATS["pdf"].render(result, {**m, "calculation": False}))
    assert not any("Formula / explanation" in page for page in without) and "Firm" in without[0]


def test_the_working_pdf_follows_the_working_workbook(duplex_parsed):
    """The working workbook has a Cover (its rows: model, status, number format) and the Calculation, so its PDF does;
    the bill keeps the line notes."""
    result = run(duplex_parsed)
    m = meta(result, profile="working", status="working", modelName="Duplex.ifc", numberFormat=COMMA)
    pages = pdf_pages(FORMATS["pdf"].render(result, m))
    assert "Duplex.ifc" in pages[0] and "WORKING" in pages[0] and "decimal comma" in pages[0]
    assert any("How every quantity was calculated" in page for page in pages)
    assert "Firm" not in pages[0]                                                # the issue Cover's rows


def test_the_dimension_sheet_lists_each_lines_elements(duplex_parsed):
    result = run(duplex_parsed)
    ws = load_workbook(io.BytesIO(FORMATS["dimsheet"].render(result, meta(result))))["Dimensions"]
    wall = next(l for l in included(result) if l["ruleId"] == "walls" and len(l["trace"]["elements"]) > 1)
    rows = list(ws.iter_rows(min_row=6, values_only=True))
    start = next(i for i, r in enumerate(rows) if r[1] and r[4] == wall["quantity"] and r[1].strip() == wall["codes"]["acme-cost-codes"].get("text", wall["description"]).strip()
                 or (r[1] == wall["description"] and r[4] == wall["quantity"]))
    elements = rows[start + 1:start + 1 + len(wall["trace"]["elements"])]
    assert all(r[2] == 1 and r[4] is not None for r in elements)           # timesing 1, a squaring each
    assert any("area" in (r[3] or "") or "length" in (r[3] or "") for r in elements)
    total = rows[start + 1 + len(wall["trace"]["elements"])]
    assert total[1].strip() == "Sum of the elements"


def test_ifc_cost_schedule_is_valid_ifc4_with_one_item_per_line(duplex_parsed):
    """Review D-41: IfcCostSchedule (UNPRICEDBILLOFQUANTITIES), its sections nested, each line a cost item with its
    quantity in SI units; the file validates against the IFC4 schema and the same run writes the same file."""
    import logging

    import ifcopenshell
    import ifcopenshell.validate
    result = run(duplex_parsed)
    m = meta(result, boqId="boq-1", generatedAt="2026-12-01T12:00:00Z")   # the header carries the run's time
    data = FORMATS["ifc"].render(result, m)
    assert data == FORMATS["ifc"].render(result, m)
    assert b"'2026-12-01T12:00:00'" in data
    f = ifcopenshell.file.from_string(data.decode("utf-8"))
    assert f.schema == "IFC4"
    schedules = f.by_type("IfcCostSchedule")
    assert len(schedules) == 1 and schedules[0].PredefinedType == "UNPRICEDBILLOFQUANTITIES"
    lay = layout(result, m)
    items = f.by_type("IfcCostItem")
    assert len(items) == sum(r.kind in ("line", "section") for r in lay.rows)
    measured = next(l for l in included(result) if l["unit"] == "m2" and l["quantity"])
    item = next(i for i in items if i.GlobalId and i.Name and i.CostQuantities and i.CostQuantities[0].is_a("IfcQuantityArea")
                and abs(i.CostQuantities[0].AreaValue - measured["quantity"]) < 1e-6)
    assert item
    errors = []

    class Collect(logging.Handler):
        def emit(self, record):
            errors.append(record.getMessage())
    logger = logging.getLogger("ifc-validate")
    logger.addHandler(Collect())
    logger.setLevel(logging.ERROR)
    ifcopenshell.validate.validate(f, logger)
    assert errors == []
    assert all(rel.RelatingObject.is_a("IfcCostItem") for rel in f.by_type("IfcRelNests"))


# ---------------------------------------------------------------------------- reading a PDF's text
def pdf_pages(data: bytes) -> list[str]:
    """Each page's text as a reader extracts it (copy, search): every string shown, through its font's ToUnicode
    table, a text object per line. Enough for what ReportLab writes; the engine has no PDF reader to depend on."""
    objects = {int(n): body for n, body in re.findall(rb"(\d+) 0 obj\s*(.*?)endobj", data, re.S)}

    def stream(n: int) -> bytes:
        body = objects[n]
        raw = re.search(rb"stream\r?\n(.*?)endstream", body, re.S).group(1).strip()
        if b"/ASCII85Decode" in body:
            raw = base64.a85decode(raw.removesuffix(b"~>"))
        return zlib.decompress(raw) if b"/FlateDecode" in body else raw

    def to_unicode(font: int) -> dict[int, str]:
        found = re.search(rb"/ToUnicode (\d+) 0 R", objects[font])
        if not found:
            return {code: chr(code) for code in range(256)}
        pairs = re.findall(rb"<([0-9A-Fa-f]{2})> <((?:[0-9A-Fa-f]{4})+)>", stream(int(found.group(1))))
        return {int(code, 16): bytes.fromhex(text.decode()).decode("utf-16-be") for code, text in pairs}

    def literal(raw: bytes) -> bytes:
        escapes = {b"n": b"\n", b"r": b"\r", b"t": b"\t", b"b": b"\b", b"f": b"\f"}
        return re.sub(rb"\\([0-7]{1,3}|.)", lambda m: bytes([int(m.group(1), 8) & 0xFF]) if m.group(1)[:1].isdigit()
                      else escapes.get(m.group(1), m.group(1)), raw, flags=re.S)

    root = int(re.search(rb"/Pages (\d+) 0 R", data).group(1))
    kids = [int(n) for n in re.findall(rb"(\d+) 0 R", re.search(rb"/Kids \[(.*?)\]", objects[root], re.S).group(1))]
    pages = []
    for page in kids:
        body = objects[page]
        fonts_at = int(re.search(rb"/Font (\d+) 0 R", body).group(1))
        fonts = {name: to_unicode(int(n)) for name, n in re.findall(rb"/(\S+) (\d+) 0 R", objects[fonts_at])}
        content = stream(int(re.search(rb"/Contents (\d+) 0 R", body).group(1)))
        lines, line, font = [], [], {}
        for token in re.finditer(rb"\(((?:\\.|[^\\)])*)\)|/(\S+) [\d.]+ Tf|\bET\b", content, re.S):
            if token.group(2):
                font = fonts[token.group(2)]
            elif token.group(1) is not None:
                line.append("".join(font.get(code, "?") for code in literal(token.group(1))))
            elif line:
                lines.append("".join(line))
                line = []
        pages.append("\n".join(lines))
    return pages


def test_edit_notes_use_the_firms_decimal_mark(duplex_parsed):
    """BUG-080: 'quantity edited: 64.42 → 96.755' and the calculation's 'Edited quantity' print the numbers as the
    quantity cells beside them do; the PDF's font has no arrow, so it prints one it has."""
    wall = next(l for l in run(duplex_parsed)["lines"] if l["ruleId"] == "walls" and l["quantity"])
    answer = {"quantity": 96.755, "reason": "Site survey"}
    result = run(duplex_parsed, decisions=[{"scope": "project", "questionId": f"override:{wall['key']}", "answer": answer}])
    line = next(l for l in result["lines"] if l["key"] == wall["key"])
    dotted = line["notes"][-1]
    old = dotted.removeprefix("quantity edited: ").split(" → ")[0]
    assert "." in old and dotted == f"quantity edited: {old} → 96.755"
    comma = f"quantity edited: {old.replace('.', ',')} → 96,755"
    m = meta(result, profile="working", status="working", calculation=True, numberFormat=COMMA)

    rows = list(csv.reader(io.StringIO(FORMATS["csv"].render(result, m).decode("utf-8-sig")), delimiter=";"))
    assert comma in next(r for r in rows if r[7] == wall["key"])[6]
    book = load_workbook(io.BytesIO(FORMATS["xlsx"].render(result, m)))
    cells = [str(c) for ws in book if ws.title != "Log"          # the run's log is the record as the engine wrote it
             for row in ws.iter_rows(values_only=True) for c in row if isinstance(c, str)]
    assert any(comma in c for c in cells) and not any(dotted in c for c in cells)
    assert "    Edited quantity: 96,755 m2" in cells and not any("Edited quantity: 96.755" in c for c in cells)
    dims = load_workbook(io.BytesIO(FORMATS["dimsheet"].render(result, m)))["Dimensions"]
    assert any(comma in str(c) for row in dims.iter_rows(values_only=True) for c in row if c)
    pdf = " ".join("\n".join(pdf_pages(FORMATS["pdf"].render(result, m))).split())
    assert comma.replace("→", "›") in pdf and "Edited quantity: 96,755 m2" in pdf and "→ 96.755" not in pdf         and "› 96.755" not in pdf and "Edited quantity: 96.755" not in pdf

    dot = meta(result, profile="working", status="working", numberFormat={"decimal": ".", "thousands": ","})
    rows = list(csv.reader(io.StringIO(FORMATS["csv"].render(result, dot).decode("utf-8-sig"))))
    assert dotted in next(r for r in rows if r[7] == wall["key"])[6]


def test_the_free_plans_mark_is_on_every_pdf_page_and_the_dimension_sheets_header(duplex_parsed):
    """BUG-041: as the workbooks, the PDF (issued or working) and the dimension sheet say 'Made with boqlet (Free
    plan)' on every printed page when the org's plan asks for it, and nothing without it."""
    result = run(duplex_parsed)
    mark = "Made with boqlet (Free plan)"
    for more in ({"profile": "issue", "calculation": True}, {"profile": "working", "status": "working"}):
        pages = pdf_pages(FORMATS["pdf"].render(result, meta(result, watermark=True, **more)))
        assert len(pages) >= 3 and all(mark in page for page in pages), more
        assert not any("boqlet" in page for page in pdf_pages(FORMATS["pdf"].render(result, meta(result, **more))))
    marked = load_workbook(io.BytesIO(FORMATS["dimsheet"].render(result, meta(result, watermark=True))))["Dimensions"]
    assert marked.oddHeader.center.text == mark
    assert marked.oddFooter.right.text == "Page &P of &N" and "Duplex BoQ" in marked.oddFooter.left.text
    assert marked.page_setup.orientation == "landscape" and marked.print_title_rows == "$5:$5"
    assert not any(isinstance(c, str) and "boqlet" in c for row in marked.iter_rows(values_only=True) for c in row)
    plain = load_workbook(io.BytesIO(FORMATS["dimsheet"].render(result, meta(result))))["Dimensions"]
    assert not plain.oddHeader.center.text and plain.oddFooter.right.text == "Page &P of &N"


def test_an_edit_that_takes_the_quantity_away_prints_no_none(duplex_parsed):
    """BUG-129: a line flagged by an edit without a quantity read "Edited quantity: None m2" in the calculation of
    the Excel and PDF files. The step says the quantity is to be confirmed, as the result under it does."""
    wall = next(l for l in run(duplex_parsed)["lines"] if l["ruleId"] == "walls" and l["quantity"])
    answer = {"quantity": None, "reason": "Check on site"}
    result = run(duplex_parsed, decisions=[{"scope": "project", "questionId": f"override:{wall['key']}", "answer": answer}])
    line = next(l for l in result["lines"] if l["key"] == wall["key"])
    assert line["quantity"] is None and [s["code"] for s in line["trace"]["steps"] if s["kind"] == "edit"] == ["trace.edit.flagged"]
    for number_format in (None, COMMA):
        m = meta(result, profile="working", status="working", calculation=True, numberFormat=number_format)
        book = load_workbook(io.BytesIO(FORMATS["xlsx"].render(result, m)))
        cells = [str(c) for ws in book if ws.title != "Log"
                 for row in ws.iter_rows(values_only=True) for c in row if isinstance(c, str)]
        assert "    Edited: quantity to be confirmed" in cells, [c for c in cells if "Edited" in c]
        assert not any("None" in c for c in cells if c.lstrip().startswith(("Edited", "Result", "quantity edited"))), cells
        pdf = " ".join("\n".join(pdf_pages(FORMATS["pdf"].render(result, m))).split())
        assert "Edited: quantity to be confirmed" in pdf and "Edited quantity: None" not in pdf
