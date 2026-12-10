"""Review D-42: openings placed on the faces they cut; a niche found from the geometry is a recess.

The hand-written room of test_faces_rooms (4.0 x 3.0 x 2.5 m inside 200 mm walls, a door in the south wall, a window
in the east wall) gains a 600 x 800 niche, 100 mm deep, in the north wall on the room's side. By hand: the north wall
is 4.4 x 2.5 = 11.0 m2 a side; the niche takes 0.48 m2 of the room's face and gives back its 0.48 m2 back face, so
both measured faces stay 11.0 m2 and nothing goes through: no opening area on either side, the room's face is its
contact, 4.0 x 2.5 = 10.0 m2 net, and the strip beyond the room 1.0 m2. Before D-42 the niche counted as an
opening through both faces: 0.48 m2 more gross on each side and the room's face cut to 10 x 11 / 11.48.
"""
from __future__ import annotations

import pytest
from test_faces_rooms import ROOM, measured

from ifc_boq.parse import parse_file

NICHE = """#200=IFCOPENINGELEMENT('1Ni1FTRjfCC8VsZJ2gIZzT',$,'Niche',$,$,#30,#201,$,.OPENING.);
#201=IFCPRODUCTDEFINITIONSHAPE($,$,(#202));
#202=IFCSHAPEREPRESENTATION(#13,'Body','SweptSolid',(#203));
#203=IFCEXTRUDEDAREASOLID(#204,#207,#14,800.);
#204=IFCRECTANGLEPROFILEDEF(.AREA.,$,#205,600.,100.);
#205=IFCAXIS2PLACEMENT2D(#206,$);
#206=IFCCARTESIANPOINT((2000.,3050.));
#207=IFCAXIS2PLACEMENT3D(#208,$,$);
#208=IFCCARTESIANPOINT((0.,0.,900.));
#209=IFCRELVOIDSELEMENT('0hqIFTRjfCC8VsZJ2gIZzA',$,$,$,#120,#200);
ENDSEC;"""


@pytest.fixture(scope="module")
def niche_doc(tmp_path_factory) -> dict:
    p = tmp_path_factory.mktemp("niche") / "niche.ifc"
    p.write_text(ROOM.replace("ENDSEC;\nEND-ISO", NICHE + "\nEND-ISO"), encoding="utf-8")
    return parse_file(str(p), overlaps=False)[0]


def test_openings_record_the_faces_they_cut(niche_doc):
    by = {o["id"]: o for o in niche_doc["openings"]}
    assert by["1Ni1FTRjfCC8VsZJ2gIZzT"]["faces"] == ["b"]              # the room's side of the north wall only
    assert sorted(by["1Od1FTRjfCC8VsZJ2gIZzT"]["faces"]) == ["a", "b"]  # the door goes through


def test_a_niche_is_a_recess_and_the_faces_match_a_hand_check(niche_doc):
    north = measured(niche_doc)["North wall"]
    niche = next(o for o in north["openings"] if o["guid"] == "1Ni1FTRjfCC8VsZJ2gIZzT")
    assert niche["kind"] == "recess" and niche["faces"] == ["b"]
    by_side = {}
    for f in north["faces"]:
        by_side.setdefault(f["side"], []).append(f)
    assert sum(f["net_area"] for f in by_side["a"]) == pytest.approx(11.0, abs=0.01)
    assert sum(f["gross_area"] for f in by_side["a"]) == pytest.approx(11.0, abs=0.01)
    room = next(f for f in by_side["b"] if f.get("space"))
    assert room["net_area"] == pytest.approx(10.0, abs=0.01)                 # 10 x 11 / 11.48 = 9.58 before D-42
    assert sum(f["net_area"] for f in by_side["b"]) == pytest.approx(11.0, abs=0.01)
    assert north["net_area"] == pytest.approx(11.0, abs=0.01)


def test_a_through_opening_still_cuts_both_faces(niche_doc):
    south = measured(niche_doc)["South wall"]
    door = next(o for o in south["openings"] if o["kind"] == "door")
    assert sorted(door["faces"]) == ["a", "b"]
    for side in ("a", "b"):
        faces = [f for f in south["faces"] if f["side"] == side]
        gross = sum(f["gross_area"] for f in faces)
        net = sum(f["net_area"] for f in faces)
        assert gross - net == pytest.approx(0.9 * 2.1, abs=0.01)


def test_an_opening_body_beside_the_wall_counts_as_cutting_both_faces():
    """An exporter may place an opening's body outside its wall's thickness (S07): nothing tells which face it cuts,
    so it stays an opening through both, as before D-42."""
    import trimesh

    from ifc_boq.geometry import opening_faces
    wall = trimesh.creation.box(extents=(4.0, 0.2, 2.5))
    beside = trimesh.creation.box(extents=(1.0, 1.7, 1.0))
    beside.apply_translation((0.0, 0.95, 0.0))                  # y from 0.1 to 1.8: past face a, no overlap
    niche = trimesh.creation.box(extents=(0.6, 0.1, 0.8))
    niche.apply_translation((0.0, 0.05, 0.0))                   # y from 0 to 0.1: reaches face a only
    assert opening_faces(wall, beside, (0.0, 1.0, 0.0)) == ["a", "b"]
    assert opening_faces(wall, niche, (0.0, 1.0, 0.0)) == ["a"]
