"""Review D-37: "Import lines": a CSV or Excel block becomes manual lines after a column-mapping step."""
from io import BytesIO

from openpyxl import Workbook

from ifc_boq.sheets import line_import

COMMA = {"decimal": ",", "thousands": "."}


def csv_of(rows, sep=";"):
    return "\n".join(sep.join(r) for r in rows).encode("utf-8")


def test_a_csv_of_twenty_lines_imports():
    rows = [["Ref", "Description", "Unit", "Qty"]] + [[f"B.{n:02d}", f"Site item {n}", "m²" if n % 2 else "nr", f"{n},5"] for n in range(1, 21)]
    table = line_import.read("extra.csv", csv_of(rows), COMMA)
    sheet = table["sheets"][0]
    assert sheet["guess"] == {"headerRow": 0, "quantity": 3, "unit": 2, "code": 0, "description": 1}
    g = sheet["guess"]
    out = line_import.build(sheet["rows"], g["headerRow"], {k: g[k] for k in ("description", "unit", "quantity", "code")},
                            COMMA, system="acme")
    assert out["problems"] == [] and out["stats"]["lines"] == 20
    first = out["items"][0]
    assert first["input"]["item"]["description"] == "Site item 1" and first["input"]["item"]["unit"] == "m2"
    assert first["input"]["item"]["quantity"] == 1.5 and first["input"]["codes"] == {"acme": "B.01"} and first["row"] == 2
    again = line_import.build(sheet["rows"], 0, {"description": 1, "unit": 2, "quantity": 3, "code": 0}, COMMA, system="acme")
    assert [i["input"]["item"]["id"] for i in again["items"]] == [i["input"]["item"]["id"] for i in out["items"]]   # same file, same ids
    uncoded = line_import.build(sheet["rows"], 0, {"description": 1, "unit": 2, "quantity": 3}, COMMA)
    assert "codes" not in uncoded["items"][0]["input"]


def test_excel_number_cells_read_in_the_firms_format():
    wb = Workbook()
    ws = wb.active
    ws.append(["Description", "Unit", "Quantity"])
    ws.append(["Hoarding", "m", 42.25])
    ws.append(["Skip hire", "nr", 3])
    ws.append(["Typed as text", "m2", "1.234,5"])
    buf = BytesIO()
    wb.save(buf)
    sheet = line_import.read("block.xlsx", buf.getvalue(), COMMA)["sheets"][0]
    assert sheet["rows"][1] == ["Hoarding", "m", "42,25"]
    out = line_import.build(sheet["rows"], 0, {"description": 0, "unit": 1, "quantity": 2}, COMMA)
    assert [i["input"]["item"].get("quantity") for i in out["items"]] == [42.25, 3, 1234.5]


def test_rows_that_cannot_be_read_are_problems_not_zeros():
    rows = [["Description", "Unit", "Qty"],
            ["SECTION 2 - SITE", "", ""],          # a heading: skipped, counted
            ["Bad unit", "furlong", "2"],
            ["Bad number", "m", "1.5"],             # "." is not this firm's decimal mark
            ["Negative", "m", "-2"],
            ["To confirm", "m", ""],
            ["No unit", "", "4"]]
    out = line_import.build(rows, 0, {"description": 0, "unit": 1, "quantity": 2}, COMMA)
    assert [p["row"] for p in out["problems"]] == [3, 4, 5, 7]
    assert [i["input"]["item"]["description"] for i in out["items"]] == ["To confirm"]
    assert out["stats"]["skipped"] == 1 and out["stats"]["toConfirm"] == 1
    with_default = line_import.build(rows, 0, {"description": 0, "unit": 1, "quantity": 2}, COMMA, default_unit="item")
    assert "No unit" in [i["input"]["item"]["description"] for i in with_default["items"]]


def test_the_description_column_is_required():
    import pytest
    with pytest.raises(ValueError):
        line_import.build([["a"]], 0, {"unit": 0})


def test_the_worker_serves_both_steps(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from ifc_boq import worker_http
    from ifc_boq.storage import LocalStorage
    storage = LocalStorage(tmp_path)
    storage.put_bytes("org/imports/lines/x", csv_of([["Description", "Unit", "Qty"], ["Hoarding", "m", "42,5"]]))
    monkeypatch.setattr(worker_http, "storage", lambda: storage)
    with TestClient(worker_http.app) as client:
        read = client.post("/rpc/lines-read", json={"fileKey": "org/imports/lines/x", "fileName": "a.csv", "numberFormat": COMMA})
        assert read.status_code == 200, read.text
        rows = read.json()["sheets"][0]["rows"]
        built = client.post("/rpc/lines-build", json={"rows": rows, "headerRow": 0, "mapping": {"description": 0, "unit": 1, "quantity": 2},
                                                     "numberFormat": COMMA})
        assert built.status_code == 200, built.text
        assert built.json()["items"][0]["input"]["item"]["quantity"] == 42.5


def test_a_quantity_of_ten_to_the_twelfth_or_more_is_a_problem_on_its_row():
    """BUG-116: the apply refuses it (below 10^12), so the preview says so and keeps the other rows."""
    rows = [["Description", "Unit", "Quantity"], ["Too much", "m2", "1000000000000"], ["Fine", "m2", "999999999999"]]
    out = line_import.build(rows, 0, {"description": 0, "unit": 1, "quantity": 2})
    assert [p["row"] for p in out["problems"]] == [2] and "below 1,000,000,000,000" in out["problems"][0]["message"]
