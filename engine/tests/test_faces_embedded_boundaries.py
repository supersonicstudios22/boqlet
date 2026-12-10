"""Review D-42b: a column showing through one face of a wall takes its footprint off that face only; 2nd-level space
boundaries give the rooms' faces.

Both fixtures extend the hand-written room of test_faces_rooms (4.0 x 3.0 x 2.5 m inside 200 mm walls, a 900 x 2100
door in the south wall, a 1200 x 1000 window in the east wall). Millimetres in the file.

Columns, by hand. C1, 400 x 400, stands in the room against the north wall (y 3000..3200) and goes 100 mm into it
(y 2700..3100): it reaches the room's face (side b, y = 3000) and not the outer one, so face b loses 0.4 x 2.5 = 1.0 m2
and face a keeps 4.4 x 2.5 = 11.0 m2. The room solid is drawn through the column, so the room's own face loses the same
1.0 m2: 10.0 - 1.0 = 9.0 m2, and the corner strips beyond the room stay 2 x 0.2 x 2.5 = 1.0 m2. C2, 400 x 400, goes
through the east wall (x 4000..4200, the column x 3900..4300, y 400..800), so it takes 1.0 m2 off both faces: each was
3.0 x 2.5 - 1.2 x 1.0 = 6.3 m2 net (the window cut), now 5.3 m2 net and 6.5 m2 gross; the room's face is the whole of
side b, 7.5 - 1.0 = 6.5 m2 gross, 5.3 m2 net. The walls' own (main) areas stay the mean of their faces as measured.

Boundaries, by hand. The north wall's 2nd-level boundary (IfcRelSpaceBoundary2ndLevel, a curve-bounded plane on the
room's face) is 4.0 x 2.5 = 10.0 m2; the south wall's (the plain class named "2ndLevel", an IFC2x3 exporter's way; a
composite outer curve and the door as an inner boundary) is 10.0 - 0.9 x 2.1 = 8.11 m2 net, where the room solid's
contact shared the door in proportion: 10.0 x 9.11 / 11.0 = 8.2818 m2. The east wall's boundary is a circle, not a
polygon: that room keeps its mesh contact (7.5 m2) and the log says why.
"""
from __future__ import annotations

import pytest
from test_faces_rooms import ROOM, measured

from ifc_boq import presets
from ifc_boq.expr import Expr
from ifc_boq.log import CalcLog
from ifc_boq.measure import build
from ifc_boq.names import Resolver
from ifc_boq.parse import parse_file
from ifc_boq.rules import RuleEngine

COLUMNS = """#300=IFCCOLUMN('1Co1FTRjfCC8VsZJ2gIZzT',$,'C1',$,$,#30,#301,$,.COLUMN.);
#301=IFCPRODUCTDEFINITIONSHAPE($,$,(#302));
#302=IFCSHAPEREPRESENTATION(#13,'Body','SweptSolid',(#303));
#303=IFCEXTRUDEDAREASOLID(#304,#11,#14,2500.);
#304=IFCRECTANGLEPROFILEDEF(.AREA.,$,#305,400.,400.);
#305=IFCAXIS2PLACEMENT2D(#306,$);
#306=IFCCARTESIANPOINT((2000.,2900.));
#310=IFCCOLUMN('2Co1FTRjfCC8VsZJ2gIZzT',$,'C2',$,$,#30,#311,$,.COLUMN.);
#311=IFCPRODUCTDEFINITIONSHAPE($,$,(#312));
#312=IFCSHAPEREPRESENTATION(#13,'Body','SweptSolid',(#313));
#313=IFCEXTRUDEDAREASOLID(#314,#11,#14,2500.);
#314=IFCRECTANGLEPROFILEDEF(.AREA.,$,#315,400.,400.);
#315=IFCAXIS2PLACEMENT2D(#316,$);
#316=IFCCARTESIANPOINT((4100.,600.));
#319=IFCRELCONTAINEDINSPATIALSTRUCTURE('0hqIFTRjfCC8VsZJ2gIZzB',$,$,$,(#300,#310),#24);
ENDSEC;"""

BOUNDARIES = """#400=IFCRELSPACEBOUNDARY2NDLEVEL('1Bn1FTRjfCC8VsZJ2gIZzT',$,'2ndLevel',$,#100,#120,#401,.PHYSICAL.,.INTERNAL.,$,$);
#401=IFCCONNECTIONSURFACEGEOMETRY(#402,$);
#402=IFCCURVEBOUNDEDPLANE(#403,#407,());
#403=IFCPLANE(#404);
#404=IFCAXIS2PLACEMENT3D(#405,#406,#408);
#405=IFCCARTESIANPOINT((0.,3000.,0.));
#406=IFCDIRECTION((0.,-1.,0.));
#408=IFCDIRECTION((1.,0.,0.));
#407=IFCPOLYLINE((#409,#410,#411,#412,#409));
#409=IFCCARTESIANPOINT((0.,0.));
#410=IFCCARTESIANPOINT((4000.,0.));
#411=IFCCARTESIANPOINT((4000.,2500.));
#412=IFCCARTESIANPOINT((0.,2500.));
#420=IFCRELSPACEBOUNDARY('1Bs1FTRjfCC8VsZJ2gIZzT',$,'2ndLevel','2a',#100,#110,#421,.PHYSICAL.,.INTERNAL.);
#421=IFCCONNECTIONSURFACEGEOMETRY(#422,$);
#422=IFCCURVEBOUNDEDPLANE(#423,#427,(#437));
#423=IFCPLANE(#424);
#424=IFCAXIS2PLACEMENT3D(#12,#425,#408);
#425=IFCDIRECTION((0.,1.,0.));
#427=IFCCOMPOSITECURVE((#428,#429),.F.);
#428=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,#430);
#429=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,#431);
#430=IFCPOLYLINE((#432,#433,#434));
#431=IFCPOLYLINE((#434,#435,#432));
#432=IFCCARTESIANPOINT((0.,0.));
#433=IFCCARTESIANPOINT((4000.,0.));
#434=IFCCARTESIANPOINT((4000.,-2500.));
#435=IFCCARTESIANPOINT((0.,-2500.));
#437=IFCPOLYLINE((#438,#439,#440,#441,#438));
#438=IFCCARTESIANPOINT((1000.,0.));
#439=IFCCARTESIANPOINT((1900.,0.));
#440=IFCCARTESIANPOINT((1900.,-2100.));
#441=IFCCARTESIANPOINT((1000.,-2100.));
#450=IFCRELSPACEBOUNDARY2NDLEVEL('1Be1FTRjfCC8VsZJ2gIZzT',$,'2ndLevel',$,#100,#140,#451,.PHYSICAL.,.INTERNAL.,$,$);
#451=IFCCONNECTIONSURFACEGEOMETRY(#452,$);
#452=IFCCURVEBOUNDEDPLANE(#403,#453,());
#453=IFCCIRCLE(#454,1000.);
#454=IFCAXIS2PLACEMENT2D(#106,$);
#460=IFCRELSPACEBOUNDARY1STLEVEL('1Bw1FTRjfCC8VsZJ2gIZzT',$,'1stLevel',$,#100,#130,#401,.PHYSICAL.,.INTERNAL.,$);
ENDSEC;"""


def _parse(tmp_path_factory, name: str, extra: str, overlaps: bool) -> dict:
    p = tmp_path_factory.mktemp(name) / f"{name}.ifc"
    p.write_text(ROOM.replace("ENDSEC;\nEND-ISO", extra + "\nEND-ISO"), encoding="utf-8")
    return parse_file(str(p), overlaps=overlaps)[0]


@pytest.fixture(scope="module")
def columns_doc(tmp_path_factory) -> dict:
    return _parse(tmp_path_factory, "columns", COLUMNS, overlaps=True)


@pytest.fixture(scope="module")
def boundaries_doc(tmp_path_factory) -> dict:
    return _parse(tmp_path_factory, "boundaries", BOUNDARIES, overlaps=False)


def by_side(m: dict) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for f in m["faces"]:
        out.setdefault(f["side"], []).append(f)
    return out


def test_parse_records_the_area_each_column_takes_on_each_face(columns_doc):
    geo = {e["name"]: e["quantities"]["geometry"] for e in columns_doc["elements"]}
    north = geo["North wall"]["embeddedFaces"]
    assert [(x["side"], x["area"]) for x in north] == [("b", pytest.approx(1.0, abs=1e-4))]
    assert north[0]["spaces"] == [{"spaceId": "1rqIFTRjfCC8VsZJ2gIZzT", "area": pytest.approx(1.0, abs=1e-4)}]
    east = geo["East wall"]["embeddedFaces"]
    assert sorted((x["side"], round(x["area"], 4)) for x in east) == [("a", 1.0), ("b", 1.0)]
    assert "embeddedFaces" not in geo["South wall"] and "embeddedFaces" not in geo["West wall"]


def test_a_column_showing_on_one_face_reduces_only_that_face(columns_doc):
    north = measured(columns_doc)["North wall"]
    sides = by_side(north)
    assert sum(f["gross_area"] for f in sides["a"]) == pytest.approx(11.0, abs=1e-3)       # the outer face: untouched
    assert sum(f["net_area"] for f in sides["b"]) == pytest.approx(10.0, abs=1e-3)         # 11.0 - 0.4 x 2.5
    room = [f for f in sides["b"] if f.get("space")]
    assert len(room) == 1 and room[0]["gross_area"] == pytest.approx(9.0, abs=1e-3)        # 10.0 - 1.0
    assert [f["gross_area"] for f in sides["b"] if not f.get("space")] == [pytest.approx(1.0, abs=1e-3)]
    assert north["net_area"] == pytest.approx(11.0, abs=1e-3)                              # the wall's own area: as before
    emb = {x["guid"]: x for x in north["embedded"]}
    assert emb["1Co1FTRjfCC8VsZJ2gIZzT"]["faces"] == ["b"]


def test_a_column_through_a_wall_reduces_both_faces(columns_doc):
    east = measured(columns_doc)["East wall"]
    sides = by_side(east)
    for s in ("a", "b"):
        assert sum(f["net_area"] for f in sides[s]) == pytest.approx(5.3, abs=1e-3)
        assert sum(f["gross_area"] for f in sides[s]) == pytest.approx(6.5, abs=1e-3)
    room = next(f for f in sides["b"] if f.get("space"))
    assert room["gross_area"] == pytest.approx(6.5, abs=1e-3) and room["net_area"] == pytest.approx(5.3, abs=1e-3)
    assert {x["guid"]: x["faces"] for x in east["embedded"]} == {"2Co1FTRjfCC8VsZJ2gIZzT": ["a", "b"]}


def test_the_log_says_what_the_columns_take_off(columns_doc):
    log = CalcLog()
    rv = Resolver([presets.load_dictionary("global-seed")], presets.resolution())
    build(columns_doc, rv, log)
    north = next(e for e in log.entries if e["code"] == "log.measure.adopted" and e["params"]["name"] == "North wall")
    assert any("1 embedded element(s) take 1 m2 off face b" in b for b in north["params"]["quantities"])


def test_a_deduction_from_a_face_does_not_take_the_column_off_twice(columns_doc):
    """A finish per face that also deducts `embedded` elements: the face is already without the column (D-42b), so
    the deduction skips it; a column whose faces are not known (another model) is still deducted."""
    north = measured(columns_doc)["North wall"]
    room = next(f for f in north["faces"] if f.get("space"))
    eng = RuleEngine({"params": {}}, [north], Expr(), CalcLog())
    spec = {"kind": "area", "surface": "main", "start": "gross", "deductions": [{"what": "embedded", "mode": "all"}]}
    part = {**north, "gross_area": room["gross_area"], "net_area": room["net_area"], "side": "b"}
    v, _, text = eng.quantity(spec, part)
    assert v == pytest.approx(9.0, abs=1e-3) and "already off the measured faces" in text
    other = {**part, "embedded": [{k: x[k] for k in x if k != "faces"} for x in north["embedded"]]}
    v, _, _ = eng.quantity(spec, other)
    assert v == pytest.approx(9.0 - 0.5, abs=1e-3)                                         # 0.1 m3 / 0.2 m


def test_second_level_boundaries_are_the_rooms_faces(boundaries_doc):
    m = measured(boundaries_doc)
    north = next(f for f in m["North wall"]["faces"] if f.get("space"))
    assert north["side"] == "b" and north["net_area"] == pytest.approx(10.0, abs=1e-4)
    south = next(f for f in m["South wall"]["faces"] if f.get("space"))
    assert south["side"] == "a" and south["net_area"] == pytest.approx(8.11, abs=1e-4)    # mesh: 8.2818
    assert south["gross_area"] == pytest.approx(8.11 * 11.0 / 9.11, abs=1e-4)
    geo = {e["name"]: e["quantities"]["geometry"] for e in boundaries_doc["elements"]}
    assert geo["South wall"]["contacts"] == [{"spaceId": "1rqIFTRjfCC8VsZJ2gIZzT", "side": "a", "area": 8.11,
                                              "source": "boundary"}]
    assert all(c.get("source") is None for c in geo["West wall"]["contacts"])            # a 1st-level boundary: mesh


def test_an_unreadable_boundary_falls_back_to_the_mesh_contact_with_a_log_entry(boundaries_doc):
    geo = {e["name"]: e["quantities"]["geometry"] for e in boundaries_doc["elements"]}["East wall"]
    assert [c.get("source") for c in geo["contacts"]] == [None]
    assert geo["boundaryFallback"][0]["spaceId"] == "1rqIFTRjfCC8VsZJ2gIZzT"
    assert "IfcCircle" in geo["boundaryFallback"][0]["reason"]
    log = CalcLog()
    rv = Resolver([presets.load_dictionary("global-seed")], presets.resolution())
    east = {x["name"]: x for x in build(boundaries_doc, rv, log)[0]}["East wall"]
    assert sum(f["gross_area"] for f in east["faces"] if f.get("space")) == pytest.approx(7.5, abs=1e-4)
    entry = next(e for e in log.entries if e["code"] == "log.measure.adopted" and e["params"]["name"] == "East wall")
    assert any("not read" in b and "the room solid's contact used" in b for b in entry["params"]["quantities"])
