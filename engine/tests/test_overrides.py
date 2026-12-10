from io import BytesIO

import pytest
from openpyxl import load_workbook
from test_duplex import run

from ifc_boq.export_xlsx import export


def edit(key, **answer):
    return {"scope": "project", "questionId": f"override:{key}", "answer": answer}


def test_quantity_edit_flows_into_element_derived_formula(duplex_parsed):
    before = run(duplex_parsed)
    wall = next(line for line in before["lines"] if line["ruleId"] == "walls" and "Foundation - Concrete" in line["description"])
    wall_elements = {part["guid"] for part in wall["trace"]["elements"]}
    original_derived = next(line for line in before["lines"] if line["ruleId"] == "formwork-walls")
    extra = sum(part["quantity"] or 0 for part in original_derived["trace"]["elements"] if part["guid"] in wall_elements)
    assert extra > 0
    result = run(duplex_parsed, decisions=[edit(wall["key"], quantity=wall["quantity"] * 2, reason="Site survey")])
    by_key = {line["key"]: line for line in result["lines"]}
    assert by_key[wall["key"]]["overridden"]["engineQuantity"] == pytest.approx(wall["quantity"], abs=1e-6)
    assert by_key[wall["key"]]["quantity"] == pytest.approx(wall["quantity"] * 2, abs=1e-6)
    derived = by_key[original_derived["key"]]
    assert derived["quantity"] == pytest.approx(original_derived["quantity"] + extra, abs=0.021)
    assert any("source quantity edited" in trace["note"] for trace in derived["trace"]["elements"])
    assert any(log["code"] == "log.decision.line_override" and log["lineKey"] == wall["key"] for log in result["log"])


def test_an_excluded_source_line_no_longer_feeds_derived_lines(duplex_parsed):
    """P54 (Q48, TF-056): excluding a source line drops it from its derived lines, as an edit to 0 does."""
    before = run(duplex_parsed)
    wall = next(line for line in before["lines"] if line["ruleId"] == "walls" and "Foundation - Concrete" in line["description"])
    original = next(line for line in before["lines"] if line["ruleId"] == "formwork-walls")
    zeroed = run(duplex_parsed, decisions=[edit(wall["key"], quantity=0, reason="Not in this package")])
    excluded = run(duplex_parsed, decisions=[edit(wall["key"], excluded=True, reason="Not in this package")])
    as_zero = next(line for line in zeroed["lines"] if line["key"] == original["key"])
    derived = next(line for line in excluded["lines"] if line["key"] == original["key"])
    assert as_zero["quantity"] < original["quantity"]
    assert derived["quantity"] == pytest.approx(as_zero["quantity"], abs=0.011)
    assert any("source line excluded" in trace["note"] for trace in derived["trace"]["elements"])
    step = next(s for s in derived["trace"]["steps"] if s["code"] == "trace.derive.excluded")
    assert step["value"] == 0 and step["params"]["sourceLine"] == wall["key"]
    assert "_excluded" not in next(line for line in excluded["lines"] if line["key"] == wall["key"])


def test_codes_exclusion_orphans_and_xlsx(duplex_parsed):
    systems = ("acme-cost-codes", "demo-trades")
    original = run(duplex_parsed, classes=systems)
    item = next(line for line in original["lines"] if {"acme-cost-codes", "demo-trades"} <= line["codes"].keys())
    old_code = item["codes"][systems[0]]["code"]
    target_code = "D.02" if old_code != "D.02" else "D.01"
    result = run(duplex_parsed, classes=systems, decisions=[
        edit(item["key"], codes={systems[0]: target_code}, description="=1+2", excluded=True, reason="Out of contract"),
        edit("removed line", quantity=1, reason="Historical"),
    ])
    line = next(line for line in result["lines"] if line["key"] == item["key"])
    assert line["codes"][systems[0]]["code"] == target_code
    # The other system's code stays; its item text reads the edited description (review C-23: "{description}").
    assert {k: v for k, v in line["codes"][systems[1]].items() if k != "text"} == {k: v for k, v in item["codes"][systems[1]].items() if k != "text"}
    assert "=1+2" in line["codes"][systems[1]].get("text", "=1+2")
    assert line["overridden"]["engineCodes"] == {systems[0]: old_code}
    assert line["overridden"]["engineDescription"] == item["description"]
    assert any(q["id"] == "orphan:removed line" and not q["blocking"] for q in result["questions"])
    book = load_workbook(BytesIO(export(result, {})))
    assert "=1+2" not in [cell.value for cell in book["BoQ"]["B"]]
    assert book["Excluded lines"]["B2"].value == "=1+2"
    assert book["Excluded lines"]["B2"].data_type == "s"
    assert book["Excluded lines"]["E2"].value == "Out of contract"
    assert any(cell.data_type == "f" for cell in book["BoQ"]["F"])
    book.close()


def test_unit_requires_quantity(duplex_parsed):
    with pytest.raises(ValueError, match="requires a quantity"):
        run(duplex_parsed, decisions=[edit("old", unit="m")])


def test_an_edit_to_a_code_no_longer_in_the_list_is_reported_not_dropped(duplex_parsed):
    """BR-09 (TF-052): the line keeps its engine code, and says the edit wasn't applied."""
    original = run(duplex_parsed)
    item = next(line for line in original["lines"] if "acme-cost-codes" in line["codes"])
    result = run(duplex_parsed, decisions=[edit(item["key"], codes={"acme-cost-codes": "Q.77"})])
    line = next(line for line in result["lines"] if line["key"] == item["key"])
    assert line["codes"]["acme-cost-codes"]["code"] == item["codes"]["acme-cost-codes"]["code"]
    assert any("Q.77" in note and "not applied" in note for note in line["notes"]), line["notes"]
    warning = next(w for w in result["warnings"] if w["code"] == "unknown_code" and w["params"].get("edit"))
    assert warning["params"]["code"] == "Q.77"
    assert any(entry["code"] == "log.decision.edit_not_applied" and entry["lineKey"] == item["key"] for entry in result["log"])


def test_a_reorder_only_edit_of_a_vanished_line_becomes_an_orphan(duplex_parsed):
    result = run(duplex_parsed, decisions=[edit("gone line", sortAfter="walls | x")])
    assert any(q["id"] == "orphan:gone line" for q in result["questions"])


def test_an_orphan_edit_is_named_as_the_sheet_named_its_line(duplex_parsed):
    """QA BUG-076: the question showed the raw line key. The edit keeps the line's description from when it was made
    (`descriptionAtEdit`, set by the backend), an edited description wins, and only an edit that has neither falls
    back to the key. The question id stays the key's (rule 9: stored answers must keep matching)."""
    key = "walls | Removed - Concrete (435mm) | True |  | m2"
    result = run(duplex_parsed, decisions=[
        edit(key, quantity=1, reason="Site", descriptionAtEdit="Wall, Removed - Concrete (435mm)"),
        edit("typed | key", quantity=1, reason="Site", description="My own text", descriptionAtEdit="Engine text"),
        edit("api | only", quantity=1, reason="Site"),
    ])
    asked = {q["id"]: q for q in result["questions"] if q["kind"] == "orphan_override"}
    kept = asked["orphan:" + key]
    assert kept["params"] == {"lineKey": key, "description": "Wall, Removed - Concrete (435mm)"}
    assert "'Wall, Removed - Concrete (435mm)'" in kept["message"] and key not in kept["message"]
    assert asked["orphan:typed | key"]["params"]["description"] == "My own text"
    assert asked["orphan:api | only"]["params"] == {"lineKey": "api | only", "description": "api | only"}


def test_a_text_edit_keeps_the_line_in_its_place(duplex_parsed):
    """F06 §13, BR-28 (TF-105): lines sort by the engine's text, so an edit doesn't renumber its section."""
    original = run(duplex_parsed)
    keys = [line["key"] for line in original["lines"]]
    last = next(line for line in reversed(original["lines"]) if line["ruleId"] == "slabs")
    result = run(duplex_parsed, decisions=[edit(last["key"], description="AAA exterior slab on grade (edited text)")])
    assert [line["key"] for line in result["lines"]] == keys


def test_a_unit_edit_note_names_both_units(duplex_parsed):
    """TF-108: "quantity edited: 0.9 → 905" said nothing about t → kg."""
    original = run(duplex_parsed)
    steel = next(line for line in original["lines"] if line["ruleId"] == "steel-sections")
    result = run(duplex_parsed, decisions=[edit(steel["key"], quantity=905, unit="kg", reason="Supplier list")])
    line = next(line for line in result["lines"] if line["key"] == steel["key"])
    assert any(note.startswith("quantity edited:") and f" {steel['unit']} → 905 kg" in note for note in line["notes"]), line["notes"]


def test_an_edit_whose_engine_quantity_moved_is_stale_until_kept(duplex_parsed):
    """Review D-36 (ENG-019, BR-09): the engine value at the edit is kept with it; a move beyond 0.5 % marks the line
    and asks, non-blocking; "keep" for that value settles it until the value moves again."""
    from ifc_boq.overrides import stale_question_id
    before = run(duplex_parsed)
    wall = next(line for line in before["lines"] if line["ruleId"] == "walls" and line["quantity"])
    now = wall["quantity"]

    def edited(at, *more):
        result = run(duplex_parsed, decisions=[edit(wall["key"], quantity=123.0, reason="Site", engineQuantityAtEdit=at), *more])
        line = next(x for x in result["lines"] if x["key"] == wall["key"])
        return line, [q for q in result["questions"] if q["kind"] == "stale_override"]

    line, asked = edited(now)
    assert line["overridden"]["engineQuantityAtEdit"] == pytest.approx(now) and "stale" not in line["overridden"]
    assert asked == []
    assert edited(now * 1.004)[1] == []                       # within 0.5 %: the same value
    line, asked = edited(now * 0.8)
    assert line["overridden"]["stale"] is True and line["quantity"] == 123.0
    assert [q["id"] for q in asked] == [stale_question_id(wall["key"], now)]
    assert asked[0]["blocking"] is False and asked[0]["params"]["atEdit"] == pytest.approx(now * 0.8)
    kept = {"scope": "project", "questionId": asked[0]["id"], "answer": "keep"}
    line, asked = edited(now * 0.8, kept)
    assert asked == [] and "stale" not in line["overridden"]
    # An edit from before D-36 carries no value at the edit: never stale.
    plain = run(duplex_parsed, decisions=[edit(wall["key"], quantity=123.0, reason="Site")])
    assert "engineQuantityAtEdit" not in next(x for x in plain["lines"] if x["key"] == wall["key"])["overridden"]
