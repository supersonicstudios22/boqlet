"""
Steel sections as data (review WP-D1 D-03): data/sections.json says how a designation gives its kg/m.

Stated in the designation (W310X60, 200UB25.4, UB 305x165x40; W12X26 in lb/ft), else from the IFC profile's
own dimensions, else from the dimensions the designation states (hollow sections, angles) x the metal's
density. No section table from a standard is bundled (rule 8): IPE 200 without dimensions finds nothing and
the rule falls back to volume x density, saying so.
"""
from __future__ import annotations

import math

import pytest

from ifc_boq import presets
from ifc_boq.measure import SECTIONS, nominal_mass_per_length, profile_area, section_mass
from ifc_boq.names import Resolver


@pytest.mark.parametrize("name, kg_m", [
    ("W310X60", 60.0), ("W 310 x 60", 60.0), ("200UB25.4", 25.4), ("310UC96.8", 96.8), ("700WB115", 115.0),
    ("UB 305x165x40", 40.0), ("203x203x46 UC", 46.0), ("PFC 200x90x30", 30.0),
    ("W12X26", 26 * 1.48816394),                           # imperial W: depth in inches, mass in lb/ft
])
def test_the_designation_states_its_mass(name, kg_m):
    assert section_mass(name, None, None)[0] == pytest.approx(kg_m)
    assert nominal_mass_per_length(name) == pytest.approx(kg_m)


@pytest.mark.parametrize("name, area_mm2", [
    ("CHS 168.3x6.3", math.pi * 6.3 * (168.3 - 6.3)),
    ("88.9x5.0CHS", math.pi * 5.0 * 83.9),
    ("SHS 100x100x5", 2 * 5 * (200 - 10) - (4 - math.pi) * 3 * 25),
    ("HSS63.5X63.5X7.9", 2 * 7.9 * (127 - 15.8) - (4 - math.pi) * 3 * 7.9 ** 2),
    ("L127X127X9.5", 9.5 * (254 - 9.5)),
    ("HSS6X6X1/4", (2 * 6.35 * (304.8 - 12.7) - (4 - math.pi) * 3 * 6.35 ** 2)),   # inches
])
def test_hollow_sections_and_angles_from_the_designation_dimensions(name, area_mm2):
    kg_m, how = section_mass(name, None, 7850)
    assert kg_m == pytest.approx(area_mm2 * 1e-6 * 7850)
    assert "designation's dimensions" in how
    assert section_mass(name, None, None) is None           # no density, no computed mass
    assert nominal_mass_per_length(name) is None


def test_a_designation_without_a_mass_takes_the_profile_dimensions():
    ipe = {"ifcClass": "IfcIShapeProfileDef", "params": {"OverallWidth": 0.1, "OverallDepth": 0.2, "WebThickness": 0.0056,
                                                         "FlangeThickness": 0.0085, "FilletRadius": 0.012}}
    kg_m, how = section_mass("IPE 200", ipe, 7850)
    assert kg_m == pytest.approx(22.36, abs=0.01) and "profile's dimensions" in how
    assert section_mass("IPE 200", None, 7850) is None     # no table: falls back in the rule
    assert section_mass("200PFC", None, 7850) is None


def test_profile_areas():
    assert profile_area({"ifcClass": "IfcCircleHollowProfileDef", "params": {"Radius": 0.05, "WallThickness": 0.005}}) \
        == pytest.approx(math.pi * (0.05 ** 2 - 0.045 ** 2))
    assert profile_area({"ifcClass": "IfcRectangleHollowProfileDef", "params": {"XDim": 0.1, "YDim": 0.2, "WallThickness": 0.01}}) \
        == pytest.approx(0.02 - 0.08 * 0.18)
    assert profile_area({"ifcClass": "IfcArbitraryClosedProfileDef", "params": {}}) is None
    assert profile_area({"ifcClass": "IfcIShapeProfileDef", "params": {"OverallWidth": 0.1}}) is None


def test_unknown_names_are_not_sections():
    for name in ("Timber_50 x200", "30mm", "356mm", "SC15012", "450 x 450mm", "", None):
        assert section_mass(name, None, 7850) is None


def test_every_family_has_a_known_method():
    assert {f["method"] for f in SECTIONS} <= {"stated", "chs", "rhs", "angle"}


def test_the_seed_reads_the_whole_designation():
    """The seed's profile extractor kept "HSS63" of "HSS63.5X63.5X7.9" and missed "200UB25.4" (D-03)."""
    rv = Resolver([presets.load_dictionary("global-seed")])
    got = {n: (rv.extract("type_name", n, {"ifc_class": "IfcBeam"}).get("profile") or {}).get("value")
           for n in ("HSS63.5X63.5X7.9", "UB-Universal Beams (AS 3679_1):200UB25.4:1046268", "200PFC", "IPE 200", "W310X60")}
    assert got == {"HSS63.5X63.5X7.9": "HSS63.5X63.5X7.9", "UB-Universal Beams (AS 3679_1):200UB25.4:1046268": "200UB25.4",
                   "200PFC": "200PFC", "IPE 200": "IPE 200", "W310X60": "W310X60"}


def test_the_rule_says_why_it_falls_back():
    from test_concrete_frame import frame_doc, member, run
    ub = member("ub", "IfcBeam", "steel", (0, 0, 3.0, 6, 0.1, 3.2))
    ub["objectType"] = "IPE 200"
    ub["quantities"]["geometry"]["volume"] = 6 * 0.00285
    line = next(l for l in run(frame_doc(ub))["lines"] if l["ruleId"] == "steel-sections")
    note = line["trace"]["elements"][0]["note"]
    assert "no nominal kg/m for section 'IPE 200'" in note and "volume x density" in note
    ub["objectType"] = "200UB25.4"
    line = next(l for l in run(frame_doc(ub))["lines"] if l["ruleId"] == "steel-sections")
    assert line["quantity"] == pytest.approx(round(6 * 25.4 / 1000, 2))
