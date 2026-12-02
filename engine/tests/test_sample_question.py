"""
The sample project's example answer carries the question it answers (gap G-010, review C-18/C-34).

Every new org gets "Duplex (sample)" with one decision already made, the party wall's thickness contradiction
(`SampleProjects.java`). The decision is made before the sample's first run, so no run of the project ever asks
that question, and the Decisions page has nothing to write it from unless the decision stores the question, as one
answered in the app does. The API stores this file as that question; this test keeps it equal to what the engine
asks on the Duplex, so the page shows the engine's sentence and option labels. If the engine's question changes on
purpose, write the new one to the file (the question below, without `affectedLines`/`affectedLineCount`, which
depend on the rule set).
"""
from __future__ import annotations

import json

from ifc_boq import presets
from ifc_boq.paths import ROOT
from ifc_boq.pipeline import get_boq

STORED = ROOT / "services" / "api" / "src" / "main" / "resources" / "samples" / "duplex-example-question.json"
PER_RULE_SET = ("affectedLines", "affectedLineCount")


def test_the_samples_stored_question_is_the_one_the_engine_asks(duplex_parsed):
    stored = json.loads(STORED.read_text(encoding="utf-8"))
    rs, lib = presets.load_rule_set("as-modelled")
    dictionaries = [presets.load_dictionary("global-seed"), presets.load_dictionary("project-duplex")]
    result = get_boq(duplex_parsed, rs, [], dictionaries, presets.resolution(), [], lib)
    asked = next((q for q in result["questions"] if q["id"] == stored["id"]), None)
    assert asked is not None, f"the engine no longer asks {stored['id']} on the Duplex"
    expected = {k: v for k, v in asked.items() if k not in PER_RULE_SET}
    assert stored == expected, "update " + str(STORED.relative_to(ROOT)) + " to:\n" + json.dumps(expected, indent=2)
    # what the sample answers must be one of the question's options, with a label to show
    assert "reported" in {o["value"] for o in stored["answer"]["options"]}
    assert stored["code"] and stored["params"]
