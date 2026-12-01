"""Review D-40: CSV, PDF and the dimension sheet beside the workbook, from one layout (export_formats.py)."""
import csv
import io
import re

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
    assert len(re.findall(rb"/Type /Page\b", data)) >= 2
    lay = layout(result, meta(result))
    assert lay.header == ["Example Firm", "Duplex", "Duplex BoQ (A)", "30 November 2026"]
    assert [r.kind for r in lay.rows].count("line") == len(included(result))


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
