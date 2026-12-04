"""Review D-43: infrastructure parts give a location; terrain and planting measured by area (a rule item, off by default).

An IFC4.3 model built here: a bridge (IfcBridge) with a bridge part, a 10 x 1 x 0.5 m deck slab in the part (no storey),
and a 10 x 5 m terrain element (IfcGeographicElement, 0.2 m thick) on the site; and a 6 x 4 x 0.3 m Revit building
pad, an IfcSlab named as Revit exports it ("Pad:Pad 1:<id>", family "Pad"), on the site (review G-013).
"""
from __future__ import annotations

import pytest

from ifc_boq import presets
from ifc_boq.parse import parse_file
from ifc_boq.pipeline import get_boq

ifcopenshell = pytest.importorskip("ifcopenshell")
api = pytest.importorskip("ifcopenshell.api")


def _model(path) -> None:
    f = api.run("project.create_file", version="IFC4X3_ADD2")
    project = api.run("root.create_entity", f, ifc_class="IfcProject", name="Bridge")
    api.run("unit.assign_unit", f)
    context = api.run("context.add_context", f, context_type="Model")
    body = api.run("context.add_context", f, context_type="Model", context_identifier="Body", target_view="MODEL_VIEW", parent=context)
    site = api.run("root.create_entity", f, ifc_class="IfcSite", name="Site")
    bridge = api.run("root.create_entity", f, ifc_class="IfcBridge", name="River bridge")
    part = api.run("root.create_entity", f, ifc_class="IfcBridgePart", name="Superstructure")
    api.run("aggregate.assign_object", f, products=[site], relating_object=project)
    api.run("aggregate.assign_object", f, products=[bridge], relating_object=site)
    api.run("aggregate.assign_object", f, products=[part], relating_object=bridge)
    for p in (site, bridge, part):
        api.run("geometry.edit_object_placement", f, product=p)

    def solid(cls, name, w, d, h, container):
        el = api.run("root.create_entity", f, ifc_class=cls, name=name)
        api.run("geometry.edit_object_placement", f, product=el)
        rep = api.run("geometry.add_slab_representation", f, context=body, depth=h,
                      polyline=[(0.0, 0.0), (w, 0.0), (w, d), (0.0, d)])
        api.run("geometry.assign_representation", f, product=el, representation=rep)
        api.run("spatial.assign_container", f, products=[el], relating_structure=container)
        return el

    solid("IfcSlab", "Deck", 10.0, 1.0, 0.5, part)
    solid("IfcGeographicElement", "Grass", 10.0, 5.0, 0.2, site)
    solid("IfcSlab", "Pad:Pad 1:4711", 6.0, 4.0, 0.3, site)
    f.write(str(path))


@pytest.fixture(scope="module")
def bridge_doc(tmp_path_factory):
    p = tmp_path_factory.mktemp("bridge") / "bridge.ifc"
    _model(p)
    return parse_file(str(p), overlaps=False)[0]


def run(doc, terrain=False):
    rs, lib = presets.load_rule_set("as-modelled")
    rs = {**rs, "params": {**rs["params"], "measure_terrain": {**rs["params"]["measure_terrain"], "value": terrain}}}
    return get_boq(doc, rs, [], [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)


def test_elements_in_a_facility_part_are_located_by_it(bridge_doc):
    deck = next(e for e in bridge_doc["elements"] if e.get("name") == "Deck")
    assert deck.get("partId") and not deck.get("storeyId")
    line = next(l for l in run(bridge_doc)["lines"] if any(t.get("name") == "Deck" for t in l["trace"]["elements"]))
    assert line["location"] == {"part": "Superstructure"}


def test_terrain_is_counted_by_default_and_measured_by_area_when_asked(bridge_doc):
    off = run(bridge_doc)
    counted = [l for l in off["lines"] if any(t.get("name") == "Grass" for t in l["trace"]["elements"])]
    assert [l["unit"] for l in counted] == ["nr"]
    on = run(bridge_doc, terrain=True)
    measured = [l for l in on["lines"] if any(t.get("name") == "Grass" for t in l["trace"]["elements"])]
    assert len(measured) == 1 and measured[0]["ruleId"] == "terrain" and measured[0]["unit"] == "m2"
    assert measured[0]["quantity"] == pytest.approx(50.0, abs=0.01)


def lines_of(result, name):
    return [l for l in result["lines"] if any(t.get("name") == name for t in l["trace"]["elements"])]


def test_a_revit_building_pad_is_terrain_by_plan_area_only_when_asked(bridge_doc):
    """G-013 (D-43 acceptance): a Revit pad (an IfcSlab of family "Pad") stays a slab with the switch off; on, it is one
    terrain line by its plan area and no slab or slab-concrete line takes it."""
    off = lines_of(run(bridge_doc), "Pad:Pad 1:4711")
    assert [(l["ruleId"], l["unit"]) for l in off] == [("slabs", "m2")]
    assert off[0]["quantity"] == pytest.approx(24.0, abs=0.01)
    on = lines_of(run(bridge_doc, terrain=True), "Pad:Pad 1:4711")
    assert [(l["ruleId"], l["unit"]) for l in on] == [("terrain", "m2")]
    assert on[0]["quantity"] == pytest.approx(24.0, abs=0.01)


def test_a_slab_of_another_family_stays_a_slab_with_terrain_on(bridge_doc):
    deck = lines_of(run(bridge_doc, terrain=True), "Deck")
    assert [l["ruleId"] for l in deck] == ["slabs"]


@pytest.mark.slow
def test_s07_pad_2_is_one_terrain_line_by_plan_area_with_the_switch():
    """G-013: S07's two "Pad 2" slabs (Revit family "Pad", 0.3 m flat prisms of 149.42 and 287.34 m2 plan) are the
    "Slab, Pad 2" line by default and one terrain line of the same plan area with `measure_terrain` on."""
    from test_reported_quantities import review_sample
    doc = review_sample("S07-revit-arc-ifc4.ifc")
    pads = {e["id"] for e in doc["elements"] if str(e.get("name", "")).startswith("Pad:")}
    assert len(pads) == 2

    def pad_lines(result):
        return [l for l in result["lines"] if any(t.get("guid") in pads for t in l["trace"]["elements"])]

    off = pad_lines(run(doc))
    assert [(l["ruleId"], l["description"]) for l in off] == [("slabs", "Slab, Pad 2")]
    on = pad_lines(run(doc, terrain=True))
    assert [(l["ruleId"], l["unit"]) for l in on] == [("terrain", "m2")]
    assert {t["guid"] for t in on[0]["trace"]["elements"]} == pads
    assert on[0]["quantity"] == pytest.approx(149.42 + 287.34, abs=0.02)
    assert on[0]["quantity"] == pytest.approx(off[0]["quantity"], abs=0.01)
    # G-050: once the terrain item takes the pads, A-07 no longer asks whether "Pad 2" is a slab; the piles' stays
    warned = {w["params"].get("typeName") for w in run(doc, terrain=True)["warnings"]
              if w["code"] == "implausible" and w["params"].get("check", "").startswith("slab")}
    assert "Pad 2" not in warned and "600mm Diameter" in warned


def slab_name_warnings(result, name_word="pad"):
    return [w for w in result["warnings"] if w["code"] == "implausible" and w["params"].get("check") == "slab_name"
            and w["params"].get("word") == name_word]


def test_a_pad_the_terrain_item_measures_raises_no_slab_warning(bridge_doc):
    """G-050 (A-07, D-43): with the switch off the pad is on the slab line and A-07 asks whether it is a slab; on, the
    terrain item (a countable rule, by plan area) takes it and no slab rule prices it, so the question is noise."""
    pad = next(e["id"] for e in bridge_doc["elements"] if e.get("name") == "Pad:Pad 1:4711")
    off = slab_name_warnings(run(bridge_doc))
    assert [w["guids"] for w in off] == [[pad]]
    assert slab_name_warnings(run(bridge_doc, terrain=True)) == []
