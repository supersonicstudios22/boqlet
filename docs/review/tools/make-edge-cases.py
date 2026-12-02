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
}


def zip_of(path: Path, entries: list[tuple[str, Path]]) -> None:
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, source in entries:
            info = zipfile.ZipInfo(name, date_time=STAMP)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, source.read_bytes(), compresslevel=9)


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
