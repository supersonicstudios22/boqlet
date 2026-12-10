"""Code-list import from spreadsheets (ifc_boq/codelist_import.py), as the Library's import wizard uses it."""
import io

import pytest

from ifc_boq.codelist_import import build_codes, guess_separator, read_table


def test_csv_with_bom_semicolons_and_local_headers():
    data = "﻿Šifra;Naziv;Napomena\nA;Pripremni radovi;\nA.01;Gradilište;ograda\nA.02;Skele;\nB;Zemljani radovi;\nB.01;Iskop;\n".encode()
    sheet = read_table("troskovnik.csv", data)["sheets"][0]
    g = sheet["guess"]
    assert (g["headerRow"], g["code"], g["title"], g["separator"]) == (0, 0, 1, ".")
    out = build_codes(sheet["rows"], g["headerRow"], {"code": g["code"], "title": g["title"], "extra": [2]}, "separator", g["separator"])
    by = {c["code"]: c for c in out["codes"]}
    assert by["A.01"]["parent"] == "A" and by["A.01"]["level"] == 1 and by["B"]["level"] == 0
    assert by["A.01"]["title"] == "Gradilište" and by["A.01"]["extra"] == {"Napomena": "ograda"}
    assert out["stats"] == {"codes": 5, "top": 2, "levels": 2, "skipped": 0, "duplicates": 0}


def test_excel_with_a_title_block_and_a_parent_column():
    openpyxl = pytest.importorskip("openpyxl")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Codes"
    ws.append(["ACME cost codes 2026"])
    ws.append([])
    ws.append(["Code", "Parent code", "Title"])
    for row in (["10", None, "Substructure"], ["1010", "10", "Foundations"], [1020, 10, "Ground slabs"], ["20", None, "Frame"]):
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    sheet = read_table("codes.xlsx", buf.getvalue())["sheets"][0]
    g = sheet["guess"]
    assert sheet["name"] == "Codes" and (g["headerRow"], g["code"], g["parent"], g["title"]) == (2, 0, 1, 2)
    out = build_codes(sheet["rows"], g["headerRow"], {"code": 0, "title": 2, "parent": 1}, "parent")
    by = {c["code"]: c for c in out["codes"]}
    assert by["1020"]["parent"] == "10" and by["1020"]["level"] == 1    # numbers read as text, no ".0"
    assert out["stats"]["top"] == 2


def test_level_column_duplicates_and_missing_parents():
    rows = [["Level", "Code", "Title"], ["1", "01", "Concrete"], ["2", "01.1", "Footings"], ["2", "01.2", "Slabs"],
            ["3", "01.2.1", "Ground slab"], ["1", "02", "Masonry"], ["1", "02", "Masonry again"], ["", "", ""]]
    out = build_codes(rows, 0, {"level": 0, "code": 1, "title": 2}, "level")
    by = {c["code"]: c for c in out["codes"]}
    assert by["01.2.1"]["parent"] == "01.2" and by["01.2.1"]["level"] == 2 and "parent" not in by["02"]
    assert out["stats"]["duplicates"] == 1 and any("02 appears again" in p for p in out["problems"])
    out = build_codes([["c", "t", "p"], ["X1", "x", "NOPE"]], 0, {"code": 0, "title": 1, "parent": 2}, "parent")
    assert any("NOPE is not in the list" in p for p in out["problems"])


def test_separator_guess_and_unsupported_files():
    assert guess_separator(["EF", "EF_25", "EF_25_10", "EF_30"]) == "_"
    assert guess_separator(["100", "200", "300"]) is None
    with pytest.raises(ValueError, match="xlsx"):
        read_table("old.xls", b"")
    with pytest.raises(ValueError):
        read_table("codes.pdf", b"%PDF")


def test_keep_other_columns_keeps_every_unmapped_column_under_its_header():
    # Review D-35: "keep other columns" on import; the mapped ones and blank cells are left out.
    rows = [["Code", "Title", "NRM", "Unit", ""], ["B", "Substructure", "1", "", "x"], ["B.01", "Foundations", "1.1", "m3", ""]]
    out = build_codes(rows, 0, {"code": 0, "title": 1, "keepOther": True}, "separator", ".")
    assert out["codes"][0]["extra"] == {"NRM": "1", "column 5": "x"}
    assert out["codes"][1]["extra"] == {"NRM": "1.1", "Unit": "m3"}
    assert out["codes"][1]["parent"] == "B"
    # Without it only the columns named in `extra` are kept, as before.
    plain = build_codes(rows, 0, {"code": 0, "title": 1, "extra": [3]}, "separator", ".")
    assert plain["codes"][1]["extra"] == {"Unit": "m3"} and "extra" not in plain["codes"][0]


def client_workbook() -> bytes:
    """A client's tender BoQ, as QS-led firms receive it: a title block, numbered items with their texts, units,
    an empty quantity column to price, rate and amount; sections without a unit."""
    openpyxl = pytest.importorskip("openpyxl")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Bill 2"
    ws.append(["Client tender - Bill No. 2: Building works"])
    ws.append([])
    ws.append(["Item", "Description", "Unit", "Qty", "Rate", "Amount"])
    for row in (["2", "SUBSTRUCTURE", None, None, None, None],
                ["2.1", "Concrete in foundations", None, None, None, None],
                ["2.1.1", "Reinforced concrete C30/37 in strip footings,\nincluding formwork to edges", "m³", None, None, None],
                ["2.2", "Walls below ground", "m2", None, None, None],
                ["3", "SUPERSTRUCTURE", None, None, None, None],
                ["3.1", "External walls, as drawing A-201", "m2", None, None, None],
                ["3.10", "Internal partitions", "m2", None, None, None],
                ["3.2", "Doors, complete with frames", "nr", None, None, None],
                [None, "(continued on next page)", None, None, None, None]):
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_a_client_workbook_becomes_a_classification_a_boq_uses(duplex_parsed):
    """Review D-38: codes, item texts and units from a client's BoQ; the description doubles as the title (its first
    line); a file whose order is not the codes' order says so; a BoQ files its lines under the client's codes."""
    from ifc_boq import presets
    from ifc_boq.pipeline import get_boq
    sheet = read_table("client-bill-2.xlsx", client_workbook())["sheets"][0]
    g = sheet["guess"]
    assert (g["headerRow"], g["code"], g["description"], g["title"], g["unit"], g["separator"]) == (2, 0, 1, 1, 2, ".")
    out = build_codes(sheet["rows"], g["headerRow"], {k: g[k] for k in ("code", "title", "description", "unit")}, "separator", g["separator"])
    by = {c["code"]: c for c in out["codes"]}
    assert [c["code"] for c in out["codes"]] == ["2", "2.1", "2.1.1", "2.2", "3", "3.1", "3.10", "3.2"]   # the file's order
    assert by["2.1.1"]["title"] == "Reinforced concrete C30/37 in strip footings,"
    assert by["2.1.1"]["description"].endswith("including formwork to edges") and by["2.1.1"]["unit"] == "m3"
    assert by["3.1"]["parent"] == "3" and "unit" not in by["2"]
    assert any("order" in p for p in out["problems"])          # 3.10 before 3.2: the BoQ lists codes in code order
    assert any("1 row(s) without a code" in p for p in out["problems"])

    code_list = {"schemaVersion": "1.0", "id": "client-bill-2", "name": "Client Bill 2", "kind": "client", "separator": ".",
                 "codes": out["codes"]}
    cmap = {"schemaVersion": "1.0", "id": "client-bill-2-map", "name": "Lines to Bill 2", "version": "1", "codeList": "client-bill-2",
            "sources": ["decision", "map"], "rules": [{"id": "walls", "match": {"ruleId": "walls"}, "code": "3.1"}]}
    rs, lib = presets.load_rule_set("as-modelled")
    result = get_boq(duplex_parsed, rs, [(code_list, cmap)], [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)
    walls = [l for l in result["lines"] if l["ruleId"] == "walls"]
    assert walls and all(l["codes"]["client-bill-2"]["code"] == "3.1" for l in walls)
    assert walls[0]["codes"]["client-bill-2"]["text"] == "External walls, as drawing A-201"
    assert [p["code"] for p in walls[0]["codes"]["client-bill-2"]["path"]] == ["3", "3.1"]


def test_an_unknown_unit_is_a_problem_not_a_code_unit():
    rows = [["Code", "Title", "Unit"], ["A", "Site", "furlong"], ["B", "Walls", "m²"]]
    out = build_codes(rows, 0, {"code": 0, "title": 1, "unit": 2}, "flat")
    assert "unit" not in out["codes"][0] and out["codes"][1]["unit"] == "m2"
    assert any("furlong" in p for p in out["problems"])


@pytest.mark.parametrize("header, expected", [
    (["Code", "Title", "Item text", "Unit"], (0, 1, 2, 3)),            # the product's own name for it
    (["Code", "Short name", "Parent", "Item text"], (0, 1, 3, None)),  # the preset template's Codes sheet
    (["Šifra", "Naziv", "Tekst stavke", "Jedinica mere"], (0, 1, 2, 3)),
    (["Nr", "Kurztext", "Langtext", "Einheit"], (0, 1, 2, 3)),         # a short text stays the title
    (["Code", "Name", "Specification", "UoM"], (0, 1, 2, 3)),
])
def test_an_item_text_column_is_guessed(header, expected):
    """BUG-069: 'Item text' (and plain words for it) is the description column, not left unmapped."""
    g = read_table("codes.csv", (",".join(header) + "\nA.01,Walls,Brick wall {thickness},m2\n").encode())["sheets"][0]["guess"]
    assert (g.get("code"), g.get("title"), g.get("description"), g.get("unit")) == expected
