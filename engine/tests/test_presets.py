"""Every bundled preset must be valid against the schemas generated from packages/types."""
import pytest

from ifc_boq import presets
from ifc_boq.paths import SCHEMAS
from ifc_boq.rules import flatten, integrity


def test_schemas_exist():
    assert (SCHEMAS / "rule-set.schema.json").exists(), "run: npm run codegen"


def test_all_presets_load_and_validate():
    assert presets.rule_sets()
    assert presets.dictionaries()
    assert presets.classifications()
    presets.resolution()
    assert presets.federation()["disciplines"]


@pytest.mark.parametrize("rid", sorted(presets.rule_sets()))
def test_rule_sets_flatten_cleanly(rid):
    lib = presets.rule_sets()
    flat = flatten(lib[rid], lib)
    assert integrity(flat) == [], integrity(flat)


def test_classification_maps_only_emit_known_codes():
    from ifc_boq.classify import code_targets
    for cid, c in presets.classifications().items():
        if not c["available"]:
            continue
        known = {x["code"] for x in c["codeList"]["codes"]}
        for r in c["map"]["rules"]:
            for code in code_targets(r["code"]):
                assert code in known, f"{cid}: {r['id']} -> {code}"


def test_check_accepts_every_bundled_preset():
    for rid, r in presets.rule_sets().items():
        assert presets.check("rules", r) == [], rid
    for did, d in presets.dictionaries().items():
        assert presets.check("dictionaries", d) == [], did
    for cid, c in presets.classifications().items():
        if c["available"]:
            assert presets.check("classifications", {"codeList": c["codeList"], "map": c["map"]}) == [], cid


def test_check_reports_draft_problems():
    import copy
    lib = presets.rule_sets()
    draft = copy.deepcopy(lib["demo-custom"])
    draft["items"][0]["partFilter"] = "thickness >"
    draft["derived"] = [{"id": "x", "label": "x", "from": ["gone"], "scope": "line",
                         "quantity": "FOO(src.qty)", "unit": "m2", "description": "x"}]
    problems = presets.check("rules", draft)
    assert any("partFilter" in p for p in problems)
    assert any("Unknown function FOO" in p for p in problems)
    assert any("'gone'" in p for p in problems)
    assert presets.check("rules", {**lib["demo-tweaked"], "extends": "nope"})
    patch = {"schemaVersion": "1.0", "id": "p2", "name": "p2", "version": "1", "extends": "draft-base"}
    base = {**lib["demo-tweaked"], "id": "draft-base"}
    assert presets.check("rules", patch, [base]) == []

    c = presets.classifications()["demo-trades"]
    m = copy.deepcopy(c["map"])
    m["rules"][0]["code"] = "ZZ"
    assert any("'ZZ'" in p for p in presets.check("classifications", {"codeList": c["codeList"], "map": m}))

    d = copy.deepcopy(presets.dictionaries()["acme-company"])
    d["entries"][0]["term"] = "no.such.term"
    d["entries"][1]["match"] = {"regex": "(unclosed"}
    problems = presets.check("dictionaries", d)
    assert any("no.such.term" in p for p in problems) and any("regex" in p for p in problems)


def test_patch_sections_merge_and_slots_are_checked():
    lib = presets.rule_sets()
    patch = {"schemaVersion": "1.0", "id": "ours", "name": "ours", "version": "1", "extends": "as-modelled",
             "sections": [{"id": "walls", "title": "Masonry and walls"}, {"id": "site", "title": "Site works"}],
             "params": {"fence": {"type": "boolean", "value": True, "label": "Fence", "section": "site"}}}
    flat = flatten(patch, {**lib, "ours": patch})
    titles = {s["id"]: s["title"] for s in flat["sections"]}
    assert titles["walls"] == "Masonry and walls" and titles["site"] == "Site works"
    assert [s["id"] for s in flat["sections"]][-1] == "site"            # new sections go last
    assert presets.check("rules", patch) == []

    bad = {**patch, "sections": None, "params": {"fence": {**patch["params"]["fence"], "section": "nowhere"},
                                                 "working_space": {"value": -1}}}
    bad.pop("sections")
    lib["as-modelled"]["params"]["working_space"]["min"] = 0             # not on disk, only in this test's copy
    problems = presets.check("rules", bad, [lib["as-modelled"]])
    assert any("section 'nowhere'" in p for p in problems)
    assert any("working_space" in p and "range" in p for p in problems)


def test_save_writes_user_presets_and_never_shipped_ones(tmp_path, monkeypatch):
    import copy

    from ifc_boq import paths
    monkeypatch.setattr(paths, "USER_PRESETS", tmp_path)
    lib = presets.rule_sets()

    assert "shipped preset" in presets.save("rules", copy.deepcopy(lib["as-modelled"]))[0]
    assert not (tmp_path / "rules").exists()

    mine = {"schemaVersion": "1.0", "id": "our-rules", "name": "Our rules", "version": "1",
            "extends": "as-modelled", "params": {"wall_opening_threshold": {"value": 0.5}}}
    assert presets.save("rules", mine) == []
    assert presets.rule_sets()["our-rules"]["params"] == mine["params"]
    assert presets.origins("rules")["our-rules"] == "user" and presets.origins("rules")["as-modelled"] == "shipped"
    assert presets.save("rules", {**mine, "params": {"wall_opening_threshold": {"value": 1}}}) == []  # replaces
    assert presets.rule_sets()["our-rules"]["params"]["wall_opening_threshold"]["value"] == 1

    assert presets.save("rules", {**mine, "id": "x2", "extends": "nope"})        # problems: not written
    assert "x2" not in presets.rule_sets()
    assert "file name" in presets.save("rules", {**mine, "id": "../evil"})[0]

    c = presets.classifications()["demo-trades"]
    cl = {**c["codeList"], "id": "our-codes"}
    assert presets.save("classifications", {"codeList": cl, "map": {**c["map"], "codeList": "our-codes"}}) == []
    assert presets.classifications()["our-codes"]["origin"] == "user"

    assert presets.delete("rules", "our-rules") and "our-rules" not in presets.rule_sets()
    assert presets.delete("classifications", "our-codes") and "our-codes" not in presets.classifications()
    assert not presets.delete("rules", "as-modelled")


def test_dictionary_entries_point_to_defined_terms():
    terms = {t["id"] for d in presets.dictionaries().values() for t in d.get("terms", [])}
    for d in presets.dictionaries().values():
        for e in d["entries"]:
            assert e["term"] in terms, f"{d['id']}: entry {e['id']} -> undefined term {e['term']}"
def test_setup_markers_use_the_shipped_rule_data():
    master, library = presets.load_rule_set("as-modelled")
    assert [step["id"] for step in master["setupSteps"]] == [
        "walls", "wall-openings", "slab-openings", "roofs", "windows-doors", "layout",
    ]
    assert master["params"]["wall_opening_mode"]["setup"] == "wall-openings"
    switches = {entry["enabled"]["param"] for kind in ("items", "derived", "manual")
                for entry in master[kind] if isinstance(entry.get("enabled"), dict)}
    checklist = [name for name, slot in master["params"].items()
                 if slot["type"] == "boolean" and not slot.get("dependsOn") and name in switches
                 and slot.get("setup") != "skip"]
    assert len(checklist) == 15                  # D-02 added concrete_frame_items; D-43's terrain switch is "skip"
    patch = {"id": "pilot", "schemaVersion": "1.0", "name": "Pilot", "version": "1", "extends": master["id"],
             "params": {"window_measure": {"value": master["params"]["window_measure"]["value"], "setup": "walls"}}}
    flat = presets.flattened(patch, list(library.values()))
    assert flat["params"]["window_measure"]["setup"] == "walls"
    assert flat["setupSteps"] == master["setupSteps"]
    patch["params"]["window_measure"]["setup"] = "missing-step"
    assert any("setup step 'missing-step' is not defined" in problem for problem in presets.check("rules", patch))


def test_check_reports_slot_answers_that_do_not_fit_their_slot():
    """F10-AC2 (TF-135): a patch's answers are checked against the slot they fill, as the Excel template is."""
    patch = {"schemaVersion": "1.0", "id": "ours", "name": "ours", "version": "1", "extends": "as-modelled",
             "params": {"wall_unit": {"value": "banana"}, "masonry_volume_from": {"value": "abc"},
                        "include_proxies": {"value": "yes"}, "no_such_slot": {"value": 1}}}
    problems = presets.check("rules", patch)
    assert any("wall_unit" in p and "'banana' is not one of the answers" in p for p in problems), problems
    assert any("masonry_volume_from" in p and "'abc' is not a number" in p for p in problems), problems
    assert any("include_proxies" in p and "'yes' is not yes or no" in p for p in problems), problems
    assert any("no_such_slot" in p and "not defined" in p for p in problems), problems
    good = {**patch, "params": {"wall_unit": {"value": "volume"}, "masonry_volume_from": {"value": 0.3},
                                "include_proxies": {"value": False}}}
    assert presets.check("rules", good) == []


def test_check_validates_the_shipped_presets_once_not_on_every_call(monkeypatch):
    """TF-134: a draft save's check read and schema-checked every shipped rule set twice (about 1 s)."""
    draft = {"schemaVersion": "1.0", "id": "ours", "name": "ours", "version": "1", "extends": "as-modelled",
             "params": {"include_proxies": {"value": False}}}
    presets.check("rules", draft)
    calls = []
    real = presets.validate
    monkeypatch.setattr(presets, "validate", lambda *a, **k: calls.append(a[1]) or real(*a, **k))
    assert presets.check("rules", draft) == []
    assert calls == []


def test_a_model_scope_is_checked_against_its_schema():
    """TF-074: a typo in a model's scope (`exlude`) was stored and ignored; the furniture was measured."""
    from ifc_boq import rpc
    assert rpc.call("check", {"kind": "model-scope", "doc": {"exclude": [{"ifcClass": "IfcFurnishingElement"}]}}, None) == {"ok": True, "problems": [], "problemDetails": []}
    bad = rpc.call("check", {"kind": "model-scope", "doc": {"exlude": [{"ifcClass": "IfcFurnishingElement"}]}}, None)
    assert not bad["ok"] and any("exlude" in p for p in bad["problems"]), bad


def test_a_model_scope_whose_expression_cannot_be_read_is_a_problem():
    """QA BUG-021: `{"expr": "length >"}` passed the check (the schema only asks for text), was saved, and every
    run on the model then failed. The check reads each expression with the engine's parser, nested ones too."""
    from ifc_boq import rpc
    bad = rpc.call("check", {"kind": "model-scope", "doc": {"exclude": [{"ifcClass": "IfcWall"}, {"expr": "length >"}]}}, None)
    assert {k: bad[k] for k in ("ok", "problems")} == {"ok": False, "problems": ["exclude/1/expr: The expression ends too early, at 8 in 'length >'"]}
    assert bad["problemDetails"][0]["code"] == "formula_syntax" and bad["problemDetails"][0]["params"]["side"] == "exclude"
    nested = presets.check("model-scope", {"include": [{"all": [{"not": {"expr": "1 +* 2"}}]}]})
    assert nested == ["include/0/all/0/not/expr: Unexpected '*' at 3 in '1 +* 2'"]
    assert presets.check("model-scope", {"exclude": [{"field": "name", "op": "matches", "value": "("}]})[0].startswith("exclude/0/value: regex:")
    assert presets.check("model-scope", {"exclude": [{"expr": "length > 3"}], "include": [{"expr": 'LOWER(name) = "a"'}]}) == []


@pytest.mark.parametrize("change, problem", [
    ({}, None),
    ({"id": "strict-owners", "name": "Strict owners"}, None),     # the Library writes both into every preset it creates
    ({"storeyTolerance": 0, "duplicateOverlap": 1}, None),
    ({"duplicateOverlap": 1.5}, "duplicateOverlap (1.5) is outside 0..1"),
    ({"duplicateOverlap": 0}, "duplicateOverlap (0) is outside 0..1"),
    ({"storeyTolerance": -0.1}, "storeyTolerance (-0.1) is below 0"),
    ({"storeyTolerance": "0.25"}, "storeyTolerance: '0.25' is not of type 'number'"),
    ({"overlapBlocking": "yes"}, "overlapBlocking"),
    ({"disciplines": {"mep": {"owns": [{"ifcClass": "IfcPipeSegment"}], "rests": True}}}, "disciplines/mep"),
    ({"disciplines": {"mep": {"owns": [{"field": "name", "op": "matches", "value": "(unclosed"}]}}}, "regex"),
])
def test_the_federation_check_accepts_and_refuses_drafts(change, problem):
    """Review E-19 (N-01): a federation draft is checked before publishing, as resolution drafts are (A-04)."""
    from ifc_boq import rpc
    result = rpc.call("check", {"kind": "federation", "doc": {**presets.federation(), **change}}, None)
    if problem is None:
        assert result == {"ok": True, "problems": [], "problemDetails": []}
    else:
        assert not result["ok"] and any(problem in p for p in result["problems"]), result["problems"]


def test_shipped_rule_sets_write_unit_symbols_in_their_texts():
    """Review G-040 (C-11, DEC-139): a slot's label, option labels, question, help and example, and a rule set's
    description, are read by people ("Settings used" on a line and the share page, the Library, the wizard): they
    write m² and m³, never the ASCII ids "m2" / "m3" (which stay the `unit` values)."""
    import json
    import re

    from ifc_boq.paths import PRESETS
    prose = {"label", "question", "help", "example", "description"}
    found = []

    def walk(value, path):
        if isinstance(value, dict):
            for key, child in value.items():
                walk(child, [*path, key])
        elif isinstance(value, list):
            for i, child in enumerate(value):
                walk(child, [*path, str(i)])
        elif (isinstance(value, str) and (path[-1] in prose or path[-2:-1] == ["optionLabels"])
              and re.search(r"\bm[23]\b", value)):
            found.append(f"{'/'.join(path)}: {value}")

    for file in sorted((PRESETS / "rules").glob("*.json")):
        walk(json.loads(file.read_text(encoding="utf-8")), [file.name])
    assert found == []


def test_check_details_give_each_problem_a_code_and_params():
    """DEC-420: every problem of a draft carries a stable code and the ids it concerns; the message stays the same."""
    import copy
    doc = copy.deepcopy(presets.rule_sets()["as-modelled"])
    name, slot = next((k, v) for k, v in doc["params"].items() if v.get("type") == "number")
    doc["params"][name] = {**slot, "value": 5, "min": 0, "max": 1, "section": "nowhere"}
    doc["sections"] = doc.get("sections") or [{"id": "s1", "label": "S"}]
    details = presets.check_details("rules", doc)
    assert [d["message"] for d in details] == presets.check("rules", doc)
    by_code = {d["code"]: d["params"] for d in details}
    assert by_code["answer_out_of_range"] == {"question": name, "value": 5, "min": 0, "max": 1}
    assert by_code["section_unknown"] == {"question": name, "section": "nowhere"}
    loop = presets.check_details("rules", {**doc, "id": "x", "extends": "nope"})
    assert [(d["code"], d["params"]) for d in loop if d["code"] == "extends_unknown"] == [("extends_unknown", {"ruleSet": "x", "parent": "nope"})]
    cl, m = copy.deepcopy(presets.load_classification("acme-cost-codes"))
    first = cl["codes"][0]["code"]
    cl["codes"] += [{**cl["codes"][0], "title": " "}, {**cl["codes"][0], "code": "ZZ", "parent": "nowhere"}]
    m["onUnmapped"] = {"code": "missing"}
    got = [(d["code"], d["params"]) for d in presets.check_details("classifications", {"codeList": cl, "map": m})]
    assert ("code_no_title", {"code": first}) in got and ("code_duplicate", {"code": first}) in got
    assert ("code_parent_missing", {"code": "ZZ", "parent": "nowhere"}) in got
    assert ("unmapped_code_missing", {"code": "missing"}) in got
