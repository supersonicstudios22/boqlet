#!/usr/bin/env python3
"""make-edge-cases.py: derive edge-case upload inputs from the public review samples (completion audit, 2026-12-02).

    python docs/review/tools/make-edge-cases.py          # writes docs/review/_samples/edge/ and prints SHA-256s
    python docs/review/tools/make-edge-cases.py --verify # only checks the files against the expected checksums

Needs S01 and S05 from `bash docs/review/tools/fetch-samples.sh`. Every output is byte-for-byte reproducible
(zip entries carry a fixed timestamp), so the checksums below are stable. The files are git-ignored with the
rest of `_samples/` and are never committed.

| File                          | What it is                                              | Expected handling (K5, C-38, C-39, A-32) |
|-------------------------------|---------------------------------------------------------|------------------------------------------|
| E01-S01.ifczip                | S01 zipped as a single-entry .ifczip                    | accepted and parsed like S01             |
| E02-empty.ifc                 | a zero-byte file named .ifc                             | refused with a reason                    |
| E03-S01-as-txt.txt            | S01's bytes under a .txt name                           | refused or sniffed; never a crash        |
| E04-S14-as-ifczip.ifczip      | the not-an-IFC text (S14) named .ifczip (not a zip)     | refused with a reason                    |
| E05-two-ifcs.ifczip           | a zip holding two IFC files (S01 and S05)               | refused: one model per .ifczip           |

Added by the QA run (2026-12-06, docs/review/QA-PLAN.md "IFC inputs"):

| File                          | What it is                                              | Expected handling                        |
|-------------------------------|---------------------------------------------------------|------------------------------------------|
| E06-Čačak-…-Ђурђевдан.ifc     | S01's bytes under a Serbian (Latin + Cyrillic) file name | accepted; the name shown and exported intact |
| E07-long-name-….ifc           | S01's bytes under a 200-character file name             | accepted or refused with a reason; never a 500 |
| E08-zip-renamed.ifc           | E01's zip bytes named .ifc (a binary of another type)    | refused or unzipped; never a crash       |
| E09-S01-corrupted.ifc         | S01 with 64 bytes of 0xFF over the wall's entity line    | a failed version with a reason, or the wall flagged |
| E10-S01-serbian-data.ifc      | S01 with its building, storey, wall and material names in Serbian (STEP \\X2\\ escapes) | parsed like S01; the names decoded in the sheet and exports |

Added by QA fix batch 6 (2026-12-07, BUG-121):

| File                          | What it is                                              | Expected handling                        |
|-------------------------------|---------------------------------------------------------|------------------------------------------|
| E11-S01-unreferenced-line.ifc | S01 with 16 bytes of 0xFF over the start of the line that puts the wall and window in their storey (no entity references it) | a failed version, `corrupt_file` with the line and byte; never a model without the line |
| E12-S01-stray-bytes.ifc       | S01 with 4 bytes of 0xFF inside a text of that line (the reader still reads the line) | parsed like S01 |

Added by QA fix batch 9 (2026-12-07, BUG-131): lines that are readable text, which the reader still leaves out.

| File                          | What it is                                              | Expected handling                        |
|-------------------------------|---------------------------------------------------------|------------------------------------------|
| E13-S01-unknown-class.ifc     | S01 with that same line (#44, nothing references it) given a class name the schema does not have | a failed version, `corrupt_file` naming #44 and its line; never a model without the line |
| E14-S01-unclosed-line.ifc     | S01 with that line's closing bracket taken away (the reader stops reading there: 88 lines lost) | a failed version, `corrupt_file` naming the first lost line and the count |
| E15-S01-instance-in-text.ifc  | S01 with `#9001 = IFCNOSUCHCLASS();` and `#45 = IFCWALL();` written inside a name, and one more inside a comment (text, not lines) | parsed like S01 |
| E16-S01-name-used-twice.ifc   | S01 with that line written under the name of the line before it (#43 twice: the reader keeps one) | a failed version, `corrupt_file` naming the second #43 |
"""
import hashlib
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SAMPLES = HERE.parent / "_samples"
OUT = SAMPLES / "edge"
S01 = SAMPLES / "S01-wall-with-opening-and-window.ifc"
S05 = SAMPLES / "S05-duplex-architecture-ifc2x3.ifc"
S14 = SAMPLES / "S14-not-an-ifc.ifc"
STAMP = (2026, 1, 1, 0, 0, 0)

EXPECTED = {
    "E01-S01.ifczip": None,
    "E02-empty.ifc": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "E03-S01-as-txt.txt": "73b0e45d931d5dc13bfee5fdc7bd80f796526445458b2de74c4168d209097832",
    "E04-S14-as-ifczip.ifczip": "de73fa3a7f28c6acce098a084bae104ac4df552f417590ce2e5b8e404f9309e2",
    "E05-two-ifcs.ifczip": None,
    "E06-Čačak-Đurđevdan-šđžćč-Ђурђевдан.ifc": "73b0e45d931d5dc13bfee5fdc7bd80f796526445458b2de74c4168d209097832",
    "E07-" + "long-name-" * 19 + "x" * 2 + ".ifc": "73b0e45d931d5dc13bfee5fdc7bd80f796526445458b2de74c4168d209097832",
    "E08-zip-renamed.ifc": None,  # E01's bytes: zip output depends on the zlib build
    "E09-S01-corrupted.ifc": "645158c78f6c3d25c3a778936389fdacd7eb0d6d8d2a36f57b76b38bbc5f67b9",
    "E10-S01-serbian-data.ifc": "bfd7b6fdd4bad9e32e26b4f434ba9b2f9a24e92a063564bb885552c53e749eef",
    "E11-S01-unreferenced-line.ifc": "aeb4a4b860b8d7ead885eca7af4d6bfe6cda4b5ad88c7ff7ec03ba2ffc1c6438",
    "E12-S01-stray-bytes.ifc": "e9e228f17e445219e00bb428fba4ef5284fe065e2089db6446919390e2bd96d4",
    "E13-S01-unknown-class.ifc": "c0f65feace380fc7ec97f28f9aac378a21d218dea513bdaa2c381baf24f73271",
    "E14-S01-unclosed-line.ifc": "bf29d7644b36f27db9726d82b87113816b043e79ebddb740be01100bc7ba4f86",
    "E15-S01-instance-in-text.ifc": "4350cff07c91090661687f6f4020a383349e767f146f68d0261e3f9c617bf8e4",
    "E16-S01-name-used-twice.ifc": "13af526917d2f85d11ee633fa9e143199544494f2ed9ee7930e28133d72330ae",
}


def zip_of(path: Path, entries: list[tuple[str, Path]]) -> None:
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, source in entries:
            info = zipfile.ZipInfo(name, date_time=STAMP)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, source.read_bytes(), compresslevel=9)


def step_text(s: str) -> str:
    """Encode a string as an IFC STEP string body: ASCII as is, everything else as \\X2\\hhhh\\X0\\ (ISO 10303-21)."""
    out, run = [], []
    for ch in s:
        if ord(ch) < 128:
            if run:
                out.append("\\X2\\" + "".join(f"{ord(c):04X}" for c in run) + "\\X0\\")
                run = []
            out.append(ch)
        else:
            run.append(ch)
    if run:
        out.append("\\X2\\" + "".join(f"{ord(c):04X}" for c in run) + "\\X0\\")
    return "".join(out)


# QA run (2026-12-06): S01's own names replaced by Serbian ones in Latin and Cyrillic script. Only names
# change; geometry, GlobalIds and quantities are S01's, so its BoQ must equal S01's but for the texts.
SERBIAN_NAMES = {  # (the start of the entity line, the old name) -> the new name
    ("#34 = IFCBUILDING(", "'Default Building'"): "'Zgrada Čačak — Đurđevdan'",
    ("#38 = IFCBUILDINGSTOREY(", "'Default Building Storey'"): "'Приземље (ground floor) šđžćč ŠĐŽĆČ'",
    ("#45 = IFCWALL(", "'Wall for Test Example'"): "'Зид са отвором и прозором — Zid sa otvorom'",
    ("#64 = IFCMATERIAL(", "'Name of the material used for the wall'"): "'Опека (opeka) — ćerpič'",
}
# A 200-character name: Windows' 260-character path limit (MAX_PATH) rules out 255 on disk under this folder.
# The 255- and 256-character cases are sent as the upload's file name over the API (QA-S-067), not from disk.
LONG_NAME = "E07-" + "long-name-" * 19 + "x" * 2 + ".ifc"
SERBIAN_FILE = "E06-Čačak-Đurđevdan-šđžćč-Ђурђевдан.ifc"


# BUG-131: (the bytes of S01 to replace, what replaces them). `engine/tests/test_worker.py` builds the same four.
LEFT_OUT_CASES = {
    "E13-S01-unknown-class.ifc": (b"#44 = IFCRELCONTAINEDINSPATIALSTRUCTURE(", b"#44 = IFCNOSUCHCLASS("),
    "E14-S01-unclosed-line.ifc": (b"(#45, #102), #38);", b"(#45, #102), #38;"),
    "E15-S01-instance-in-text.ifc": (b"'Contents of Building Storey', (#45, #102), #38);",
                                     b"'Contents; #9001 = IFCNOSUCHCLASS(); #45 = IFCWALL();', (#45, #102), #38);"
                                     b" /* #9002 = IFCNOSUCHCLASS(); */"),
    "E16-S01-name-used-twice.ifc": (b"#44 = IFCRELCONTAINEDINSPATIALSTRUCTURE(", b"#43 = IFCRELCONTAINEDINSPATIALSTRUCTURE("),
}


def build() -> None:
    for need in (S01, S05, S14):
        if not need.is_file():
            sys.exit(f"missing {need.name}: run bash docs/review/tools/fetch-samples.sh first")
    OUT.mkdir(parents=True, exist_ok=True)
    zip_of(OUT / "E01-S01.ifczip", [(S01.name, S01)])
    (OUT / "E02-empty.ifc").write_bytes(b"")
    (OUT / "E03-S01-as-txt.txt").write_bytes(S01.read_bytes())
    (OUT / "E04-S14-as-ifczip.ifczip").write_bytes(S14.read_bytes())
    zip_of(OUT / "E05-two-ifcs.ifczip", [(S01.name, S01), (S05.name, S05)])
    # QA run additions (QA-PLAN.md "IFC inputs").
    (OUT / SERBIAN_FILE).write_bytes(S01.read_bytes())
    (OUT / LONG_NAME).write_bytes(S01.read_bytes())
    (OUT / "E08-zip-renamed.ifc").write_bytes((OUT / "E01-S01.ifczip").read_bytes())
    data = bytearray(S01.read_bytes())
    mid = data.index(b"#45 = IFCWALL")  # a valid header, then 64 bytes of 0xFF over the wall's entity line
    data[mid : mid + 64] = b"\xff" * 64
    (OUT / "E09-S01-corrupted.ifc").write_bytes(bytes(data))
    lines = S01.read_bytes().decode("ascii").split("\n")
    for (start, old), new in SERBIAN_NAMES.items():
        at = [i for i, line in enumerate(lines) if line.startswith(start)]
        assert len(at) == 1 and lines[at[0]].count(old) == 1, (start, old)
        lines[at[0]] = lines[at[0]].replace(old, "'" + step_text(new[1:-1]) + "'")
    (OUT / "E10-S01-serbian-data.ifc").write_bytes("\n".join(lines).encode("ascii"))
    # BUG-121: damage on a line nothing references (the reader leaves such a line out without a word), and
    # stray bytes inside a line the reader still reads.
    line = b"#44 = IFCRELCONTAINEDINSPATIALSTRUCTURE"
    for name, shift, count in (("E11-S01-unreferenced-line.ifc", 0, 16), ("E12-S01-stray-bytes.ifc", 80, 4)):
        data = bytearray(S01.read_bytes())
        at = data.index(line) + shift
        assert b"\n" not in data[at : at + count], name
        data[at : at + count] = b"\xff" * count
        (OUT / name).write_bytes(bytes(data))
    # BUG-131: lines that are text and still not in the model that is read (a class the schema does not have; a
    # line whose bracket does not close, where the reader stops), and text that only looks like a line.
    for name, (old, new) in LEFT_OUT_CASES.items():
        data = S01.read_bytes()
        assert data.count(old) == 1, name
        (OUT / name).write_bytes(data.replace(old, new))


def main() -> int:
    if "--verify" not in sys.argv:
        build()
    bad = 0
    for name, want in EXPECTED.items():
        f = OUT / name
        if not f.is_file():
            print(f"MISSING {name}")
            bad = 1
            continue
        got = hashlib.sha256(f.read_bytes()).hexdigest()
        ok = want is None or got == want
        print(f"{'ok ' if ok else 'BAD'} {name:28} {f.stat().st_size:>10} bytes  sha256 {got}")
        bad |= not ok
    return bad


if __name__ == "__main__":
    sys.exit(main())
