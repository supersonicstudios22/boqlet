"""The engine's command line (`npm run boq`, ifc_boq/cli.py)."""
from __future__ import annotations

from pathlib import Path

import pytest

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
