"""
Questions a person can act on (review WP-C4): what an answer can move, in plain words, with the questions that
change nothing kept apart. Synthetic documents from test_reported_quantities.py; the Duplex for a real run.
"""
from __future__ import annotations

import copy

import pytest
from test_reported_quantities import doc, slab

from ifc_boq import presets
from ifc_boq.names import UNSPECIFIED, Resolver, TermIndex
from ifc_boq.pipeline import AFFECTED_LINES, affected_lines, get_boq


def run(parsed: dict, decisions: list | None = None) -> dict:
    rs, lib = presets.load_rule_set("as-modelled")
    return get_boq(parsed, rs, [], [presets.load_dictionary("global-seed")], presets.resolution(), decisions or [], lib)


# ------------------------------------------------------------------ C-15: affected lines, plain words, no effect
def test_a_contradiction_lists_the_lines_its_elements_feed_and_reads_plainly():
    el = slab({"BaseQuantities": {"GrossArea": 50.0, "NetVolume": 13.0}}, layer_thickness=0.2)   # mesh 10 m3: +30 %
    r = run(doc(el, layer_thickness=0.2))
    (q,) = [q for q in r["questions"] if q["kind"] == "contradiction"]
    keys = {l["key"] for l in r["lines"] if any(e["guid"] in q["guids"] for e in l["trace"]["elements"])}
    assert keys and {a["key"] for a in q["affectedLines"]} == keys and q["affectedLineCount"] == len(keys)
    line = next(l for l in r["lines"] if l["key"] == q["affectedLines"][0]["key"])
    assert q["affectedLines"][0] == {"key": line["key"], "description": line["description"], "unit": line["unit"],
                                     "quantity": line["quantity"]}
    assert "the file gives the volume as 13 m3; the geometry measures 10 m3 (-23%)" in q["message"]
    assert q["message"].endswith("Which should we use?") and "disagree" not in q["message"]


def test_the_duplex_party_wall_thickness_reads_as_the_file_says_and_the_geometry_measures(duplex_parsed):
    rs, lib = presets.load_rule_set("as-modelled")
    r = get_boq(copy.deepcopy(duplex_parsed), rs, [], [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)
    q = next(q for q in r["questions"] if q["id"].startswith("contradiction:thickness:IfcWall:"))
    assert "the file says 0.55 m thick; the geometry measures" in q["message"]
    assert q["affectedLines"] and q["affectedLineCount"] >= len(q["affectedLines"])


def test_a_name_no_rule_reads_has_no_effect_and_names_its_elements(duplex_parsed):
    rs, lib = presets.load_rule_set("as-modelled")
    r = get_boq(copy.deepcopy(duplex_parsed), rs, [], [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)
    names = [q for q in r["questions"] if q["kind"] == "unknown_name"]
    assert names
    for q in names:
        assert q["guids"], q["id"]
        assert q.get("noEffect") is (None if q["blocking"] else True)
        assert "Used" not in q["message"]


def test_affected_lines_are_capped_in_boq_order():
    lines = [{"key": f"k{i}", "description": f"Line {i}", "unit": "m2", "quantity": float(i),
              "trace": {"elements": [{"guid": "g"}]}} for i in range(AFFECTED_LINES + 5)]
    questions = [{"id": "q", "guids": ["g", "g"]}, {"id": "none"}, {"id": "other", "guids": ["x"]}]
    affected_lines(questions, lines)
    assert [a["key"] for a in questions[0]["affectedLines"]] == [f"k{i}" for i in range(AFFECTED_LINES)]
    assert questions[0]["affectedLineCount"] == AFFECTED_LINES + 5
    assert "affectedLines" not in questions[1]
    assert questions[2]["affectedLines"] == [] and questions[2]["affectedLineCount"] == 0


# ------------------------------------------------------------------ C-16: names that can always be answered
def seed_resolver() -> Resolver:
    return Resolver([presets.load_dictionary("global-seed")], presets.resolution())


@pytest.mark.parametrize("field, raw, cls, term", [
    # the S09 and S07 names that blocked: everyday materials, abbreviations, placeholders
    ("layer_material", "Damp-proofing", "IfcWall", "membrane.damp_proof"),
    ("material", "Laminate, Ivory, Matte", "IfcSlab", "finish.laminate"),
    ("type_name", "Wall-Ext_102Bwk-75Ins-100LBlk-12P", "IfcWall", "wall.external"),
    ("type_name", "Wall-Partn_12P-70MStd-12P", "IfcWall", "wall.partition"),
    ("type_name", "Int Wall 100", "IfcWall", "wall.internal"),
    ("layer_material", "SH_resin Floor", "IfcSlab", "finish.resin"),
    ("layer_material", "Carpet (1)", "IfcSlab", "finish.carpet"),
    ("material", "Softwood, Lumber", "IfcMember", "timber.lumber"),
    ("material", "Vinyl sheet", "IfcCovering", "finish.vinyl"),
    ("material", "Air", "IfcWall", UNSPECIFIED), ("layer_material", "Default", "IfcSlab", UNSPECIFIED),
    ("type_name", "<By Category>", "IfcDoor", UNSPECIFIED),
    # what the new entries must not take
    ("material", "Laminated glass", "IfcWindow", "glass"), ("layer_material", "Misc. Air Layers - Air Space", "IfcWall", "air_gap"),
    ("type_name", "Interior Door 900", "IfcDoor", None), ("material", "Render", "IfcWall", "finish.plaster"),
])
def test_the_seed_resolves_everyday_names_abbreviations_and_placeholders(field, raw, cls, term):
    assert seed_resolver().resolve(field, raw, {"ifc_class": cls})["term"] == term


def test_terms_that_fit_a_name_come_from_its_words_and_the_ifc_data():
    index = TermIndex(seed_resolver().terms)
    assert index.candidates("Wall-Ext_102Bwk", "element_type")[0] == "wall.external"
    assert index.candidates("Damp course", "material")[0] == "membrane.damp_proof"
    assert index.candidates("Bitumen felt", "material")[0] == "bituminous"
    # no word fits, but every element is an IfcWall and IsExternal says which kind
    assert index.candidates("Type A", "element_type", external=False, walls=True)[0] == "wall.internal"
    assert index.candidates("Type A", "element_type", external=True, walls=True)[0] == "wall.external"
    assert index.candidates("Type A", "element_type") == []
    assert UNSPECIFIED not in index.candidates("Default none", "other")
    assert len(index.candidates("concrete wall steel brick block", "material")) == 3


def layered(material: str) -> dict:
    parsed = doc(slab(layer_thickness=0.2), layer_thickness=0.2)
    parsed["catalogues"]["materials"][0]["name"] = material
    return parsed


def test_a_placeholder_layer_is_asked_without_blocking_and_suggests_not_relevant():
    r = run(layered("Default"))
    (q,) = [q for q in r["questions"] if q["id"] == "name:layer_material:Default"]
    assert q["blocking"] is False and q["suggestion"] == UNSPECIFIED and q["params"]["placeholder"] is True
    assert "looks like a placeholder" in q["message"]
    answered = run(layered("Default"), decisions=[{"questionId": q["id"], "answer": UNSPECIFIED}])
    assert q["id"] not in {x["id"] for x in answered["questions"]}


def test_a_blocking_name_answered_not_relevant_stops_blocking_and_is_logged():
    r = run(layered("Glurk 42"))
    (q,) = [q for q in r["questions"] if q["id"] == "name:layer_material:Glurk 42"]
    assert q["blocking"] is True and "suggestion" not in q
    answered = run(layered("Glurk 42"), decisions=[{"questionId": q["id"], "answer": UNSPECIFIED}])
    assert q["id"] not in {x["id"] for x in answered["questions"]}
    assert q["id"] in answered["answeredQuestionIds"]
    assert any(e.get("code") == "log.decision.answer_applied" and e["params"]["questionId"] == q["id"] for e in answered["log"])


# ------------------------------------------------------------------ E-05: a member's bare "metal" is asked
def member(material: str, cls: str = "IfcBeam") -> dict:
    """A 6 m x 0.1 m x 0.1 m member whose one material is `material` (S08's CHS and round bars: "Metal Stud Layer")."""
    el = slab(cls=cls, guid="beam-1", name="CHS:88.9x5.0CHS:1", type_name="88.9x5.0CHS", dx=6.0, dy=0.1, t=0.1)
    el["predefinedType"], el["materialRef"] = "BEAM", {"kind": "single", "materialId": "m-1"}
    parsed = doc(el)
    parsed["catalogues"]["materials"][0]["name"] = material
    return parsed


def rule_of(r: dict, guid: str) -> str:
    return next(l["ruleId"] for l in r["lines"] if any(e["guid"] == guid for e in l["trace"]["elements"]))


def test_e05_a_members_bare_metal_is_asked_and_measured_as_before_meanwhile():
    """E-05 (N-70): "Metal Stud Layer" on a beam reads only as `metal` (no density): kept "other members" by length while
    unanswered, asked without blocking; answered steel, the beam is billed by mass."""
    r = run(member("Metal Stud Layer"))
    q = next(q for q in r["questions"] if q["id"] == "name:material:Metal Stud Layer")
    assert q["blocking"] is False and q["suggestion"] == "metal" and q["params"]["general"] is True
    assert "names only a general material" in q["message"]
    assert rule_of(r, "beam-1") == "linear-other"
    steel = run(member("Metal Stud Layer"), decisions=[{"questionId": q["id"], "answer": "metal.steel"}])
    assert q["id"] not in {x["id"] for x in steel["questions"]}
    assert rule_of(steel, "beam-1") == "steel-sections"


def test_e05_a_metal_named_plainly_elsewhere_or_specifically_is_not_asked():
    """Only members: a "Metal" wall cladding or a stated "Aluminum" (S08's SC15012 joists) is not asked."""
    assert not [q for q in run(member("Sheet metal", cls="IfcPlate"))["questions"] if q["id"].startswith("name:material:")]
    r = run(member("Aluminum"))
    assert not [q for q in r["questions"] if q["id"].startswith("name:material:")]


# ------------------------------------------------------------------ E-13: names block only where a quantity can move
def frame_names(*named: tuple[str, str, str], classes: tuple[str, ...] = ("acme-cost-codes",),
                decisions: list | None = None) -> dict:
    """Prisms of the given classes, each of its own unknown material (a column, an unmatched proxy, a counted door)."""
    from test_concrete_frame import frame_doc
    from test_concrete_frame import member as prism
    els = [prism(guid, cls, guid, (0, 0, 0, 0.4, 0.4, 3)) for guid, cls, _ in named]
    d = frame_doc(*els)
    d["catalogues"]["materials"] += [{"id": guid, "name": raw} for guid, _, raw in named]
    rs, lib = presets.load_rule_set("as-modelled")
    return get_boq(d, rs, [presets.load_classification(c) for c in classes],
                   [presets.load_dictionary("global-seed")], presets.resolution(), decisions or [], lib)


def test_a_name_blocks_only_on_elements_a_rule_measures_by_more_than_a_count():
    r = frame_names(("c1", "IfcColumn", "Glurk 8"), ("p1", "IfcBuildingElementProxy", "Glurk 9"),
                    ("d1", "IfcDoor", "Glurk 7"))
    q = {x["raw"]: x for x in r["questions"] if x["kind"] == "unknown_name"}
    assert q["Glurk 8"]["blocking"] is True and "unmeasured" not in q["Glurk 8"]["params"]    # a column, by length
    for raw in ("Glurk 9", "Glurk 7"):          # an unmatched proxy (S03's "origin"), a counted door
        assert q[raw]["blocking"] is False and q[raw]["params"]["unmeasured"] is True, raw
        assert "noEffect" not in q[raw] and "does not hold up the BoQ" in q[raw]["message"]
    assert r["status"] == "needs_input"
    only_unmeasured = frame_names(("p1", "IfcBuildingElementProxy", "Glurk 9"), ("d1", "IfcDoor", "Glurk 7"))
    assert not [x for x in only_unmeasured["questions"] if x["kind"] == "unknown_name" and x["blocking"]]


def test_an_answer_to_a_name_that_does_not_block_still_acts():
    """DEC-32 kept: answering an unmeasured element's name is still applied and logged."""
    qid = "name:material:Glurk 9"
    r = frame_names(("p1", "IfcBuildingElementProxy", "Glurk 9"), decisions=[{"questionId": qid, "answer": "concrete"}])
    assert qid not in {x["id"] for x in r["questions"]} and qid in r["answeredQuestionIds"]


def test_a_build_up_name_answered_as_a_build_up_is_measured_and_keeps_the_elements_layers():
    """E-13: S10's composites ("IFC_dakplaat_geisoleerd_Rc=4,00") name a build-up, not one material. Answered
    `build_up`, the slab is measured whole and stops blocking; a layered slab answered so keeps its own layers."""
    raw = "IFC_dakplaat_geisoleerd_Rc=4,00"
    parsed = layered(raw)
    r = run(copy.deepcopy(parsed))
    q = next(q for q in r["questions"] if q["id"] == f"name:material:{raw}")
    assert q["blocking"] is True
    seed = presets.load_dictionary("global-seed")
    assert next(t for t in seed["terms"] if t["id"] == "build_up")["category"] == "material"
    assert "build_up" in TermIndex(seed_resolver().terms).candidates("Wall build-up 300", "material")
    answered = run(copy.deepcopy(parsed), decisions=[{"questionId": q["id"], "answer": "build_up"},
                                                     {"questionId": f"name:layer_material:{raw}", "answer": "build_up"}])
    assert answered["status"] == "complete"
    slab_lines = [l for l in answered["lines"] if l["ruleId"] == "slabs"]
    assert slab_lines and sum(l["quantity"] for l in slab_lines) == pytest.approx(
        sum(l["quantity"] for l in r["lines"] if l["ruleId"] == "slabs"))


# ------------------------------------------------------------------ E-18: a firm's contradiction preferences
def test_a_firms_contradiction_preference_answers_where_the_project_has_not(duplex_parsed):
    """Review E-18 (N-92): the resolution settings' `contradictionPreferences` answer a contradiction no project
    decision answers; the trace names it as the firm's settings, the log says so, the question is not asked; the
    project's own answer wins; none by default (the baseline)."""
    rs, lib = presets.load_rule_set("as-modelled")

    def boq(preferences=None, decisions=None):
        resolution = {**presets.resolution(), **({"contradictionPreferences": preferences} if preferences else {})}
        return get_boq(copy.deepcopy(duplex_parsed), rs, [], [presets.load_dictionary("global-seed")], resolution,
                       decisions or [], lib)
    plain = boq()
    q = next(q for q in plain["questions"] if q["id"].startswith("contradiction:thickness:IfcWall:"))
    for pref in ({"questionId": q["id"], "answer": "geometry"}, {"quantity": "thickness", "ifcClass": "IfcWall", "answer": "geometry"},
                 {"quantity": "thickness", "answer": "geometry"}):
        firm = boq([pref])
        # E-46: listed as answered by the firm's settings, never blocking, with the choice a project can make
        (listed,) = [x for x in firm["questions"] if x["id"] == q["id"]]
        assert listed["settingsAnswer"] == listed["suggestion"] == "geometry" and listed["blocking"] is False, pref
        assert listed["code"] == "question.settings_answered" and set(listed["guids"]) == set(q["guids"])
        assert {o["value"] for o in listed["answer"]["options"]} == {"geometry", "reported"}
        named = [d for line in firm["lines"] for e in line["trace"]["elements"] for d in e.get("decisions") or ()
                 if d["questionId"] == q["id"]]
        assert named and all(d == {"questionId": q["id"], "answer": "geometry", "source": "settings"} for d in named)
        assert any(e.get("code") == "log.decision.preference_applied" and e["params"]["questionId"] == q["id"]
                   for e in firm["log"])
        assert q["id"] not in firm["answeredQuestionIds"]
    answered = boq([{"quantity": "thickness", "answer": "geometry"}], [{"questionId": q["id"], "answer": "reported"}])
    assert q["id"] not in {x["id"] for x in answered["questions"]}           # the project's answer replaced the firm's
    assert not [x for x in plain["questions"] if x.get("settingsAnswer")]   # none without preferences
    assert {d["answer"] for line in answered["lines"] for e in line["trace"]["elements"] for d in e.get("decisions") or ()
            if d["questionId"] == q["id"]} == {"reported"}
    assert not any(e.get("code") == "log.decision.preference_applied" and e["params"]["questionId"] == q["id"]
                   for e in answered["log"])
    # the most specific wins: an id over a class over a quantity
    mixed = boq([{"quantity": "thickness", "answer": "reported"}, {"questionId": q["id"], "answer": "geometry"}])
    assert next(e for e in mixed["log"] if e.get("code") == "log.decision.preference_applied"
                and e["params"]["questionId"] == q["id"])["params"]["answer"] == "geometry"
    assert presets.check("resolution", {**presets.resolution(), "contradictionPreferences": [{"quantity": "mass", "answer": "geometry"}]})
