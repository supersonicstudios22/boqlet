"""Imperial output (review D-09, DEC-191): lines are measured, rounded and keyed in their rule's unit; an imperial
project's run adds each line's `display` in the imperial counterpart of its unit, and the Excel shows it."""
import json
from io import BytesIO

import jsonschema
import pytest
from openpyxl import load_workbook
from test_duplex import run

from ifc_boq import presets
from ifc_boq.export_xlsx import export
from ifc_boq.paths import SCHEMAS
from ifc_boq.pipeline import get_boq
from ifc_boq.sheets import boq_import
from ifc_boq.units import IMPERIAL_DISPLAY, PER_SI, display

FT, YD, LB = 0.3048, 0.9144, 0.45359237         # exact, by definition


@pytest.mark.parametrize("unit, quantity, shown, expected", [
    ("mm", 25.4, "in", 1.0),
    ("cm", 254.0, "in", 100.0),
    ("m", 3.048, "ft", 10.0),
    ("km", 1.0, "ft", 1000 / FT),
    ("mm2", 1e6, "ft2", 1 / FT ** 2),
    ("cm2", 1e4, "ft2", 1 / FT ** 2),
    ("m2", 100.0, "ft2", 100 / FT ** 2),
    ("m3", 1.0, "yd3", 1 / YD ** 3),
    ("m3", 764.554857984 / 1000, "yd3", 1.0),
    ("g", 453.59237, "lb", 1.0),
    ("kg", 1000.0, "lb", 1000 / LB),
    ("t", 0.90718474, "tn", 1.0),                 # a short ton is 2,000 lb
    ("t", 1.0, "tn", 1000 / LB / 2000),
])
def test_display_converts_each_dimension(unit, quantity, shown, expected):
    got = display(quantity, unit, "imperial")
    assert got["unit"] == shown == IMPERIAL_DISPLAY[unit]
    # E-07: the registry's factors are built from 0.3048 m, 0.0254 m and 0.45359237 kg (units.ts): exact, then
    # rounded as the measured quantity reads (BUG-064): to its decimals, and at least two
    places = max(2, len(f"{quantity:.6f}".rstrip("0").split(".")[1]))
    assert got["quantity"] == pytest.approx(round(expected, places), abs=1e-9)
    assert got["quantity"] == round(got["quantity"], places)


@pytest.mark.parametrize("unit, quantity, expected", [
    ("m2", 267.16, 2875.69),            # the QA line: was 2 875.686307 ft2 beside 267.16 m2
    ("m2", 64.42, 693.41),
    ("m3", 16.53, 21.62),
    ("t", 0.89, 0.98),
    ("m", 21.0, 68.9),                  # a whole number of metres still shows two decimals of a foot (68.90)
    ("mm", 2400.0, 94.49),
    ("m2", 12.345678, 132.887772),      # an unrounded quantity keeps its six
])
def test_display_is_rounded_as_the_measured_quantity_reads(unit, quantity, expected):
    """BUG-064: an imperial BoQ showed six decimals where the metric line had the rule's two."""
    assert display(quantity, unit, "imperial")["quantity"] == expected


def test_display_leaves_flagged_unmapped_and_metric_alone():
    assert display(None, "m2", "imperial") == {"unit": "ft2", "quantity": None}
    for unit in ("nr", "item", "ft2", "lb", "yd3", "tn"):
        assert display(5.0, unit, "imperial") is None
    assert display(5.0, "m2", "metric") is None
    assert display(5.0, None, "imperial") is None


def test_an_unknown_unit_system_is_refused(duplex_parsed):
    rs, lib = presets.load_rule_set("as-modelled")
    with pytest.raises(ValueError, match="unit system"):
        get_boq(duplex_parsed, rs, [], [presets.load_dictionary("global-seed")], presets.resolution(), [], lib,
                unit_system="furlongs")


def imperial_run(parsed, decisions=()):
    rs, lib = presets.load_rule_set("as-modelled")
    return get_boq(parsed, rs, [presets.load_classification("acme-cost-codes")],
                   [presets.load_dictionary("global-seed")], presets.resolution(), list(decisions), lib,
                   unit_system="imperial")


@pytest.fixture(scope="module")
def metric(duplex_parsed):
    return run(duplex_parsed)


@pytest.fixture(scope="module")
def imperial(duplex_parsed):
    return imperial_run(duplex_parsed)


def test_an_imperial_run_measures_the_same_lines_and_shows_them_converted(metric, imperial):
    strip = ("display",)
    assert len(imperial["lines"]) == len(metric["lines"])
    shown_units = set()
    for m, i in zip(metric["lines"], imperial["lines"]):
        bare = {k: v for k, v in i.items() if k not in strip}
        bare["trace"] = {**i["trace"], "elements": [{k: v for k, v in e.items() if k != "display"} for e in i["trace"]["elements"]]}
        assert bare == {k: v for k, v in m.items() if k not in strip}
        if m["unit"] in IMPERIAL_DISPLAY:
            target = IMPERIAL_DISPLAY[m["unit"]]
            assert i["display"]["unit"] == target
            shown_units.add(target)
            if m["quantity"] is None:
                assert i["display"]["quantity"] is None
            else:
                factor = PER_SI[target] / PER_SI[m["unit"]]
                # BUG-064: rounded as the measured quantity reads (its decimals, at least two), never six for 267.16
                places = max(2, len(f"{m['quantity']:.6f}".rstrip("0").split(".")[1]))
                assert i["display"]["quantity"] == pytest.approx(m["quantity"] * factor, abs=0.5 * 10 ** -places + 1e-9)
                assert i["display"]["quantity"] == round(i["display"]["quantity"], places)
        else:
            assert "display" not in i
    assert {"ft2", "yd3", "tn"} <= shown_units                  # the Duplex has areas, volumes and steel in t
    assert any("display" not in line for line in imperial["lines"])   # counts stay as they are
    assert imperial["ruleSet"]["meta"]["unitSystem"] == "imperial"
    assert imperial["stats"]["lines"] == metric["stats"]["lines"]


def test_a_question_quotes_its_quantities_in_the_display_unit_too(metric, imperial):
    """BUG-065: beside a sheet in yd3 a question read "the file gives the volume as 2.011 m3". The engine adds the
    converted quantities as `params.display`; everything else of the question is the metric run's."""
    asked = [q for q in imperial["questions"] if q["code"] == "question.contradiction"]
    assert asked and {q["params"]["unit"] for q in asked} <= set(IMPERIAL_DISPLAY)
    for q in asked:
        p = q["params"]
        shown = p["display"]
        assert shown["unit"] == IMPERIAL_DISPLAY[p["unit"]]
        for name in ("reported", "geometry"):
            assert shown[name] == display(p[name], p["unit"], "imperial")["quantity"]
            assert shown[name] == pytest.approx(p[name] * PER_SI[shown["unit"]] / PER_SI[p["unit"]], abs=0.005)
    bare = [{**q, "params": {k: v for k, v in q["params"].items() if k != "display"},
             "affectedLines": [{k: v for k, v in a.items() if k != "display"} for a in q.get("affectedLines", [])]}
            for q in imperial["questions"]]
    assert bare == [{**q, "affectedLines": q.get("affectedLines", [])} for q in metric["questions"]]
    assert not [q for q in metric["questions"] if "display" in (q.get("params") or {})]
    # a count or a question without quantities has none
    assert not [q for q in imperial["questions"] if q["code"] not in ("question.contradiction",) and "display" in q["params"]]


def test_a_metric_run_has_no_display(metric):
    assert not any("display" in line for line in metric["lines"])
    assert metric["ruleSet"]["meta"]["unitSystem"] == "metric"


def test_an_imperial_result_matches_the_typescript_contract(imperial):
    schema = json.loads((SCHEMAS / "boq-result.schema.json").read_text(encoding="utf-8"))
    jsonschema.validate(json.loads(json.dumps(imperial)), schema)


def test_display_follows_a_quantity_edit(duplex_parsed, imperial):
    line = next(l for l in imperial["lines"] if l["unit"] == "m2" and l["quantity"])
    edit = {"scope": "project", "questionId": f"override:{line['key']}",
            "answer": {"quantity": 100.0, "reason": "site measure"}}
    edited = next(l for l in imperial_run(duplex_parsed, [edit])["lines"] if l["key"] == line["key"])
    assert edited["quantity"] == 100.0
    assert edited["display"] == display(100.0, "m2", "imperial")
    assert edited["display"]["quantity"] == 1076.39                 # 100 / 0.3048^2 = 1076.391..., as 100.00 reads


def _meta(**extra):
    codes, _ = presets.load_classification("acme-cost-codes")
    return {"modelName": "Duplex", "classifications": [{"id": codes["id"], "name": codes["name"]}], **extra}


def _boq_rows(book):
    """(key, unit, quantity) of each line row on the BoQ sheet, from the hidden key column."""
    ws = book["BoQ"]
    return {row[8].value: (row[2].value, row[3].value) for row in ws.iter_rows(min_row=6) if row[8].value}


def test_the_imperial_workbook_shows_display_units(imperial):
    book = load_workbook(BytesIO(export(imperial, _meta(boqId="b1"))))
    rows = _boq_rows(book)
    by_key = {l["key"]: l for l in imperial["lines"]}
    units = {unit for unit, _ in rows.values()}
    assert {"ft2", "yd3", "tn"} <= units and not units & {"m2", "m3", "t"}
    for key, (unit, quantity) in rows.items():
        shown = by_key[key].get("display") or by_key[key]
        assert (unit, quantity) == (shown["unit"], shown["quantity"])
    # a subtotal over lines sharing a display unit sums them in it
    ws = book["BoQ"]
    subtotals = [row for row in ws.iter_rows(min_row=6) if str(row[1].value or "").strip().startswith("Subtotal")]
    assert any(row[2].value == "ft2" for row in subtotals)
    assert not any(row[2].value in {"m2", "m3", "t"} for row in subtotals)
    # the Calculation sheet stays as measured; the Lines sheet has both
    calc_units = {row[2].value for row in book["Calculation"].iter_rows(min_row=5)}
    assert "m2" in calc_units and "ft2" not in calc_units
    head = [c.value for c in book["Lines"][1]]
    assert head[4:9] == ["Unit", "Quantity", "Unit (shown)", "Quantity (shown)", "Source"]
    first = next(l for l in imperial["lines"] if "display" in l)
    row = next(r for r in book["Lines"].iter_rows(min_row=2, values_only=True) if r[0] == first["key"])
    assert row[4:8] == (first["unit"], first["quantity"], first["display"]["unit"], first["display"]["quantity"])


def test_the_metric_workbook_is_unchanged(metric):
    book = load_workbook(BytesIO(export(metric, _meta())))
    head = [c.value for c in book["Lines"][1]]
    assert head[:7] == ["Key", "Rule", "Kind", "Description", "Unit", "Quantity", "Source"]
    assert "Unit (shown)" not in head
    rows = _boq_rows(load_workbook(BytesIO(export(metric, _meta(boqId="b1")))))
    by_key = {l["key"]: l for l in metric["lines"]}
    assert all((unit, quantity) == (by_key[k]["unit"], by_key[k]["quantity"]) for k, (unit, quantity) in rows.items())


def _edit_quantity(result, key, value, lines):
    """Export `result`, type `value` into the quantity of line `key` on the BoQ sheet, read the edits back against
    `lines` (the BoQ's lines at import time)."""
    book = load_workbook(BytesIO(export(result, _meta(boqId="b1"))))
    ws = book["BoQ"]
    r = next(row[0].row for row in ws.iter_rows(min_row=6) if row[8].value == key)
    ws.cell(r, 4, value)
    out = BytesIO()
    book.save(out)
    codes, _ = presets.load_classification("acme-cost-codes")
    return boq_import.read(out.getvalue(), {"boqId": "b1", "primary": codes["id"], "lines": lines})


def test_an_edit_typed_in_the_display_unit_is_stored_in_the_lines(imperial, metric):
    line = next(l for l in imperial["lines"] if l["unit"] == "m2" and l["quantity"] and not l.get("excluded"))
    snap = load_workbook(BytesIO(export(imperial, _meta(boqId="b1"))))["_boqlet"]
    assert [c.value for c in snap[2] if c.value is not None] == ["key", "ref", "description", "unit", "quantity", "top", "measuredUnit"]
    recorded = {row[0]: (row[3], row[6]) for row in snap.iter_rows(min_row=3, values_only=True)}
    assert recorded[line["key"]] == ("ft2", "m2")
    # 1,000 ft2 typed on the BoQ sheet is an edit of 92.90304 m2: the line stays in m2, no unit edit
    for lines in (imperial["lines"], metric["lines"]):         # read from the workbook, whatever the lines are now
        report = _edit_quantity(imperial, line["key"], 1000, lines)
        edits = [o["edit"] for o in report["overrides"] if o["edit"]["lineKey"] == line["key"]]
        assert edits and edits[0]["quantity"] == pytest.approx(1000 * FT ** 2, abs=1e-6)
        assert "unit" not in edits[0] and line["unit"] == "m2"
        # the rows nobody touched are no edits, though their cells hold converted values
        assert [o["edit"]["lineKey"] for o in report["overrides"] if o["change"] != "excluded"] == [line["key"]]
        assert not report["problems"]
    # a count, shown as it is measured, is taken as typed
    count = next(l for l in imperial["lines"] if "display" not in l and l["quantity"] and not l.get("excluded"))
    edits = [o["edit"] for o in _edit_quantity(imperial, count["key"], 7, imperial["lines"])["overrides"]
             if o["edit"]["lineKey"] == count["key"]]
    assert edits[0]["quantity"] == 7


def test_a_metric_workbook_imports_as_before(metric):
    snap = load_workbook(BytesIO(export(metric, _meta(boqId="b1"))))["_boqlet"]
    assert [c.value for c in snap[2] if c.value is not None] == ["key", "ref", "description", "unit", "quantity", "top"]
    assert all(len(row) < 7 or row[6] is None for row in snap.iter_rows(min_row=2, values_only=True))
    line = next(l for l in metric["lines"] if l["unit"] == "m2" and l["quantity"] and not l.get("excluded"))
    report = _edit_quantity(metric, line["key"], 1000, metric["lines"])
    assert [o["edit"] for o in report["overrides"] if o["change"] != "excluded"] == [{"lineKey": line["key"], "quantity": 1000}]


# ------------------------------------------------------------------ E-07: the display unit on every list of lines
def test_e07_trace_shares_affected_lines_and_the_diff_carry_the_display(imperial, metric):
    """Each element's share of an imperial line, a question's affected lines and the change report's snapshots carry
    the display unit; a metric run carries none; a units switch alone is no line change."""
    import copy

    from ifc_boq.diff import compare
    line = next(l for l in imperial["lines"] if l.get("display") and l["unit"] == "m2" and l["trace"]["elements"])
    for e in line["trace"]["elements"]:
        if e["quantity"] is not None:
            assert e["display"] == display(e["quantity"], "m2", "imperial")["quantity"]
    assert not any("display" in e for l in metric["lines"] for e in l["trace"]["elements"])
    affected = [a for q in imperial["questions"] for a in q.get("affectedLines", [])]
    shown = {l["key"]: l.get("display") for l in imperial["lines"]}
    assert affected and all(a.get("display") == shown[a["key"]] for a in affected)
    assert not compare(metric, imperial)["lines"]
    later = copy.deepcopy(imperial)
    moved = next(l for l in later["lines"] if l["key"] == line["key"])
    moved["quantity"] += 1.0
    moved["display"] = display(moved["quantity"], "m2", "imperial")
    (change,) = compare(imperial, later)["lines"]
    assert change["before"]["display"] == line["display"] and change["after"]["display"] == moved["display"]


def test_the_imperial_ifc_cost_schedule_writes_the_measured_quantities(imperial):
    """BUG-140: the IFC cost schedule carries each line's measured quantity in SI units, not the display value (rounded
    since D315) converted back: an imperial line's item quantity is its measured one to 1e-9 (a tonne line in kg)."""
    import copy

    import ifcopenshell

    from ifc_boq.export_formats import FORMATS
    from ifc_boq.export_ifc_cost import QUANTITY, _guid
    from ifc_boq.units import DIMENSION
    result = copy.deepcopy(imperial)
    mass = next(l for l in result["lines"] if l.get("display") and l["unit"] == "m3" and l["quantity"])
    mass["unit"], mass["quantity"] = "t", 12.3456789
    mass["display"] = display(mass["quantity"], "t", "imperial")
    f = ifcopenshell.file.from_string(FORMATS["ifc"].render(result, _meta(boqId="b1")).decode("utf-8"))
    items = {item.GlobalId: item for item in f.by_type("IfcCostItem")}
    checked = 0
    for line in result["lines"]:
        if line.get("excluded") or not line.get("display") or line["quantity"] is None:
            continue
        (quantity,) = items[_guid("b1", "line", line["key"])].CostQuantities
        value = getattr(quantity, QUANTITY[DIMENSION[line["unit"]]][1])
        assert abs(value - line["quantity"] / PER_SI[line["unit"]]) < 1e-9, (line["key"], line["unit"], value)
        checked += 1
    assert checked > 5 and abs(items[_guid("b1", "line", mass["key"])].CostQuantities[0].WeightValue - 12345.6789) < 1e-9
