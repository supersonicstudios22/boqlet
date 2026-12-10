"""The name-proposals rpc op (review D-06b, D-07): what bSDD's search and an AI suggester returned for a name
question, turned into the project's own term ids. Proposals only; nothing is applied."""
from __future__ import annotations

import pytest

from ifc_boq import presets, rpc
from ifc_boq.names import Resolver, TermIndex

IFC = "https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3"

# bSDD TextSearch v2 results ({"Name", "Code", "Uri", "DictionaryUri", "RelatedIfcEntityNames"}), as the API
# passes them on in the request's shape.
WALL = {"name": "Wall", "code": "IfcWall", "uri": f"{IFC}/class/IfcWall", "dictionary": IFC,
        "relatedIfcEntityNames": ["IfcWall"]}
EXTERNAL_WALL = {"name": "External wall", "code": "EW-01", "uri": "https://identifier.buildingsmart.org/uri/example/x/1.0/class/EW-01",
                 "dictionary": "https://identifier.buildingsmart.org/uri/example/x/1.0", "relatedIfcEntityNames": ["IfcWall"]}
BAUTEIL = {"name": "Bauteil 3.2.1", "code": "3.2.1", "uri": "https://identifier.buildingsmart.org/uri/example/y/2.0/class/3.2.1",
           "dictionary": "https://identifier.buildingsmart.org/uri/example/y/2.0",
           "relatedIfcEntityNames": ["IfcBuildingElementProxy", "IfcWallStandardCase"],
           "description": "A recorded class whose name says nothing to the seed"}


def material(name: str, code: str) -> dict:
    return {"name": name, "code": code, "uri": f"https://identifier.buildingsmart.org/uri/example/m/1.0/class/{code}"}


def seed_index() -> TermIndex:
    return TermIndex(Resolver([presets.load_dictionary("global-seed")]).terms)


def proposals(field: str, raw: str, bsdd=None, ai=None, dictionaries=None) -> list[dict]:
    request: dict = {"dictionaries": dictionaries if dictionaries is not None else [presets.load_dictionary("global-seed")],
                     "field": field, "raw": raw}
    if bsdd is not None:
        request["bsdd"] = bsdd
    if ai is not None:
        request["ai"] = ai
    return rpc.call("name-proposals", request, None)["proposals"]


def test_the_op_is_listed():
    assert "name-proposals" in rpc.OPERATIONS


def test_a_bsdd_class_name_maps_to_a_wall_term_with_its_evidence():
    got = proposals("type_name", "Wall-Ext_102Bwk", bsdd=[WALL])
    assert got == [{"term": "wall", "source": "bsdd",
                    "evidence": {"name": "Wall", "code": "IfcWall", "uri": f"{IFC}/class/IfcWall", "dictionary": IFC}}]


def test_a_class_whose_name_maps_nothing_maps_through_its_related_ifc_entities():
    assert seed_index().candidates("Bauteil 3.2.1", "element_type", limit=1) == []
    got = proposals("type_name", "BT-321", bsdd=[BAUTEIL])
    # IfcBuildingElementProxy names no term; IfcWallStandardCase names "wall" once its suffix is set aside
    assert len(got) == 1 and got[0]["term"] == "wall" and got[0]["source"] == "bsdd"
    assert got[0]["evidence"]["name"] == "Bauteil 3.2.1"          # the class, not the IFC entity, is the evidence
    assert "description" not in got[0]["evidence"]


def test_the_first_class_to_reach_a_term_keeps_it():
    got = proposals("type_name", "W1", bsdd=[EXTERNAL_WALL, WALL, BAUTEIL])
    assert [p["term"] for p in got] == ["wall.external", "wall"]          # BAUTEIL reaches "wall" second: dropped
    assert [p["evidence"]["code"] for p in got] == ["EW-01", "IfcWall"]


def test_at_most_three_bsdd_proposals_in_bsdd_order():
    classes = [material("Brick", "M1"), material("Clay brick", "M2"), material("Plaster", "M3"),
               material("Bitumen", "M4"), material("Concrete", "M5")]
    got = proposals("material", "Mat 7", bsdd=classes)
    assert [p["term"] for p in got] == ["masonry.brick", "finish.plaster", "bituminous"]
    assert [p["evidence"]["code"] for p in got] == ["M1", "M3", "M4"]
    assert "dictionary" not in got[0]["evidence"]


def test_ai_terms_must_be_known_terms_of_the_fields_category():
    got = proposals("type_name", "W1", ai=[
        {"term": "wall.glass_curtain", "confidence": 0.9},               # no such term: never invented
        {"term": "concrete", "confidence": 0.8},                         # a material, not an element type
        {"term": "unspecified"},                                         # not a proposal
        {"term": "wall.partition", "confidence": 1.7, "reason": "x" * 600},
        {"term": "wall.party", "confidence": -0.2},
    ])
    assert got == [{"term": "wall.partition", "source": "ai", "confidence": 1.0, "reason": "x" * 500},
                   {"term": "wall.party", "source": "ai", "confidence": 0.0}]


def test_ai_skips_deprecated_terms_dedupes_and_keeps_three_after_bsdd():
    project = {"schemaVersion": "1.0", "id": "p-test", "name": "Project", "version": "1", "layer": "project",
               "terms": [{"id": "wall.lining", "category": "element_type", "label": "Lining", "deprecated": True}],
               "entries": []}
    got = proposals("type_name", "W1", bsdd=[EXTERNAL_WALL],
                    dictionaries=[presets.load_dictionary("global-seed"), project],
                    ai=[{"term": "wall.lining"}, {"term": "wall.external", "reason": "says Ext"}, {"term": "wall.party"},
                        {"term": "wall.external"}, {"term": "wall.internal"}, {"term": "wall.retaining"}])
    assert [(p["source"], p["term"]) for p in got] == [
        ("bsdd", "wall.external"), ("ai", "wall.external"), ("ai", "wall.party"), ("ai", "wall.internal")]
    assert got[1] == {"term": "wall.external", "source": "ai", "reason": "says Ext"}


def test_space_names_propose_space_terms():
    got = proposals("space_name", "Kupaonica", bsdd=[material("Bathroom", "S1")], ai=[{"term": "space.kitchen"}])
    assert [(p["source"], p["term"]) for p in got] == [("bsdd", "space.bathroom"), ("ai", "space.kitchen")]


def test_empty_or_absent_inputs_give_no_proposals():
    assert proposals("material", "X9") == []
    assert proposals("material", "X9", bsdd=[], ai=[]) == []
    assert rpc.call("name-proposals", {"field": "material", "raw": "X9", "bsdd": [WALL]}, None) == {"proposals": []}


@pytest.mark.parametrize("change", [
    {"field": "colour"},
    {"raw": 3},
    {"bsdd": {"name": "Wall"}},
    {"bsdd": ["Wall"]},
    {"bsdd": [{"name": "Wall"}]},                                         # no uri
    {"bsdd": [{**WALL, "code": 7}]},
    {"bsdd": [{**WALL, "relatedIfcEntityNames": "IfcWall"}]},
    {"ai": [{"confidence": 0.5}]},
    {"ai": [{"term": "wall", "confidence": "high"}]},
    {"ai": [{"term": "wall", "confidence": True}]},
    {"ai": [{"term": "wall", "confidence": float("nan")}]},
    {"ai": [{"term": "wall", "reason": ["x"]}]},
    {"dictionaries": {}},
    {"dictionaries": [{"id": "broken"}]},
])
def test_a_wrong_shape_raises_value_error(change):
    request = {"dictionaries": [presets.load_dictionary("global-seed")], "field": "type_name", "raw": "W1", **change}
    with pytest.raises(ValueError):
        rpc.call("name-proposals", request, None)


def test_inputs_past_the_caps_are_not_read():
    filler = [material("Nothing here", f"N{i}") for i in range(50)]
    assert proposals("material", "X", bsdd=[*filler, material("Brick", "late")]) == []
    assert proposals("type_name", "X", ai=[{"term": "nope"}] * 10 + [{"term": "wall.party"}]) == []


def test_a_class_maps_only_to_a_term_it_names_outright():
    """Review D-06b: "Concrete" is concrete (not the aerated-concrete block whose alias contains the word),
    "Glass" is glass (not glass wool); a class that only resembles a term proposes nothing."""
    got = proposals("material", "Mat 9", bsdd=[material("Concrete", "C1"), material("Glass", "G1"), material("Damp course", "D1")])
    assert [p["term"] for p in got] == ["concrete", "glass"]
    index = seed_index()
    assert index.named("Concrete", "material") == "concrete"
    assert index.named("Clay brick", "material") is None

