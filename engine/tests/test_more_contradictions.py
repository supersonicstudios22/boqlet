"""
More contradiction kinds (review WP-D1 D-04).

- IsExternal against the wall's dictionary type: one `contradiction` question per class and type; its answer
  decides only the codes ("name": IsExternal follows the type; "property": IsExternal decides). Rule 6: every
  quantity identical whatever the answer.
- The type name's material against the element's own: one question per class and type; answered "name",
  the type name's material is the element's material (a measuring decision, like the other contradictions).
- `classification_conflict` answers choose the code.

No sample wall has an IsExternal clash after A-21 (S01's wall has no type; S09's Wall-Ext is external), so the
walls here are built by hand; S07's "SG Metal Panels roof" is the material case on a real file.
"""
from __future__ import annotations

import copy

import pytest
from test_concrete_frame import frame_doc, member

from ifc_boq import presets
from ifc_boq.pipeline import get_boq

EXT_Q = "contradiction:external:IfcWall:Exterior wall 300"
MAT_Q = "contradiction:material:IfcWall:Concrete wall 200"


def wall(guid: str, type_name: str, material: str, is_external: bool | None, y: float = 0.0) -> dict:
    w = member(guid, "IfcWall", material, (0, y, 0, 5, y + 0.3, 3))
    w["objectType"] = type_name
    w["quantities"]["geometry"]["sides"] = {"a": 15.0, "b": 15.0, "axis": [0.0, 1.0, 0.0]}
    if is_external is not None:
        w["psets"] = {"Pset_WallCommon": {"IsExternal": is_external}}
    return w


def run(parsed: dict, decisions: dict | None = None, classification=None) -> dict:
    rs, lib = presets.load_rule_set("as-modelled")
    decs = [{"questionId": q, "answer": a} for q, a in (decisions or {}).items()]
    return get_boq([{"parsed": parsed, "meshes": {}}], rs, [classification or presets.load_classification("acme-cost-codes")],
                   [presets.load_dictionary("global-seed")], presets.resolution(), decs, lib)


def walls_doc() -> dict:
    return frame_doc(wall("w1", "Exterior wall 300", "concrete", False), wall("w2", "Exterior wall 300", "concrete", False, y=2),
                     wall("w3", "Interior wall 100", "concrete", False, y=4))


def quantities(r: dict) -> dict:
    return {l["key"]: l["quantity"] for l in r["lines"]}


def codes(r: dict) -> dict:
    return {l["key"]: l["codes"]["acme-cost-codes"]["code"] for l in r["lines"] if "acme-cost-codes" in l.get("codes", {})}


def wall_code(r: dict, words: str) -> str:
    return next(l["codes"]["acme-cost-codes"]["code"] for l in r["lines"] if l["ruleId"] == "walls" and words in l["description"])


# ---------------------------------------------------------------- IsExternal
def test_an_external_type_with_isexternal_false_is_asked_once_per_type():
    r = run(walls_doc())
    qs = [q for q in r["questions"] if q["id"].startswith("contradiction:external:")]
    assert [q["id"] for q in qs] == [EXT_Q]                  # w3 (internal type, IsExternal false) agrees
    q = qs[0]
    assert q["kind"] == "contradiction" and q["code"] == "question.contradiction_external" and not q["blocking"]
    assert sorted(q["guids"]) == ["w1", "w2"] and q["params"]["says"] == "external" and q["params"]["isExternal"] is False
    assert [o["value"] for o in q["answer"]["options"]] == ["name", "property"] and q["suggestion"] == "name"
    assert wall_code(r, "Exterior wall 300") == "D.01"       # unanswered: the type decides, as A-21's map does
    lines = [l for l in r["lines"] if l["ruleId"] == "walls"]
    assert not any("toConfirm" in l for l in lines)           # no quantity rests on it


def test_answering_changes_only_codes():
    base = run(walls_doc())
    by_property = run(walls_doc(), {EXT_Q: "property"})
    by_name = run(walls_doc(), {EXT_Q: "name"})
    assert quantities(base) == quantities(by_property) == quantities(by_name)   # rule 6
    assert wall_code(by_property, "Exterior wall 300") == "D.02"               # IsExternal false: internal walls
    assert wall_code(by_name, "Exterior wall 300") == "D.01"
    for r in (by_property, by_name):
        assert EXT_Q not in {q["id"] for q in r["questions"]} and EXT_Q in r["answeredQuestionIds"]
        assert not [w for w in r["warnings"] if w["code"] == "code_check" and "Exterior wall 300" in w["message"]]
    other = {k: v for k, v in codes(base).items() if "Exterior" not in k}
    assert other == {k: v for k, v in codes(by_property).items() if "Exterior" not in k}


def test_no_question_without_isexternal_or_without_a_type():
    d = frame_doc(wall("w1", "Exterior wall 300", "concrete", None), wall("w2", "Some wall", "concrete", True, y=2))
    assert not [q for q in run(d)["questions"] if q["id"].startswith("contradiction:external:")]


# ---------------------------------------------------------------- material
def test_a_type_name_material_the_element_does_not_have():
    d = frame_doc(wall("w1", "Concrete wall 200", "timber", None))
    r = run(d)
    q = next(q for q in r["questions"] if q["id"] == MAT_Q)
    assert q["code"] == "question.contradiction_material" and q["params"]["nameMaterial"] == "concrete"
    assert q["params"]["materials"] == ["timber.lumber"] and q["suggestion"] == "layers"
    assert not [l for l in r["lines"] if l["ruleId"] == "formwork-walls"]          # timber: no formwork
    kept = run(copy.deepcopy(d), {MAT_Q: "layers"})
    assert MAT_Q not in {q["id"] for q in kept["questions"]} and quantities(kept) == quantities(r)
    named = run(copy.deepcopy(d), {MAT_Q: "name"})
    assert [l["quantity"] for l in named["lines"] if l["ruleId"] == "formwork-walls"] == [pytest.approx(30.0)]


def test_a_type_name_that_agrees_or_names_no_material_asks_nothing():
    d = frame_doc(wall("w1", "Concrete wall 200", "concrete", None), wall("w2", "Wall type A", "timber", None, y=2))
    assert not [q for q in run(d)["questions"] if q["id"].startswith("contradiction:material:")]


def test_parts_of_an_aggregate_are_not_asked():
    """A curtain wall's mullions carry the wall's type name ("...Glazing", S09): not a contradiction."""
    m = member("mullion", "IfcMember", "steel", (0, 0, 0, 0.05, 0.1, 3))
    m["objectType"], m["parentId"] = "Curtain wall glazing", "cw"
    assert not [q for q in run(frame_doc(m))["questions"] if q["id"].startswith("contradiction:material:")]


# ---------------------------------------------------------------- classification_conflict
def test_a_code_conflict_answer_chooses_the_code():
    code_list, cmap = copy.deepcopy(presets.load_classification("acme-cost-codes"))
    cmap["onConflict"] = "ask"
    cmap["rules"] = [{"id": "as-external", "match": {"ruleId": "walls"}, "code": "D.01"},
                     {"id": "as-internal", "match": {"tag": "wall"}, "code": "D.02"}]
    d = frame_doc(wall("w1", "Wall type A", "concrete", None))
    r = run(d, classification=(code_list, cmap))
    q = next(q for q in r["questions"] if q["kind"] == "classification_conflict")
    assert wall_code(r, "Wall type A") == "D.01"                                 # the first rule, while open
    answered = run(copy.deepcopy(d), {q["id"]: "D.02"}, classification=(code_list, cmap))
    assert wall_code(answered, "Wall type A") == "D.02"
    assert q["id"] not in {x["id"] for x in answered["questions"]} and q["id"] in answered["answeredQuestionIds"]
    assert quantities(answered) == quantities(r)
    line = next(l for l in answered["lines"] if l["ruleId"] == "walls")
    assert line["codes"]["acme-cost-codes"]["source"] == "decision"
