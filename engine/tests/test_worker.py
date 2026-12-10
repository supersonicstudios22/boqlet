import json
from io import BytesIO

import pytest
from conftest import DUPLEX
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from test_duplex import HAND_BOQ, q

from ifc_boq import presets, worker_http
from ifc_boq.storage import LocalStorage, read_json_gzip
from ifc_boq.worker import execute


def envelope(kind, data, prefix):
    return {"jobId": kind + "-1", "type": kind, "orgId": "test", "attempt": 1, "contract": "1",
            "input": data, "outputPrefix": prefix}


def test_worker_duplex_http(tmp_path, monkeypatch):
    storage = LocalStorage(tmp_path)
    monkeypatch.setattr(worker_http, "storage", lambda: storage)
    storage.put_file("uploads/source.ifc", DUPLEX)
    with TestClient(worker_http.app) as client:
        parsed = client.post("/jobs/parse", json=envelope("parse", {
            "modelVersionId": "duplex", "sourceKey": "uploads/source.ifc", "fileName": DUPLEX.name,
        }, "parsed/duplex/"))
        assert parsed.headers["content-type"].startswith("application/x-ndjson")
        events = [json.loads(line) for line in parsed.text.splitlines()]
        stages = [event["stage"] for event in events[:-1]]
        assert [s for i, s in enumerate(stages) if i == 0 or s != stages[i - 1]] == ["download", "read", "geometry", "verify", "write"]
        assert events[-1]["status"] == "succeeded", events[-1]
        artifacts = events[-1]["output"]["artifacts"]
        assert all(storage.exists(key) for key in artifacts.values())
        assert storage.get_bytes(artifacts["geometryKey"]).startswith(b"glTF")

        code_list, mapping = presets.load_classification("acme-cost-codes")
        trades, trade_map = presets.load_classification("demo-trades")
        rules, _ = presets.load_rule_set("as-modelled")
        job = envelope("run", {
            # The version's own file name: a parse reused from an identical file (BR-08) carries the first one's.
            "models": [{"id": "duplex", "fileName": "Duplex_A.ifc", **artifacts}], "ruleSet": {"doc": rules},
            "classifications": [{"codeList": code_list, "map": mapping}, {"codeList": trades, "map": trade_map}],
            "dictionaries": [presets.load_dictionary("global-seed")],
            "resolution": presets.resolution(), "federation": presets.federation(),
            "manualItems": [{"id": "site-hoarding", "kind": "preliminary", "description": "Site hoarding",
                             "unit": "m", "quantity": 42, "codes": {code_list["id"]: "D.02"}}],
            "export": {"xlsx": True},
        }, "runs/duplex/")
        result = execute(job, storage)
        assert result["status"] == "succeeded", result
        doc = read_json_gzip(storage, result["output"]["resultKey"])
        assert [m["fileName"] for m in doc["models"]] == ["Duplex_A.ifc"]
        for rule_id, contains, expected, _ in HAND_BOQ:
            assert q(doc, rule_id, contains) == pytest.approx(expected, rel=2e-3, abs=0.011)
        manual = next(line for line in doc["lines"] if line["key"] == "site-hoarding")
        assert manual["ruleId"] == "boq.site-hoarding"
        assert manual["codes"][code_list["id"]]["code"] == "D.02"
        assert manual["codes"][code_list["id"]]["source"] == "item"
        assert manual["codes"][trades["id"]]["code"] == "00"
        assert manual["codes"][trades["id"]]["source"] == "map"
        assert storage.get_bytes(result["output"]["xlsxKey"]).startswith(b"PK")
        verify_edit_round_trip(storage, result["output"]["resultKey"], code_list)

        draft, _ = presets.load_rule_set("demo-tweaked")
        preview = execute(envelope("preview", {**job["input"],
            "ruleSet": {"doc": draft, "library": [rules]}, "compareWith": {"doc": rules},
        }, "previews/duplex/"), storage)
        assert preview["status"] == "succeeded", preview
        changes = read_json_gzip(storage, preview["output"]["diffKey"])["changes"]
        assert any(change["change"] == "changed" and change["after"]["ruleId"] == "walls" for change in changes)
        assert all(change.get("before") != change.get("after") for change in changes)
        assert not storage.exists("previews/duplex/boq.xlsx")

        check = client.post("/rpc/check", json={"kind": "rules", "doc": rules})
        assert check.json()["problems"] == presets.check("rules", rules)
        assert client.get("/health").json()["contract"] == "1"


def test_worker_rejects_unknown_contract_and_unsafe_storage_keys(tmp_path):
    storage = LocalStorage(tmp_path)
    job = envelope("parse", {}, "../outside/")
    assert execute(job, storage)["error"]["code"] == "invalid_input"
    assert execute({**job, "contract": "2"}, storage)["error"]["code"] == "contract_mismatch"


def verify_edit_round_trip(storage, result_key, code_list):
    exported = execute(envelope("export_xlsx", {"resultKey": result_key, "meta": {
        "boqId": "duplex-boq", "project": "Duplex", "boq": "Tender", "revision": "A", "status": "working",
        "watermark": True, "classifications": [{"id": code_list["id"], "name": code_list["name"]}],
        "positionNumbers": {"site-hoarding": "D.02.1"},
    }}, "exports/tender"), storage)
    assert exported["status"] == "succeeded", exported
    workbook = load_workbook(BytesIO(storage.get_bytes(exported["output"]["xlsxKey"])))
    assert workbook.active.title == "Cover"
    sheet = workbook["BoQ"]
    assert "WORKING" in sheet["A1"].value
    assert sheet.protection.sheet and sheet.column_dimensions["I"].hidden
    assert workbook["_boqlet"].sheet_state == "veryHidden"
    rows = [(row, sheet.cell(row, 9).value) for row in range(6, sheet.max_row + 1) if sheet.cell(row, 9).value]
    assert sheet.cell(dict((key, row) for row, key in rows)["site-hoarding"], 1).value == "D.02.1"
    (quantity, quantity_key), (move, move_key), (remove, removed_key), (invalid, _) = rows[:4]
    assert not sheet.cell(quantity, 4).protection.locked and sheet.cell(quantity, 9).protection.locked
    sheet.cell(quantity, 4, 100.5)
    sheet.cell(move, 1, "D.02")
    for column in range(1, 5):
        sheet.cell(remove, column).value = None
    sheet.cell(invalid, 4, "not numeric")
    sheet.append(["D.02", "New allowance", "m", 7])
    edited = BytesIO()
    workbook.save(edited)
    storage.put_bytes("imports/tender.xlsx", edited.getvalue())
    imported = execute(envelope("import_boq_edits", {
        "fileKey": "imports/tender.xlsx", "resultKey": result_key, "boqId": "duplex-boq",
    }, "imports/report"), storage)
    assert imported["status"] == "succeeded", imported
    report = read_json_gzip(storage, imported["output"]["reportKey"])
    by_key = {entry["edit"]["lineKey"]: entry for entry in report["overrides"]}
    assert by_key[quantity_key]["edit"]["quantity"] == 100.5
    assert by_key[move_key]["edit"]["codes"] == {code_list["id"]: "D.02"}
    assert by_key[removed_key]["edit"]["excluded"]
    assert len(by_key) == 3
    assert report["manualItems"][0]["item"]["item"]["quantity"] == 7
    assert report["problems"][0] == {"sheet": "BoQ", "row": invalid, "column": "D", "message": '"not numeric" is not a number.'}


def test_parse_errors_use_the_version_error_codes(tmp_path, monkeypatch):
    """TF-037: state-machines.md ModelVersion failed.error.code: too_large, parse_timeout (retryable once)."""
    from ifc_boq import worker_queue
    storage = LocalStorage(tmp_path)
    storage.put_file("uploads/source.ifc", DUPLEX)
    monkeypatch.setenv("ENGINE_MAX_MODEL_MB", "0")
    failed = execute(envelope("parse", {"modelVersionId": "v", "sourceKey": "uploads/source.ifc", "fileName": "a.ifc"}, "p/"), storage)
    assert failed["error"]["code"] == "too_large", failed
    first = worker_queue._timeout({"jobId": "j", "type": "parse", "attempt": 1})
    second = worker_queue._timeout({"jobId": "j", "type": "parse", "attempt": 2})
    assert first["error"]["code"] == second["error"]["code"] == "parse_timeout"
    assert first["error"]["retryable"] and not second["error"]["retryable"]
    assert worker_queue._timeout({"jobId": "j", "type": "run", "attempt": 1})["error"]["code"] == "engine_timeout"


def test_a_preview_reuses_its_models_and_inputs_and_answers_what_two_runs_answer(tmp_path, monkeypatch):
    """TF-134: a wizard preview (two runs on one Duplex) loads the models once, checks a document it has
    seen once, and its results are those of the two runs made apart."""
    from ifc_boq import worker
    storage = LocalStorage(tmp_path)
    storage.put_file("uploads/source.ifc", DUPLEX)
    parsed = execute(envelope("parse", {"modelVersionId": "v", "sourceKey": "uploads/source.ifc", "fileName": DUPLEX.name}, "m/"), storage)
    rules, library = presets.load_rule_set("demo-tweaked")
    base, _ = presets.load_rule_set("as-modelled")
    job = {"models": [{"id": "v", **parsed["output"]["artifacts"]}], "ruleSet": {"doc": rules, "library": list(library.values())},
           "dictionaries": [presets.load_dictionary("global-seed")], "resolution": presets.resolution(), "federation": presets.federation()}
    loads, checks = [], []
    real_load, real_validator = worker._load_models, worker._validator
    monkeypatch.setattr(worker, "_load_models", lambda *a: loads.append(1) or real_load(*a))
    monkeypatch.setattr(worker, "_validator", lambda name: checks.append(name) or real_validator(name))
    preview = execute(envelope("preview", {**job, "compareWith": {"doc": base, "library": list(library.values())}}, "p/"), storage)
    assert preview["status"] == "succeeded", preview
    assert len(loads) == 1 and "boq-result" not in checks
    assert checks.count("rule-set") <= len({d["id"] for d in [rules, base, *library.values()]})   # each document once at most
    monkeypatch.undo()
    after = read_json_gzip(storage, preview["output"]["resultKey"])
    before = read_json_gzip(storage, preview["output"]["compareResultKey"])
    for result, doc in ((after, rules), (before, base)):
        alone = execute(envelope("run", {**job, "ruleSet": {"doc": doc, "library": list(library.values())}}, f"r/{doc['id']}/"), storage)
        expected = read_json_gzip(storage, alone["output"]["resultKey"])
        assert [(l["key"], l["quantity"]) for l in result["lines"]] == [(l["key"], l["quantity"]) for l in expected["lines"]]


def test_an_invalid_document_is_refused_every_time(monkeypatch):
    from ifc_boq import worker
    bad = {"schemaVersion": "1.0", "id": "x"}
    for _ in range(2):
        with pytest.raises(ValueError, match="dictionary"):
            worker.validate(bad, "dictionary")


def test_a_run_refuses_a_model_scope_with_a_typo(tmp_path):
    """TF-074: `exlude` was ignored and the furniture measured."""
    storage = LocalStorage(tmp_path)
    rules, _ = presets.load_rule_set("as-modelled")
    job = {"models": [{"id": "v", "name": "Architecture", "parsedKey": "missing.json.gz", "scope": {"exlude": [{"ifcClass": "IfcFurnishingElement"}]}}],
           "ruleSet": {"doc": rules}}
    failed = execute(envelope("run", job, "r/"), storage)
    assert failed["status"] == "failed" and failed["error"]["code"] == "invalid_input" and "exlude" in failed["error"]["message"]


def test_the_edits_import_checks_refs_against_the_workbooks_own_grouping():
    """TF-051 follow-up: `groupCodesBySystem[groupBy]` (the grouping the workbook was exported with), else `groupCodes`."""
    from ifc_boq.worker import _group_codes
    job = {"groupBy": "trades", "groupCodes": ["A.01"], "groupCodesBySystem": {"acme": ["A.01"], "trades": ["01", "02"]}}
    assert _group_codes(job) == ["01", "02"]
    assert _group_codes({**job, "groupBy": "other"}) == ["A.01"]
    assert _group_codes({"groupCodes": ["A.01"]}) == ["A.01"]


def test_a_cut_short_file_and_one_without_a_project_get_their_own_codes(tmp_path):
    """Review A-32 (ENG-012): S13, the Duplex cut at 1 MB, failed with IndexError as "Could not parse IFC model"."""
    storage = LocalStorage(tmp_path)
    text = DUPLEX.read_bytes()
    storage.put_bytes("uploads/cut.ifc", text[:1_000_000])
    cut = execute(envelope("parse", {"modelVersionId": "c", "sourceKey": "uploads/cut.ifc", "fileName": "cut.ifc"}, "c/"), storage)
    assert cut["status"] == "failed" and cut["error"]["code"] == "truncated_file", cut
    assert "line" in cut["error"]["message"] and "1,000,000" in cut["error"]["message"]
    # BUG-020: the line and byte also as values, for the app's own sentence
    assert cut["error"]["details"] == {"line": text[:1_000_000].count(b"\n") + 1, "byte": 1_000_000}
    no_project = (b"ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('x','',(''),(''),'','','');\n"
                  b"FILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCWALL('0DyViLJJ175RvWQi1rE7a6',$,'Wall',$,$,$,$,$,$);\n"
                  b"ENDSEC;\nEND-ISO-10303-21;\n")
    storage.put_bytes("uploads/fragment.ifc", no_project)
    frag = execute(envelope("parse", {"modelVersionId": "f", "sourceKey": "uploads/fragment.ifc", "fileName": "f.ifc"}, "f/"), storage)
    assert frag["status"] == "failed" and frag["error"]["code"] == "no_project", frag


def test_an_archive_of_two_models_is_refused_as_that_not_as_not_an_ifc(tmp_path):
    """BUG-020 (E05): a .ifczip holding two valid IFC files failed as `not_ifc`, so the page said "not an IFC file"."""
    import zipfile
    from io import BytesIO as Buffer

    def archive(*names):
        out = Buffer()
        with zipfile.ZipFile(out, "w") as z:
            for name in names:
                z.writestr(name, b"ISO-10303-21;\nEND-ISO-10303-21;\n")
        return out.getvalue()

    storage = LocalStorage(tmp_path)
    storage.put_bytes("uploads/two.ifczip", archive("a.ifc", "b.ifc"))
    two = execute(envelope("parse", {"modelVersionId": "t", "sourceKey": "uploads/two.ifczip", "fileName": "two.ifczip"}, "t/"), storage)
    assert two["status"] == "failed" and two["error"]["code"] == "archive_entries", two
    assert two["error"]["details"] == {"files": 2, "ifcFiles": 2} and "exactly one IFC file" in two["error"]["message"]
    storage.put_bytes("uploads/extra.ifczip", archive("a.ifc", "readme.txt"))
    extra = execute(envelope("parse", {"modelVersionId": "x", "sourceKey": "uploads/extra.ifczip", "fileName": "x.ifczip"}, "x/"), storage)
    assert extra["error"]["code"] == "archive_entries" and extra["error"]["details"] == {"files": 2, "ifcFiles": 1}
    storage.put_bytes("uploads/none.ifczip", archive("readme.txt"))
    none = execute(envelope("parse", {"modelVersionId": "n", "sourceKey": "uploads/none.ifczip", "fileName": "n.ifczip"}, "n/"), storage)
    assert none["error"]["code"] == "not_ifc"                     # no IFC inside: still not an IFC file


def test_a_file_with_a_damaged_entity_line_fails_naming_the_line(tmp_path):
    """BUG-062 (E09): 64 bytes of 0xFF over the wall's line of the wall-with-opening sample, header intact, failed
    as "Could not parse IFC model". It is a damaged file, and the reason says where."""
    from ifc_boq.paths import FIXTURES
    data = bytearray((FIXTURES / "ifc" / "buildingsmart" / "IFC4" / "wall-with-opening-and-window.ifc").read_bytes())
    at = data.index(b"#45 = IFCWALL")
    data[at:at + 64] = b"\xff" * 64
    line = data.count(b"\n", 0, at) + 1
    storage = LocalStorage(tmp_path)
    storage.put_bytes("uploads/e09.ifc", bytes(data))
    bad = execute(envelope("parse", {"modelVersionId": "e", "sourceKey": "uploads/e09.ifc", "fileName": "e09.ifc"}, "e/"), storage)
    assert bad["status"] == "failed" and bad["error"]["code"] == "corrupt_file", bad
    assert bad["error"]["details"] == {"line": line, "byte": at + 1} and f"line {line:,} " in bad["error"]["message"]
    assert bad["error"]["retryable"] is False


def _damaged_sample(at_marker: bytes, shift: int, count: int) -> tuple[bytes, int, int]:
    """The wall-with-opening sample with `count` bytes of 0xFF from `shift` bytes after `at_marker`: the file, the
    line and the byte (from 1) of the damage. The cases of `tests/regression/tools/make-edge-cases.py` (E09, E11, E12)."""
    from ifc_boq.paths import FIXTURES
    data = bytearray((FIXTURES / "ifc" / "buildingsmart" / "IFC4" / "wall-with-opening-and-window.ifc").read_bytes())
    at = data.index(at_marker) + shift
    data[at:at + count] = b"\xff" * count
    return bytes(data), data.count(b"\n", 0, at) + 1, at + 1


def test_a_damaged_line_that_nothing_references_fails_naming_the_line(tmp_path):
    """BUG-121 (E11): 16 bytes of 0xFF over the start of the line that puts the wall and the window in their storey.
    Nothing references that line, so the reader left it out and the model parsed without it: no element was in a
    storey any more, and nothing said so. Rule 5: it fails as a damaged file, naming the line."""
    data, line, byte = _damaged_sample(b"#44 = IFCRELCONTAINEDINSPATIALSTRUCTURE", 0, 16)
    storage = LocalStorage(tmp_path)
    storage.put_bytes("uploads/e11.ifc", data)
    bad = execute(envelope("parse", {"modelVersionId": "e", "sourceKey": "uploads/e11.ifc", "fileName": "e11.ifc"}, "e/"), storage)
    assert bad["status"] == "failed" and bad["error"]["code"] == "corrupt_file", bad
    assert bad["error"]["details"] == {"line": line, "byte": byte} and f"line {line:,} " in bad["error"]["message"]
    assert bad["error"]["retryable"] is False


def test_a_stray_byte_inside_a_line_that_is_still_read_does_not_refuse_the_file(tmp_path):
    """BUG-121 keeps BUG-062's rule (E12): bytes that are not text inside a name, in a line the reader still read
    (its entity is in the model), are not a reason to refuse a file that parses."""
    data, _, _ = _damaged_sample(b"#44 = IFCRELCONTAINEDINSPATIALSTRUCTURE", 80, 4)
    storage = LocalStorage(tmp_path)
    storage.put_bytes("uploads/e12.ifc", data)
    done = execute(envelope("parse", {"modelVersionId": "e", "sourceKey": "uploads/e12.ifc", "fileName": "e12.ifc"}, "e/"), storage)
    assert done["status"] == "succeeded", done


def _changed_sample(old: bytes, new: bytes) -> bytes:
    """The wall-with-opening sample with one piece of its text replaced: the cases E13 to E16 of
    `tests/regression/tools/make-edge-cases.py` (`LEFT_OUT_CASES`)."""
    from ifc_boq.paths import FIXTURES
    data = (FIXTURES / "ifc" / "buildingsmart" / "IFC4" / "wall-with-opening-and-window.ifc").read_bytes()
    assert data.count(old) == 1
    return data.replace(old, new)


def test_a_readable_line_the_reader_leaves_out_fails_naming_the_line(tmp_path):
    """BUG-131 (E13): the line that puts the wall and the window in their storey, with a class name the schema does
    not have. Its bytes are text, so the damage check of BUG-121 lets it through; nothing references it, so the
    reader left it out with only a line in its log, and the model parsed without it. Rule 5: the file's instances
    are compared with the model's, and one that is missing fails the version, named."""
    data = _changed_sample(b"#44 = IFCRELCONTAINEDINSPATIALSTRUCTURE(", b"#44 = IFCNOSUCHCLASS(")
    at = data.index(b"#44 = IFCNOSUCHCLASS(")
    line = data.count(b"\n", 0, at) + 1
    storage = LocalStorage(tmp_path)
    storage.put_bytes("uploads/e13.ifc", data)
    bad = execute(envelope("parse", {"modelVersionId": "e", "sourceKey": "uploads/e13.ifc", "fileName": "e13.ifc"}, "e/"), storage)
    assert bad["status"] == "failed" and bad["error"]["code"] == "corrupt_file", bad
    assert bad["error"]["details"] == {"line": line, "byte": at + 1, "leftOut": 1, "entity": 44, "entityType": "IFCNOSUCHCLASS"}
    assert f"#44 IFCNOSUCHCLASS (line {line:,})" in bad["error"]["message"] and bad["error"]["retryable"] is False


def test_a_line_the_reader_stops_at_fails_with_the_count_of_what_was_lost(tmp_path):
    """BUG-131 (E14): the same line without its closing bracket. The reader takes the rest of the file into that one
    statement and stops: the model opens with 39 of the file's 127 instances, the wall and the window not among
    them. It fails naming the first lost line and how many there are."""
    data = _changed_sample(b"(#45, #102), #38);", b"(#45, #102), #38;")
    at = data.index(b"#45 = IFCWALL")
    storage = LocalStorage(tmp_path)
    storage.put_bytes("uploads/e14.ifc", data)
    bad = execute(envelope("parse", {"modelVersionId": "e", "sourceKey": "uploads/e14.ifc", "fileName": "e14.ifc"}, "e/"), storage)
    assert bad["status"] == "failed" and bad["error"]["code"] == "corrupt_file", bad
    assert bad["error"]["details"] == {"line": data.count(b"\n", 0, at) + 1, "byte": at + 1, "leftOut": 88, "entity": 45,
                                       "entityType": "IFCWALL"}
    assert "88 of its lines are not in the model" in bad["error"]["message"] and "and 83 more" in bad["error"]["message"]


def test_a_name_two_lines_share_fails_naming_the_second(tmp_path):
    """BUG-131 (E16): that line written under the name of the line before it (#43). The reader keeps one of the two
    and says nothing; which one, the model does not tell. It fails naming the second line with that name."""
    data = _changed_sample(b"#44 = IFCRELCONTAINEDINSPATIALSTRUCTURE(", b"#43 = IFCRELCONTAINEDINSPATIALSTRUCTURE(")
    at = data.index(b"#43 = IFCRELCONTAINEDINSPATIALSTRUCTURE(")
    line = data.count(b"\n", 0, at) + 1
    storage = LocalStorage(tmp_path)
    storage.put_bytes("uploads/e16.ifc", data)
    bad = execute(envelope("parse", {"modelVersionId": "e", "sourceKey": "uploads/e16.ifc", "fileName": "e16.ifc"}, "e/"), storage)
    assert bad["status"] == "failed" and bad["error"]["code"] == "corrupt_file", bad
    assert bad["error"]["details"] == {"line": line, "byte": at + 1, "leftOut": 1, "entity": 43,
                                       "entityType": "IFCRELCONTAINEDINSPATIALSTRUCTURE"}
    assert f"(line {line:,}, a name already used)" in bad["error"]["message"]


def test_text_that_looks_like_a_line_does_not_refuse_the_file(tmp_path):
    """BUG-131's guard (E15): `#9001 = IFCNOSUCHCLASS();` inside a name and inside a comment is text, not a line the
    model lacks. A file that parses is not refused for it."""
    from ifc_boq.parse import INSTANCE_NAME
    data = _changed_sample(b"'Contents of Building Storey', (#45, #102), #38);",
                           b"'Contents; #9001 = IFCNOSUCHCLASS(); #45 = IFCWALL();', (#45, #102), #38);"
                           b" /* #9002 = IFCNOSUCHCLASS(); */")
    found = INSTANCE_NAME.findall(data)                                 # the plain scan does take them for lines
    assert {b"9001", b"9002"} <= set(found) and found.count(b"45") == 2
    storage = LocalStorage(tmp_path)
    storage.put_bytes("uploads/e15.ifc", data)
    done = execute(envelope("parse", {"modelVersionId": "e", "sourceKey": "uploads/e15.ifc", "fileName": "e15.ifc"}, "e/"), storage)
    assert done["status"] == "succeeded", done


def test_the_instances_of_a_file_are_read_whole_across_the_pieces_it_is_scanned_in(tmp_path, monkeypatch):
    """BUG-131: the scan reads the file in pieces that end at a `;`, so a name is never cut in two, whatever the
    piece's size, the line ends or the spaces around the `=`."""
    from ifc_boq import parse
    text = b"ISO-10303-21;\nDATA;\n" + b"".join(
        b"#%d%s=%sIFCA('%s');%s" % (n, b" " * (n % 3), b"\t" * (n % 2), b"x" * (n % 7), (b"\n", b"\r\n", b"")[n % 3])
        for n in range(1, 400)) + b"\n#123456789012 = IFCB(\n  #1);\nENDSEC;\nEND-ISO-10303-21;\n"
    path = tmp_path / "s.ifc"
    path.write_bytes(text)
    want = [*range(1, 400), 123456789012]
    for size in (1, 7, 64, 1 << 24):
        monkeypatch.setattr(parse, "INSTANCE_CHUNK", size)
        assert parse.file_instance_names(str(path))[0].tolist() == want, size
        assert parse.file_instance_names(str(path), text.index(b"#200"))[0].tolist() == want[199:], size
    path.write_bytes(text.replace(b"#18=", b"#16=").replace(b"#300=", b"#16="))
    names, twice = parse.file_instance_names(str(path))
    assert twice.tolist() == [16] and 18 not in names.tolist() and 300 not in names.tolist()


@pytest.mark.parametrize("text, lost", [
    (b"#1 = IFCA('x');\n\xff\xff\xff\xff = IFCB('y');\n#3 = IFCC();\n", None),           # the name is gone: nothing to look up
    (b"#1 = IFCA('x');\n#2 = IFCB('\xff\xff\xff\xff');\n#3 = IFCC();\n", 2),
    (b"#1 = IFCA('x');\n#2 = IFCB('a; b',\n  '\xff\xff\xff\xff');\n#3 = IFCC();\n", 2),    # a continuation line, a ; in a text
    (b"#1 = IFCA('x');\r\n#2=IFCB((1.,2.),\r\n(3.,\x00));\r\n", 2),
    (b"DATA;\n#1 = IFCA('\xff\xff\xff\xff');\n", 1),
])
def test_the_entity_a_damaged_byte_is_in_is_found_from_the_statement_it_is_in(tmp_path, text, lost):
    from ifc_boq.parse import NOT_TEXT, statement_id
    path = tmp_path / "s.ifc"
    path.write_bytes(text)
    assert statement_id(str(path), NOT_TEXT.search(text).start()) == lost


def test_a_cancel_inside_a_long_native_call_frees_the_worker_within_seconds(tmp_path, monkeypatch):
    """Review D-45: the HTTP worker parses in a process of its own and terminates it on cancel, so a cancel during
    native geometry (here the parse held for 60 s where ifcopenshell starts) frees the slot within CANCEL_GRACE_S.

    G-120: the hold used to come from an environment variable the test set, which a fork-server child never sees
    (the fork server keeps the environment of the moment an earlier test started it): the parse ran unheld and the
    test only passed while the Duplex took longer than the 3 s cancel timer. Now the child holds itself, and the
    cancel comes once it reports the hold, whatever the machine's speed."""
    import threading
    import time

    storage = LocalStorage(tmp_path)
    monkeypatch.setattr(worker_http, "storage", lambda: storage)
    monkeypatch.setattr(worker_http, "_isolated", _isolated_with_a_long_native_call)
    storage.put_file("uploads/source.ifc", DUPLEX)
    job = envelope("parse", {"modelVersionId": "duplex", "sourceKey": "uploads/source.ifc", "fileName": DUPLEX.name}, "parsed/c/")
    cancelled = threading.Event()
    held = []

    def progress(stage, pct, message):
        if stage == HELD:                    # the child is inside the long call: the caller goes away
            held.append(time.monotonic())
            cancelled.set()

    result = worker_http.execute_isolated(job, progress, cancelled)
    assert held, "the child never reached the held parse"
    assert result["status"] == "cancelled", result
    assert time.monotonic() - held[0] < worker_http.CANCEL_GRACE_S + 2


HELD = "test-held"
_ISOLATED = worker_http._isolated    # the real child side, as each process imports it


def _isolated_with_a_long_native_call(envelope, send, local):
    """The isolated child's side with the parse held for 60 s where ifcopenshell would start: a stand-in for a long
    native call. The child patches itself, so the hold is there under every start method (fork server or spawn)."""
    import time

    from ifc_boq import worker

    def held_parse(*args, **kwargs):
        send.send({"stage": HELD, "pct": 0, "message": "a long native call"})
        time.sleep(60)
        raise AssertionError("the cancel did not end the held parse")

    worker.parse_file = held_parse
    _ISOLATED(envelope, send, local)


def test_an_isolated_parse_succeeds_and_relays_progress(tmp_path, monkeypatch):
    import threading

    storage = LocalStorage(tmp_path)
    monkeypatch.setattr(worker_http, "storage", lambda: storage)
    storage.put_file("uploads/source.ifc", DUPLEX)
    job = envelope("parse", {"modelVersionId": "duplex", "sourceKey": "uploads/source.ifc", "fileName": DUPLEX.name}, "parsed/i/")
    stages = []
    result = worker_http.execute_isolated(job, lambda stage, pct, message: stages.append(stage), threading.Event())
    assert result["status"] == "succeeded", result
    assert "geometry" in stages and storage.exists(result["output"]["artifacts"]["parsedKey"])


def _duplex_run(monkeypatch, tmp_path, duplex_parsed, **job):
    """A run job on the session's Duplex parse (the models are handed over as loaded)."""
    from ifc_boq import worker
    monkeypatch.setattr(worker, "_load_models", lambda job, storage: [{**m, "parsed": duplex_parsed, "meshes": None} for m in job["models"]])
    rules, _ = presets.load_rule_set("as-modelled")
    code_list, mapping = presets.load_classification("acme-cost-codes")
    data = {"models": [{"id": "v1", "name": "Architecture", "fileName": "Duplex_A.ifc"}], "ruleSet": {"doc": rules},
            "classifications": [{"codeList": code_list, "map": mapping}], "dictionaries": [presets.load_dictionary("global-seed")],
            "resolution": presets.resolution(), "federation": presets.federation(), **job}
    return execute(envelope("run", data, "r/"), LocalStorage(tmp_path))


def test_a_run_on_a_stored_scope_that_cannot_be_read_names_the_model_and_the_rule(tmp_path):
    """QA BUG-024 (and BUG-021's stored copies): the run failed `invalid_input` "Unexpected None at 8 in 'length >'",
    naming neither the model nor its scope. It names both, says what to do, and carries them as values."""
    rules, _ = presets.load_rule_set("as-modelled")
    job = {"models": [{"id": "v", "name": "Architecture", "parsedKey": "missing.json.gz",
                       "scope": {"exclude": [{"ifcClass": "IfcFurnishingElement"}, {"expr": "length >"}]}}], "ruleSet": {"doc": rules}}
    error = execute(envelope("run", job, "r/"), LocalStorage(tmp_path))["error"]
    assert error["code"] == "invalid_formula" and error["retryable"] is False
    assert error["details"] == {"where": "scope", "modelId": "v", "model": "Architecture", "side": "exclude", "rule": 2,
                                "path": "exclude/1/expr", "expr": "length >",
                                "problem": "The expression ends too early, at 8 in 'length >'"}
    assert error["message"] == ("The scope of model Architecture has a rule that can't be read (exclude, rule 2): length >. "
                                "Correct the model's scope, then generate again.")


def test_a_run_on_a_rule_whose_formula_cannot_be_read_names_the_rule(tmp_path, monkeypatch, duplex_parsed):
    """QA BUG-024: a run that still meets a formula it can't read (a rule set stored before the check, an answer) says
    which item or slot of the rule set and what to do, never only the parser's text."""
    rules, _ = presets.load_rule_set("as-modelled")
    broken = json.loads(json.dumps(rules))
    walls = next(item for item in broken["items"] if item["id"] == "walls")
    walls["match"] = {"all": [walls["match"], {"expr": "height >"}]}
    failed = _duplex_run(monkeypatch, tmp_path, duplex_parsed, ruleSet={"doc": broken})
    assert failed["status"] == "failed", failed.get("output")
    error = failed["error"]
    assert error["code"] == "invalid_formula" and error["retryable"] is False
    assert error["details"]["where"] == "ruleSet" and error["details"]["collection"] == "items" and error["details"]["id"] == "walls"
    assert error["details"]["expr"] == "height >" and error["details"]["ruleSetId"] == "as-modelled"
    assert "ends too early" in error["details"]["problem"]
    assert error["message"].startswith("The rule set's item 'walls' has a formula that can't be read")
    assert error["message"].endswith("Correct it in the rule set, then generate again.")


def test_a_stored_manual_line_with_an_unreadable_formula_does_not_fail_the_run(tmp_path, monkeypatch, duplex_parsed):
    """QA BUG-030 through the worker: the run succeeds and the line is flagged."""
    done = _duplex_run(monkeypatch, tmp_path, duplex_parsed,
                       manualItems=[{"id": "bad", "kind": "other", "description": "Bad formula", "unit": "m2", "formula": "1 +* 2"}])
    assert done["status"] == "succeeded", done


def test_an_export_reports_how_far_the_workbook_is_at_most_once_a_second(tmp_path, monkeypatch, duplex_parsed):
    """QA BUG-047: a large workbook sat at "25 %, Rendering workbook" for minutes. The renderer tells its share of the
    work; the job's progress follows it from 25 to 95 %, at most once a second, so a small export sends what it
    sent before (one line at 25 %)."""
    from ifc_boq import worker
    done = _duplex_run(monkeypatch, tmp_path, duplex_parsed)
    assert done["status"] == "succeeded", done
    storage = LocalStorage(tmp_path)
    seen: list[tuple[str, float, str]] = []
    job = envelope("export_xlsx", {"resultKey": done["output"]["resultKey"], "meta": {"boqId": "b"}}, "x/")
    assert execute(job, storage, lambda stage, pct, message: seen.append((stage, pct, message)))["status"] == "succeeded"
    assert seen == [("export", 25, "Rendering workbook")]

    report = lambda stage, pct, message: seen.append((stage, pct, message))
    seen.clear()
    told = worker._rendering(report, "Rendering workbook", every=0.0)
    for share in (0.1, 0.5, 0.2, 2.0):                             # never backwards, never past the end
        told(share)
    assert seen == [("export", pct, "Rendering workbook") for pct in (32, 60, 95)]
    seen.clear()
    seldom = worker._rendering(report, "Rendering workbook", every=3600.0)
    for share in (0.1, 0.5, 1.0):
        seldom(share)
    assert seen == []
