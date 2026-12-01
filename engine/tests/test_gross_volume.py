"""
Building gross volume from the envelope (review WP-D1 D-05).

The plan outline of the external walls (holes filled) over each height band they cover, from their base to the
top of the roof. Duplex by hand: outer faces 8.800 x 17.800 m = 156.64 m2, external walls from 0.000 (Level 1)
to the roof top 6.457 m (the parapet to 6.609 m is left out) = 1,011.4 m3. The slab method gave 1,630 m3
(finish slabs counted as floor plan). An outline that is open at some height falls back to the slab method,
and the log says why.
"""
from __future__ import annotations

import pytest
import trimesh

from ifc_boq import presets
from ifc_boq.log import CalcLog
from ifc_boq.measure import building_measures
from ifc_boq.pipeline import get_boq

DUPLEX_HAND = 8.8 * 17.8 * 6.457


def run(parsed, meshes):
    rs, lib = presets.load_rule_set("as-modelled")
    return get_boq([{"parsed": parsed, "meshes": meshes}], rs, [presets.load_classification("acme-cost-codes")],
                   [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)


def test_the_duplex_gross_volume_is_its_envelope(duplex_parse):
    parsed, meshes = duplex_parse
    r = run(parsed, meshes)
    b = r["building"]
    assert b["gross_volume"] == pytest.approx(DUPLEX_HAND, rel=0.05)
    assert b["gross_volume"] == pytest.approx(DUPLEX_HAND, abs=1.0)
    assert any("outline of 16 external wall(s)" in n for n in b["notes"])
    assert any(e["code"] == "log.measure.building_note" and "outline" in e["message"] for e in r["log"])


def test_without_meshes_the_slab_method_stays(duplex_parsed):
    b = run(duplex_parsed, {})["building"]
    assert any("floor slab plan area x storey height" in n for n in b["notes"])


def _wall(guid, x0, y0, x1, y1, z1=3.0, external=True):
    m = trimesh.creation.box((x1 - x0, y1 - y0, z1))
    m.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, z1 / 2))
    return ({"guid": guid, "model_id": "m", "ifc_class": "IfcWall", "family": "planar", "is_external": external,
             "element_type": None, "predefined_type": None, "parent_guid": None}, m)


def building(walls):
    els = [e for e, _ in walls]
    return building_measures(els, [{"spatial": []}], CalcLog(), models=[{"id": "m", "meshes": {e["guid"]: m for e, m in walls}}])


def test_four_walls_enclose_their_outline_even_with_a_gap_at_a_corner():
    walls = [_wall("s", 0, 0, 10, 0.3), _wall("n", 0, 7.7, 10, 8), _wall("w", 0, 0.3, 0.3, 7.7),
             _wall("e", 9.7, 0.33, 10, 7.7)]                       # 3 cm short of the south wall
    assert building(walls)["gross_volume"] == pytest.approx(10 * 8 * 3, rel=0.002)


def test_an_open_outline_is_not_an_envelope():
    b = building([_wall("s", 0, 0, 10, 0.3), _wall("w", 0, 0.3, 0.3, 8)])
    assert "gross_volume" not in b
    assert any("do not close an outline" in n for n in b["notes"])


def test_internal_walls_do_not_count():
    walls = [_wall("s", 0, 0, 10, 0.3, external=False), _wall("n", 0, 7.7, 10, 8, external=False)]
    b = building(walls)
    assert "gross_volume" not in b and not b["notes"]


# ---------------------------------------------------------------- E-06: one slab outline per storey, open bands
def _slab(guid, x0, y0, x1, y1, z0, t=0.2, storey="L1", elevation=0.0):
    m = trimesh.creation.box((x1 - x0, y1 - y0, t))
    m.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, z0 + t / 2))
    a = (x1 - x0) * (y1 - y0)
    return ({"guid": guid, "model_id": "m", "ifc_class": "IfcSlab", "family": "planar", "is_external": None,
             "element_type": None, "predefined_type": "FLOOR", "parent_guid": None, "storey": storey,
             "storey_elevation": elevation, "footprint_area": a, "net_area": a}, m)


def test_e06_a_screed_on_a_floor_slab_is_one_outline_not_two():
    """E-06 (N-69): a 10 x 8 m floor slab with a screed on it and a 5 x 8 m slab above: 80 + 40 m2, footprint 80 m2."""
    b = building([_slab("floor", 0, 0, 10, 8, 0.0), _slab("screed", 0, 0, 10, 8, 0.2, t=0.05),
                  _slab("upper", 0, 0, 5, 8, 3.0, storey="L2", elevation=3.0)])
    assert b["gross_floor_area"] == pytest.approx(120.0, abs=0.01)
    assert b["footprint_area"] == pytest.approx(80.0, abs=0.01)
    assert any("outline" in n for n in b["notes"])


def test_e06_without_meshes_the_slabs_are_summed_as_before():
    els = [e for e, _ in (_slab("floor", 0, 0, 10, 8, 0.0), _slab("screed", 0, 0, 10, 8, 0.2, t=0.05))]
    b = building_measures(els, [{"spatial": []}], CalcLog(), models=[{"id": "m", "meshes": {}}])
    assert b["gross_floor_area"] == pytest.approx(160.0)


def test_e06_a_band_the_walls_leave_open_takes_the_slab_outline():
    """Four walls close 0-3 m; above, one wall to 6 m (a gable) leaves 3-6 m open: the upper storey's slab outline
    (10 x 8 m) fills it: 80 x 3 + 80 x 3 = 480 m3, not the slab method."""
    walls = [_wall("s", 0, 0, 10, 0.3), _wall("n", 0, 7.7, 10, 8), _wall("w", 0, 0.3, 0.3, 7.7),
             _wall("e", 9.7, 0.3, 10, 7.7, z1=6.0)]
    slabs = [_slab("floor", 0, 0, 10, 8, 0.0), _slab("upper", 0, 0, 10, 8, 3.0, storey="L2", elevation=3.0)]
    b = building(walls + slabs)
    assert b["gross_volume"] == pytest.approx(480.0, rel=0.01)
    assert any("slab outline" in n for n in b["notes"])
