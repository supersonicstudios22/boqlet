# Testing

How boqlet is tested: the layers, how to run each against the real backend, the public samples and the baseline,
what CI runs, the definition of done and which product outcomes the tests cover. Which checks a given change needs
(the check economy) is in [../development/workflow.md](../development/workflow.md#which-checks-a-change-needs).

The other testing docs: [engine-validation.md](engine-validation.md) (how the engine's numbers are proven),
and [ifc-corpus-catalogue.md](ifc-corpus-catalogue.md) (generated: the 309 public files the engine has run on).
The QA scenario suite of the 2026-12 QA run and its trackers were removed once their bugs were fixed (see
[../README.md](../README.md#history)); what was left open is in [../product/known-limitations.md](../product/known-limitations.md).

There is **one backend, Java** (P53). Every API-level and browser test runs against a real Java API, PostgreSQL,
S3 storage (SeaweedFS), MailHog and the real Python engine worker, in one of two ways:

| Backend | Started by | Used for | Test-only routes (`SuiteSupport`)? |
|---|---|---|---|
| **Local Docker stack** (`ops/local`) | `npm run local:up` (or `npm run dev:app`) | `npm run local:check`; `npm run local:suites` (the contract and scenario suites); the QA scenario scripts; the stack layer of `compare-baseline`; manual testing | **No**: the product image (the suites replace the routes with SQL) |
| **Test harness** (`NativeWorkerTest`, Testcontainers) | `mvn -f services/api/pom.xml verify` with the variables below | Java integration tests, the shared contract and scenario suites, the browser smoke, the API performance suite | **Yes**: test clock, test users and sessions, setup links, mail settle |

The pilot (booqlet.com) is development too (P51): functional checks with synthetic accounts are allowed there
(`ops/pilot/verify-live.sh`); load and destructive tests are not.

## Layers

Sizes as of 2026-12-09.

| Layer | Where | Runner | Size | Backend |
|---|---|---|---|---|
| Engine unit + acceptance | `engine/tests` | pytest (+ ruff, strict mypy) | 72 files, about 1,080 tests | none |
| App unit | `apps/app/src/**/*.test.ts(x)`, `apps/app/scripts/*.test.mjs` | Vitest (node; jsdom for components) | about 200 files, 1,069 tests | none |
| Static | the workspaces, both contracts, the schemas | tsc, ESLint (incl. no literal UI strings), Redocly, codegen drift | — | none |
| Java integration | `services/api/src/test/java` | JUnit 5 + Testcontainers + ArchUnit | 100 test classes, about 330 tests; several run only with their `BOQLET_NATIVE_*` switch | test harness |
| Contract suite | `tests/contract` | Vitest over the generated client | 8 files, 294 tests; `auth.test.ts` checks every operation of `openapi.yaml` (265) for `401` or public | harness or local stack |
| Scenario suite | `tests/scenarios` | Vitest over the generated client | 34 files, about 2,060 tests, most of them the role matrix of `permissions.test.ts`; named after rule ids, acceptance criteria and findings (`BR-27 …`, `F10-AC7 …`, `TF-094 …`) | harness or local stack |
| Browser smoke | `apps/app/e2e-java` | Playwright (Chromium) | 24 specs, about 85 tests; `sweep` (`@sweep`) is the axe gate over 38 screens (known list `axe-known.json`) and the `en-XA` pseudo-locale check; `perf` (`@perf`) runs only nightly; specs tag their tests (`@c1-…`, `@e9-…`) for `BOQLET_BROWSER_SMOKE_FILTER` | test harness (a second Java with native sign-in) |
| Performance | `tests/perf` | Vitest (API latency) + `engine_timing.py` | 2 tests + a timing script | harness / engine |
| Pricing module suite | `tests/modules` | Vitest | 4 files | local stack with the module on (nightly) |
| Local stack check | `scripts/local.mjs check` | Node | 1 end-to-end run | local stack |
| Bundle budgets | `apps/app/bundle-budgets.json` | `npm run bundle:check -w @ifc-boq/app` | per route | none |
| Independent quantity checks, baseline | `tests/regression/` | `verify-quantities`, `compare-baseline` | below | engine; stack layer on the local stack |

What each file covers is in its name and its test titles; the outcome map below says what matters.

## How to run each layer

All commands run from the repository root. Windows (PowerShell, Git Bash) and Linux both work.

**Fast checks (no backend):**

```bash
npm run test              # typecheck + lint + app unit tests + engine tests
npm run test:engine       # engine only (includes the Duplex acceptance test)
npm run api:lint && npm run api:check && npm run codegen   # contracts and schemas (then: git diff --exit-code packages/types/schema)
npm run build:app && npm run bundle:check -w @ifc-boq/app
```

The bundle check measures what CI measures only when `node_modules` holds the lockfile's versions: run
`npm install` after pulling a dependency change.

**The local Docker stack, end to end:**

```bash
npm run local:up          # first time: several minutes (images build)
npm run local:check       # sign-up → org → project → Duplex upload → parse → BoQ run (41 lines)
```

**Java, the shared suites and the browser smoke (the test harness).** Needs Docker, JDK 21, Maven 3.9 (the repo has
no `mvnw`), `npm install` done (the engine is installed in `engine/.venv`) and Chromium for Playwright
(`npx playwright install chromium` in `apps/app`). This is what CI's `api` job runs:

```bash
# bash
export BOQLET_NATIVE_WORKER_PYTHON="$PWD/engine/.venv/bin/python"   # enables NativeWorkerTest
export BOQLET_NATIVE_NODE="$(command -v node)"                     # runs the contract suite (and enables the next two)
export BOQLET_NATIVE_SCENARIOS=1                                   # the scenario suite
export BOQLET_BROWSER_SMOKE=1                                      # the browser smoke
export IFC_BOQ_PYTHON="$BOQLET_NATIVE_WORKER_PYTHON"               # the duplex scenario reads HAND_BOQ with it
export AWS_ACCESS_KEY_ID=boqlet-test AWS_SECRET_ACCESS_KEY=boqlet-local-test-only
mvn -B -ntp -f services/api/pom.xml verify
```

```powershell
# PowerShell
$env:BOQLET_NATIVE_WORKER_PYTHON = "$PWD\engine\.venv\Scripts\python.exe"
$env:BOQLET_NATIVE_NODE = (Get-Command node).Source
$env:BOQLET_NATIVE_SCENARIOS = "1"; $env:BOQLET_BROWSER_SMOKE = "1"
$env:IFC_BOQ_PYTHON = $env:BOQLET_NATIVE_WORKER_PYTHON
$env:AWS_ACCESS_KEY_ID = "boqlet-test"; $env:AWS_SECRET_ACCESS_KEY = "boqlet-local-test-only"
mvn -B -ntp -f services/api/pom.xml verify
```

"`mvn verify` with the CI variables" elsewhere in the docs means this, plus `BOQLET_NATIVE_QUEUE_TEST=1`,
`BOQLET_NATIVE_RESILIENCE=1` and `BOQLET_TEST_TIME_FACTOR=2`. It takes about an hour; run it on a quiet machine,
never beside another long check.

| Variable | Effect |
|---|---|
| `BOQLET_NATIVE_WORKER_PYTHON` | A Python with the engine installed. Without it `NativeWorkerTest` is skipped entirely |
| `BOQLET_NATIVE_NODE` | Node: the contract suite runs after the Duplex system test; needed by the scenarios and the smoke |
| `BOQLET_NATIVE_SCENARIOS=1` | `sharedScenariosPassAgainstJava`. `BOQLET_SCENARIO_FILTER=library,versions` runs some files; `BOQLET_SCENARIO_SHARD=1/2` the first of two shares (CI's parallel legs) |
| `BOQLET_BROWSER_SMOKE=1` | `browserSmokeAgainstJava`: a second Java with `BOQLET_NATIVE_AUTH=true`, the app (`next dev`, `NEXT_DIST_DIR=.next-java`) on `BOQLET_JAVA_APP`, `npm run e2e:java`. `BOQLET_BROWSER_SMOKE_FILTER` narrows it; `BOQLET_BROWSER_SMOKE_REPEAT_EACH=10` runs each chosen test ten times (an acceptance run); `BOQLET_BROWSER_SMOKE_SHARD=1/2` the first of two shares of the spec files |
| `BOQLET_JAVA_APP` | The harness's app origin (default `http://localhost:3100`, an explicit port required). Every other port is free-chosen and the build folder and logs are inside the checkout, so two harnesses in two checkouts run side by side when one sets another port, e.g. `http://localhost:3300` (DEC-371). One checkout, one harness. If the port is taken, `target/browser-smoke.log` says "is already used" |
| `BOQLET_NATIVE_QUEUE_TEST=1` | Jobs go through the Postgres queue with queue workers (as on the pilot) instead of HTTP dispatch. CI sets it |
| `BOQLET_NATIVE_RESILIENCE=1` | `jobsSurviveTheWorkerAndTheDatabaseGoingAway`: the worker killed mid-parse, then the database restarted mid-parse; each job ends with at most 2 attempts. CI sets it |
| `BOQLET_TEST_TIME_FACTOR` | 1 to 10 (default 1; CI sets 2): multiplies every timeout of the shared suites, the browser suite, `NativeWorkerTest`'s waits, the app's unit tests and the engine's timed tests (`engine/tests/time_factor.py`, CPU time per call so Windows' 15.6 ms tick doesn't decide it) |
| `BOQLET_BROWSER_PERF=1` | The browser suite runs its `@perf` tests on `next build` + `next start` (`.next-java-perf`); with `BOQLET_BROWSER_SMOKE_FILTER=@perf` only them (the nightly). Budgets are multiplied by `BOQLET_TEST_TIME_FACTOR` |
| `BOQLET_PERF_LARGE_LINES` | Size of the `@perf` server-grouped sheet (default 50,000, the size the nightly gates, D303) |
| `BOQLET_API_PERF=1` | `apiPerformanceAgainstJava`: `tests/perf/api.test.ts` plus the ingestion of 50,000 Duplex-shaped lines, measured `BOQLET_INGEST_RUNS` times (3), gated on the median at `BOQLET_INGEST_BUDGET_MS` (25000; the nightly sets 30000) and on the slowest at `BOQLET_INGEST_MAX_MS` (the nightly sets 60000); results appended to `PERF_OUT=<file>` |

**Load tolerance** (DEC-07). A shared-suite or browser test that fails **only by its timeout** is tried once more;
any other failure fails at once. A test that passes on its retry is listed as flaky (`[flaky] …` at the end of the
log and a "Flaky … tests" section in CI's job summary). A flaky test is a finding to look at, not a pass to forget.
When a Java-suite failure is a timeout only, re-run that test once, targeted, before calling it a regression.

Inside the harness the suites sign in natively, as on the pilot (P50): the Java tests make a person from a setup
link and `POST /auth/set-password`; the suites do the same through the harness's `/_test/setup-link`
(`tests/support/sign-in.mjs`); each request carries its session cookie and the app's Origin. Java has no bearer
sign-in: a request with only a bearer token is `401`.

**The shared suites against the local Docker stack.** With the stack up:

```bash
npm run local:suites                                  # contract, then scenarios (≈ 15 min)
npm run local:suites -- --filter permissions          # some files (the names BOQLET_SCENARIO_FILTER takes)
npm run local:suites -- --suite contract              # one suite (contract, scenarios, perf or modules)
```

It sets `BOQLET_TARGET=local`, `API_URL`, `BOQLET_LOCAL_ORIGIN` and `BOQLET_SUITE_MAILHOG`; `node tests/run.mjs
<suite>` with those does the same. The stack runs the product image, so the suites provision people with setup
links written into the database (`tests/support/local-stack.mjs`, `local-provision.mjs`) and settle mail by the
outbox query. Each run makes its own people and orgs. The stack has no test clock: the four scenarios that move time
(clock and session expiry, invitation expiry, upload expiry) are skipped there and run only in the harness. Run the
suites on a fresh database (`npm run local:reset`).

**Engine timing:** `engine/.venv/Scripts/python tests/perf/engine_timing.py <file.ifc>` (Linux:
`engine/.venv/bin/python`); `--federated A.ifc B.ifc`; `--repeat N`; one JSON line per measurement. Results go
into the NFR targets ([../architecture/overview.md](../architecture/overview.md)). Never load-test the pilot (P51).

## Public samples and the baseline

boqlet is tested only on **public IFC files**: never private, client or hand-made models. Beyond the files in
`fixtures/` (the Duplex, a buildingSMART subset), the regression tools use a pinned public sample set.

```
tests/regression/
  tools/fetch-samples.sh     downloads S01–S20 into _samples/ (pinned URLs, SHA-256 checked)
  tools/make-edge-cases.py   derives E01–E16 into _samples/edge/ (byte-reproducible)
  tools/compare-baseline     re-runs the samples and diffs against baseline/ (wraps compare_baseline.py)
  tools/verify-quantities    independent quantity checks (wraps engine/tests/independent/verify_quantities.py)
  tools/hand_outlines.py     reads slab outlines from the STEP text for hand floor-area checks
  baseline/engine/<run>/     the engine layer
  baseline/stack/<run>/      the stack layer
  _samples/  _scratch/       git-ignored: the downloads; parse cache, compare outputs, QA scratch
```

```bash
bash tests/regression/tools/fetch-samples.sh                   # download what is missing, verify all
bash tests/regression/tools/fetch-samples.sh --verify          # only checksums, no network
bash tests/regression/tools/fetch-samples.sh --only=S01,S05    # some samples
bash tests/regression/tools/fetch-samples.sh --with-optional   # also S20 (376 MiB)
engine/.venv/Scripts/python tests/regression/tools/make-edge-cases.py   # bin/python on Linux and macOS
```

**Samples.** S01–S04 are buildingSMART Sample-Test-Files (CC BY 4.0): a wall with an opening and a window, a
tessellated column, the Simple-Scene house in IFC2x3 and IFC4.3. S05–S09 are youshengCode/IfcSampleFiles: the
Duplex architecture (identical to `fixtures/ifc/Ifc2x3_Duplex_Architecture.ifc`) and MEP, Revit 2021 architecture and
structure (they federate), an IFC4 sample house. S10 is Schependomlaan (65 MB, a real Dutch project; its archive's LICENSE.MD says CC BY 4.0, but the
dataset's README limits it to scientific and academic use: test use only, never offered in the app, see
[sample projects](../product/sample-projects.md)). S11–S12 are IfcOpenShell/files edge cases (wrong wall geometry, failing opening subtractions). S13 (the
Duplex cut at 1,000,000 bytes) and S14 (plain text named `.ifc`) are derived locally. S15–S20 came with the QA run:
Cyrillic names from Renga (PilotTeam, MIT), an Allplan unit-scale error (IfcOpenShell/files), S07 re-exported as a
second version, an ArchiCAD revision pair (opensourceBIM TestFiles, GPL-3.0), and a 395 MB file
(buildingsmart-community, CC BY 4.0; optional). Each file's licence is its source's; the samples are never committed.
E01–E16 (renamed, zipped, empty, corrupted and oddly written copies of S01) are described in `make-edge-cases.py`.
A case the set doesn't cover is added to `fetch-samples.sh` with its source URL and checksum.

**Baseline.** `compare-baseline --capture` writes it; `compare-baseline` re-runs and compares:

- **Engine layer** (`baseline/engine/<run>/`): the engine in-process, as the CLI calls it, with `presets/` (user
  presets emptied). Per run: `result.json.gz` (the full BoqResult, volatile values scrubbed), `lines.json`,
  `questions.json`, `boq.xlsx` and its cells (`xlsx-cells.json.gz`), `meta.json` (sample SHA-256, presets, counts,
  versions). With `--parse-cache` parses are reused from `_scratch/parse-cache/` (keyed by sample bytes and the
  engine's code); the parse follows the worker's path (DEC-06).
- **Stack layer** (`baseline/stack/<run>/`): the whole product through the Java API on the local stack: a fresh
  account and org per compare run (so the per-org parse dedupe, BR-08, never hides a parse change), upload, parse
  job, a BoQ with the org's defaults (a fresh org has no classification), the run's lines, questions, warnings, log,
  the stored result and the export. It tests the images `npm run local:up` built last: rebuild after a change to
  `engine/` or `services/api/`.
- **Runs** are `<sample>-<config>`; F01 = S07 + S08 federated, F02 = S05 + S06. Configs (`CONFIGS` in
  `compare_baseline.py`): `default` (As modelled + global-seed + ACME cost codes, the CLI default), `house`,
  `standard`, `tweaked`, `duplexproject`, `noclass`, `imperial`, `nl`, `de`.
- **Results:** exit 0 = no differences, 1 = differences (listed and written to `_scratch/compare/<stamp>/
  differences.txt`), 3 = a layer could not run. Every line's quantity, unit and element count is compared uncapped
  first, then a deep diff (numbers within `--rel-tol`/`--abs-tol`, default 1e-6; exports cell by cell). Timings are
  recorded, never compared. The engine layer takes about 30 minutes (mostly S06), the stack layer about 20.
- **Changing the baseline:** only for an intended change, recaptured (`--capture --only <runs>`) in the same commit
  as the change, with the differences named in the commit; one recapture per intended change, so each stays
  attributable (DEC-74). Anything unintended is a regression.

**`verify-quantities`** recomputes 38 element and line quantities on the samples independently of the engine
(its own mesh arithmetic on IfcOpenShell tessellation and hand arithmetic from raw STEP values, never the engine or
the files' quantity sets) and compares them with the app's lines. Each check is OK, KNOWN (differs exactly as
documented in the check's note), FIXED (a known difference is gone: update the check) or FAIL. Today: 36 OK, 2 KNOWN.
`--baseline` reads the baseline instead of running the engine; `--strict` also fails on FIXED; `--only S05 S09`.
About 4 minutes cold, seconds with the parse cache.

## CI

`.github/workflows/ci.yml`, on pushes and pull requests to `main`, on Ubuntu. Every job gates the deploy.

| Job | Runs |
|---|---|
| `api` | Five legs in parallel, each with `BOQLET_NATIVE_WORKER_PYTHON`, `BOQLET_NATIVE_NODE`, `BOQLET_NATIVE_QUEUE_TEST=1`, `BOQLET_TEST_TIME_FACTOR=2` and only its own switch. **Core API, PostgreSQL workers and HTTP contract**: `mvn verify` with `BOQLET_NATIVE_RESILIENCE=1` (every Java test, the contract suite, SSE across two API instances, a worker and a database going away mid-job). **Shared scenarios (1 of 2, 2 of 2)** and **Browser smoke (1 of 2, 2 of 2)**: one `NativeWorkerTest` method each, sharded. A one-test leg fails if its test was skipped and writes its counts to the job summary |
| `rollback` | builds this revision's API image and the previous release's, migrates a fresh database with the first and starts the second on it (`scripts/ci-rollback-check.sh`) |
| `contract` | `api:lint`, `api:check`, `codegen` + `git diff --exit-code packages/types/schema` |
| `typecheck` | `typecheck`, `lint`, `test:app`, `build:app`, `bundle:check` |
| `core-only` | the pricing module removed (`scripts/remove-modules.mjs`), then `typecheck`, `lint`, `test:app`, `build:app` and `mvn verify`: the core builds and passes without the module (P36) |
| `engine` | Python 3.10, 3.12 and 3.13 in parallel, each installed from the locks: `test:engine` (`test_dependency_lock.py` fails if an installed version differs from the lock); then on S01–S05 and S09 (fetched with `fetch-samples.sh --only=…`, cached): `verify-quantities --strict` and `compare-baseline --layer engine` for their `default` runs |
| `workbooks` | LibreOffice Calc headless and `pytest -m libreoffice` (`test_export_libreoffice.py`): working, saved-version and change-report workbooks printed to PDF and recalculated; every amount, subtotal and total equals the engine's quantities times typed rates |
| `audit` | `npm audit --omit=dev` and `pip-audit` on `engine/requirements.lock`: a known vulnerability in what ships fails the job |
| `local` | `local:up` + `local:check` (the Docker stack) |
| `deploy` | on a push to `main` after every job above: images to the pilot ([../operations/pilot.md](../operations/pilot.md)) |

`.github/workflows/nightly.yml` (02:17 UTC and on demand; not a deploy gate):

| Job | Runs |
|---|---|
| `api-performance` | `BOQLET_API_PERF=1`: CRUD p95 ≤ 300 ms, a 500-line page p95 ≤ 500 ms with ten in flight, and the 50,000-line ingestion (median of 3 ≤ 30 s, slowest ≤ 60 s). `gh run view <id> --log \| grep '"run ingestion'` reads the figures back |
| `ui-performance` | the `@perf` browser tests on a production build: the uncached change report (≤ 3 s), the first row of a 4,000-line sheet (≤ 4 s), the longest task while typing in its search (≤ 100 ms), the 50,000-line server-grouped sheet, and a synthetic 200,000-element model in the Viewer (cold load ≤ 60 s, pick ≤ 100 ms). Each the median of 3; regression gates (DEC-114). Budgets: [../architecture/overview.md](../architecture/overview.md) |
| `module-suite` | the pricing module's suite (`tests/modules`) against the local stack with `BOQLET_MODULES_PRICING_ENABLED=true` |

Not in CI: engine timing, the corpus run, the samples beyond S01–S05 and S09 (the full `compare-baseline`), the QA
scenarios, browsers other than Chromium. Static analysis: `ruff` and strict `mypy` in `test:engine`, Error Prone in
every Java compile, `noUncheckedIndexedAccess` in the app. The pricing boundary is also guarded by the ArchUnit
`CoreArchitectureTest` and `CoreTestsArchitectureTest`, the lint rule against `@/modules/*` and
`@ifc-boq/pricing-api` in the core (BR-41), `PricingSwitchTest` and `api:lint` of `openapi-pricing.yaml`
([../architecture/modules.md](../architecture/modules.md)).

Every action is pinned by its commit SHA. Dependabot (`.github/dependabot.yml`) opens weekly PRs for npm, pip, Maven
and the actions, minor and patch grouped; merging one deploys, so the owner reviews each. CodeQL was removed on
2026-11-30 (D157) because uploading results needed GitHub Advanced Security while the repository was private; the
repository is public since 2026-12-04, so it could return (`.github/workflows/codeql.yml`, the owner's call).

## Fixtures

| Fixture | Source | Used by |
|---|---|---|
| Duplex v1 / v2 | `fixtures/ifc/Ifc2x3_Duplex_Architecture.ifc`, `…_v2.ifc` | almost everything; v2 for revisions and diffs |
| Hand BoQ | `HAND_BOQ` in `engine/tests/test_duplex.py` (read through Python by `tests/scenarios/duplex.test.ts`); wall rows read independently by `engine/tests/independent/duplex_walls.py` | the acceptance test ([engine-validation.md](engine-validation.md)) |
| Public samples S01–S20, edge cases E01–E16 | `tests/regression/` (above) | `verify-quantities`, `compare-baseline`, the QA scenarios, `test_reported_quantities.py`, `test_tool_coverage.py` (skipped when not fetched) |
| Adversarial IFC corpus | `engine/tests/fixtures/adversarial/` (built by `make.py`, outcomes in `expected.json`) | `test_adversarial.py` |
| buildingSMART samples | `fixtures/ifc/buildingsmart` (CC BY 4.0) | parse edge cases, schemas, units |
| Federated pairs | NBU Medical Clinic architecture + structure (downloads; [ifc-corpus-catalogue.md](ifc-corpus-catalogue.md)) | federation, performance |
| Workbooks to import | made by `tests/support/edit_boq_xlsx.py` from exported BoQs | the edits import |
| New orgs start on Free | `services/api/src/test/resources/db/migration/afterMigrate__suites_start_on_free.sql` (a test-only Flyway callback; `tests/support/local-provision.mjs` does the same on the local stack) takes V65's 30-day Studio trial off the default plan, so the orgs the Java tests and the suites make start on Free as their limit checks expect | every Java test context; `PlanTiersTest` skips it (`spring.flyway.skip-default-callbacks`) to test the seeded trial |

## Definition of done (every change)

- The change's acceptance criteria hold, with an automated test where the spec marks them.
- A fix comes with a test that failed before it, at the lowest layer that shows it.
- `npm run test` green; the checks the diff can affect green ([../development/workflow.md](../development/workflow.md#which-checks-a-change-needs));
  CI green after the push.
- No new hard-coded UI strings (the lint rule); i18n keys added.
- Audit events written for new write actions (BR-51).
- Docs updated where the change touches them: changelog row, known limitations, the feature's status block.

## Coverage by outcome

The product outcomes are defined in [../product/overview.md](../product/overview.md). "API" = contract or scenario
suites and Java integration tests; "Browser" = `apps/app/e2e-java`; "Engine" = pytest; "Unit" = the app's Vitest.

| Outcome | Covered by | Not covered automatically |
|---|---|---|
| **O1** IFC models → BoQ (incl. federation) | Engine: `test_duplex` (exact `HAND_BOQ`), `test_federation*`, `test_certification_samples`, `test_model_summary`, `test_worker`; `verify-quantities` and `compare-baseline` on public samples. API: scenarios `duplex`, `federation`, `models`, `model-lifecycle`, `boqs`; `NativeWorkerTest` (Duplex system test, queue, the worker and database going away); `ParseJobErrorsTest`, `JobDispatcherTest`. Browser: `main-flow`, `b7`. Local: `local:check` | Uploads over 100 MB (multipart) in CI; a successful parse retry (`it.todo`) |
| **O2** Measure the firm's way (Library, wizard) | API: scenarios `library`, `library-publish`, `codelists`, `templates`, `setup`. Unit: `features/library`, `features/setup`. Engine: `test_presets`, `test_preset_templates`, `test_item_texts`, `test_codelist_import`. Browser: `accounts` (the wizard's suggested path), `areas` (the wizard off its path, an item text, a slot rename), `e9` | The Library's dictionary and resolution editors and preview runs in a browser; the timed first setup with a new person (v1-12) |
| **O3** Trust every number (trace, viewer) | API: scenario `sheet`; `NativeWorkerTest` (scene, geometry). Engine: `test_duplex` explanations, `test_faces_rooms`, `test_model_summary`. Unit: `viewer/links`, `boq-sheet`, `features/changes`. Browser: `states`, `areas` (the viewer with WebGL), `formats`, `resilience` | — |
| **O4** Nothing silently dropped | API: scenarios `questions`, `model-lifecycle`, `changes`, `versions`. Engine: `test_names`, `test_federation_links`, `test_overrides`. Unit: `features/questions`. Browser: `b7` | Bulk answering in a browser |
| **O5** Keep up with design changes | API: scenarios `model-versions` (Duplex v1 → v2, an uncached report < 3 s), `changes`, `versions`, `line-edits`, `boqs`; `NativeWorkerTest` revised IFC. Engine: `test_diff` (40k lines < 5 s), `test_versions`. Browser: `batch6`, `replace-warning`; nightly `@perf` | The changes colour mode in a browser |
| **O6** Edit, version, confirm | API: scenarios `line-edits`, `versions`, `versions-roles`, `co-editing`, `state-machines`, `audit`; two-instance SSE. Browser: `live`, `resilience`, `states`, `batch6`, `sheet-power`, `workspace`. Unit: `boq-sheet` | Undo, moves and manual lines in a browser |
| **O7** Hand it over (Excel, shares) | API: scenarios `sheet`, `edits-import`, `changes`, `shares`; `AccountSecurityTest` (share limits). Engine: `test_export_xlsx`, `test_boq_import`, `test_export_libreoffice` (CI `workbooks`). Browser: `main-flow`, `export-profiles`, `a11y-layout` | Opening workbooks in Microsoft Excel (a check by hand) |
| **O8** Run the firm's account | API: scenarios `orgs`, `projects`, `isolation`, `billing`, `plans`, `limits`, `permissions` (the role matrix), `state-machines`; `ApiFoundationTest`, `NativeAuthTest`, `AccountSecurityTest`, `ErrorResponsesTest`, `RequestSizeFilterTest`. Contract: `auth`, `validation`, `me`, `billing`, `events`, `idempotency`. Browser: `accounts`, `orgs`, `roles`, `areas`, `sessions`, `sign-up`, `billing`, `formats`, `sweep` (axe, `en-XA`) | Signed-URL lifetimes; the pilot's proxy headers; the billing webhook |
| **O9** Operate the platform | API: scenario `admin`, contract `admin`; `ApiFoundationTest`, `HealthTimeoutTest`, `AlertMonitorTest`, `BackupRestoreTest`. Browser: `areas` (the admin console) | The admin plan editor and overrides in a browser |
| O10 Pricing module | The boundary checks (CI above); Java `EstimateMathTest`, `PricebookImportTest`, `PricingJsonTest`, `CoreModulesTest`, `OfferMathTest`, `OfferImportTest`, `VendorTokensTest`, `VendorBoundaryTest`; engine `test_export_xlsx` (rates); app `src/modules/pricing`; the nightly module suite | Not in the QA scenarios (pricing QA not planned); the Pricing tab and vendor area in a browser |

## v1 acceptance

v1 (released 2026-11-21) was accepted against 17 criteria, automated (A) or walked through by a person (M), on
CI's native Java stack (there is no staging, P51).

| # | Criterion | Evidence now |
|---|---|---|
| 1 | Duplex reproduction (A): `fixtures/ifc/Ifc2x3_Duplex_Architecture.ifc` with "As modelled" + "ACME cost codes" gives exactly `engine/tests/test_duplex.py` `HAND_BOQ` through the full stack | `tests/scenarios/duplex.test.ts`, `test_duplex.py` ✓ |
| 2 | Federation (A): an architecture + structure pair gives one BoQ with nothing counted twice and overlaps asked | `tests/scenarios/federation.test.ts`, `test_federation.py` ✓ |
| 3 | Revision (A): a modified model version re-run lists exactly the changed lines; earlier answers apply without asking | scenarios `changes`, `versions`, `questions` ✓ |
| 4 | Traceability (M): from any line, its elements in 3D and its formula, parameters and shares in ≤ 2 clicks | scenario `sheet` ✓; **person check open** |
| 5 | Versions (A): a saved version can't change (`409 revision_locked`); a confirmed BoQ refuses writes (`409 boq_confirmed`) until reopened; with approval on, saving needs an approval | scenario `versions` ✓ |
| 6 | Pricing module (A + M) | not part of v1; pricing QA not planned |
| 7 | Library (M): a library editor makes a rule set on "As modelled", changes three settings, previews on the Duplex, publishes; a new BoQ shows the change, earlier saved versions don't | scenarios `library`, `library-publish` ✓; **person check open** |
| 8 | Isolation (A): org X can't read org Y, a viewer can't edit, a vendor reads only their own | `tests/scenarios/isolation.test.ts`, Java tests ✓ |
| 9 | Limits (A): a limit answers `402 limit_reached` with its name; the UI says what was hit | scenarios `orgs`, `projects`, `models`, `boqs`; `e2e-java/orgs.spec.ts` ✓ |
| 10 | Performance (A): the quality targets hold on the reference files | ✗ the medium-model parse takes 9 min against 5 |
| 11 | i18n (A): the pseudo-locale shows no hard-coded English in the core screens | unit tests; browser sweep in `en-XA` (B-06) ✓ |
| 12 | First setup (M): a person new to the app finishes the setup wizard on the sample Duplex in < 15 min and gets an Excel with their item numbers and texts and the "not in the models" note | **open** (needs a person); `e2e-java/accounts.spec.ts` runs the suggested-answers path |
| 13 | Editing (A): two people see each other's edits live; a quantity edit, a text edit, a move, an exclusion and a manual line survive a new model version; an Excel edited and imported gives the same edits | scenarios `line-edits`, `edits-import`, `co-editing`; `e2e-java/live.spec.ts` ✓ |
| 14 | Vendors (A + M, pricing module) | not part of v1 |
| 15 | Share link (A): opens without an account, shows only what was included, stops within a second of revocation | scenario `shares`; `e2e-java/main-flow.spec.ts` ✓ |
| 16 | Single session (A): a second sign-in asks to take over; the first device is signed out | scenario `state-machines`; `e2e-java/sessions.spec.ts` ✓ |
| 17 | Admin console (A): its numbers match the orgs' usage pages; no response carries project content | scenario `admin`, `tests/contract/admin.test.ts` ✓ |

Still open: criterion 10's medium parse; the person checks of 4, 7 and 12; a live run on booqlet.com
([roadmap](../product/roadmap.md)).

## Known test gaps

- **Performance on the runner:** two nightly gates wait for more nightlies (G-027, G-055 in
  [../product/known-limitations.md](../product/known-limitations.md#tests)). The
  20,000-line page under 20 clients met its p95 at the API but was measured from a client only through Docker
  Desktop; a check from a Linux client is still to do (TF-179).
- **The local stack has no test clock:** the scenarios that move time run only in the harness (above).
- **Browser coverage** is the 24 smoke specs. The journeys the 2026-11 test campaign and the 2026-12 QA run walked by
  hand (TF-006 to TF-178, the QA-S scenarios) have no automated browser test beyond them.
- **By hand only:** opening workbooks in Microsoft Excel, a screen-reader pass (NVDA), the 15-minute first setup with
  a new person (v1-12), SSO sign-in against a real OIDC provider.
- **Untested in the suites:** signed-URL lifetimes, the billing webhook, two `it.todo` (the 24 h `awaiting_upload`
  expiry, a successful parse retry).

Test and finding ids in test titles (`TF-nnn` from the 2026-11 test campaign, `BUG-nnn` from the QA run, `G-nnn`
gaps, review item ids such as `B-06`) are explained in [../README.md](../README.md).
