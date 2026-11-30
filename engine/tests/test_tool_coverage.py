"""Review D-44: authoring tools' quantity names and status properties, as data (quantity_sources.json,
status_sources.json), verified against an ArchiCAD export (S11, docs/review/_samples; that part skipped when absent)."""
from __future__ import annotations

from pathlib import Path

import pytest

from ifc_boq import presets
from ifc_boq.log import CalcLog
from ifc_boq.measure import build, find_reported, tool_status
from ifc_boq.names import Resolver
from ifc_boq.parse import parse_file

S11 = Path(__file__).resolve().parents[2] / "docs" / "review" / "_samples" / "S11-ios-1948-wall-wrong-geometry.ifc"


def element(sets: dict, psets: dict | None = None) -> dict:
    return {"quantities": {"reported": sets}, "psets": psets or {}}


def test_german_archicad_names_are_read_when_there_are_no_base_quantities():
    el = element({"ArchiCADQuantities": {"Netto-Volumen": 6.671077, "Wanddicke": 0.42, "Länge der Wand in der Achse": 9.87,
                                         "Brutto-Volumen": 12.49}})
    assert find_reported(el, "volume") == (6.671077, "ArchiCADQuantities.Netto-Volumen")
    assert find_reported(el, "thickness") == (0.42, "ArchiCADQuantities.Wanddicke")
    assert find_reported(el, "length") == (9.87, "ArchiCADQuantities.Länge der Wand in der Achse")
    with_base = element({"BaseQuantities": {"NetVolume": 6.0}, "ArchiCADQuantities": {"Netto-Volumen": 6.67}})
    assert find_reported(with_base, "volume") == (6.0, "BaseQuantities.NetVolume")     # IFC's own sets first


@pytest.mark.parametrize(("value", "status"), [("Existing", "existing"), ("To Be Demolished", "demolish"), ("New", "new"),
                                                ("Bestand", "existing"), ("Abzubrechen", "demolish"), ("Odd", "new")])
def test_archicad_renovation_status(value, status):
    assert tool_status(element({}, {"AC_Pset_RenovationAndPhasing": {"Renovation Status": value}})) == status
    assert tool_status(element({})) is None


@pytest.mark.skipif(not S11.exists(), reason="review samples not fetched (docs/review/tools/fetch-samples.sh)")
def test_s11_archicad_quantities_match_the_geometry_and_its_status_is_read():
    doc, _ = parse_file(str(S11), overlaps=False)
    wall = next(e for e in doc["elements"] if e["ifcClass"] == "IfcWall")
    ac = wall["quantities"]["reported"]["ArchiCADQuantities"]
    base = wall["quantities"]["reported"]["BaseQuantities"]
    assert ac["Netto-Volumen"] == pytest.approx(base["NetVolume"], rel=1e-3)
    assert ac["Wanddicke"] == pytest.approx(base["Width"]) if "Wanddicke" in ac else ac["Dicke"] == pytest.approx(base["Width"])
    assert ac["Länge der Wand in der Achse"] == pytest.approx(base["Length"])
    parts_volume = sum(e["quantities"]["geometry"].get("volume") or 0 for e in doc["elements"]
                       if e.get("parentId") == wall["id"] and "KS" in (e.get("name") or ""))
    assert ac["Netto-Volumen"] == pytest.approx(parts_volume, rel=0.01)        # the masonry layer's body
    rv = Resolver([presets.load_dictionary("global-seed")], presets.resolution())
    measured = {m["guid"]: m for m in build(doc, rv, CalcLog())[0]}
    assert measured[wall["id"]]["status"] == "existing"
