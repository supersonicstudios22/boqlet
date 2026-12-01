"""
The trace names every decision and source behind a line (review E-10: N-08, N-13, N-49).

- A name answer (`name:{field}:{raw}`) and an `unmatched` answer are named on the trace elements they moved, as
  contradiction answers are (A-06), not only counted in `decisionsApplied`.
- While a `duplicate_conflict` is open, the lines its kept copy feeds are "to confirm" (as contradictions, A-05).
- Values measured outside the main path name their source: a room's (property or its solid), an aggregate's (its
  parts); a formula over the faces list names each face it reads.

Built by hand (one element each), so each rule is pinned without an IFC file.
"""
from __future__ import annotations

import copy

from test_concrete_frame import frame_doc, member
from test_measurement_defaults import proxy_doc, run_as_modelled

from ifc_boq import presets
from ifc_boq.pipeline import get_boq


def run(parsed, decisions: dict | None = None) -> dict:
    rs, lib = presets.load_rule_set("as-modelled")
    decs = [{"questionId": q, "answer": a, "decidedBy": "A. Estimator"} for q, a in (decisions or {}).items()]
    return get_boq(parsed, rs, [presets.load_classification("acme-cost-codes")], [presets.load_dictionary("global-seed")],
                   presets.resolution(), decs, lib)


def trace_decisions(r: dict, guid: str) -> set[str]:
    return {d["questionId"] for l in r["lines"] for e in l["trace"]["elements"] if e["guid"] == guid
            for d in e.get("decisions", ())}


# ---------------------------------------------------------------- N-08: name and unmatched answers
def test_a_name_answer_is_named_on_the_elements_it_moved():
    col = member("c1", "IfcColumn", "mystery", (0, 0, 0, 0.4, 0.4, 3))
    d = frame_doc(col)
    d["catalogues"]["materials"].append({"id": "mystery", "name": "Mix 7B"})
    qid = "name:material:Mix 7B"
    assert qid in {q["id"] for q in run(copy.deepcopy(d))["questions"]}
    r = run(copy.deepcopy(d), {qid: "concrete.in_situ"})
    assert qid in trace_decisions(r, "c1")
    named = next(x for l in r["lines"] for e in l["trace"]["elements"] if e["guid"] == "c1"
                 for x in e.get("decisions", ()) if x["questionId"] == qid)
    assert named["answer"] == "concrete.in_situ" and named["by"] == "A. Estimator"


def test_an_unmatched_answer_is_named_on_the_elements_it_put_on_a_rule():
    qid = "unmatched:IfcBuildingElementProxy:Honey Locust"
    plain = run_as_modelled(proxy_doc())
    assert qid in {q["id"] for q in plain["questions"]}
    rs, lib = presets.load_rule_set("as-modelled")
    r = get_boq(proxy_doc(), rs, [], [presets.load_dictionary("global-seed")], presets.resolution(),
                [{"questionId": qid, "answer": "mep-items"}], lib)
    assert qid in trace_decisions(r, "proxy-1")


# ---------------------------------------------------------------- N-49: sources outside the main path
def test_an_aggregate_summed_from_its_parts_names_them_as_its_source():
    from ifc_boq.log import CalcLog
    from ifc_boq.measure import roll_up_parts
    parts = [{"guid": g, "net_volume": 1.0, "gross_volume": 1.0, "net_area": 2.0, "gross_area": 2.0, "family": "planar",
              "child_guids": [], "thickness": 0.5, "parent_guid": "roof"} for g in ("s1", "s2")]
    roof = {"guid": "roof", "name": "Roof", "net_volume": None, "gross_volume": None, "net_area": None, "gross_area": None,
            "thickness": None, "child_guids": ["s1", "s2"], "provenance": {}, "warnings": [], "family": "assembly"}
    roll_up_parts([roof, *parts], {"s1", "s2"}, CalcLog())
    assert roof["net_volume"] == 2.0 and roof["sources"]["net_volume"]["basis"] == "parts"
    assert roof["sources"]["net_area"]["basis"] == "parts"


def test_a_room_names_where_its_floor_area_came_from(duplex_parsed):
    """The Duplex rooms have no stated floor area: it comes from the room solid, and the trace says so."""
    from ifc_boq.log import CalcLog
    from ifc_boq.measure import build
    from ifc_boq.names import Resolver
    rv = Resolver([presets.load_dictionary("global-seed")], presets.resolution())
    out, _ = build(duplex_parsed, rv, CalcLog())
    rooms = [m for m in out if m["family"] == "space" and m.get("floor_area")]
    assert rooms and all(m["sources"]["floor_area"]["basis"] in ("room_solid", "property") for m in rooms)
    assert all(m["sources"]["net_area"] == {"basis": "same", "uses": ["floor_area"]} for m in rooms)


def test_a_formula_over_the_faces_names_each_face(duplex_parsed):
    """As modelled's wall formwork sums `src.faces.gross_area` of sides a and b: its trace names each face it read."""
    r = run_as_modelled(duplex_parsed)
    traced = [e for l in r["lines"] if l["ruleId"] == "formwork-walls" for e in l["trace"]["elements"]]
    assert traced
    for e in traced:
        faces = [i for i in e.get("inputs", ()) if i.get("basis") == "face"]
        assert {i["from"] for i in faces} >= {"a", "b"} and all(i["field"] == "gross_area" for i in faces)
