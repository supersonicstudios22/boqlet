"""
Building floor areas limited to the building (review G-104, E-06 / D217).

G-029 read S07's and S09's storey outlines by hand (docs/architecture/engine.md "Building floor areas against hand
outlines") and found the derived floor areas counting what is not the building: a site pad and piles exported as
IfcSlab, a roof's slab on a reference level, landscape retaining walls closing a wall band, a curtain wall whose body
is only in its parts, and a storey of roof voids. Each cause has a test here; which names are pads, piles, pile caps
and roof voids is dictionary data (the global seed's entries), not code.
"""
from __future__ import annotations

import pytest
import trimesh

from ifc_boq import presets
from ifc_boq.log import CalcLog
from ifc_boq.measure import building_measures
from ifc_boq.names import Resolver


@pytest.fixture(scope="module")
def rv():
    return Resolver([presets.load_dictionary("global-seed")], presets.resolution(), [])


def _box(x0, y0, x1, y1, z0, z1):
    m = trimesh.creation.box((x1 - x0, y1 - y0, z1 - z0))
    m.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    return m


def wall(guid, x0, y0, x1, y1, z0=0.0, z1=3.0, external=True, term=None, cls="IfcWall", parent=None):
    return ({"guid": guid, "model_id": "m", "ifc_class": cls, "family": "planar", "is_external": external,
             "element_type": term, "predefined_type": None, "parent_guid": parent, "storey": "L1",
             "storey_elevation": 0.0}, _box(x0, y0, x1, y1, z0, z1))


def slab(guid, x0, y0, x1, y1, z0, storey="L1", elevation=0.0, type_name=None, family_name=None, term=None,
         parent=None, predefined="FLOOR"):
    a = (x1 - x0) * (y1 - y0)
    return ({"guid": guid, "model_id": "m", "ifc_class": "IfcSlab", "family": "planar", "is_external": False,
             "element_type": term, "type_name": type_name, "family_name": family_name, "predefined_type": predefined,
             "parent_guid": parent, "storey": storey, "storey_elevation": elevation, "footprint_area": a,
             "net_area": a}, _box(x0, y0, x1, y1, z0, z0 + 0.2))


def space(guid, name, term, storey, area, elevation=0.0):
    return {"guid": guid, "model_id": "m", "ifc_class": "IfcSpace", "family": "space", "name": name,
            "space_type": term, "storey": storey, "storey_elevation": elevation, "floor_area": area,
            "net_volume": area * 2.5}


def building(items, rv=None, others=()):
    els = [e for e, _ in items] + list(others)
    meshes = {e["guid"]: m for e, m in items if m is not None}
    return building_measures(els, [{"spatial": []}], CalcLog(), models=[{"id": "m", "meshes": meshes}], rv=rv)


# ------------------------------------------------------------------ the seed's names: data, not code
@pytest.mark.parametrize("raw, term", [
    ("Pad 2", "building_pad"), ("Pad", "building_pad"), ("Building Pad", "building_pad"),
    ("M_Pile Cap-600 Pile", "pile_cap"), ("M_Pile-Steel Pipe", "pile"), ("Pfahlkopfplatte", "pile_cap"),
    ("Concrete pad 150", None), ("SIP floor 200", None), ("600mm Diameter", None),
])
def test_the_global_seed_names_pads_piles_and_pile_caps_of_slabs(rv, raw, term):
    assert rv.resolve("type_name", raw, {"ifc_class": "IfcSlab"})["term"] == term


def test_the_seed_names_only_slabs_so(rv):
    """A wall or a footing type named "Pile..." keeps its other meaning: the entries are for slabs (G-104)."""
    assert rv.resolve("type_name", "Pile cap", {"ifc_class": "IfcFooting"})["term"] is None


@pytest.mark.parametrize("raw, term", [("Roof", "space.roof_void"), ("Roof void", "space.roof_void"),
                                       ("Dachraum", "space.roof_void"), ("Roof terrace", None), ("Living", "space.living")])
def test_the_global_seed_names_roof_voids(rv, raw, term):
    assert rv.resolve("space_name", raw, {"ifc_class": "IfcSpace"})["term"] == term


# ------------------------------------------------------------------ (1) a site pad is no floor
def test_a_building_pad_is_no_floor_of_its_storey(rv):
    """S07's "Pad 2" (an IfcSlab of 287.34 m2 around the house) was Level 1's floor area and the footprint."""
    items = [slab("floor", 0, 0, 10, 8, 0.0), slab("pad", -5, -5, 15, 13, -1.5, term="building_pad", type_name="Pad 2")]
    b = building(items, rv)
    assert b["gross_floor_area"] == pytest.approx(80.0, abs=0.01)
    assert b["footprint_area"] == pytest.approx(80.0, abs=0.01)


# ------------------------------------------------------------------ (2) piles and pile caps, by their family name
def test_piles_and_pile_caps_are_no_storey_of_floor_area_by_their_family_name(rv):
    """S07's Foundation level (3.60 m2): Revit types named by size only ("600mm Diameter"), the family says pile."""
    piles = [slab(f"cap{i}", i * 2, 0, i * 2 + 0.6, 0.6, -1.1, storey="Foundation", elevation=-0.8,
                  type_name="600 x 600 x 900mm", family_name="M_Pile Cap-600 Pile", predefined="BASESLAB")
             for i in range(3)]
    piles += [slab(f"pile{i}", i * 2 + 0.15, 0.15, i * 2 + 0.45, 0.45, -7.1, storey="Foundation", elevation=-0.8,
                   type_name="600mm Diameter", family_name="M_Pile-Steel Pipe", predefined="BASESLAB")
              for i in range(3)]
    items = [slab("floor", 0, 0, 10, 8, 0.0)] + piles
    b = building(items, rv)
    assert b["gross_floor_area"] == pytest.approx(80.0, abs=0.01)
    assert building(items)["gross_floor_area"] > 80.5          # without the dictionaries the piles count


# ------------------------------------------------------------------ (3) a reference level with a roof slab only
def test_a_roof_slab_on_a_reference_level_gives_it_no_floor_area(rv):
    """S07's "Ceiling" (2.7 m): a roof's slab (part of an IfcRoof, NOTDEFINED) and a landing: no floor, so the wall
    band above it is not counted for it a second time."""
    roof = {"guid": "roof", "model_id": "m", "ifc_class": "IfcRoof", "family": "planar", "storey": "Ceiling",
            "storey_elevation": 2.7, "predefined_type": None, "parent_guid": None}
    items = [slab("floor", 0, 0, 10, 8, 0.0),
             slab("roofslab", 0, 0, 4, 8, 2.4, storey="Ceiling", elevation=2.7, parent="roof", predefined="NOTDEFINED"),
             slab("landing", 4, 0, 5, 2, 2.5, storey="Ceiling", elevation=2.7, predefined="LANDING")]
    b = building(items, rv, others=[roof])
    assert b["gross_floor_area"] == pytest.approx(80.0, abs=0.01)


# ------------------------------------------------------------------ (4) retaining walls do not close the envelope
def _house_with_a_retaining_ring(term):
    """Two house walls (3-6 m) that do not close, a 20 x 16 m ring of external retaining walls (0-4.1 m) around the
    10 x 8 m house, a floor slab on each storey."""
    ring = [wall("rs", -5, -4, 15, -3.7, 0, 4.1, term=term), wall("rn", -5, 11.7, 15, 12, 0, 4.1, term=term),
            wall("rw", -5, -3.7, -4.7, 11.7, 0, 4.1, term=term), wall("re", 14.7, -3.7, 15, 11.7, 0, 4.1, term=term)]
    house = [wall("s", 0, 0, 10, 0.3, 3, 6), wall("w", 0, 0.3, 0.3, 8, 3, 6)]
    return ring + house + [slab("l1", 0, 0, 10, 8, 0.0), slab("l2", 0, 0, 10, 8, 3.0, storey="L2", elevation=3.0)]


def test_retaining_walls_do_not_close_a_storey(rv):
    """S07's Level 2: the 3.0-4.1 m band was closed by landscape retaining walls flagged IsExternal (147.10 m2 for the
    house's outline); a wall the dictionary names `wall.retaining` is no envelope (the seed's rx-retaining-wall)."""
    b = building(_house_with_a_retaining_ring("wall.retaining"), rv)
    assert b["gross_floor_area"] == pytest.approx(160.0, abs=0.01)
    unnamed = building(_house_with_a_retaining_ring(None), rv)
    assert unnamed["gross_floor_area"] == pytest.approx(2 * 320.0, rel=0.01)    # the ring closes both storeys


# ------------------------------------------------------------------ (5) a curtain wall's parts enclose
def _three_walls_and_a_curtain_wall(external):
    cw = {"guid": "cw", "model_id": "m", "ifc_class": "IfcCurtainWall", "family": "planar", "is_external": external,
          "element_type": None, "predefined_type": None, "parent_guid": None, "storey": "L1", "storey_elevation": 0.0}
    walls = [wall("s", 0, 0, 10, 0.3), wall("n", 0, 7.7, 10, 8), wall("w", 0, 0.3, 0.3, 7.7)]
    parts = [wall(f"m{i}", 9.9, y, 10, y + 0.1, cls="IfcMember", parent="cw", external=None) for i, y in
             enumerate((0.3, 3.95, 7.6))]
    parts += [wall(f"p{i}", 9.92, y0, 10, y1, cls="IfcPlate", parent="cw", external=None) for i, (y0, y1) in
              enumerate(((0.4, 3.95), (4.05, 7.6)))]
    return walls + parts + [slab("floor", 0.3, 0.3, 9.7, 7.7, 0.0)], cw


def test_a_curtain_wall_without_a_body_closes_the_outline_by_its_parts(rv):
    """S09's ground floor: three external walls and a curtain wall (IfcCurtainWall, the body in its members and
    plates) took the slab reaching past the walls (146.20 m2 for 85.60); the parts now close the outline."""
    items, cw = _three_walls_and_a_curtain_wall(True)
    b = building(items, rv, others=[cw])
    assert b["gross_floor_area"] == pytest.approx(80.0, rel=0.002)
    assert b["gross_volume"] == pytest.approx(240.0, rel=0.002)
    assert any("outline of 4 external wall(s)" in n for n in b["notes"])
    items, cw = _three_walls_and_a_curtain_wall(False)                  # an internal glazed screen: still open
    assert building(items, rv, others=[cw])["gross_floor_area"] == pytest.approx(9.4 * 7.4, abs=0.01)


# ------------------------------------------------------------------ (6) a storey of roof voids
def test_a_storey_of_roof_voids_has_no_floor_area_and_its_void_no_net_area(rv):
    """S09's "Roof" storey: a floor over the rooms with only the roof void ("Roof") on it: one storey of floor area,
    not two, and the void's area is not net floor area; the building's volume keeps it."""
    items = [slab("floor", 0, 0, 10, 8, 0.0), slab("ceiling", 0, 0, 10, 8, 2.5, storey="Roof", elevation=2.5)]
    rooms = [space("living", "Living", "space.living", "L1", 76.0), space("void", "Roof", "space.roof_void", "Roof", 76.0)]
    b = building(items, rv, others=rooms)
    assert b["gross_floor_area"] == pytest.approx(80.0, abs=0.01)
    assert b["net_floor_area"] == pytest.approx(76.0)
    assert any("roof void" in n for n in b["notes"])
    unnamed = building(items, rv, others=[rooms[0], {**rooms[1], "space_type": None}])
    assert unnamed["gross_floor_area"] == pytest.approx(160.0, abs=0.01)
    assert unnamed["net_floor_area"] == pytest.approx(152.0)
