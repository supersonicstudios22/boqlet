from io import BytesIO

from openpyxl import load_workbook

from ifc_boq import presets
from ifc_boq.sheets import templates


def test_shipped_preset_workbooks_round_trip_unchanged():
    rules = presets.rule_sets()
    documents = [("rule_set", rule) for rule in rules.values()]
    documents.extend(("dictionary", dictionary) for dictionary in presets.dictionaries().values())
    documents.extend(("classification", {"codeList": entry["codeList"], "map": entry["map"]})
                     for entry in presets.classifications().values() if entry["available"])
    for kind, doc in documents:
        data = {"kind": kind, "doc": doc, "library": list(rules.values())}
        imported = templates.read(data, templates.write(data))
        assert imported["changes"] == [], (kind, imported)
        assert imported["problems"] == [], (kind, imported)


def test_rule_template_reports_three_edits_and_invalid_choice_cell():
    rule, library = presets.load_rule_set("as-modelled")
    data = {"kind": "rule_set", "doc": rule, "library": list(library.values())}
    book = load_workbook(BytesIO(templates.write(data)))
    sheet = book["Settings"]
    edits = {"include_proxies": "no" if rule["params"]["include_proxies"]["value"] else "yes",
             "lines_by_storey": "yes", "wall_opening_threshold": 0.25}
    for row in sheet.iter_rows(min_row=2):
        if row[0].value in edits:
            row[5].value = edits[row[0].value]
        if row[0].value == "wall_unit":
            row[5].value = "invalid choice"
            invalid_row = row[0].row
    output = BytesIO()
    book.save(output)
    book.close()
    result = templates.read(data, output.getvalue())
    assert len(result["changes"]) == 3, result
    assert any(problem.get("sheet") == "Settings" and problem.get("row") == invalid_row and problem.get("column") == "F"
               for problem in result["problems"])


def _dictionary_upload(rows):
    doc = next(iter(presets.dictionaries().values()))
    data = {"kind": "dictionary", "doc": doc}
    book = load_workbook(BytesIO(templates.write(data)))
    for row in rows:
        book["Names"].append(row)
    output = BytesIO()
    book.save(output)
    book.close()
    result = templates.read(data, output.getvalue())
    known = {entry["id"] for entry in doc["entries"]}
    return result, [entry for entry in result["doc"]["entries"] if entry["id"] not in known], doc["terms"][0]["id"]


def test_dictionary_template_reads_a_new_row_as_an_imported_entry():
    """BUG-051: a row with Entry left empty, as the Read me says, is a new entry the schema accepts."""
    term = _dictionary_upload([])[2]
    result, added, _ = _dictionary_upload([[None, "Baksteen", "exact", "material", term]])
    assert result["problems"] == [], result["problems"]
    assert len(added) == 1 and added[0]["source"] == "import", added
    assert [change["summary"] for change in result["changes"]] == [f"'Baksteen' means {term} (new)"]


def test_dictionary_template_splits_spellings_on_the_bar_with_or_without_spaces():
    """BUG-106: the Read me says 'separate them with |'; spaces around it are not needed."""
    term = _dictionary_upload([])[2]
    result, added, _ = _dictionary_upload([[None, "Opeka|Цигла", "exact", "material", term],
                                           [None, "Tegla | Тегла", "contains", "material", term],
                                           [None, "^(a|b)$", "regex", "material", term]])
    assert result["problems"] == [], result["problems"]
    assert [entry["match"] for entry in added] == [
        {"exact": ["Opeka", "Цигла"]}, {"contains": ["Tegla", "Тегла"]}, {"regex": "^(a|b)$"}]
    assert [change["summary"] for change in result["changes"]] == [     # the review shows the spellings as read
        f"'Opeka | Цигла' means {term} (new)", f"'Tegla | Тегла' means {term} (new)", f"'^(a|b)$' means {term} (new)"]


def test_a_code_without_a_short_name_is_a_problem_in_the_import_and_the_check():
    """BUG-068: a code needs a title; an empty 'Short name' is listed like a missing code, and never checks clean."""
    entry = next(entry for entry in presets.classifications().values() if entry["available"])
    doc = {"codeList": entry["codeList"], "map": entry["map"]}
    data = {"kind": "classification", "doc": doc}
    book = load_workbook(BytesIO(templates.write(data)))
    book["Codes"].append(["QA.8", None])
    book["Codes"].append(["QA.9", "   "])
    row = book["Codes"].max_row
    output = BytesIO()
    book.save(output)
    book.close()
    result = templates.read(data, output.getvalue())
    assert [(p.get("sheet"), p.get("row"), p.get("column"), p["message"]) for p in result["problems"]] == [
        ("Codes", row - 1, "B", "Code QA.8 has no short name."), ("Codes", row, "B", "Code QA.9 has no short name.")]
    assert not any(code["code"].startswith("QA.") for code in result["doc"]["codeList"]["codes"])

    untitled = {**doc, "codeList": {**doc["codeList"], "codes": doc["codeList"]["codes"] + [{"code": "QA.8", "title": " "}]}}
    assert presets.check("classifications", untitled) == ["code 'QA.8' has no title"]
