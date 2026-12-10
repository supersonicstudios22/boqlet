"""
Review E-15: log entries and trace notes carry what their text states in structure, so the app writes them in the
reader's language and number format; the engine's English stays as the fallback.
"""
from __future__ import annotations

import copy

from ifc_boq import invariants, presets
from ifc_boq.pipeline import get_boq


def duplex_run(parsed: dict) -> dict:
    rs, lib = presets.load_rule_set("as-modelled")
    return get_boq(copy.deepcopy(parsed), rs, [], [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)


def test_trace_notes_and_quantity_logs_are_structured(duplex_parsed):
    r = duplex_run(duplex_parsed)
    elements = [e for line in r["lines"] for e in line["trace"]["elements"]]
    assert elements and all(e.get("noteCode") in {"calculated", "user_value", "default_value", "waiting", "missing"}
                            for e in elements if e.get("guid"))
    entries = [e for e in r["log"] if e.get("code") == "log.quantity.element"]
    assert entries and any(e["params"].get("inputs") for e in entries)
    one = next(e for e in entries if e["params"].get("inputs"))
    assert {"field", "value"} <= set(one["params"]["inputs"][0])
    adopted = [e for e in r["log"] if e.get("code") == "log.measure.adopted"]
    assert adopted and all("ifcClass" in e["params"] and "inputs" in e["params"] for e in adopted)
    assert any(e["params"]["material"] and e["params"]["material"]["raw"] for e in adopted)


def test_an_invariant_violation_carries_its_numbers():
    result = {"lines": [{"key": "walls|brick", "ruleId": "walls", "ruleKind": "item", "description": "Brick walls",
                         "unit": "m3", "quantity": 10.0, "trace": {"elements": [{"guid": "g", "quantity": 4.0}]}}],
              "stats": {"lines": 1, "flaggedLines": 0}, "ruleSet": {"items": [{"id": "walls"}]}, "warnings": [],
              "questions": [], "log": []}
    (v,) = invariants.check(result, strict_mode=False)
    entry = result["log"][-1]
    assert entry["code"] == "log.invariants.violation"
    assert entry["params"] == {"check": "line_sum", "id": "walls|brick", "description": "Brick walls", "quantity": 10.0,
                               "total": 4.0, "unit": "m3"}
