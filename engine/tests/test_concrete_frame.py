"""
Concrete frame items (review WP-D1 D-02): concrete columns and beams in m3, formwork to their sides (and
a beam's soffit) from the geometry, a reinforcement estimate per m3.

The faces against another solid are deducted only where that solid is concrete or masonry (cast against
it); a timber joist or a steel beam fixed to the column later leaves the face formed. S08's 450 x 450
column (four 50 x 200 joists butt its sides) is the real case: 0.6075 m3, 5.4 m2 (verify-quantities).
"""
from __future__ import annotations

import pytest
from test_measurement_defaults import _box, doc, measure

from ifc_boq import presets
from ifc_boq.geometry import down_faces, vertical_faces
from ifc_boq.pipeline import get_boq


def member(guid: str, cls: str, material: str, box: tuple, vertical: dict | None = None,
           down: dict | None = None) -> dict:
    """A closed prism (x0, y0, z0, x1, y1, z1) of one material, as the parser describes it."""
    x0, y0, z0, x1, y1, z1 = box
    ex = [x1 - x0, y1 - y0, z1 - z0]
    geo = {"hasBody": True, "closed": True, "watertight": True, "volume": ex[0] * ex[1] * ex[2],
           "surfaceArea": 2 * (ex[0] * ex[1] + ex[1] * ex[2] + ex[0] * ex[2]),
           "bboxMin": [x0, y0, z0], "bboxMax": [x1, y1, z1], "obbExtents": ex,
           "obbAxes": [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], "representationTypes": ["SweptSolid"]}
    if vertical:
        geo["verticalFaces"] = vertical
    if down:
        geo["downFaces"] = down
    return {"id": guid, "ifcClass": cls, "ifcClassBase": cls, "name": f"{cls}:{guid}", "objectType": f"{guid} type",
            "predefinedType": None, "typeId": None, "storeyId": "storey-1", "attributes": {}, "psets": {},
            "typePsets": {}, "childIds": [], "classificationIds": [],
            "materialRef": {"kind": "single", "materialId": material},
            "quantities": {"reported": {}, "geometry": geo}}


def frame_doc(*elements: dict) -> dict:
    d = doc(*elements)
    d["catalogues"]["materials"] = [{"id": "concrete", "name": "Concrete - Cast In Situ"},
                                    {"id": "timber", "name": "Softwood Lumber"},
                                    {"id": "steel", "name": "Steel S355"}]
    return d


# ---------------------------------------------------------------- geometry
def test_a_beam_has_its_sides_ends_and_soffit():
    beam = _box(0, 0, 6, 0.3, 2.4, 3.0)                     # 6 m x 0.3 m wide x 0.6 m deep
    vf = vertical_faces(beam, [])
    assert vf["area"] == pytest.approx(2 * (6 + 0.3) * 0.6)
    assert down_faces(beam, [])["area"] == pytest.approx(6 * 0.3)


def test_contacts_are_told_per_solid():
    """A column 0.45 x 0.45 x 3: a wall against its west face over the full height, a joist end against
    its east face (0.05 x 0.2). Each solid gets its own part; the total is their sum."""
    col = _box(0, 0, 0.45, 0.45, 0, 3)
    wall = _box(-3, 0, 0, 0.45, 0, 3)                       # overlaps nothing, touches x = 0
    joist = _box(0.45, 0.2, 2, 0.25, 2.6, 2.8)
    vf = vertical_faces(col, [wall, joist])
    assert vf["by"][0] == pytest.approx(0.45 * 3, rel=0.03)
    assert vf["by"][1] == pytest.approx(0.05 * 0.2, rel=0.3)
    assert vf["contact"] == pytest.approx(sum(vf["by"]))


def test_only_solid_members_have_their_faces_measured():
    """Parse cost (D-02): the faces of a 450 x 450 column are measured; a 50 x 200 joist, a rolled section (an I
    fills ~15 % of its box) and a tube are not, and measure falls back to their box."""
    from ifc_boq.parse import solid_member
    assert solid_member({"obbExtents": [0.45, 0.45, 3.0], "volume": 0.6075})
    assert not solid_member({"obbExtents": [0.05, 0.2, 3.0], "volume": 0.03})            # timber joist
    assert not solid_member({"obbExtents": [0.2, 0.133, 5.9], "volume": 0.0185})         # 200UB25.4
    assert not solid_member({"obbExtents": [0.4, 0.4, 3.0], "volume": 0.4 * 0.4 * 3 * 0.3})  # a hollow section
    assert not solid_member({"obbExtents": [0.45, 0.45, 3.0]})                           # no volume: open mesh


# ---------------------------------------------------------------- measuring
def test_a_column_loses_only_the_faces_cast_against_concrete():
    col = member("col", "IfcColumn", "concrete", (0, 0, 0, 0.45, 0.45, 3.0),
                 vertical={"area": 5.4, "contact": 1.4, "with": [{"elementId": "wall", "area": 1.35},
                                                                 {"elementId": "joist", "area": 0.05}]})
    wall = member("wall", "IfcWall", "concrete", (-3, 0, 0, 0, 0.45, 3.0))
    joist = member("joist", "IfcBeam", "timber", (0.45, 0.2, 2.6, 2, 0.25, 2.8))
    m, _ = measure(frame_doc(col, wall, joist))
    assert m["col"]["vertical_face_area"] == pytest.approx(5.4 - 1.35)
    assert m["col"]["provenance"]["vertical_face_area"] == "geometry"
    assert m["col"]["sources"]["vertical_face_area"]["basis"] == "vertical_faces"


def test_a_footing_still_loses_every_contact():
    """A-10 unchanged: a footing's `verticalFaces` has no `with`, its contact is deducted whatever it is."""
    f = member("ftg", "IfcFooting", "concrete", (0, 0, 0, 10, 0.9, 0.3), vertical={"area": 6.54, "contact": 0.27})
    m, _ = measure(frame_doc(f))
    assert m["ftg"]["vertical_face_area"] == pytest.approx(6.27)
    assert m["ftg"]["soffit_area"] is None


def test_without_the_parse_fields_the_box_stands_in():
    """A parse from before D-02: a column's sides are the box's perimeter x its height; a beam's sides and
    ends 2 x (length + width) x depth, its soffit length x width."""
    col = member("col", "IfcColumn", "concrete", (0, 0, 0, 0.45, 0.45, 3.0))
    beam = member("beam", "IfcBeam", "concrete", (0, 0, 2.4, 6, 0.3, 3.0))
    m, _ = measure(frame_doc(col, beam))
    assert m["col"]["vertical_face_area"] == pytest.approx(4 * 0.45 * 3)
    assert m["col"]["provenance"]["vertical_face_area"] == "derived"
    assert m["beam"]["vertical_face_area"] == pytest.approx(2 * (6 + 0.3) * 0.6)
    assert m["beam"]["soffit_area"] == pytest.approx(6 * 0.3)
    assert m["beam"]["sources"]["soffit_area"]["basis"] == "box_plan"


def test_a_beam_soffit_less_where_it_sits_on_a_column():
    beam = member("beam", "IfcBeam", "concrete", (0, 0, 2.4, 6, 0.3, 3.0),
                  vertical={"area": 7.56, "contact": 0.36, "with": [{"elementId": "col", "area": 0.36}]},
                  down={"area": 1.8, "contact": 0.135, "with": [{"elementId": "col", "area": 0.135}]})
    col = member("col", "IfcColumn", "concrete", (0, 0, 0, 0.45, 0.45, 2.4))
    m, _ = measure(frame_doc(beam, col))
    assert m["beam"]["vertical_face_area"] == pytest.approx(7.2)
    assert m["beam"]["soffit_area"] == pytest.approx(1.665)


# ---------------------------------------------------------------- the rules
def run(parsed: dict, **params) -> dict:
    rs = {"schemaVersion": "1.0", "id": "t", "name": "t", "version": "1", "extends": "as-modelled",
          "params": {k: {"value": v} for k, v in params.items()}}
    _, lib = presets.load_rule_set("as-modelled")
    return get_boq([{"parsed": parsed, "meshes": {}}], rs, [presets.load_classification("acme-cost-codes")],
                   [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)


def frame() -> dict:
    col = member("col", "IfcColumn", "concrete", (0, 0, 0, 0.45, 0.45, 3.0),
                 vertical={"area": 5.4, "contact": 0.04, "with": [{"elementId": "joist", "area": 0.04}]})
    beam = member("beam", "IfcBeam", "concrete", (0, 0, 3.0, 6, 0.3, 3.6),
                  vertical={"area": 7.56, "contact": 0.0, "with": []}, down={"area": 1.8, "contact": 0.0, "with": []})
    joist = member("joist", "IfcBeam", "timber", (0.45, 0.2, 2.6, 2, 0.25, 2.8))
    steel = member("ub", "IfcBeam", "steel", (0, 1, 3.0, 6, 1.1, 3.2))
    return frame_doc(col, beam, joist, steel)


def lines(result: dict) -> dict:
    return {l["ruleId"]: l for l in result["lines"]}


def test_concrete_columns_and_beams_get_volume_formwork_and_rebar():
    r = run(frame(), rebar_estimates=True, rebar_frame_kg_m3=150)
    by = lines(r)
    assert by["columns-concrete"]["quantity"] == pytest.approx(0.61) and by["columns-concrete"]["unit"] == "m3"
    assert by["beams-concrete"]["quantity"] == pytest.approx(1.08)
    assert by["formwork-columns"]["quantity"] == pytest.approx(5.4)           # the joist's end is still formed
    assert by["formwork-beams"]["quantity"] == pytest.approx(7.56 + 1.8)
    assert by["rebar-estimate-frames"]["quantity"] == pytest.approx(round((0.61 + 1.08) * 150 / 1000, 2), abs=0.011)
    other = [l for l in r["lines"] if l["ruleId"] == "linear-other"]
    assert [l["description"] for l in other] == ["IfcBeam, joist type"]       # timber keeps its switch
    assert by["columns-concrete"]["codes"]["acme-cost-codes"]["code"] == "C.02"
    assert by["formwork-columns"]["codes"]["acme-cost-codes"]["code"] == "C.04"


def test_switched_off_they_are_members_again():
    by = lines(run(frame(), concrete_frame_items=False))
    assert "columns-concrete" not in by and "formwork-columns" not in by
    other = sorted(l["description"] for l in run(frame(), concrete_frame_items=False)["lines"] if l["ruleId"] == "linear-other")
    assert other == ["IfcBeam, beam type", "IfcBeam, joist type", "IfcColumn, col type"]
