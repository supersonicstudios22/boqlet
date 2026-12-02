# Engine dependencies

The engine's Python packages are pinned (review G-051, D301). The geometry kernel (ifcopenshell, trimesh,
manifold3d, numpy, shapely, networkx) decides measured quantities, so a new release of one of them can move a
number with no commit in this repository; with the pins, a number moves only in a commit that changes a pin and says
what moved (CLAUDE.md rule 7).

## The files

| File | What it holds | Who reads it |
|---|---|---|
| `engine/pyproject.toml`, `engine/requirements.txt` | The ranges the engine accepts (`numpy>=1.26`, …), runtime and `dev`. Kept in sync by hand. | The editable install's metadata; Dependabot (ranges only); `test_dependency_lock.py` (every range is locked, within its range) |
| `engine/requirements.lock` | The runtime's full closure, each package `==` one version | The engine image (`ops/pilot/engine.Dockerfile`, so the local stack and the pilot), CI's core job, the nightly, `pip-audit` |
| `engine/requirements-dev.lock` | The runtime lock (`-r`) plus the dev tools' closure (pytest, hypothesis, ruff, mypy, httpx) | `npm install` / `npm run setup:engine` (`scripts/setup-engine.mjs`), CI's engine matrix (through `npm ci`) and workbooks job |

Everything installs the lock first and then the engine itself with `--no-deps`, so pip never resolves again.
`setup-engine.mjs` reinstalls when a lock or `pyproject.toml` changes (its stamp is their hash), so `npm install`
after a pull brings a venv to the pinned versions.

One lock serves every supported Python (3.10, 3.12 and 3.13 run in CI; 3.11 is supported too): every pin has
binary wheels for CPython 3.10–3.13 on manylinux x86_64, Windows x64 and macOS arm64 (checked when the lock was made,
with `pip install --dry-run --only-binary=:all: --platform … --python-version …`). The few packages only some
environments need carry markers: `exceptiongroup` and `tomli` (`python_version < "3.11"`), `tzdata` and `colorama`
(`sys_platform == "win32"`). A package can be pinned twice with markers that exclude each other: pillow is 13.0.0 from
Python 3.11 (its advisories' fix needs 3.11) and 12.3.0 on 3.10. The pins are the versions `docs/review/baseline/` was
captured with, except pillow 13 and opentelemetry-api 1.45.3 (FastAPI's tracing API), both taken for `pip-audit`
findings; neither is read by measuring (pillow handles images in the PDF and Excel libraries).

`engine/tests/test_dependency_lock.py` fails when the installed versions differ from the locks (naming each package
and its locked version) or when a requirement in `pyproject.toml` is not locked within its range; it runs in every
`npm run test:engine`, so in all three CI legs.

## Upgrading a dependency

1. **Lock.** In a new virtual environment on Python 3.10 (the lowest supported), install the ranges constrained by
   the current lock minus the package you upgrade, plus its new version:

   ```bash
   python3.10 -m venv /tmp/lock && . /tmp/lock/bin/activate      # Windows: py -3.10 -m venv …, Scripts\activate
   cat engine/requirements.lock engine/requirements-dev.lock | grep '==' | grep -v '^trimesh==' > /tmp/constraints.txt
   pip install -c /tmp/constraints.txt -r engine/requirements.txt "trimesh==5.2.2"
   pip freeze
   ```

   Copy the changed pins into the lock they belong to (a runtime dependency's closure goes to `requirements.lock`, a
   dev tool's to `requirements-dev.lock`), keeping the markers above; widen the range in `requirements.txt` and
   `pyproject.toml` if the new version is outside it. Check that the new pins have wheels for 3.10, 3.12 and 3.13
   (the `--dry-run` command above, once per Python and platform).
2. **Compare.** `npm run setup:engine` (the venv takes the new pins), `npm run test:engine` (with the Duplex
   acceptance test), `docs/review/tools/verify-quantities --strict` and the full
   `docs/review/tools/compare-baseline --layer engine` (about 30 minutes; CI's subset leaves out S06–S08 and S10,
   where geometry changes show first). After `npm run local:up` (the image rebuilds from the lock), the stack layer.
3. **Capture.** Explain every difference. A moved quantity or item text is a change on purpose or a regression: on
   purpose, update `HAND_BOQ` in `engine/tests/test_duplex.py` if the Duplex moved and capture with
   `compare-baseline --capture --only …` the runs whose differences you explained (DEC-74: such a commit goes into a
   push batch of its own).
4. **Commit** the locks, the ranges, the baseline and a changelog row together, with the package's old and new
   version and what the comparison found ("trimesh 5.1.1 → 5.2.2: 0 differences" or the differences captured).

A security finding (`pip-audit` in CI's audit job reads `requirements.lock`) fails the deploy gate; the fix is an
upgrade by the steps above.
