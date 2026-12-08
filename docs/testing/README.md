# Testing

How boqlet is tested: the layers, how to run each one against the real local backend, what CI runs,
the definition of done, and which product outcomes the tests cover. Checked against the code on
2026-11-22 (`83f73c8`, after the test campaign's Stage 6). The full test campaign (exploratory, every flow and role) is [test-plan.md](test-plan.md);
its log is [test-findings.md](test-findings.md); the engine's accuracy evidence is
[engine-validation.md](engine-validation.md).

There is **one backend, Java** (P53). Every API-level and browser test runs against a real Java API,
PostgreSQL, S3 storage (SeaweedFS), MailHog and the real Python engine worker, in one of two ways:

| Backend | Started by | Used for | Test-only routes (`SuiteSupport`)? |
|---|---|---|---|
| **Local Docker stack** (`ops/local`) | `npm run local:up` (or `npm run dev:app`) | `npm run local:check`; `npm run local:suites` (the contract and scenario suites, below); manual and exploratory testing; the test campaign | **No**: the product image (the suites replace the routes with SQL) |
| **Test harness** (`NativeWorkerTest`, Testcontainers) | `mvn -f services/api/pom.xml verify` with the variables below | Java integration tests, the shared contract and scenario suites, the browser smoke, the API performance suite | **Yes**: test clock, test users and sessions, setup links, mail settle |

The pilot (booqlet.com) is development too (P51): functional checks with synthetic accounts are allowed
there (`ops/pilot/verify-live.sh`), load and destructive tests are not.

## Layers

| Layer | Where | Runner | Size | Backend |
|---|---|---|---|---|
| Engine unit + acceptance | `engine/tests` | pytest | 23 files, 265 tests collected | none (engine only) |
| App unit | `apps/app/src/**/*.test.ts(x)`, `apps/app/scripts/*.test.mjs` | Vitest (node; jsdom for component tests) | 73 files, 405 tests | none |
| Static | the workspaces, both contracts, the schemas | tsc, ESLint (incl. no literal UI strings), Redocly, codegen drift | — | none |
| Java integration | `services/api/src/test/java` | JUnit 5 + Testcontainers + ArchUnit | 12 classes, 55 `@Test`s: `ApiFoundationTest`, `NativeAuthTest` (P57: public sign-up, its bot protection and throttling, the owned-org cap, self-service reset), `AccountSecurityTest` (rate limits, account audit, locale, names, preferences, headers, seats), `ErrorResponsesTest`, `ConnectionPoolTest` (QA BUG-004: reads answer with one free pooled connection), `LineEditsBatchTest` (QA BUG-003: an imported edit is laid over the stored one; QA BUG-001: a batch costs the same statements whatever its size, and an open transaction's event holds up nobody's), `NativeWorkerTest`, `BackupRestoreTest`, `AlertMonitorTest`, `http/RequestSizeFilterTest`, `http/HealthTimeoutTest`, `model/ParseJobErrorsTest`, `worker/JobDispatcherTest`, `CoreArchitectureTest` (ArchUnit); several `@Test`s run only with their `BOQLET_NATIVE_*` switch, so surefire's count depends on the environment | test harness |
| Contract suite | `tests/contract` | Vitest over the generated client | 7 files, 198 tests; `auth.test.ts` checks all 261 operations for `401` / public | test harness or local stack |
| Scenario suite | `tests/scenarios` | Vitest over the generated client | 30 files, 1,893 tests (1,889 and 2 `it.todo`, 2 skipped, after P57; most of them the role matrix of `permissions.test.ts`); named after rule ids, acceptance criteria and findings (`BR-27 …`, `F10-AC7 …`, `TF-094 …`); a cell that waits for an open finding is `it.fails` and names it (none left after Stage 6) | test harness or local stack |
| Browser smoke | `apps/app/e2e-java` | Playwright (Chromium) | 22 specs (`a11y-layout`, `accounts`, `areas`, `b7`, `batch6`, `billing`, `e9`, `export-profiles`, `formats`, `landing`, `live`, `main-flow`, `orgs`, `perf`, `replace-warning`, `resilience`, `sessions`, `sheet-power`, `sign-up`, `states`, `sweep`, `workspace`) | 17 specs (`a11y-layout`, `accounts`, `areas`, `b7`, `batch6`, `formats`, `live`, `main-flow`, `orgs`, `perf`, `resilience`, `sessions`, `sheet-power`, `sign-up`, `states`, `sweep`, `workspace`); `workspace` (`@c1-…`, review WP-C1) checks the BoQ workspace's layout and keyboard at 1440×900; `sheet-power` (`@c2-…`, review WP-C2) the sheet's sorting, density, wrapping and column widths, grouping by storey or rule, the pending banner and the ⌘K palette; `areas` (`@b2b-…`, review B-06b) covers notifications, the viewer with WebGL, the Library editors, the admin console and the wizard off its suggested path; the campaign's specs tag their tests (`@b6-…`, `@b7-…`) for `BOQLET_BROWSER_SMOKE_FILTER`; `sweep` (`@sweep`, review B-06) is the axe gate over 38 screens with its known list `axe-known.json` and the `en-XA` pseudo-locale check; `perf` (`@perf`) runs only nightly; review WP-E9 adds `e9` (`@e9-presets`, `@e9-invite`), `export-profiles` (`@e9-exports`: the Exports tab's workbooks and the share dialog's Excel choice), `replace-warning` (`@e9-replace`: two browsers, one answer replaced), `@e9-forms` in `accounts` and `@e9-widths` in `sheet-power` | test harness (a second Java with native sign-in) |
| Performance | `tests/perf` | Vitest (API latency) + `engine_timing.py` | 2 tests + a timing script | test harness / engine |
| Local stack check | `scripts/local.mjs check` | Node | 1 end-to-end run | local Docker stack |
| Bundle budgets | `apps/app/bundle-budgets.json` | `npm run bundle:check -w @ifc-boq/app` | per route | none |

What each file covers is in its name and its test titles; the outcome map below says what matters.

## How to run each layer

All commands run from the repository root. Windows (PowerShell) and Linux both work.

**Fast checks (no backend):**

```bash
npm run test              # typecheck + lint + app unit tests + engine tests
npm run test:engine       # engine only (includes the Duplex acceptance test)
npm run api:lint && npm run api:check && npm run codegen   # contracts and schemas (then: git diff --exit-code packages/types/schema)
npm run build:app && npm run bundle:check -w @ifc-boq/app
```

The bundle check measures what CI measures only when `node_modules` holds the lockfile's versions: run
`npm install` after a dependency change is pulled. With packages one bump behind, a local build read
7 KiB lower than CI on the routes that use the virtual list (2026-12-07: `/s/[token]` 294 KiB locally,
301 on CI).

**The local Docker stack, end to end:**

```bash
npm run local:up          # first time: several minutes (images build)
npm run local:check       # sign-up → org → project → Duplex upload → parse → BoQ run (41 lines)
```

**Java, the shared suites and the browser smoke (the test harness).** Needs Docker, JDK 21, Maven 3.9
(the repo has no `mvnw`), `npm install` done (the engine is installed in `engine/.venv`) and Chromium for
Playwright (`npx playwright install chromium` in `apps/app`). This is what CI's `api` job runs:

```bash
# bash
export BOQLET_NATIVE_WORKER_PYTHON="$PWD/engine/.venv/bin/python"   # enables NativeWorkerTest
export BOQLET_NATIVE_NODE="$(command -v node)"                     # runs the contract suite (and enables the next two)
export BOQLET_NATIVE_SCENARIOS=1                                   # the scenario suite (40 min budget, ×BOQLET_TEST_TIME_FACTOR)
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

| Variable | Effect |
|---|---|
| `BOQLET_NATIVE_WORKER_PYTHON` | A Python with the engine installed. Without it `NativeWorkerTest` is skipped entirely |
| `BOQLET_NATIVE_NODE` | Node: the contract suite runs after the Duplex system test; needed by the scenarios and the smoke |
| `BOQLET_NATIVE_SCENARIOS=1` | `sharedScenariosPassAgainstJava` (`BOQLET_SCENARIO_FILTER=library,versions` runs some files; `BOQLET_SCENARIO_SHARD=1/2` runs the first of two shares of the files, Vitest's own split: CI's parallel legs, G-054) |
| `BOQLET_BROWSER_SMOKE=1` | `browserSmokeAgainstJava`: a second Java with `BOQLET_NATIVE_AUTH=true`, the app on 3100 or `BOQLET_JAVA_APP` (`NEXT_DIST_DIR=.next-java`), `npm run e2e:java`; `BOQLET_BROWSER_SMOKE_FILTER` narrows it; `BOQLET_BROWSER_SMOKE_REPEAT_EACH=10` runs each chosen test ten times (Playwright's `repeatEach`: an acceptance run such as G-026's sweep or G-028's TF-159); `BOQLET_BROWSER_SMOKE_SHARD=1/2` runs the first of two shares of the spec files (Playwright's `shard`: CI's parallel legs, G-054) |
| `BOQLET_JAVA_APP` | The harness's app origin (default `http://localhost:3100`, an explicit port required): the browser smoke's `next dev` listens there, and Java and the suites take it as the app's Origin. Every other port of the harness is free-chosen (Testcontainers' mapped ports, the worker, both Java instances), the build folder (`.next-java`) and logs (`services/api/target`) are inside the checkout and the containers have generated names, so two harnesses in two checkouts run side by side when one sets another port, for example `BOQLET_JAVA_APP=http://localhost:3300` (review G-108). If the port is taken, Playwright's web server stops at once with "is already used" in `target/browser-smoke.log` |
| `BOQLET_NATIVE_QUEUE_TEST=1` | Jobs go through the Postgres queue with queue workers (as on the pilot) instead of HTTP dispatch. CI sets it |
| `BOQLET_NATIVE_RESILIENCE=1` | `jobsSurviveTheWorkerAndTheDatabaseGoingAway`: the worker killed mid-parse for 25 s, then the database restarted mid-parse; each job ends with at most 2 attempts (TF-186). About 1.5 min. CI sets it |
| `BOQLET_TEST_TIME_FACTOR` | A number from 1 to 10 (default 1; CI sets 2): every timeout of the shared suites (`tests/vitest.config.ts`), the browser suite (`playwright.java.config.ts`), `NativeWorkerTest`'s waits and the app's unit tests (`apps/app/vitest.config.ts`) is multiplied by it, and so are the engine's timed tests' limits (`engine/tests/time_factor.py`: the 40,000-line diff, measured in CPU time, and the RE2 bound, review G-046; the Excel of a 25,000-line saved version, 30 s of CPU, QA BUG-047; the item-text read-back's and the position Ref's 50 ms, CPU time per call averaged over a batch so Windows' 15.6 ms CPU tick doesn't decide it, `cpu_per_call`, review G-110), and the browser suite's overall limit is 5 min + 2 min per spec file, times it (review B-08) |
| `BOQLET_BROWSER_PERF=1` | The browser suite runs its `@perf` tests (left out otherwise) on `next build` + `next start` (`.next-java-perf`) instead of `next dev`; with `BOQLET_BROWSER_SMOKE_FILTER=@perf` only them (the nightly job; budgets in [../architecture/nfr.md](../architecture/nfr.md)). Their budgets are multiplied by `BOQLET_TEST_TIME_FACTOR` (the nightly leaves it unset), so a run on a busy developer machine can set it (review G-004) |
| `BOQLET_PERF_LARGE_LINES` | The size of the `@perf` server-grouped sheet (default 50,000, E-30b's size, the size the nightly gates, D303); `25000` runs the same tests at B-19's size (D296's gate before G-052) |
| `BOQLET_API_PERF=1` | `apiPerformanceAgainstJava`: `tests/perf/api.test.ts` plus the ingestion of 50,000 Duplex-shaped lines (the perf run's Duplex lines repeated, about 385,000 element links; G-059, D311), measured `BOQLET_INGEST_RUNS` times (3), each with `run_lines` vacuumed while the links are written, which leaves the run out of the planner's statistics (as for every new run, G-107), gated on the median at `BOQLET_INGEST_BUDGET_MS` (25000, the target; the nightly sets 30000, review E-44) and on the slowest run at `BOQLET_INGEST_MAX_MS` (twice the budget; the nightly sets 60000, G-107); results appended to `PERF_OUT=<file>`. Nightly (`nightly.yml`), not a deploy gate |

**Load tolerance** (review B-08, DEC-07). A shared-suite or browser test that fails **only by its timeout** is
tried once more; any other failure fails at once (Vitest's `retry.condition` on its timeout message; in the
browser suite `e2e-java/fixtures.ts`, whose `test` every spec imports, fails the retry of an attempt that did not
end `timedOut`). A test that passes on its retry is listed as flaky: `[flaky] …` lines at the end of the log and,
in CI, a "Flaky … tests" section of the job summary (`tests/support/flaky-reporter.ts`,
`e2e-java/flaky-reporter.ts`). A flaky test is a finding to look at, not a pass to forget.

Inside the harness the suites get `API_URL`, `SUITE_TARGET=java`, `BOQLET_JAVA_SUITE_USERS` (six users
with an open session each), `BOQLET_SUITE_ORIGIN`, `BOQLET_SUITE_PASSWORD` and `BOQLET_SUITE_MAILHOG`.
Everything signs in natively, as on the pilot (P50, D209, review E-24b): the harness's Java runs with
`BOQLET_NATIVE_AUTH=true`; the Java tests make a person from a setup link and `POST /auth/set-password`, and
each further browser is `POST /auth/sign-in` (`NativeSignIn.java`); the suites do the same through the
harness's `/_test/setup-link` (`tests/support/sign-in.mjs`), and a request carries its session cookie and
the app's Origin. Java has no bearer sign-in: `ApiFoundationTest` and `contract/auth.test.ts` check that a
request with only a bearer token is `401`.

**The shared suites against the local Docker stack** (review B-05). With the stack up, `npm run local:suites`
runs the contract and scenario suites against it, as the harness runs them against its own Java:

```bash
npm run local:up
npm run local:suites                                  # contract, then scenarios (≈ 15 min)
npm run local:suites -- --filter permissions          # some files (the names BOQLET_SCENARIO_FILTER takes)
npm run local:suites -- --suite contract              # one suite (contract, scenarios or perf)
```

It sets `BOQLET_TARGET=local` (and `API_URL`, `BOQLET_LOCAL_ORIGIN`, `BOQLET_SUITE_MAILHOG`); `node tests/run.mjs
<suite>` with those variables does the same. The stack runs the product image, so the suites do there what
the harness does through `SuiteSupport` with the stack's own means (`tests/support/local-stack.mjs`,
`local-provision.mjs`): every person (the six seeded people and everyone a scenario signs up) sets this run's
password from a setup link written into the database, as `npm run local:user` issues one, and signs in natively
(`sign-in.mjs`, as in the harness); requests carry the session cookie and the app's Origin, and a scenario's
`POST /sessions` from a new browser is the app's `POST /auth/sign-in` with its device label and takeover. Mail
settles by the same outbox query; sign-in limits are reset when a run reaches them. Each run makes its own people
(`olivia-<run>@example.com`) and orgs (`studio-demo-<run>`), so runs never share state; nothing is deleted
(`npm run local:reset` clears the stack). Differences from the harness, all by design:

- the stack has no test clock: the four scenarios that move time (`state-machines` clock and session expiry,
  `orgs` invitation expiry, `model-lifecycle` upload expiry) are skipped (`hasTestClock`, `support/clock.ts`).

The browser smoke still runs only in the harness (it starts its own Java with native sign-in and the app).

**Engine timing:** `engine/.venv/Scripts/python tests/perf/engine_timing.py <file.ifc>` (Linux:
`engine/.venv/bin/python`); `--federated A.ifc B.ifc` parses in parallel and runs one BoQ; `--repeat N`;
it prints one JSON line per measurement (redirect them to keep them). The medium files are downloads ([the corpus catalogue](ifc-corpus-catalogue.md)).
Results go into [../architecture/nfr.md](../architecture/nfr.md). Never load-test the pilot (P51).

## CI

`.github/workflows/ci.yml`, on pushes and pull requests to `main` (and the frozen `v_1`), on Ubuntu:

| Job | Runs | Deploy gate |
|---|---|---|
| `api` | Five legs in parallel (review G-054; one job ran them one after another in 55–66 min), each with `BOQLET_NATIVE_WORKER_PYTHON`, `BOQLET_NATIVE_NODE`, `BOQLET_NATIVE_QUEUE_TEST=1` and `BOQLET_TEST_TIME_FACTOR=2`, and only its own switch. **Core API, PostgreSQL workers and HTTP contract**: `mvn verify` with `BOQLET_NATIVE_RESILIENCE=1`: every Java test, the contract suite, SSE across two API instances, metered minutes, a worker and a database going away mid-job (the scenarios and the smoke are skipped there). **Shared scenarios against Java (1 of 2, 2 of 2)**: only `NativeWorkerTest#sharedScenariosPassAgainstJava`, `BOQLET_NATIVE_SCENARIOS=1`, `BOQLET_SCENARIO_SHARD`. **Browser smoke against Java (1 of 2, 2 of 2)**: only `NativeWorkerTest#browserSmokeAgainstJava`, `BOQLET_BROWSER_SMOKE=1`, `BOQLET_BROWSER_SMOKE_SHARD`. A one-test leg fails if its test was skipped, and writes its suite's counts to the job summary. Maven, npm, pip and Playwright's Chromium are cached | yes |
| `rollback` | builds this revision's API image and the previous release's (`git describe --tags --match 'v*' HEAD^`), migrates a fresh database with the first and starts the second on it (`scripts/ci-rollback-check.sh`) | yes |
| `contract` | `api:lint`, `api:check`, `codegen` + `git diff --exit-code packages/types/schema` | yes |
| `typecheck` | `typecheck`, `lint`, `test:app`, `build:app`, `bundle:check` | yes |
| `core-only` | the pricing module removed as modules.md's checklist says (`scripts/remove-modules.mjs`), then `typecheck`, `lint`, `test:app`, `build:app` and `mvn verify` (no native suites; those run in `api`): the core without the module (P36, G-037) | yes |
| `engine` | on Python 3.10, 3.12 (the engine image's) and 3.13, in parallel (review B-09), each installed from the locks (G-051): `test:engine` (result invariants strict, review B-01; `test_dependency_lock.py` fails if an installed version differs from the lock); then the review's independent checks on six small public samples (S01–S05, S09, fetched SHA-checked by `docs/review/tools/fetch-samples.sh --only=…` and cached): `verify-quantities --strict` (`engine/tests/independent/verify_quantities.py`) and `compare-baseline --layer engine --only S01-default … S09-default` against `docs/review/baseline/` (review B-04) | yes |
| `workbooks` | LibreOffice Calc (headless, `libreoffice-calc-nogui`) and `pytest -m libreoffice` with `BOQLET_REQUIRE_LIBREOFFICE=1` (`engine/tests/test_export_libreoffice.py`, review B-11): a Duplex working BoQ, a saved version and the v1 → v2 change report printed to PDF and saved again with every formula recalculated; each line's amount, every subtotal and the total equal the engine's quantities times typed rates, protection and the edits import survive | yes |
| `audit` | `npm audit --omit=dev` and `pip-audit` on the engine's pinned runtime (`engine/requirements.lock`, what the engine image installs; review B-09, G-051): a known vulnerability in what ships fails the job | yes |
| `local` | `local:up` + `local:check` (the Docker stack) | yes (since review B-09) |
| `deploy` | On a push to `main` after every job above: images to the pilot ([../operations/auth-and-deploys.md](../operations/auth-and-deploys.md)) | — |

Every action is pinned by its commit SHA (the release in a comment). Dependabot (`.github/dependabot.yml`) opens
weekly PRs for npm, pip (`engine/`), Maven (`services/api/`) and the actions, minor and patch grouped per
ecosystem; they run CI like any PR, and merging one deploys, so the owner reviews each. CodeQL code scanning was
removed on 2026-11-30 (D157): the repository is private, and uploading results needs GitHub Advanced Security, so
every run failed at its last step. Static analysis stays in CI (ruff, strict mypy, Error Prone, the dependency
audits); restoring CodeQL is `.github/workflows/codeql.yml` from git history once Advanced Security is on.

| `nightly` (`.github/workflows/nightly.yml`, 02:17 UTC and on demand) | **API**: `NativeWorkerTest#apiPerformanceAgainstJava` (`BOQLET_API_PERF=1`, review B-09): `tests/perf/api.test.ts` (CRUD p95 ≤ 300 ms, a 500-line page p95 ≤ 500 ms, ten in flight) and the ingestion of 50,000 Duplex-shaped lines (target 25 s, D311; the median of 3 gated at 30 s, review E-44, and the slowest at 60 s, G-107, with each run's read / index / lock-and-commit split and its link count); the `PERF_OUT` lines go to the job summary, and `gh run view <id> --log | grep '"run ingestion'` reads them back for the spread in nfr.md. **UI**: the browser suite's `@perf` tests (`e2e-java/perf.spec.ts`, review B-07) against Java on a production build of the app (`BOQLET_BROWSER_PERF=1`, `BOQLET_BROWSER_SMOKE_FILTER=@perf`): the uncached change report (F08-AC4, ≤ 3 s), the first row of a 4,000-line sheet (≤ 4 s) and the longest task while typing in its search (≤ 250 ms), each the median of 3 (regression gates; B-18/B-19 tighten them to 2 s and 100 ms), and (review D-55, tag `@perf-viewer`) a synthetic 200,000-element model served to the Duplex BoQ's Viewer tab: cold load ≤ 60 s, picking ≤ 100 ms, no task > 250 ms while recolouring or orbiting; the `[perf]` lines go to the job summary. The 4,000 lines are the Duplex run's lines repeated by the harness's `/_test/runs/{id}/inflate` | no |

Not in CI: engine timing, the corpus run, the review samples beyond S01–S05 and
S09 (the full compare-baseline takes about 50 minutes), other browsers.
Static analysis since review B-10: `ruff` and strict `mypy` in `test:engine` (every `engine` leg; the mypy
baseline is gone since review E-42b: every module, the geometry kernel included, and a new one is strict),
Error Prone in every Java compile (`api`, `rollback`), `noUncheckedIndexedAccess` in the app's `tsconfig.json`
(`typecheck`). The core without the pricing module is the `core-only` job (above); the pricing
boundary is also guarded by the ArchUnit `CoreArchitectureTest` and `CoreTestsArchitectureTest`, the BR-41 lint rule
(`@/modules/*`, `@ifc-boq/pricing-api`), `PricingSwitchTest` (no module bean without the platform flag) and
`api:lint` of `openapi-pricing.yaml` ([../architecture/modules.md](../architecture/modules.md)). The module's own
suite is `node tests/run.mjs modules` (`tests/modules/`), against a backend with `BOQLET_MODULES_PRICING_ENABLED=true`;
it is not part of the core's suites: the nightly's `module-suite` job runs it against the local stack with the module on
(`npm run local:suites -- --suite modules`). WP-D16 adds `pricing-vendors.test.ts` (F17) and `pricing-offers.test.ts` (F11;
it needs the engine's venv for openpyxl).

## Fixtures

| Fixture | Source | Used by |
|---|---|---|
| Duplex v1 / v2 | `fixtures/ifc/Ifc2x3_Duplex_Architecture.ifc`, `…_v2.ifc` | almost everything; v2 for revisions and diffs |
| Hand BoQ | `engine/tests/test_duplex.py` `HAND_BOQ` (read at run time through Python by `tests/scenarios/duplex.test.ts`); its wall rows are the file's axis length x height less openings, read independently by `engine/tests/independent/duplex_walls.py` (review B-03) | v1 criterion 1 |
| Review samples S01–S14 | Public files pinned by URL and SHA-256 in `docs/review/tools/fetch-samples.sh` (git-ignored `docs/review/_samples`); expectations in `engine/tests/independent/verify_quantities.py` and `docs/review/baseline/` | the review tools; CI's `engine` job on S01–S05, S09 (review B-04) |
| Adversarial IFC corpus | `engine/tests/fixtures/adversarial/` (hand-built by `make.py`, outcomes in `expected.json`) | `test_adversarial.py` (review B-02) |
| buildingSMART samples | `fixtures/ifc/buildingsmart` (CC BY 4.0) | parse edge cases, schemas, units |
| Federated pairs | NBU Medical Clinic architecture + structure, the reference pair of nfr.md (downloads, not in git; [the corpus catalogue](ifc-corpus-catalogue.md)) | federation, performance |
| Workbooks to import | made by `tests/support/edit_boq_xlsx.py` from exported BoQs | edits import (F12-AC4) |

## Definition of done (every change)

- The change's acceptance criteria hold, with an automated test where the spec marks them (A).
- `npm run test` green; the affected suites green (the harness for Java or contract changes); CI green after the push.
- A fix comes with a test that failed before it, at the lowest layer that shows it.
- No new hard-coded UI strings (the lint rule); i18n keys added.
- Audit events written for new write actions (BR-51).
- Docs updated where the change touches them ([../development/workflow.md](../development/workflow.md)):
  changelog row, known limitations, the feature's status block.

## Coverage by outcome

The product outcomes are defined in [../product/overview.md](../product/overview.md#what-users-must-be-able-to-achieve).
"API" = contract or scenario suites and Java integration tests (all on the test harness); "Browser" =
`apps/app/e2e-java`; "Engine" = pytest; "Unit" = the app's Vitest.

| Outcome | Covered by | Not covered |
|---|---|---|
| **O1** IFC models → BoQ (incl. federation) | Engine: `test_duplex` (exact `HAND_BOQ`), `test_federation*`, `test_certification_samples`, `test_model_summary` (check details per element), `test_worker`, `test_worker_logging`. API: scenarios `duplex` (v1-1), `federation` (v1-2), `models` (upload, `not_ifc`, dedupe, a `not_ifc` version refused a retry, size limit), `model-lifecycle` (disciplines, scopes, minutes checked before an upload, the 24 h upload expiry, a version in use, a failed parse audited, a second Generate beside the first), `boqs`; `NativeWorkerTest` Duplex system test, queue transport, the worker and the database going away mid-job; `ParseJobErrorsTest` (parse error codes), `JobDispatcherTest` (a refused worker connection waits without using an attempt). Browser: `main-flow` (upload → parse → BoQ), `b7` (Remove model). Local: `local:check` | Uploads over 100 MB (multipart) at any level; `corrupt_file`; a successful parse retry (`it.todo`); `.ifczip`; medium-model performance outside the manual suite |
| **O2** Measure the firm's way (Library, wizard) | API: scenarios `library`, `library-publish` (publish, clone, preview, drafts as a preview's other inputs, clones rebased on publish), `codelists`, `templates`, `setup` (1 test). Unit: `features/library` (82 tests), `features/setup` (`steps.test.ts`: the wizard's logic, F16-AC8 and AC9 included; `setup-gate.test.ts`). Engine: `test_presets` (slot answers checked), `test_preset_templates`, `test_item_texts`, `test_codelist_import`. Browser: the wizard's suggested-answers path inside `accounts` (F01-AC1); `b7` (before setup, org pages lead to the wizard); `areas` (`@b2b-wizard`: a switch turned from its suggested answer, kept across a step back, published as answered; `@b2b-library`: an item text reads as the engine splits it without a preview run, a slot renamed through the engine) | Library editors and preview in a browser (F10-AC1, v1-7 also needs a person); F10-AC5 ("Opis" column → item texts); wizard F16-AC2–AC4 and the rendering of AC8, AC9; v1-12 person check |
| **O3** Trust every number (trace, viewer) | API: scenario `sheet` (line detail, "how it is calculated"); `NativeWorkerTest` (scene, geometry). Engine: `test_duplex` explanations, `test_faces_rooms`, `test_scope_recess_building`, `test_model_summary`. Unit: `viewer/links`, `boq-sheet`, `features/changes` (a changed element's lines). Browser: `states` (the viewer without WebGL lists the elements and their lines), `areas` (`@b2b-viewer`: the sample model drawn with WebGL, a model hidden and shown again), `formats` (the org's formats on the sheet, line detail and share page), `resilience` (a share line's explanation by keyboard) | Viewer in a browser with WebGL (F07-AC1–AC7); v1-4 person check |
| **O4** Nothing silently dropped (questions, decisions) | API: scenario `questions` (bulk answer, dismiss, complete, CSV), `model-lifecycle` (a run lists the questions it asked and those its decisions answered), `changes`/`versions` (answers carried over). Engine: `test_names`, `test_federation_links` (contradiction, double claim), `test_overrides` (orphan; an excluded line feeds no derived line). Unit: `features/questions` (`answer-control.test.tsx`: one click accepts a preselected suggestion). Browser: `b7` (a suggested answer accepted with one click; a viewer sees questions and decisions read-only) | `POST /decisions/{id}/promote` beyond its permission cells (F05-AC5); F05-AC4 warning on approved revisions; bulk answering in a browser; pseudo-locale rendering of engine messages (F15-AC3, unit only) |
| **O5** Keep up with design changes | API: scenarios `model-versions` (Duplex v1 → v2: answers asked nothing again, the change report equals the engine's fixture, every kind of edit survives, an orphaned edit, an uncached report < 3 s), `changes` (compare, the cached diff < 500 ms, change-report export), `versions`, `line-edits`, `boqs` (`boq.new_version_available`); `NativeWorkerTest` revised IFC. Engine: `test_diff` (Duplex revision, 40k lines < 5 s), `test_versions`. Browser: `batch6` (the new-version badge, "Use", the change report's Excel) | The changes colour mode in a browser (F07-AC6) |
| **O6** Edit, version, confirm | API: scenarios `line-edits`, `versions` (labels, `409 revision_locked`, `409 boq_confirmed`, review, comments audited, approval, four-eyes, a confirmed BoQ archived and restored), `versions-roles`, `co-editing` (presence, edits reach everyone), `state-machines`, `audit`; two-instance SSE. Browser: `live` (two-browser co-editing), `resilience` (keyboard editing, an edit kept while the API doesn't answer, the event stream reconnecting), `states` (double-click editing, the Item picker), `batch6` (events replayed after a reconnect), `b7` (the notice's collapse follows the user). Unit: `boq-sheet` (edits, positions, kept edits) | Undo, moves, manual lines and positions in a browser (F06-AC1–AC9); BR-29 "the earlier editor is told"; 20k-line performance (F06-AC11) |
| **O7** Hand it over (Excel, shares) | API: scenarios `sheet` (exports), `edits-import` (F12-AC4, text edits), `changes`, `shares` (create, public page and subresources, line detail, an edited quantity as edited, revoke, `publicLinksAllowed`, expiry and revival, follow latest); `AccountSecurityTest` (the share limit per address and token with `Retry-After`; no tokens in the access log). Engine: `test_export_xlsx` (order, nested sections, subtotals, decimals), `test_boq_import`, `test_export_libreoffice` (CI `workbooks`: LibreOffice prints the run, saved-version and change-report workbooks and recalculates them to the engine's totals, review B-11). Browser: `main-flow` (Excel download, share link opened anonymously, a share line's detail), `a11y-layout` (the share page at 360 px) | Opening workbooks in Microsoft Excel (F12-AC1); the share page's `Referrer-Policy` (`noindex` is asserted in `main-flow`) |
| **O8** Run the firm's account | API: scenarios `orgs` (invitations, seats, last owner, roles, two orgs, `org.updated` data, locale, names), `projects`, `isolation` (BR-50, BR-52), `billing` (entitlements, `402`, `checkout_unavailable`, notifications), `plans` (P57: plans the platform admin configures, the impact preview, the catalogue's keys, the default plan, one owned org on Free, platform settings), `limits` (every plan limit, `processingMinutesPerMonth` included), `permissions` (the role matrix: every row of both tables as eleven personas, approval off, on and archived), `versions-roles`, `state-machines` (takeover, 12 h expiry); `ApiFoundationTest`, `NativeAuthTest`, `AccountSecurityTest` (rate limits on sign-in, invitation mail and engine rpc calls; account and takeover audit; last active; preferences; HSTS and nosniff; HEAD on public routes; control characters in names; seats), `ErrorResponsesTest`, `RequestSizeFilterTest`. Contract: `auth` (401 on every secured op), `validation`, `me`, `billing`, `events`, `idempotency`. Unit: `__tests__/headers.test.ts` (the app's response headers). Browser: `accounts`, `orgs` (F01-AC2–AC4, AC6), `areas` (`@b2b-notifications`: the bell's count, a notification opened where it points, all marked read, the notifications page), `sessions` (F01-AC5), `formats` (F15-AC2 locale formats, input limits), `batch6` (the limit dialog), `a11y-layout` (page titles, one Tab stop, focus, 768 px), `b7` (the setup gate, a viewer read-only), `sign-up` (P57: sign-up closed and open through the email link to the first org, the self-service reset) | Signed-URL lifetimes; the pilot's proxy headers; trial end and downgrade (not built); the billing webhook; notification emails being suppressed per category; F13-AC1 toast; an axe scan (`a11y-layout` checks titles, focus and layout only) and the pseudo-locale browser check (v1-11) |
| **O9** Operate the platform | API: scenario `admin` (orgs table, plan change, trial, suspend, end session, overview, funnel, health), contract `admin` (404 for non-admins); `ApiFoundationTest` (metadata only; every admin read audited), `HealthTimeoutTest` (readiness answers DOWN within 2 s without a database), `AlertMonitorTest`, `BackupRestoreTest`. Browser: `areas` (`@b2b-admin`: a platform admin opens the console and an org and leaves a note; others get 404). | The admin plan editor, overrides, suspension and the funnel in a browser |
| O10 Pricing module | Boundary: `CoreArchitectureTest`, `CoreTestsArchitectureTest`, the BR-41 lint rule, `PricingSwitchTest`, `api:lint`, CI's `core-only` job (the core with the module removed). Module (WP-D15): Java `EstimateMathTest`, `PricebookImportTest`, `PricingJsonTest`, `CoreModulesTest` (the Rate column hook); engine `test_export_xlsx` (rates in the working workbook only); app `src/modules/pricing/pricing.test.tsx`; the module suite `tests/modules/pricing-rates.test.ts` (D-60) and `pricing-estimates.test.ts` (F20's acceptance criteria). Vendors and offers (WP-D16): Java `OfferMathTest`, `OfferImportTest`, `VendorTokensTest`, `VendorBoundaryTest`; the module suite `pricing-vendors.test.ts` (F17) and `pricing-offers.test.ts` (F11) | The module suite runs nightly (`module-suite`), not on every change; the Pricing tab and the vendor area in a browser |

v1 acceptance criteria and their current evidence: [../product/scope-and-acceptance.md](../product/scope-and-acceptance.md#v1-acceptance-results-2026-11-21).
The complete list of known test gaps: [../product/known-limitations.md](../product/known-limitations.md#tests).

## History

TS-001 (shared suites), TS-002 (performance), TS-003 (accessibility, its axe suite deleted with the
mock) and TS-004 (v1 acceptance) were the build's test tasks ([../archive/plan/](../archive/plan/README.md)).
Until P53 the suites also ran against the mock API, and 106 Playwright tests ran only there.
