"""Edits read back from an exported BoQ workbook (F12-AC4, sheets/boq_import.py)."""
import re
import time
from io import BytesIO
from pathlib import Path

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from openpyxl import load_workbook
from test_duplex import run
from time_factor import cpu_per_call, time_factor

from ifc_boq import presets
from ifc_boq.sheets import boq_import
from ifc_boq.storage import LocalStorage, write_json_gzip
from ifc_boq.worker import execute


@pytest.fixture(scope="module")
def exported(duplex_parsed, tmp_path_factory):
    result = run(duplex_parsed)
    storage = LocalStorage(Path(tmp_path_factory.mktemp("export")))
    write_json_gzip(storage, "r/result.json.gz", result)
    codes, _ = presets.load_classification("acme-cost-codes")
    output = execute({"jobId": "x", "type": "export_xlsx", "contract": "1", "outputPrefix": "e", "input": {
        "resultKey": "r/result.json.gz",
        "meta": {"boqId": "b1", "classifications": [{"id": codes["id"], "name": codes["name"]}]}}}, storage)
    assert output["status"] == "succeeded", output
    return result, codes, storage.get_bytes(output["output"]["xlsxKey"])


def edited(data, change):
    book = load_workbook(BytesIO(data))
    change(book["BoQ"])
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def row_of(sheet, description):
    """The row of a heading or subtotal by its text, or of a line by its measured description (its item text wraps it, C-23)."""
    return next(row[0].row for row in sheet.iter_rows(min_row=6) if row[1].value == description
                or (row[8].value and isinstance(row[1].value, str) and f": {description};" in row[1].value))


def new_rows(rows):
    def change(sheet):
        at = row_of(sheet, "Subtotal Ground slabs")
        sheet.insert_rows(at, len(rows))
        for offset, values in enumerate(rows):
            for column, value in enumerate(values, 1):
                sheet.cell(at + offset, column, value)
    return change


def test_new_rows_keep_their_group_and_incomplete_ones_are_reported(exported):
    """TF-051: a row with a description only is a problem, not a heading, and doesn't take the group away."""
    result, codes, data = exported
    info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"]}
    report = boq_import.read(edited(data, new_rows([[None, "Note only"], [None, "Extra wall", "m2", 5]])), info)
    assert [entry["item"]["item"]["description"] for entry in report["manualItems"]] == ["Extra wall"]
    assert report["manualItems"][0]["item"]["codes"] == {codes["id"]: "B.02"}
    assert any(p["column"] == "C" and "unit" in p["message"] for p in report["problems"]), report["problems"]
    assert not report["overrides"]


def test_a_typed_unit_is_one_of_the_registry_or_a_problem_on_its_row(exported):
    """QA BUG-031: a unit typed in the workbook is read as the registry's ("m²" is m2) or reported, never stored as typed."""
    result, codes, data = exported
    info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"]}
    line = next(l for l in result["lines"] if l["description"] == "Slab, 127mm Slab on Grade")

    def change(unit):
        def apply(sheet):
            sheet.cell(row_of(sheet, line["description"]), 3, unit)
            new_rows([[None, "Extra wall", unit, 5]])(sheet)
        return apply
    unknown = boq_import.read(edited(data, change("furlong")), info)
    assert [p["column"] for p in unknown["problems"]] == ["C", "C"] and all("furlong" in p["message"] for p in unknown["problems"])
    assert not unknown["manualItems"] and not any("unit" in o["edit"] for o in unknown["overrides"])
    spelled = boq_import.read(edited(data, change("M³" if line["unit"] != "m3" else "M²")), info)
    assert not spelled["problems"], spelled["problems"]
    registry = "m3" if line["unit"] != "m3" else "m2"
    assert [entry["item"]["item"]["unit"] for entry in spelled["manualItems"]] == [registry]
    assert [o["edit"]["unit"] for o in spelled["overrides"] if o["edit"]["lineKey"] == line["key"]] == [registry]
    same = boq_import.read(edited(data, lambda sheet: sheet.cell(row_of(sheet, line["description"]), 3, line["unit"].upper())), info)
    assert not same["problems"] and not any(o["edit"]["lineKey"] == line["key"] for o in same["overrides"])


def test_new_row_ids_come_from_their_content_not_their_row(exported):
    result, codes, data = exported
    info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"]}
    first = boq_import.read(edited(data, new_rows([[None, "Extra wall", "m2", 5]])), info)["manualItems"]
    second = boq_import.read(edited(data, new_rows([[None, "Extra door", "nr", 1]])), info)["manualItems"]
    twice = boq_import.read(edited(data, new_rows([[None, "Extra wall", "m2", 5], [None, "Extra wall", "m2", 5]])), info)["manualItems"]
    ids = [entry["item"]["item"]["id"] for entry in first + second]
    assert len(set(ids)) == 2 and all(i.startswith("xlsx-") and i != f"xlsx-{entry['row']}" for i, entry in zip(ids, first + second))
    assert len({entry["item"]["item"]["id"] for entry in twice}) == 2


def test_a_ref_that_is_not_a_code_is_reported_on_its_row(exported):
    result, codes, data = exported
    info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"], "codes": [c["code"] for c in codes["codes"]]}

    def change(sheet):
        sheet.cell(row_of(sheet, "Slab, 127mm Slab on Grade"), 1, "B.99")
        new_rows([["ZZ", "Extra wall", "m2", 5], ["D.02", "Extra partition", "m2", 3]])(sheet)
    report = boq_import.read(edited(data, change), info)
    bad = [p for p in report["problems"] if p["column"] == "A"]
    assert len(bad) == 2 and all("not a code" in p["message"] for p in bad), report["problems"]
    assert [entry["item"]["item"]["description"] for entry in report["manualItems"]] == ["Extra partition"]
    assert not any(o["edit"].get("codes") for o in report["overrides"])


def test_a_formula_typed_into_a_quantity_without_a_saved_value_is_reported(exported):
    """TF-177: the export's own Amount formulas are fine; a formula quantity with no saved value is a problem."""
    result, codes, data = exported
    info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"]}
    assert not boq_import.read(data, info)["problems"]

    def change(sheet):
        sheet.cell(row_of(sheet, "Slab, 127mm Slab on Grade"), 4, "=2*3")
    report = boq_import.read(edited(data, change), info)
    assert any(p["column"] == "D" and "formula" in p["message"] for p in report["problems"]), report["problems"]
    assert not any(o["edit"].get("quantity") is None and o["change"] == "quantity" for o in report["overrides"])


def test_a_text_edit_in_excel_is_proposed_as_a_description_edit(exported):
    """TF-008: the Excel round trip covers text edits too (quantity, move, delete and add: test_worker)."""
    result, codes, data = exported
    info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"]}
    line = next(l for l in result["lines"] if l["description"] == "Slab, 127mm Slab on Grade")

    def change(sheet):
        sheet.cell(row_of(sheet, line["description"]), 2, "Ground slab 127 mm, edited")
    report = boq_import.read(edited(data, change), info)
    assert report["overrides"] == [{"edit": {"lineKey": line["key"], "description": "Ground slab 127 mm, edited"},
                                    "change": "description", "row": report["overrides"][0]["row"]}]
    assert not report["problems"] and not report["manualItems"]


# ------------------------------------------------------------------ numbers typed as text (review A-30, ENG-018)
POINT = {"decimal": ".", "thousands": ","}
COMMA = {"decimal": ",", "thousands": "."}
SPACE = {"decimal": ",", "thousands": " "}


@pytest.mark.parametrize("text,fmt,value", [
    ("1,234", POINT, 1234.0), ("1,234", COMMA, 1.234), ("1.234", COMMA, 1234.0), ("1.234", POINT, 1.234),
    ("1,234.5", POINT, 1234.5), ("1.234,5", COMMA, 1234.5), ("12 345,5", SPACE, 12345.5), ("12 345,5", SPACE, 12345.5),
    ("1'234.5", {"decimal": ".", "thousands": "'"}, 1234.5), ("-0.5", POINT, -0.5), ("7", COMMA, 7.0),
    (1234.5, COMMA, 1234.5), (12, POINT, 12.0), ("", POINT, None), (None, POINT, None),
    ("2,5", None, 2.5), ("2.5", None, 2.5),
])
def test_text_quantities_are_read_with_the_firms_separators(text, fmt, value):
    assert boq_import.parse_number(text, fmt) == (value, None)


@pytest.mark.parametrize("text,fmt", [
    ("1,5", POINT),            # "," groups thousands: one digit after it is not a group
    ("1,2345", POINT), ("1.234,5", POINT), ("1,234.5", COMMA), ("2.5", SPACE),
    ("1,234", None), ("1.234", None), ("1.234,5", None),     # no format: both readings possible
    ("ten", POINT),
])
def test_ambiguous_or_wrong_text_is_refused_not_guessed(text, fmt):
    value, why = boq_import.parse_number(text, fmt)
    assert value is None and why


def test_the_firms_format_reaches_the_review(exported):
    """"1,234" typed into a new row: 1234 for a firm writing 1,234.5; 1.234 for one writing 1.234,5."""
    result, codes, data = exported
    book = edited(data, new_rows([[None, "Extra wall", "m2", "1,234"]]))
    for fmt, want in ((POINT, 1234.0), (COMMA, 1.234)):
        info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"], "numberFormat": fmt}
        report = boq_import.read(book, info)
        assert [m["item"]["item"]["quantity"] for m in report["manualItems"]] == [want]
    report = boq_import.read(edited(data, new_rows([[None, "Extra wall", "m2", "1,5"]])),
                             {"boqId": "b1", "primary": codes["id"], "lines": result["lines"], "numberFormat": POINT})
    assert not report["manualItems"] and any(p["column"] == "D" and "1,5" in p["message"] for p in report["problems"])


# ------------------------------------------------------------------ position-number Refs (review C-23, G-047)
def _regex_position_code(ref, separator):
    """The read before G-047: a pattern built from the workbook's separator, run on Python's backtracking `re`. Kept
    here as the reference the linear read must agree with (safe on the short Refs below, never on an upload)."""
    number = re.fullmatch(r"(.+)" + re.escape(separator) + r"\d+", ref)
    return number[1] if number else None


@pytest.mark.parametrize("ref, separator", [
    ("C.02.3", "."), ("0.4", "."), ("B.02.12", "."), ("B.02", "."), ("H.03.7", "."), ("99", "."), (".3", "."),
    ("B.02.", "."), ("B.02.x", "."), ("B/02/3", "/"), ("B-02-3", "-"), ("B::3", "::"), ("B 1", " "),
    ("a121", "1"), ("a1212", "1"), ("111", "1"), ("1", "1"), ("A.\u0663", "."), ("A.\u00b2", "."),
    ("A\n.3", "."), ("A.3\n.4", "."), ("\n.3", "."), ("A\nB\n.3", "\n"), ("A\n3", "\n"), ("", "."),
    ("B.3", ""), ("B\n3", ""),
])
def test_a_position_ref_is_read_as_the_old_pattern_read_it(ref, separator):
    assert boq_import.position_code(ref, separator) == _regex_position_code(ref, separator)


@settings(max_examples=600, deadline=None)
@given(st.text("ab1.\n\u0663", max_size=12), st.text("1.\nab", max_size=3))
def test_any_position_ref_is_read_as_the_old_pattern_read_it(ref, separator):
    assert boq_import.position_code(ref, separator) == _regex_position_code(ref, separator)


@pytest.mark.parametrize("ref, code", [
    ("1" * 32_767 + "x", None), ("1" * 32_766 + "\n1", None), ("1" * 16_383 + "\n" + "1" * 16_383, None),
    ("1" * 32_767, "1" * 32_765), ("x" * 32_765 + "1" + "٣", "x" * 32_765),
], ids=["no-digits-after", "line-break-before-the-digits", "line-break-in-the-middle", "all-ones", "unicode-digit"])
def test_a_crafted_position_ref_is_read_at_once(ref, code):
    """G-047: with separator "1", "1" * 32,767 + "x" (Excel's cell limit) took 9.9 s per row on the old pattern."""
    assert boq_import.position_code(ref, "1") == code
    limit = 0.05 * time_factor()                    # the acceptance's 50 ms, CPU time per call (G-046, G-110)
    assert cpu_per_call(lambda: boq_import.position_code(ref, "1"), limit) < limit


def test_a_crafted_ref_in_a_workbook_with_a_crafted_separator_doesnt_hold_the_import(exported):
    """The whole edits import (the worker's job) with a `_boqlet` head whose separator is "1" and a new row whose Ref
    is 32,767 characters (Excel's cell limit): read about as fast as an ordinary row (10 s more before G-047), and kept as typed."""
    result, codes, data = exported
    info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"]}

    def crafted(ref):
        book = load_workbook(BytesIO(edited(data, new_rows([[ref, "Extra wall", "m2", 5]]))))
        snap = book["_boqlet"]
        head = [cell.value for cell in snap[1]]
        if "separator" in head:
            snap.cell(1, head.index("separator") + 2, "1")
        else:
            column = len([v for v in head if v not in (None, "")]) + 1
            for offset, value in enumerate(["refs", "positions", "separator", "1"]):
                snap.cell(1, column + offset, value)
        out = BytesIO()
        book.save(out)
        return out.getvalue()
    ordinary, evil = crafted("B.02"), crafted("1" * 32_766 + "x")
    start = time.process_time()
    boq_import.read(ordinary, info)
    plain = time.process_time() - start
    start = time.process_time()
    report = boq_import.read(evil, info)
    assert time.process_time() - start < plain + 1.0 * time_factor()
    assert [entry["item"]["codes"] for entry in report["manualItems"]] == [{codes["id"]: "1" * 32_766 + "x"}]


@pytest.mark.parametrize("typed, why", [(1e12, "below 1,000,000,000,000"), ("2000000000000", "below 1,000,000,000,000"),
                                        (-3, "zero or more")])
def test_a_quantity_the_apply_would_refuse_is_a_problem_on_its_row(exported, typed, why):
    """BUG-116: the preview knows the bounds the apply holds (zero or more, below 10^12, QA BUG-073): the row is a
    problem, an edited line and a new row alike, and the other rows still apply."""
    result, codes, data = exported
    info = {"boqId": "b1", "primary": codes["id"], "lines": result["lines"]}
    line = next(l for l in result["lines"] if l["ruleId"] == "walls" and l["quantity"])

    def change(sheet):
        row = next(row for row in sheet.iter_rows(min_row=6) if row[8].value == line["key"])
        row[3].value = typed
        new_rows([[None, "Too much", "m2", typed], [None, "Extra wall", "m2", 999_999_999_999.5]])(sheet)
    report = boq_import.read(edited(data, change), info)
    assert [(p["column"], why in p["message"]) for p in report["problems"]] == [("D", True), ("D", True)], report["problems"]
    assert not report["overrides"]
    assert [entry["item"]["item"]["description"] for entry in report["manualItems"]] == ["Extra wall"]
