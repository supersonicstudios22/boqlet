"""The engine's command line (`npm run boq`, ifc_boq/cli.py)."""
from __future__ import annotations

import io
import json
import re
from pathlib import Path

import pytest
from openpyxl import load_workbook

from ifc_boq import cli

DUPLEX = Path(__file__).resolve().parents[2] / "fixtures" / "ifc" / "Ifc2x3_Duplex_Architecture.ifc"


@pytest.mark.parametrize(("code", "content"), [
    # S13-like: the Duplex cut short half-way (no END-ISO-10303-21;)
    ("truncated_file", lambda: DUPLEX.read_bytes()[: DUPLEX.stat().st_size // 2]),
    # S14-like: not a STEP file at all
    ("not_ifc", lambda: b"<html><body>Not a model</body></html>\n"),
])
def test_a_refused_file_is_one_line_on_stderr_and_exit_3(tmp_path, capsys, code, content):
    """Review G-031 (A-32): the CLI names the parse error's code and message, without a traceback, and exits 3."""
    path = tmp_path / "model.ifc"
    path.write_bytes(content())
    assert cli.main([str(path), "--quiet"]) == cli.EXIT_REFUSED_FILE == 3
    out = capsys.readouterr()
    assert out.out == ""
    lines = out.err.strip().splitlines()
    assert len(lines) == 1, out.err
    assert lines[0].startswith(f"error ({code}): {path}: ")
    assert "Traceback" not in out.err


@pytest.fixture(scope="module")
def duplex_json(tmp_path_factory, duplex_parsed):
    """The Duplex parsed once, as the CLI reads it back (`--save-parsed`), so each format's run skips the parse."""
    path = tmp_path_factory.mktemp("cli") / "parsed.json"
    path.write_text(json.dumps(duplex_parsed), encoding="utf-8")
    return path


@pytest.mark.parametrize(("args", "name", "head"), [
    ([], "boq.xlsx", b"PK\x03\x04"),                                  # the workbook, as before
    ([], "boq.pdf", b"%PDF"),                                          # the extension picks the format
    ([], "boq.ifc", b"ISO-10303-21;"),
    (["--format", "csv"], "boq.txt", b"\xef\xbb\xbf"),                 # or it is named
    (["--format", "dimsheet"], "dims.xlsx", b"PK\x03\x04"),
])
def test_every_export_format_from_the_command_line(tmp_path, duplex_json, args, name, head):
    """Review G-036 (D-40): the CLI writes each format of the export registry, through `FORMATS[fmt].render`."""
    out = tmp_path / name
    assert cli.main([str(duplex_json), "--quiet", "--out", str(out), *args]) in (0, 2)
    data = out.read_bytes()
    assert data.startswith(head)
    if name == "boq.pdf":
        boxes = re.findall(rb"/MediaBox \[ ?0 0 ([\d.]+) ([\d.]+) ?\]", data)
        assert boxes and all(float(w) > float(h) for w, h in boxes)  # landscape
    if args == ["--format", "csv"]:
        header = data[3:].decode("utf-8").splitlines()[0]
        assert "Quantity" in header and "Unit" in header
    if args == ["--format", "dimsheet"]:
        assert load_workbook(io.BytesIO(data)).sheetnames == ["Dimensions"]


def test_format_needs_out(capsys):
    with pytest.raises(SystemExit) as exit_:
        cli.main(["model.ifc", "--format", "pdf"])
    assert exit_.value.code == 2
    assert "--format needs --out" in capsys.readouterr().err
