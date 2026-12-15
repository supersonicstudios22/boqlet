"""The public IFC quantity readiness check (readiness.py): the report on the Duplex, its score rule and the job."""
import json

import pytest
from conftest import DUPLEX

from ifc_boq import presets, readiness
from ifc_boq.pipeline import get_boq
from ifc_boq.storage import LocalStorage
from ifc_boq.worker import execute, validate


@pytest.fixture(scope="module")
def report(duplex_parse):
    doc, meshes = duplex_parse
    return readiness.report(doc, meshes)


def test_the_report_matches_its_typescript_contract(report):
    validate(report, "readiness-report", remember=False)
    assert report["schemaVersion"] == "1" and report["scoreRule"] == readiness.SCORE_RULE


def test_the_header_and_element_counts_come_from_the_parse(report, duplex_parsed):
    assert report["header"]["ifcSchema"] == "IFC2X3"
    assert "Revit" in report["header"]["authoringApp"]
    assert report["header"]["sizeBytes"] == DUPLEX.stat().st_size
    assert report["elements"]["total"] == len(duplex_parsed["elements"])
    rows = report["elements"]["byClass"]
    assert sum(r["count"] for r in rows) == report["elements"]["total"]
    assert [r["count"] for r in rows] == sorted((r["count"] for r in rows), reverse=True)
    # IfcWallStandardCase is counted as IfcWall (the normalised class), never twice.
    walls = next(r for r in rows if r["ifcClass"] == "IfcWall")
    assert walls["count"] == sum(1 for e in duplex_parsed["elements"] if e["ifcClassBase"] == "IfcWall")
    assert all(r["ifcClass"] != "IfcWallStandardCase" for r in rows)


def test_the_duplex_has_no_base_quantities_and_that_is_the_first_fix(report):
    """The Duplex was exported without IFC base quantities: none of its elements has a set."""
    assert report["baseQuantities"] == {"elements": 0, "share": 0.0}
    assert all(r["withBaseQuantities"] == 0 for r in report["elements"]["byClass"])
    first = report["fixes"][0]
    assert first["code"] == "base_quantities" and first["severity"] == "high"
    assert first["count"] == report["elements"]["total"]
    assert readiness.GUIDE_BASE_QUANTITIES in first["links"]


def test_materials_type_names_proxies_and_storeys(report, duplex_parsed):
    flagged = {g for c in duplex_parsed["verification"]["checks"] if c["code"] == "no_material" for g in c["elementIds"]}
    assert report["materials"]["missing"] == len(flagged) > 0
    assert report["materials"]["checked"] >= report["materials"]["missing"]
    assert report["proxies"] == {"count": 0, "share": 0.0}
    assert "proxy_elements" not in {f["code"] for f in report["fixes"]}
    storeys = report["storeys"]
    assert storeys["count"] == 4 and [s["name"] for s in storeys["list"]] == ["T/FDN", "Level 1", "Level 2", "Roof"]
    assert sum(s["elements"] for s in storeys["list"]) + storeys["elementsWithoutStorey"] == report["elements"]["total"]


def test_openings_without_hosts_or_fillings(report, duplex_parsed):
    openings = duplex_parsed["openings"]
    assert report["openings"]["total"] == len(openings)
    assert report["openings"]["withoutFilling"] == sum(1 for o in openings if not o.get("fillingId"))
    assert report["openings"]["withoutHost"] == 0
    assert report["openings"]["doorsAndWindows"] == 38
    assert report["openings"]["doorsAndWindowsWithoutOpening"] == 0


def test_the_questions_are_those_of_a_default_run(report, duplex_parse):
    doc, meshes = duplex_parse
    rule_set, library = presets.load_rule_set("as-modelled")
    result = get_boq([{"id": "model", "parsed": doc, "meshes": meshes}], rule_set, [], readiness.seed_dictionaries(),
                     presets.resolution(), [], library, federation=presets.federation())
    questions = report["questions"]
    assert questions["total"] == len(result["questions"])
    assert sum(k["count"] for k in questions["byKind"]) == questions["total"]       # fewer than 10 kinds here
    assert questions["ruleSet"].startswith("as-modelled@")
    assert questions["dictionaries"][0] == "global-seed"
    assert set(questions["dictionaries"][1:]) == {d for d in presets.dictionaries() if d.startswith("seed-")}


def test_unrecognised_names_are_listed_by_count_with_the_ones_rules_read_first(report):
    names = report["names"]
    assert 0 < names["unrecognised"] <= names["distinct"]
    top = names["top"]
    assert 0 < len(top) <= readiness.TOP_NAMES
    keys = [(not n["readByRules"], -n["count"]) for n in top]
    assert keys == sorted(keys)


def test_the_report_names_no_element(report, duplex_parsed):
    """Counts and shares only: no GlobalId of the model appears anywhere in the report."""
    text = json.dumps(report)
    assert not any(e["id"] in text for e in duplex_parsed["elements"])


def test_every_trade_has_a_score_by_the_written_rule(report):
    trades = {t["trade"]: t for t in report["trades"]}
    assert list(trades) == ["structure", "walls", "openings", "finishes"]
    for trade in trades.values():
        assert trade["elements"] > 0
        parts = trade["parts"]
        expected = round(100 * sum(readiness.WEIGHTS[p] * s for p, s in parts.items())
                         / sum(readiness.WEIGHTS[p] for p in parts))
        assert trade["score"] == pytest.approx(expected, abs=1)
        assert trade["band"] == ("good" if trade["score"] >= 80 else "fair" if trade["score"] >= 50 else "poor")
        assert parts["baseQuantities"] == 0.0
    # Doors and windows need no material: the part is left out of their score.
    assert "materials" not in trades["openings"]["parts"]


def test_the_score_rule():
    full = {name: [4, 4] for name in readiness.WEIGHTS}
    assert readiness.trade_score("walls", 4, full)["score"] == 100
    half = {**full, "baseQuantities": [2, 4]}
    assert readiness.trade_score("walls", 4, half)["score"] == round(100 - 25 * 0.5)
    # A part that applies to no element is left out: the others weigh more.
    no_material = {**full, "materials": [0, 0], "baseQuantities": [0, 4]}
    scored = readiness.trade_score("openings", 4, no_material)
    assert scored["score"] == round(100 * 55 / 80)
    assert "materials" not in scored["parts"]
    assert scored["band"] == "fair"
    assert readiness.trade_score("finishes", 0, {name: [0, 0] for name in readiness.WEIGHTS}) == {"trade": "finishes", "elements": 0}


def test_base_quantity_sets():
    assert readiness.has_base_quantities({"BaseQuantities": {"Length": 2.0}})
    assert readiness.has_base_quantities({"Qto_WallBaseQuantities": {"NetSideArea": 4.0}})
    assert not readiness.has_base_quantities({"Qto_WallBaseQuantities": {}})
    assert not readiness.has_base_quantities({"Dimensions": {"Area": 4.0}})


def test_the_readiness_job_reports_and_writes_nothing(tmp_path):
    storage = LocalStorage(tmp_path)
    storage.put_file("readiness/c/source.ifc", DUPLEX)
    job = {"jobId": "r-1", "type": "readiness", "attempt": 1, "contract": "1", "outputPrefix": "readiness/c/",
           "input": {"sourceKey": "readiness/c/source.ifc", "fileName": "model.ifc", "maxBytes": 50_000_000}}
    done = execute(job, storage)
    assert done["status"] == "succeeded", done
    assert done["output"]["report"]["elements"]["total"] == done["metrics"]["elementCount"]
    assert done["metrics"]["modelBytes"] == DUPLEX.stat().st_size
    assert sorted(p.name for p in (tmp_path / "readiness" / "c").iterdir()) == ["source.ifc"]

    too_small = execute({**job, "input": {**job["input"], "maxBytes": 1000}}, storage)
    assert too_small["status"] == "failed" and too_small["error"]["code"] == "too_large"
    invalid = execute({**job, "input": {**job["input"], "maxBytes": "50"}}, storage)
    assert invalid["error"]["code"] == "invalid_input"
    storage.put_bytes("readiness/d/source.ifc", b"hello")
    not_ifc = execute({**job, "input": {**job["input"], "sourceKey": "readiness/d/source.ifc"}}, storage)
    assert not_ifc["error"]["code"] == "not_ifc"
