# How to work on boqlet

How an agent session (or a developer) works on the product since the v1 release. The phased build
(P38, P45) is over; what is still valid of its session protocol is here.

## Before any task

1. Read [CLAUDE.md](../../CLAUDE.md), then [the product overview](../product/overview.md). Check
   that the task serves an outcome there (O1–O10) and keeps the product principles. If it would
   break a principle or a settled decision ([../decisions.md](../decisions.md)), stop and ask.
2. `git switch main && git pull`, then `git status`. Other sessions may be editing the same tree: leave
   changes you didn't make alone and stage only your own files.
3. Read the docs for the area you touch (the map in [../README.md](../README.md)): the feature spec
   and its status block, the architecture page, the known limitations.
4. Set up what's missing ([local-setup.md](local-setup.md)) and run the baseline for the area
   (`npm run test` at least). If something is red before you change anything, say so.

## Working

- **Work on `main`**, no feature branches (P40, since the release). **Every green push to `main`
  deploys to booqlet.com** (P51), so never push red: the checks the change needs
  ([below](#which-checks-a-change-needs)) pass before each push. CI must be green after the push
  ([../testing/README.md](../testing/README.md#ci)).
- **Small commits**, each message starting with the task or finding id when there is one
  (`BUG-143: …`, `G-106: …`, `P53: …`), ending with the attribution lines the session asks for.
- **Rules of the road** (CLAUDE.md) always apply: types first, contract first, no measuring logic in
  rules, formulas only in `expr.py`, nothing silently dropped, classification never changes a
  number, Duplex test green, no licensed standard content, deterministic question ids,
  international defaults, the core never depends on the pricing module.
- **Contract changes** follow [Changing the HTTP contract](#changing-the-http-contract).
- **UI** follows [design.md](design.md) (P43): no literal UI strings (ESLint rule; every string through
  `apps/app/messages`), shadcn components through `npm run ui:add`.
- **Every fix comes with a test** at the lowest layer that can show it.

## Yours to decide, or the owner's

| Decide yourself (and note it in the commit, or in the doc it changes) | Ask the owner first |
|---|---|
| Libraries and versions inside the existing stack (pin them) | Product behaviour a spec doesn't define, or where two specs contradict each other |
| File layout and internal interfaces inside a package | Anything that changes a P-decision or a BR rule |
| Test structure, fixtures, helpers | A contract change that changes behaviour (fixing a contract that contradicts its spec is yours) |
| Small UI details the guidelines and screens already imply | A visual decision the design guide doesn't cover |
| Fixing a bug found in earlier work (with a test) | Anything needing an account, a secret or money (hosting, email, billing, auth providers) |
| | Deleting or rewriting something outside the task's scope; anything destructive or irreversible (force-push, history rewrites, deleting data or accounts, publishing) |

**Ad hoc tasks.** When a question blocks you: add it to [the open questions](../product/roadmap.md#open-questions)
(next Q-number, "Blocks: …"), ask, and go on with what doesn't depend on it. Never guess product behaviour.

**Batch runs** (the review, gap and QA packages the owner starts to work through a list). The owner is not asked during the run: you decide the questions in the left column and the right
column's product questions by judgement, within the product principles and settled decisions, and record each one
with its reason in [../decisions.md](../decisions.md) (next id of its series) and in the item's resolution. The
right column's last two rows (accounts, secrets, money; destructive or irreversible actions) still wait for the
owner: mark the item blocked and go on with the rest.

## Which checks a change needs

A check exists to catch what a change can break. A check the change cannot affect is **recorded, not run**:
the proof is the `git diff --stat` that shows the change does not touch its inputs, written in the commit
message or the changelog row. Nothing here lowers what a check must find (DEC-196, amended by DEC-325 and
DEC-341). How to run each layer: [../testing/README.md](../testing/README.md#how-to-run-each-layer).

**Entry check**, before the first change of a work session (skip it when the last exit check passed on the
commit you start from and nothing has been committed since; say so):

```bash
git status                                                             # clean tree on main (or only others' files)
npm install                                                            # if package files changed
npm run test                                                           # typecheck, lint, app unit tests, engine tests incl. Duplex
bash tests/regression/tools/fetch-samples.sh --verify                  # samples present (without --verify: download)
tests/regression/tools/verify-quantities                               # only the OK/KNOWN rows expected
tests/regression/tools/compare-baseline --layer engine --parse-cache   # 0 differences
```

**Exit check**, before the push:

1. `npm run test`, `npm run build:app` and `npm run bundle:check -w @ifc-boq/app` (a CI gate, DEC-197) green.
2. Contract changed (`packages/api/openapi.yaml` or `packages/pricing-api/openapi-pricing.yaml`): `npm run api:gen`,
   `npm run api:check`, `npm run api:lint` green, Java and app updated in the same commit
   ([below](#changing-the-http-contract)). Engine contract changed (`packages/types/src`): `npm run codegen`, and
   `test_result_matches_the_typescript_contract` green.
3. The slow checks the change needs (table below), each green or with every difference explained.
4. The after-task records ([below](#after-every-task-write-it-down)).

| Slow check | Run it when the change touches | Otherwise |
|---|---|---|
| `tests/regression/tools/compare-baseline --layer engine` (full, no `--parse-cache`; about 30 min) | an engine input since the last full engine run: `engine/`, `presets/`, `packages/types/`, `tests/regression/baseline/`, the engine part of `tests/regression/tools/compare_baseline.py`, the samples | record `git diff --stat <last full run>..HEAD -- engine presets packages/types tests/regression/baseline tests/regression/tools/compare_baseline.py` (empty, or only the stack part of `compare_baseline.py`: say which lines) |
| `compare-baseline --layer stack` (about 20 min) | `services/api`, the worker, the export, `ops/local`, the account flow the tool uses, or an engine input. Always after `npm run local:up`: the stack layer tests the images `local:up` built last | record the diff stat as above |
| `tests/regression/tools/verify-quantities` | always (seconds with the parse cache; `--strict` after updating a check's expectation) | |
| `mvn -B -ntp -f services/api/pom.xml verify` with the CI variables ([testing](../testing/README.md#how-to-run-each-layer); about an hour) | `services/api` or the contract changed since the last green full run | an app-only change runs its browser specs (`-Dtest=NativeWorkerTest` with `BOQLET_BROWSER_SMOKE_FILTER`), and its scenario files (`npm run local:suites -- --filter …`) when it calls the API differently |

**Baseline changes stay attributable** (DEC-74). An intended difference is recaptured in the same commit as the
change that causes it (`compare-baseline --capture --only <runs>`, both layers when the stack is up), with the
moved runs named in the commit and the changelog row; `verify_quantities.py` expectations are updated when a KNOWN
row turns FIXED. Any difference nobody explains is a regression. If the Duplex moves on purpose, update `HAND_BOQ`
in `engine/tests/test_duplex.py` and say why (CLAUDE.md rule 7).

**Batching.**
- Consecutive items or gaps that change no number may share one exit check. Per item, run the checks it touches
  (its Java test classes, `npm run local:suites -- --filter <its scenario files>`, the browser specs it changes,
  unit tests, typecheck and lint); at the end, one full exit check with the table above applied to the whole
  batch's diff. An item is done only when that check is green.
- An item that moves quantities or recaptures the baseline closes the batch before it and gets its own exit
  check, unless the batch keeps attribution per item: each such item runs `compare-baseline --only <its runs>`
  (parse cache), captures only its own intended differences and names them in its resolution; the batch then
  reruns the full compare on both layers (0 differences against the last capture) before its one push
  (DEC-325, DEC-341). A difference the end check finds that no item explains is a regression.
- **Never run a long check beside `mvn verify`** (DEC-07): the Java suites are timing-sensitive under load. Run
  them on a quiet machine (no parallel compare-baseline, no `next dev` compiling); a failure that is only a
  timeout is re-run once, targeted (`-Dtest=NativeWorkerTest` with `BOQLET_SCENARIO_FILTER` or
  `BOQLET_BROWSER_SMOKE_FILTER`), before it counts as red.

**Practical notes** (run times, exit codes, where differences are written, the parse cache, the samples and the
baseline layers) are in [../testing/README.md](../testing/README.md#public-samples-and-the-baseline). Browser scripts
against the app wait for `domcontentloaded`, never `networkidle` (the SSE stream keeps the network busy).

## Changing the HTTP contract

The contracts are two files: the core `packages/api/openapi.yaml` and the pricing module's
`packages/pricing-api/openapi-pricing.yaml`. Every change to either, additive ones included, is logged in the
**C series** of [../decisions.md](../decisions.md).

1. **Decide.** A change the backend needs is the backend owner's; a change to what users can do or see is product
   behaviour and needs the product owner too ([above](#yours-to-decide-or-the-owners)).
2. **One commit, contract first:**
   - edit the contract;
   - `npm run api:lint` and `npm run api:gen`;
   - update the shared suites (`tests/contract`, `tests/scenarios`) so they describe the new behaviour: they are
     the spec Java must pass;
   - update the Java backend for the changed operations (the Maven build regenerates its interfaces from
     `openapi.yaml`);
   - adapt `apps/app` properly in the same commit. If a UI spot cannot be adapted in that commit, mark it
     `// contract-change: <C id>` and say so in the C row (no markers remain today).
3. **Log it** with the next free C id: the operations, what changed and why with its provenance id (review, gap
   or BUG id), and whether it breaks a client ("Yes: <who>"). Log description-only changes that state behaviour
   Java already had (a refusal, a default) too, and `packages/types` shapes that reach HTTP responses or engine
   documents.
4. **CI stays green:** `api:lint`, `api:check`, typecheck, the app's tests, and the suites and browser smoke
   against Java (CI's `contract` and `api` jobs).

A change that touches only the `security` declarations changes no generated code: Java generates no security code
(`annotationLibrary` is `none` in `services/api/pom.xml`), so the generated TS types stay the same.

## Upgrading an engine dependency

The engine's Python packages are pinned (G-051, D301). The geometry kernel (ifcopenshell, trimesh, manifold3d,
numpy, shapely, networkx) decides measured quantities, so a new release can move a number with no commit in this
repository; with the pins, a number moves only in a commit that changes a pin and says what moved (CLAUDE.md
rule 7).

| File | What it holds | Who reads it |
|---|---|---|
| `engine/pyproject.toml`, `engine/requirements.txt` | The ranges the engine accepts (`numpy>=1.26`, …), runtime and `dev`. Kept in sync by hand | The editable install's metadata; Dependabot (ranges only); `test_dependency_lock.py` |
| `engine/requirements.lock` | The runtime's full closure, each package `==` one version | The engine image (`ops/pilot/engine.Dockerfile`: the local stack and the pilot), CI's core job, the nightly, `pip-audit` |
| `engine/requirements-dev.lock` | The runtime lock (`-r`) plus the dev tools' closure (pytest, hypothesis, ruff, mypy, httpx) | `npm install` / `npm run setup:engine` (`scripts/setup-engine.mjs`), CI's engine matrix and workbooks job |

Everything installs the lock first and then the engine itself with `--no-deps`, so pip never resolves again.
`setup-engine.mjs` reinstalls when a lock or `pyproject.toml` changes (its stamp, `engine/.venv/.installed-hash`,
is their hash), so `npm install` after a pull brings the venv to the pinned versions.

One lock serves every supported Python (CI runs 3.10, 3.12 and 3.13; 3.11 is supported too): every pin has binary
wheels for CPython 3.10–3.13 on manylinux x86_64, Windows x64 and macOS arm64. Packages only some environments need
carry markers: `exceptiongroup` and `tomli` (`python_version < "3.11"`), `tzdata` and `colorama`
(`sys_platform == "win32"`). A package can be pinned twice with markers that exclude each other: pillow is 13.0.0
from Python 3.11 (its advisories' fix needs 3.11) and 12.3.0 on 3.10. The pins are the versions
`tests/regression/baseline/` was captured with, except pillow 13 and opentelemetry-api 1.45.3, both taken for
`pip-audit` findings; neither is read by measuring.

`engine/tests/test_dependency_lock.py` fails when the installed versions differ from the locks, or when a
requirement in `pyproject.toml` is not locked within its range; it runs in every `npm run test:engine`.

**Steps:**

1. **Lock.** In a new virtual environment on Python 3.10 (the lowest supported), install the ranges constrained by
   the current lock minus the package you upgrade, plus its new version:

   ```bash
   python3.10 -m venv /tmp/lock && . /tmp/lock/bin/activate      # Windows: py -3.10 -m venv …, Scripts\activate
   cat engine/requirements.lock engine/requirements-dev.lock | grep '==' | grep -v '^trimesh==' > /tmp/constraints.txt
   pip install -c /tmp/constraints.txt -r engine/requirements.txt "trimesh==5.2.2"
   pip freeze
   ```

   Copy the changed pins into the lock they belong to (a runtime dependency's closure to `requirements.lock`, a dev
   tool's to `requirements-dev.lock`), keeping the markers above; widen the range in `requirements.txt` and
   `pyproject.toml` if the new version is outside it. Check that the new pins have wheels for 3.10, 3.12 and 3.13
   (`pip install --dry-run --only-binary=:all: --platform … --python-version …`, once per Python and platform).
2. **Compare.** `npm run setup:engine`, `npm run test:engine` (with the Duplex acceptance test),
   `tests/regression/tools/verify-quantities --strict` and the full `tests/regression/tools/compare-baseline --layer engine`
   (about 30 min; CI runs only S01–S05 and S09, and geometry changes show first in S06–S08 and S10). After
   `npm run local:up` (the image rebuilds from the lock), the stack layer.
3. **Capture.** Explain every difference. A moved quantity or item text is a change on purpose or a regression: on
   purpose, update `HAND_BOQ` in `engine/tests/test_duplex.py` if the Duplex moved and capture with
   `compare-baseline --capture --only …` the runs whose differences you explained (DEC-74).
4. **Commit** the locks, the ranges, the baseline and a changelog row together, with the package's old and new
   version and what the comparison found ("trimesh 5.1.1 → 5.2.2: 0 differences" or the differences captured).

A security finding (`pip-audit` in CI's audit job reads `requirements.lock`) fails the deploy gate; the fix is an
upgrade by these steps.

## After every task: write it down

| What | Where |
|---|---|
| The work done | [../changelog.md](../changelog.md) (rule below) |
| A limitation the task leaves, removes or reveals | [../product/known-limitations.md](../product/known-limitations.md) |
| A gap closed or opened against a feature | the feature's status block in its product doc (the F-id headings in `../product/features-*.md`, `library-and-setup.md`, `plans-and-limits.md`, `pricing-module.md`) |
| A new decision (product: the owner's, or yours in a package run) | [../decisions.md](../decisions.md), the next id of its series: P (product), D (engine and platform), BE-D/BE-B (backend), C (HTTP contract), DEC (review and check process) |
| An open question | [../product/roadmap.md](../product/roadmap.md#open-questions) |
| A bug or gap found while testing and not fixed at once | [../product/known-limitations.md](../product/known-limitations.md) |
| A change to how things work (architecture, commands, env vars, tests) | the one doc that owns the topic ([../README.md](../README.md)); never a second copy |

**The changelog rule.** One row per task, at most about 300 characters: the date and what was done, with its ids
(BUG, G, D, P, C, …). No commit hashes: the details live in the commit and the decision. When a week closes, its
rows may be folded into one row per workstream.

Keep docs true: if you notice a doc that disagrees with the code, fix the doc (the code wins for how
things work), or note it as a limitation if the code is what's wrong.

## Tooling

| Tool | Version | Notes |
|---|---|---|
| Node.js | 24 (22 works) | CI, the nightlies and the pilot's image run 24 (D313). npm workspaces (`apps/*`, `packages/*`, `tests`); no pnpm or yarn |
| Python | 3.10–3.13 | The engine's venv in `engine/.venv`, created by `npm install` |
| Docker | with Compose v2 | The local backend (`ops/local`) and Java's integration tests (Testcontainers) |
| Java, Maven | 21, 3.9 | Only to build and test `services/api` outside Docker (no `mvnw` in the repo) |
| Playwright | pinned in `apps/app` | `npx playwright install chromium` for `e2e-java` |
| Operating systems | Windows 11 (the owner's machine, PowerShell) and Linux in CI | Scripts in Node or Python, never bash-only; build paths with `path.join`. The regression tools in `tests/regression/tools` are bash wrappers (Git Bash on Windows) |
| CI | GitHub Actions | `.github/workflows/ci.yml`, on pushes and PRs to `main` (and the frozen `v_1`) |
