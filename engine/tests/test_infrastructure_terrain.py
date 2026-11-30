"""Review D-43: infrastructure parts give a location; terrain and planting measured by area (a rule item, off by default).

An IFC4.3 model built here: a bridge (IfcBridge) with a bridge part, a 10 x 1 x 0.5 m deck slab in the part (no storey),
and a 10 x 5 m terrain element (IfcGeographicElement, 0.2 m thick) on the site.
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
