"""DEC-415 "Rename for every BoQ": the line text the app writes (apps/app/src/features/boq-sheet/line-origin.ts,
`meaningFirst`) prints the meaning of a type where its name has one, and the old text otherwise. No engine change:
a blank reading `element_type` prints the meaning's label (E-14) and an expression that gives "" prints nothing (E-16)."""
import copy

from ifc_boq import presets
from ifc_boq.expr import Expr
from ifc_boq.pipeline import get_boq
from ifc_boq.templates import render, term_words

# As modelled's Doors line text, written by `meaningFirst` (the app's unit test holds the same string).
WRAPPED = (
    '{expr: IF(element_type = NULL, "", element_type)}'
    '{expr: IF(element_type = NULL, "Door", "")}'
    '{expr: IF(element_type = NULL, IF(family_name = NULL, "", " " + family_name), "")}'
    '{expr: IF(element_type = NULL, IF(type_name = NULL, "", ", " + type_name), "")}'
    '{expr: IF(p.lines_by_storey, ", " + storey, "")}'
)
TERMS = {"door.t2": {"id": "door.t2", "category": "element_type", "label": "Door T2", "labels": {"sr": "Vrata T2"}}}


def _render(context):
    return render(WRAPPED, Expr({}), {"p": {"lines_by_storey": False}, **context}, words=term_words(TERMS, "en"))


def test_the_wrapped_text_prints_the_meaning_or_the_old_text():
    assert _render({"element_type": "door.t2", "family_name": "2", "type_name": "Door CI30 double"}) == "Door T2"
    assert _render({"element_type": None, "family_name": "2", "type_name": "Door CI30 double"}) == "Door 2, Door CI30 double"
    assert _render({"element_type": None, "family_name": None, "type_name": None}) == "Door"
    by_storey = render(WRAPPED, Expr({}), {"p": {"lines_by_storey": True}, "element_type": "door.t2", "storey": "Level 1"},
                       words=term_words(TERMS, "sr"))
    assert by_storey == "Vrata T2, Level 1"


def test_a_run_names_the_type_by_its_meaning_and_leaves_the_others(duplex_parsed):
    rs, lib = presets.load_rule_set("as-modelled")
    seed = presets.load_dictionary("global-seed")
    before = get_boq(copy.deepcopy(duplex_parsed), rs, [], [seed], presets.resolution(), [], lib)
    doors = [l for l in before["lines"] if l["ruleId"] == "doors" and l["keys"].get("type_name")]
    assert len({l["keys"]["type_name"] for l in doors}) >= 2, "the Duplex has several door types"
    renamed = doors[0]["keys"]["type_name"]

    changed = copy.deepcopy(rs)
    for item in changed["items"]:
        if item["id"] == "doors":
            item["description"] = WRAPPED
    lib = {**lib, changed["id"]: changed}
    firm = {
        "schemaVersion": "1.0", "id": "firm-names", "name": "Firm names", "version": "1", "layer": "company",
        "terms": [{"id": "door.t2", "category": "element_type", "label": "Door T2"}],
        "entries": [{"id": "type-door-t2", "field": "type_name", "match": {"exact": renamed}, "term": "door.t2",
                     "when": 'ifc_class = "IfcDoor"', "source": "user"}],
    }
    after = get_boq(copy.deepcopy(duplex_parsed), changed, [], [seed, firm], presets.resolution(), [], lib)
    old = {l["key"]: l["description"] for l in doors}
    for line in (l for l in after["lines"] if l["ruleId"] == "doors"):
        if line["keys"].get("type_name") == renamed:
            assert line["description"].startswith("Door T2"), line["description"]
            assert renamed not in line["description"]
        elif line["key"] in old:
            assert line["description"] == old[line["key"]]
    assert any(l["keys"].get("type_name") == renamed for l in after["lines"])
