# boqlet review — GAPS (completion audit)

Completion audit of `docs/review/BLUEPRINT.md` against the code and the running app, run on 2026-12-02 at `25840e6c`
(the last package commit; nothing between the review's end and this audit). Step 1 of 4: this file → `/fix-gaps all`
(`.claude/commands/fix-gaps.md`) → `QA_PROMPT.md` → `/fix-qa all`.

**How it was done.** Ten verifier subagents, one per slice of BLUEPRINT §4 (A-01…A-21, A-22…A-46, B, C-01…C-30
(+C-31…C-33), C-31…C-59 (+C-36b, C-58b), D-01…D-23 (+D-06b), D-24…D-46 (+D-35b, D-41b, D-42b), D-47…D-63,
E-01…E-23, E-24…E-47 (+E-24b, E-30b, E-42b)), checked every item's **Acceptance** and **Tests** lines against the
code, the tests (run where cheap) and the running local stack (`npm run local:up` + `next dev`, one org per verifier,
headless Playwright, the engine CLI on the public samples S01–S14). The main session ran the checks below, the
feature-matrix, keep-and-reinforce, baseline, quantity, discovered-items, split-package and leftover checks.
Verifier reports with all evidence (screenshots, logs, scripts): `docs/review/_scratch/audit/<id>.md` and
`docs/review/_scratch/audit/<id>/` (git-ignored, local to the audit machine; every gap below repeats the evidence it
needs, so the gaps stand without them).

**Assumptions recorded (no questions to the owner).**
- An item whose acceptance is met but whose code leaves a defect next to it (same purpose, sibling path) is `partial`
  when the item's *why* is not met (A-35), and `done` + a `leftover` gap otherwise (A-21, D-36…).
- A deviation backed by a recorded decision (DEC in BLUEPRINT §3.6 or a D row in `docs/decisions.md`) is acceptable
  and not a gap; every one of the 31 below cites its decision.
- An item whose remaining criterion an owner decision assigned to the owner (C-36 criterion 12, DEC-171) is counted
  `done` with that criterion listed under "Skipped by decision".
- The `@perf` nightly is the check for budgets the blueprint names (B-07, E-30b, E-33, D-55): a budget that fails on
  GitHub's runner is unmet, whatever the review machine measured.
- C-31…C-33 were checked by two verifiers; where they differed (C-32) the stricter finding is used.
- Severities follow the brief: critical = a wrong quantity reaching a client silently, a security hole, data loss;
  high = a main flow or a high-severity item's acceptance unmet, or a shared-service denial of service;
  medium = a criterion unmet with a workaround; low = docs, polish, a missing test of a working feature.

---

## 1. Summary

**Verdict: the blueprint is substantially delivered — no item is missing, no quantity regressed — with 3 high gaps to
close before the QA run.** Of 248 items, 182 are done and 31 deviate by recorded, acceptable decisions (213 = 86 %
meet the plan); 6 are skipped by owner decisions. 29 items need work (20 partial, 7 untested, 2 regressed), plus
leftovers found beside done items. Every quantity check is green: `verify-quantities --strict` 33 OK, and
`compare-baseline` 0 differences in 50 runs (34 engine, 16 stack). The engine is sound; the gaps are in the perf gates of very large sheets and
models, two security paths next to finished items (an unbounded regex, a dead denied-access audit), an MFA bypass
through SSO, notification and decision wording, and missing tests.

**Items by status and phase** (248 items: BLUEPRINT §4 headings, incl. the split items C-36b, C-58b, D-06b, D-35b,
D-41b, D-42b, E-24b, E-30b, E-42b):

| Phase | Items | done | deviated (acceptable) | partial | untested | regressed | missing | skipped (decided) |
|---|---|---|---|---|---|---|---|---|
| A correctness and safety | 46 | 36 | 8 | 1 | 1 | 0 | 0 | 0 |
| B architecture and tests | 24 | 19 | 4 | 0 | 0 | 1 | 0 | 0 |
| C UX, design and flows | 61 | 48 | 3 | 6 | 3 | 1 | 0 | 0 |
| D features | 67 | 43 | 11 | 4 | 3 | 0 | 0 | 6 |
| E consolidation | 50 | 36 | 5 | 9 | 0 | 0 | 0 | 0 |
| **Total** | **248** | **182** | **31** | **20** | **7** | **2** | **0** | **6** |

**Gaps by type and severity** (46 gaps; several items share a gap, several leftovers sit on done items):

| Type | critical | high | medium | low | total |
|---|---|---|---|---|---|
| partial | 0 | 2 | 9 | 10 | 21 |
| missing | 0 | 0 | 0 | 0 | 0 |
| deviated | 0 | 0 | 0 | 0 | 0 |
| regressed | 0 | 1 | 1 | 0 | 2 |
| untested | 0 | 0 | 0 | 6 | 6 |
| leftover | 0 | 0 | 0 | 17 | 17 |
| **total** | **0** | **3** | **10** | **33** | **46** |

**Items that need work** (29; their status, and the gaps that close them):

| Item | Title | Status | Gap(s) |
|---|---|---|---|
| A-35 | User regexes run on RE2 with caps; draft previews need edit rights | partial | G-001 |
| A-44 | Project default presets: pickers, "newer version" badge, move to latest, archived-default warning | untested | G-015 |
| B-19 | Server-side grouping and windowing above a threshold | regressed | G-003 |
| C-14 | The Changes tab for everyone who can view the BoQ (refines P54 Q44 — owner to confirm) | untested | G-016 |
| C-18 | Decisions page in human sentences | partial | G-010 |
| C-32 | New members see who to ask, not "Create your first project"; an org setting for who may create projects | untested | G-017 |
| C-43 | Billing page: "Free" for free, every enforced limit, units | regressed | G-008 |
| C-49 | Notifications and emails say what happened to what; the model-ready email is sent | partial | G-009 |
| C-51 | Project activity names its subject | partial | G-019 |
| C-52 | A Tooltip component and visible reasons for disabled actions | partial | G-018 |
| C-53 | One primary per screen; one checkbox look; inputs at control height | partial | G-020 |
| C-55 | Viewer colours from the design tokens; a dark-mode viewer | partial | G-021 |
| C-58b | The rest of the microcopy pass: the preset name, glossary tooltips | untested | G-018 |
| D-09 | Imperial output | untested | G-022 |
| D-11 | In-product help, a short guide and a support contact | untested | G-023 |
| D-43 | Infrastructure parts get a location; terrain and planting measured by area/volume | partial | G-013 |
| D-47 | MFA for users and platform admins | partial | G-007 |
| D-49 | Audit rows for failed permission checks | partial | G-002 |
| D-54 | Viewer filter bar shared with the sheet: class, type, material, "changed since" | untested | G-024 |
| D-55 | Viewer at scale: merged meshes, id-buffer picking, large "Show in 3D" | partial | G-006, G-044 |
| E-06 | Building measures: the envelope per height band, one slab outline per storey | partial | G-029 |
| E-15 | Structured parameters for log and trace texts | partial | G-011 |
| E-30b | The server-grouped sheet II: moves, bulk ticks, positions, the 3D filter; paged Changes and edits import | partial | G-003, G-004 |
| E-33 | The BoQ workspace: search under 100 ms, room in the bundle | partial | G-005 |
| E-34 | Accessibility: column widths by keyboard, grid roles, a read-only Library, a steady axe sweep | partial | G-026 |
| E-37 | Small app fixes: one debounce hook, excluded lines on the share sheet, browser and system on sessions | partial | G-025 |
| E-44 | The nightly API budget measured on GitHub's runners | partial | G-027 |
| E-46 | Questions the firm's settings answered are listed, and a project can change them | partial | G-012 |
| E-47 | TF-159 waits for the save before reading the overrides | partial | G-028 |

**Checks run (Phase 0)** — machine: Windows 11, Docker stack from `npm run local:up` at `25840e6c`.

| Check | Result | Source |
|---|---|---|
| `bash docs/review/tools/fetch-samples.sh` | 14/14 present, SHA-256 verified | local |
| `python docs/review/tools/make-edge-cases.py` (new, this audit) | 5 derived edge-case files (`.ifczip`, empty, renamed, fake zip, two-file zip); reproducible | local |
| `npm run typecheck`, `npm run lint` | green | local |
| `npm run test:app` | 760 tests: 759 passed; 1 failed only by its 30 s timeout under load (`rule-set-editor.test.tsx`, 41–47 s while Docker built and ten verifiers ran), 11/11 on the re-run on a quiet machine (G-046) | local |
| `npm run test:engine` (incl. Duplex acceptance) | 842 tests: 837 passed, 3 skipped (LibreOffice, no `soffice` locally), 2 failed only on wall-clock limits under load (`test_diff` 10.4 s > 5 s, `test_user_regex` 55 ms > 50 ms), both green on the quiet re-run (G-046); Duplex acceptance green | local |
| `npm run build:app`, `bundle:check` | green on `25840e6c` (largest route 364 KiB of 400) | CI 46749350153 "Typecheck and build" |
| `npm run api:lint`, `api:check`, codegen drift | green on `25840e6c` | CI 46749350153 "Contract" |
| `mvn -f services/api/pom.xml verify` with every native suite (`BOQLET_NATIVE_SCENARIOS`, `BOQLET_BROWSER_SMOKE`, queue, resilience) | green on `25840e6c` | CI 46749350153 "Core API, PostgreSQL workers and HTTP contract" (not re-run locally: the same commit, and the machine was shared with ten verifiers, DEC-07) |
| Engine tests on Python 3.10, 3.12, 3.13; CI `verify-quantities --strict` and compare subset (S01–S05, S09) | green on `25840e6c` | CI 46749350153 |
| Exported workbooks in LibreOffice (`pytest -m libreoffice`, needs `soffice`) | green on `25840e6c` (3 passed) | CI 46749350153 |
| Local stack (`local:up` + `local:check`), previous release's API on the current schema, dependency audit | green on `25840e6c` | CI 46749350153 |
| `docs/review/tools/verify-quantities --strict` | **33 OK, exit 0** | local |
| `docs/review/tools/compare-baseline` (full default run, both layers) | **0 differences** in 50 runs (34 engine incl. S06, S10, F01, F02; 16 stack), exit 0 — run `20261202-091615`, stack layer on the images `local:up` built from `25840e6c` | local |
| `npm run local:suites` (targeted: permissions, versions-roles, sheet, library-publish, uploads, versions, shares, isolation, projects, library, edits-import, setup, account-data, scim, models) | green (≈ 3,600 tests across the verifiers' runs) | local |
| `@perf` browser specs (`BOQLET_BROWSER_PERF`) and API budgets | **UI job red**, API job green — nightly 46832066121 dispatched on `25840e6c` for this audit (the previous nightly 46724839921 on 487a20c9 was red too): search typing 200 ms > 100 (G-005), 25k change report 3,428 ms > 2,000 and group tick (G-004), 25k line detail (G-003), 200k viewer pick 760 ms > 100 and no hit (G-006) | CI nightly |
| `python docs/review/tools/check-blueprint.py` | OK | local |
| Keep-and-reinforce probes (`docs/review/_scratch/audit/k-sweep.mjs`) | K1 62/71 foreign-id calls 404, the rest 405/400 or a shared system preset, no data of another org; K2 `unknown_field`; K3 `HttpOnly; SameSite=Lax` (+`Secure` off only by `BOQLET_SECURE_COOKIE=false` locally), foreign Origin 403, `/admin` 404, throttle 429 + `Retry-After`; K24 `noindex` | local |

---

## 2. Verified done

Every acceptance criterion met, the tests exist and pass, the behaviour confirmed in the app, the CLI or the API.
Evidence is the verifier's (id in brackets). Not worked on by `/fix-gaps`; a leftover found next to a done item is a
separate gap and names the item as its source.

| Item | Title | Evidence |
|---|---|---|
| A-01 | Area sources include `BaseQuantities.GrossArea`; never derive an area from a contradicted volume | S09.json: "Slab, Floor-Grnd-Susp…" 146.2 m2, "Slab, Simple floor" 80.26 m2; `quantity_sources.json` generic `BaseQuantities` twins … (a1) |
| A-02 | Unit-scale guard: a reported quantity 10^±3 / 10^±6 off the closed mesh is an exporter unit error | S09 both `contradiction:volume:IfcSlab:*` questions `suggestion=geometry`, `unitError=true`, `scale=1000`, geometry 68.71 / 13.24 m3 used … (a1) |
| A-03 | Slab area cross-check and quantity-set sanity (NetArea > GrossArea, thickness from the thin axis) | S08 pile cap "3800 x 3800" slab 14.44 m2, edge formwork 15.2 m2; S08 slab sum 413.27 m2 (= volume ÷ thickness, PROGRESS); S07 Pad 2 436.76 … (a1) |
| A-04 | Contradictions: a block threshold, a plausibility-based recommendation, thresholds as settings | S07 landing thickness `blocking sugg=geometry` (6.0 vs 0.294), S08 3800 cap thickness `blocking sugg=geometry`; S05 party wall both optional … (a1) |
| A-05 | Partially measured lines and lines fed by an open contradiction are flagged | S09 "Wall, Wall-Ext…" `toConfirm {measured:2, elements:3}`; S09.xlsx row 19 fill FFF2CC, H19 "To confirm: 2 of 3 elements measured…" … (a1) |
| A-06 | Quantity-changing decisions are counted and visible on the line | Stack run 01a235ac…: `stats.decisionsApplied` 2; party-wall line detail (`/runs/{id}/lines/by-key`) names both questions with `by` "Audit a1 User" and `at` … (a1) |
| A-08 | Warn on an unhosted door or window in any model | `test_the_duplex_v2_window_without_a_host_is_named_with_the_nearest_wall`, v1 none (pass); S07 4 `unhosted_opening`, each naming its nearest wall (a1) |
| A-09 | Wall area from the measured faces; volume ÷ thickness becomes a cross-check | S05 "Party Wall…" 78.83 m2; verify rows S05-partywall-area/-line have no `known` (hand 78.834); notched-wall tests and Duplex `HAND_BOQ` pass (DEC-87 gate) (a1) |
| A-10 | Formwork to footings from the measured vertical faces | S04 "Formwork to sides of foundations" 15.15 m2; S05 36.19 m2 from `vertical_face_area` per footing (ends included); pad/ring/strip tests pass (a1) |
| A-11 | Finishes follow the wall opening rule and measure their own face | S05 default paint 712.66 (262.31 + 231.57 + 157.67 + 61.11, E-09 split); tweaked 720.12 (external 269.77 vs 262.31); 0.8 / 1.5 m2 opening test passes (a1) |
| A-13 | Slab-edge formwork: outer perimeter and opening perimeter as separate measured fields | `as-modelled.json:277-285` choices on `perimeter_outer` / `perimeter_openings`; `test_edge_formwork_choices_do_what_they_say` passes (a1) |
| A-15 | Roof area from the closed mesh when there is no layer set | S09 "Roof, Roof_Flat-4Felt…" 116.92 m2 (verify row S09-roof-area `up_true`); roof tests pass (a1) |
| A-16 | Proxies are not billed by default; they become unmatched questions | S07: no "Unclassified object" line, 25 `unmatched:IfcBuildingElementProxy:*` questions, `unmatchedElements` 69; S03 chimney + sand bedding unmatched … (a1) |
| A-17 | Steel mass from the member's cut/body length | S05 W310X60 element `2OrWItJ6zAwBNp0OUxK_l8` 0.445278 t from `PSet_Revit_Structural.Cut Length` 7.4213; line 0.89 t; Duplex test passes (a1) |
| A-18 | Same-GlobalId copies that disagree raise a `duplicate_conflict` question | F01: 15 `duplicate_conflict:*`, 2 blocking (`1cCK8nA61FduUezO75i8dB`, `0NWseyvsH7_gBW225aGtuD`), `suggestion=structure`; CL_W1 455.49 m2 (structure copy) … (a1) |
| A-19 | Overlap questions block by default, so "complete" can't hide a double count | `overlapBlocking` default true (engine.md:195,326); `test_overlap_question_and_answer` / `…_inform_when_the_setting_is_off` pass; scenario … (a1) |
| A-20 | `double_count` warning when an element feeds two item rules of the same family without a claim | `test_two_catch_all_item_rules_without_claims_warn` and the invariant test pass; 0 `double_count` warnings on S01, S03, S04, S05 (default, tweaked, standard), S07, S08 … (a1) |
| A-21 | Wall codes: `IsExternal` fallback and no real code as a catch-all | S01, S09 external walls D.01; S04 / S03 outer walls D.01; catch-all → Z.99; `code_check` on the Duplex party wall; `test_classify_walls.py` passes … (a1) |
| A-22 | Non-ASCII string literals in expressions are decoded correctly | `expr.py:54-61` explicit escape table; probe: `CONTAINS(name,"béton")` on "Béton armé" → True, `"漢字 ü é \" \\"` decodes exactly (`a2/expr_probe.py`) … (a2) |
| A-23 | One step-rounding helper for FLOOR, CEIL, ROUND and rule rounding | `expr.step_round` (`expr.py:314`) used by FLOOR/CEIL/ROUND and `rules.py:701`; probe: FLOOR(0.3,0.1)=0.3, FLOOR(4.35,0.05)=4.35, CEIL(0.3,0.1)=0.3 … (a2) |
| A-25 | Per-part `missing` questions have unique ids; data-caused ingest failures are not retryable | one question per rule×element + pipeline merge (`pipeline.py` "BR-04" block); Java `JobDispatcher.ingestionFailure` → `result_invalid`, retryable false … (a2) |
| A-26 | Which name fields block is decided from the parsed expressions, not a regex over JSON | `rules.referenced_fields`; label repro → `set()` (`test_names.py:68`); passes (a2) |
| A-28 | One unit registry with dimensions; unknown or wrong-dimension units are refused | live `/presets/check`: cm on area, l on length, furlong refused with the allowed units named; cm2 on area ok (`a2/probe-check.mjs`); `test_units.py` passes (a2) |
| A-29 | Mass quantities and property-level units are converted | `test_parse_units.py` (g/lb → kg, own `Unit`, plane angles) passes (a2) |
| A-30 | Excel edits import parses numbers with the org's number format | `parse_number` probe: "1,234" → 1234 under `1,234.5`, 1.234 under `1.234,5`, refused without a format / under point+narrow space … (a2) |
| A-31 | Unnamed and duplicate property/quantity sets normalised; the CLI runs the same path as the worker | CLI on S12: result, 5 lines (same as the stack per PROGRESS), `pset_renamed` check present; `test_parse_sets.py` (fixture + CLI-vs-worker on the Duplex) passes … (a2) |
| A-32 | Specific parse error codes for truncated files and files without a project | live upload S13 → version failed `truncated_file` "line 16,216 (byte 1,000,000)", S14 → `not_ifc`; `test_worker.py:198`; scenario `model-lifecycle.test.ts:164` … (a2) |
| A-33 | S10 resolves "0 of 0 distinct names": find why names never reach the names stage | baseline engine S10-default: needs_input, 114 questions (111 name questions); `docs/testing/engine-validation.md:177` explanation; `test_flattened_sets.py` fixture passes (a2) |
| A-34 | The Excel rule-chain label shows preset names/slugs, never a version id | live export of an org rule set: BoQ!A2 "Rules: Audit A2 rules v1 → As modelled v2", Inputs "Rule set chain" same (`a2/a41-newrun.xlsx`); `test_export_xlsx.py:180` passes (a2) |
| A-37 | One generic 404 for any inaccessible resource | live, second org: project, BoQ, revision, run, run lines, share-links, org preset, preset version … (a2) |
| A-39 | Archived BoQs can't be shared through the API; the permission hint is correct | live: pinned and latest_issued → `409 boq_archived`, edit of an existing link 409, revoke 204, `currentRevision.permissions.share` false (`a2/probe-a39*.mjs`) … (a2) |
| A-40 | Browser multipart upload for models over 100 MiB, with per-part retry and resume | `uploads.test.ts` live: 101 MiB, seven parts, URLs renewed, parses (101 s); `upload.test.ts` slicer/retry/resume 45-test run green … (a2) |
| A-41 | The sheet's Excel never silently exports a stale run; export names carry the run | browser: dialog "The last run doesn't include your latest changes … Export the last run / Generate and export" (`a2/03-export-dialog.png`) … (a2) |
| A-42 | Admin plan editor: the watermark feature is shown the right way round | admin editor, Free plan: "Watermark on exports ☑ On", Share links "Included" (`a2/10-admin-free-plan.png`); `limits.test.ts:34` green (a2) |
| A-45 | One explicit default per preset kind; draft saves never change it | V25 migration + unique index `presets_one_default_rule_set`; library page shows Star separate from "Default for new projects" (`a2/05-library-preset.png`) … (a2) |
| A-46 | With approval required, people who can't approve share only saved versions | `versions.test.ts` "A-46 sharing under approval" 2/2 live green; `BoqAccess.java:105-125` codes `approval_required_for_share` / `saved_versions_only` (a2) |
| B-01 | Engine result invariants checked on every result | `engine/ifc_boq/invariants.py` (hard: dup question ids / line keys always raise; soft: stats, line = sum of shares, unwarned double count → raise in strict … (b) |
| B-02 | Property-based tests for the evaluator and breakdowns; an adversarial IFC corpus in the engine tests | `test_properties.py` 9 properties, 23.8 s wall incl. collection (slowest 3.1 s) < 60 s; `fixtures/adversarial/` 7 files + `expected.json` … (b) |
| B-03 | Independent oracles: Duplex hand values from geometry, unit assertions, tests that can fail | `HAND_BOQ` wall rows written as axis × height − openings (`test_duplex.py:25-60`), `independent/duplex_walls.py` + `test_independent_walls.py` (incl … (b) |
| B-04 | `verify-quantities` and a fast compare-baseline subset as CI gates | `ci.yml:121-131`; CI log (3.12 leg): fetch-samples SHA-verified (cache hit), `verify-quantities --strict` "OK 28", compare 6 runs "0 difference(s)" … (b) |
| B-05 | Shared contract and scenario suites runnable against the local stack | `npm run local:suites -- --filter permissions,versions-roles,sheet`: 3 files, **1,762 passed**, exit 0 (`b/suites.log`) (b) |
| B-06 | Browser coverage restored: Library editors, viewer, notifications, admin, wizard, axe and pseudo-locale | `e2e-java/sweep.spec.ts` (axe serious/critical vs `axe-known.json`, now empty; `en-XA` + 2nd locale on core screens); `areas.spec.ts` (notifications, viewer, 2× library … (b) |
| B-07 | UI performance gate and the F08-AC4 timing | `e2e-java/perf.spec.ts` budgets (`:21`), median of 3, nightly job `nightly.yml`; budgets in `nfr.md:48-50`; the job fails when exceeded (nightlies 46252274900 … (b) |
| B-08 | `NativeWorkerTest` tolerant of load | `BOQLET_TEST_TIME_FACTOR` (`NativeWorkerTest.java:76-89`, CI sets 2), smoke limit 5 min + 2 min/spec (`:96-101`), timeout-only retry (`tests/vitest.config.ts:14` … (b) |
| B-10 | Static analysis: ruff and mypy on the engine, Error Prone or SpotBugs on Java, stricter app TypeScript | `pyproject.toml` ruff + strict mypy (baseline since burned down, E-42/E-42b: "no module has an override"); CI log "Success: no issues found in 45 source files" … (b) |
| B-11 | Exported workbooks verified in LibreOffice in CI | CI job `workbooks` (`ci.yml:133-157`, `BOQLET_REQUIRE_LIBREOFFICE=1`): "3 passed" in `test_export_libreoffice.py` (recalculated totals, version + change report … (b) |
| B-12 | One definition of a group subtotal | `fixtures/subtotals.json` read by `model.test.ts:74` (46 passed locally), `test_export_xlsx.py:220-223` (passed locally), `GroupSubtotalTest` (17 tests, CI green) … (b) |
| B-13 | Item-text preview and slot rename go through the engine | rpc ops `item-text-sample`, `rename-param` (`rpc.py:21,135`), Java `Library.java:264`, app `api/hooks/item-texts.ts` (`useItemTextSample`, `renamePresetParam`) … (b) |
| B-14 | Reviewer eligibility comes from the API | `GET /revisions/{id}/reviewer-candidates` (openapi:2151), `useReviewerCandidates` in `version-dialogs.tsx` … (b) |
| B-15 | One job-polling hook, one CSV writer, the app reads the unit registry | `api/jobs.ts` `waitForJob` used by diffs/exports/library/edits-import (+ `jobs.test.ts`); `http/Csv.java` used by Export/Admin controllers (+ `CsvTest`, CI) … (b) |
| B-16 | Legacy OIDC/Keycloak path removed (owner to confirm) | B-16 itself did the declined variant (D110); removal followed in E-24/E-24b: no `OidcConfiguration`, `IdentityFilter`, `ProviderSessionRevocations`, `keycloak.tsx` … (b) |
| B-17 | Spec corrections that need no code | design-system.md "built / not built" lists (`:45-82`), `select.tsx` deleted, overview O1/O3 "accuracy not yet validated" (`overview.md:57,59`) … (b) |
| B-20 | No N+1 queries in BoQ and revision views | `BoqAccess.Loads` (`BoqAccess.java:250`); `NativeWorkerTest.verifyListQueries` with `QueryCounter`: CI log "[b-20] statements to list 3 BoQs: 19, 10 BoQs: 19" … (b) |
| B-21 | One 429 code with `Retry-After` everywhere | Live: throwaway account `audit-b-throttle@example.test`, 12 wrong passwords → 401, 13th → `429 auth_throttled`, `Retry-After: 712`, `details.retryAfterSeconds: 712` … (b) |
| B-24 | Spatial index for the overlap check | `geometry.box_pairs` uniform grid (`geometry.py:490`); `test_federation_index.py` (same pairs/order as the sweep on random sets, Duplex pairs … (b) |
| C-01 | Full-height BoQ workspace: sticky top bar, one-line header, grid fills the rest | 1440×900: grid at y=221, **20 rows** in view (notice collapsed, hint dismissed), document height = 900 = viewport … (c1) |
| C-02 | An always-visible status gutter replaces the hidden Source column | No `[data-column=source]`. Every flagged/derived line has a `status-mark` in view with an aria-label ("To confirm", "Derived" … (c1) |
| C-03 | Line detail as a resizable drawer over the 3D pane; descriptions keep their width | 1440 with the model and a detail open: Description **347 px** (≥ 320), page 900 = viewport, drawer 357 px over the model (`ws-1440-detail.png`) … (c1) |
| C-04 | Keyboard: no focus jump on load, a "Skip to the sheet" link, visible separator focus, one Tab stop per toolbar | `next dev`: focus = body after load; Tab, Tab lands on `skip-to-sheet`, Enter puts focus on `sheet-grid`; the split handle shows a 2px+4px ring; 2 `role=toolbar` … (c1) |
| C-05 | While the first run is in progress the sheet shows a skeleton, not "Generate the BoQ" | `SheetPlaceholder` (`features/boq-sheet/first-run.tsx`) is used by the BoQ page while `headerState=active` with no finished run; unit `first-run.test.tsx` passes … (c1) |
| C-06 | Sortable headers, density switch, column resize and a "Wrap text" (three-line clamp) toggle | Live: `aria-sort` none → descending after 2 clicks; row height 28 (compact) / 36 (comfortable); "Wrap text" gives 16 `line-clamp-3` spans; 5 resize handles … (c1) |
| C-07 | Group the sheet by storey or by "measured as" without a classification | Group-by offers ACME cost codes, `~storey` Storey, `~rule` Measured as, No grouping. A `groupBy:"~storey"` export has subtotals per storey (T/FDN, Level 1, Level 2 … (c1) |
| C-08 | Pending edits and answers: a clear "apply" state, never a mystery | Live: "1 edit and 1 answer not applied yet. Apply now (generate again)". The expanded list names the edited line and "1 answer to questions, by Audit c1 User" … (c1) |
| C-09 | Command palette and global search (⌘K / Ctrl+K) | Live: "duplex q" finds "Duplex quantities in Duplex (sample)"; "members" finds "Settings: members"; "excel" finds the in-BoQ action (`c09-palette-*.png`) … (c1) |
| C-10 | "How it is calculated" shows each element's measured inputs and where they came from | Live detail for the Duplex foundation wall element 140479 reads "Net area 11 m² · mean of its two measured faces · Net volume 4.587 m³ · from PSet_Revit_Dimensions.Volume … (c1) |
| C-11 | Line-detail numbers rounded and with units | No number with ≥ 4 decimals in the detail text; shares read "21.729 m²". One leftover (low, below): a setting label "m3 from wall thickness" comes from preset data. (c1) |
| C-12 | Change summary counts what it hides | `changes-tab.tsx:136-197` shows "n under x % hidden · Show"; `model.test.ts` passes. Live compare: "Lines changed 2" with 2 rows listed … (c1) |
| C-13 | The review screen shows who made each edit and when | `review-tab.tsx:109-141` `EditEntry` with `editedBy`; `review-tab.test.tsx` passes. Not observable live: the Free plan has `approvalWorkflow:false`. (c1) |
| C-15 | Questions in plain words, with their effect | Live: "the file gives the volume as 2.011 m³; the geometry measures 2.856 m³ (+42%)… Which should we use? — 1 element", "Affects Wall, Party Wall… (78.83 m²) … (c1) |
| C-16 | Name questions can always be answered: synonyms, "Not relevant", suggestions from IFC data | Engine `test_questions.py` (aliases, placeholders, candidates) and `test_names.py` pass; the seed has `unspecified` and aliases … (c1) |
| C-17 | Answer dialog: who answered before, which BoQs it affects, and a notice when replacing a colleague's answer | Scenario `questions.test.ts` (C-17 rows), e2e `replace-warning.spec.ts`, unit `answer-flow.test.ts` (passes). The banner names who answered (live, see C-08) … (c1) |
| C-19 | Questions filtered and grouped by model | `Question.modelIds` (federated only, DEC-145); `test_federation.py` and the questions `model.test.ts` pass. Not observed live (would need an S07+S08 federation). (c1) |
| C-20 | One status line: "complete", what's left to check, and accurate badge text | Live header: "COMPLETE · 5 lines to confirm · 3 optional questions"; the Questions badge's accessible text is "3 optional questions, none blocking" … (c1) |
| C-22 | "Issue" and "Working" export profiles | Issue workbook: Cover (Firm, Project, Bill, Version, Status, readable date "December 2, 2026", Grouping) + BoQ + veryHidden `_boqlet`; row 2 has no ids … (c1) |
| C-24 | Split lines get distinguishing descriptions | The Duplex Lines sheet has no shared (rule, description) pair, e.g. "Edge formwork to slabs, 127mm…" vs "…150mm…" and "Paint… … (c1) |
| C-25 | Share page line detail: readable setting names, model names, correct element counts | Signed-out share: settings read "Wall unit", "Lines per storey"…; no raw slot ids; elements named with "Ifc2x3_Duplex_Architecture.ifc"; formula in words only … (c1) |
| C-26 | Share sheet: line numbers, status marks with a legend, phone-safe cells, virtualised | No. column (A.01.1…), status marks with a one-line legend, "— To confirm" on flagged lines (`c26-share-1440.png`) … (c1) |
| C-27 | Share page header per the guidelines; watermark kept off the detail; "show edits" option | Header: Poster block + wordmark + display title; WORKING as a note above the sheet. With `editMarks:false`: "123.45", no "Edited" … (c1) |
| C-28 | Setting a password signs you in; validation is inline | Fresh `local:user` link: "For audit-c1-1@example.test", form `noValidate`, the counter reads "12 / 15 characters…" while typing … (c1) |
| C-29 | Onboarding: country and currency pickers; "web address" derived from the name | Empty name: "localhost:3000/…" (no "000"); the name gives "localhost:3000/cleo-audit-partners" with "Change"; the country is a combobox … (c1) |
| C-30 | Invite colleagues during onboarding (or don't promise it) | Free: step 1 reads "You can invite colleagues from Settings › Members when your plan allows." (live). The Team path is in e2e `orgs.spec.ts:84` (CI) … (c1) |
| C-31 | Joining from an invitation in one step | Code: `invite/[token]/page.tsx:89` shows `JoinForm` when `hasAccount===false`; the email reads "<inviter> invited you to join <org> on boqlet as <role>." (`EmailDelivery … (c1) |
| C-33 | The sign-in splash honours reduced motion | Live sign-in with `reducedMotion:'reduce'`: the splash was in the DOM **322 ms**; without reduced motion, 4.1 s (`splash2.mjs`). Unit `splash.test.tsx`. DEC-160. (c1) |
| C-34 | The sample Duplex exists from org creation and is offered everywhere; its decisions are honest | Org made through the UI (`audit-c2-5`) has "Duplex (sample)" on its first dashboard (`c2/one-2-dashboard.png`); decision by "boqlet sample" with a note … (c2) |
| C-35 | Wizard: one click for the suggested setup, choices only, no embedded editors | One click → dashboard 0.9 s; org create → dashboard 5.9 s (`c2/oneclick.txt`); "Make it ours": 11 screens, 0 textareas, "FORMULAS (5)" closed, % inputs … (c2) |
| C-36 | Wizard as specified: names worth asking, suggested codes, "in progress by", "start separately" | Names step on the sample: "No name in this model needs an answer" (`c2/wiz-5-names.png`); scenario "a second admin opens the same drafts … or starts separately" green … (c2) |
| C-37 | Wizard and sign-in in the poster language | "NO. 01 — HOW YOU MEASURE", poster, one dimension-line progress "Step 1 of 4 · screen 1 of 11" (`c2/wiz-3-measure-1.png`); sign-in has its poster (`c2/c37-signin.png` … (c2) |
| C-38 | One drop zone: drop IFC files, get models and versions; `.ifczip` accepted | Drop zone, `accept=.ifc,.ifczip`; S01+S02 at once → two models, "Uploaded; processing starts", both ready (`c2/c38-3-two.png`); overview upload CTA … (c2) |
| C-39 | Failed uploads have a reason and a next step; failed versions are visible and removable | S13 → "The file is cut short…" + "Upload a different file" / "Remove this version" (`c2/c39-2-s13.png`); list "v2 failed — file cut short" (`c2/ax1440-5.png`) … (c2) |
| C-40 | File sizes and the size limit said plainly | S10 drop on Free → "This file is 65.1 MB; your plan allows files up to 50 MB." (`c2/c40-1-s10.png`); S14 size "74 B" (`c2/c39b.txt`) … (c2) |
| C-41 | Model page: one plain summary, then the technical checks | One header row (title · READY · View in 3D · Generate a BoQ), "Usable: 4 checks may affect quantities. Show", plain class names + IFC name, "Technical checks" closed … (c2) |
| C-42 | Example presets hidden from customers; "Examples" and "Advanced" in the Library | V27 flags the 8 presets (DB query); Library "EXAMPLES (4)" closed, "ADVANCED" before Federation/Resolution (`c2/mine-9.png`); new-project pickers: As modelled … (c2) |
| C-44 | Limits shown before the wall: quota next to actions, reasons, archive in the dialog | Members: "All 1 seats of your plan are in use…", invite disabled (`c2/mine2.txt`); new project: "All 1 active projects … Archive a project…" … (c2) |
| C-45 | Imperial says "output is metric for now" | Every unit choice carries `common.metricOnly`, now "Quantities are shown and exported in imperial units…" since D-09 (its acceptance: "C-45 note removed") … (c2) |
| C-46 | A suspended org sees a read-only banner and no write buttons | Banner on every page, no create/upload/generate/edit/invite/save enabled on 12 pages incl. the sheet (`c2/c46.txt`, `c2/c46b.txt`, `c2/c46-1.png`) … (c2) |
| C-47 | Breadcrumbs and specific page titles | Distinct titles on all pages visited (e.g. "v1 · Duplex architecture · Duplex (sample) · boqlet", "New project · Audit c2 · boqlet") … (c2) |
| C-48 | Account and Notifications inside the app shell | Both inside the org shell with the left nav (`c2/mine-10.png`, `c2/mine-11.png`); axe: none serious/critical on both (c2) |
| C-50 | Dashboard: project cards with BoQ state; "Needs you" links named by their subject | "BoQs 1 / Questions 3 (0 blocking)" = the BoQ tab's "QUESTIONS 3"; label/value rows; Needs-you title names the subject (`c2/c39-4-needsyou.png`) … (c2) |
| C-54 | One `StatusTag` with one vocabulary | `status-tag.tsx` used by questions, header, share, decisions, BoQ list, admin; `status-tag.test.ts` green (c2) |
| C-56 | Axe findings fixed and the 390 px chrome made to fit | `axe-known.json` empty; 0 serious/critical on 17 screens; 390 px: dashboard, sheet, questions, Library scrollWidth = 390 (`c2/ax390*.txt`) … (c2) |
| C-57 | Long lists virtualised: Log, Decisions, Activity, Audit | Log tab page 1,037 px high (review: 13,034) (`c2/mine2-8.png`); `VirtualRows` in log, audit, decisions, activity; `virtual-rows.test.tsx` green (c2) |
| C-58 | One microcopy pass over Library, wizard and sheet | "Leave it", "Clone", "Family" gone from messages; "Make a copy", "Measured as", "Dismiss" in use; "Address" left only as a project's postal address (c2) |
| C-59 | Presence avatars tell people apart | `presence.test.ts` ("ErE"/"EzE", stable colour) green; not seen in the app (needs two people with colliding initials) (c2) |
| D-02 | Concrete frame items: columns and beams in m³ with formwork and a rebar estimate | CLI S08: `columns-concrete` "450 x 450mm" 0.61 m³ (element 0.6075, Qto GrossVolume), `formwork-columns` 5.4 m² (vertical faces) … (d1) |
| D-05 | Building gross volume from the envelope | CLI S05: `gross_volume` 1011.42 (hand 1,011.4, test_gross_volume DUPLEX_HAND), log "building: gross_volume = the outline of 16 external wall(s) over their height bands … (d1) |
| D-06 | Names at scale: per-language seeds and a bSDD lookup | presets/dictionaries seed-nl/-de/-fr/-sr; ProjectPresets.java:49 locale → seed; baseline engine S07-default 5 blocking names (was 61/51) … (d1) |
| D-07 | AI name suggestions with confirmation | Same endpoint/chips; `NameSuggester` is an HTTP contract the operator implements (D154); NameProposalsTest:149-176 (unconfigured, gets only name + term list) … (d1) |
| D-08 | UI languages beyond English; emails follow the UI locale; engine log messages translatable | `apps/app/messages/sr` (26 namespaces); live sr dashboard (d1/d08-sr-dashboard.png: "Početna strana (d1) |
| D-10 | Terms and privacy pages, acceptance at sign-up | Live: `/terms`, `/privacy` placeholders (d1/d10-terms.png, d10-privacy.png); sign-up form checkbox (d10-signup.png) … (d1) |
| D-12 | Bot protection measured on the server | NativeAuthController.java:43-72 signed `formToken`, server fill time; `HumanCheck` pluggable (stub) … (d1) |
| D-13 | Sessions: the takeover prompt names the place; configurable idle expiry | Live: API session with Chrome/Windows UA → browser prompt "You're signed in on Chrome on Windows, last active 1 second ago…" (d1/d13-takeover-chrome.png) … (d1) |
| D-14 | `ownedOrgsPerUser` enforced on ownership transfer | Live (d1/d14d.mjs): Free org (seats override 3) promoting a member who owns a Free org → `402 limit_reached {"limit":"ownedOrgsPerUser","current":1,"max":1,"userId":…}` … (d1) |
| D-16 | Trials and passes from plan configuration, with an expiry job | Admin pass → owner billing `endsAt`, `fallbackPlanId: free`; expiry, 7 d/1 d notices: plans.test.ts:210-270 (test clock) (d1) |
| D-18 | Plan versions (grandfathering) | Live plan `audit-d1-v` v1 → v2 "never": org keeps v1 limits, `planVersion 1`; plans.test.ts:298-360 (d1) |
| D-19 | An upgrade request that reaches the operator | Live: request in `/admin/plan-requests`, admin org page, overview table (bill-admin-overview.png), email to platform admins, owner sees "You asked for…" (d1) |
| D-22 | Usage over time, per member, as CSV; minutes defined as processing time | Live: 12-month `history`, `byMember`, `usage.csv` text/csv; page (bill-d22-usage.png); billing.test.ts:204-257, usage-settings.test.ts (d1) |
| D-23 | Pilot success measures instrumented; funnel in minutes | Live `/admin/measures` 200 (5 measures), funnel "0.4 min" (bill-admin-funnel.png); overview.md:166-180 sources / person check; admin.test.ts:211-253 (d1) |
| D-24 | Consistent answers across projects: conflicts shown, non-name answers promotable as proposals | Live: Dora (A) and Tim (B) answer the same contradiction differently → `otherAnswers` in both projects' decisions and on the run's question … (d2) |
| D-25 | An audit that says what changed: before/after values, answer history, `edits.imported` | Live: owner overwrites Dora's answer → history `[["reported","Audit d2 User",null],["geometry","Dora Two","Audit d2 User"]]`; `decision.set` row `{before:"geometry" … (d2) |
| D-26 | Library editors see where their presets are used, can promote, and read the library audit | Live as Lena (on no project): usage 2 by name (`member:false`), `usedByCount` 2; promotes House A's name answer found via `/orgs/{id}/answers` → version 2 … (d2) |
| D-27 | Optional approval for library publishes | Live: `libraryApproval` on → Lena's publish 409 `library_approval_required`, submit 200, self-approve 403 `four_eyes`, owner approve 200 → published v3 by the owner … (d2) |
| D-28 | Approval policy: only the chosen reviewers, notices to them, strict four-eyes | Live: Dora submits A to Tim → owner (org owner, not chosen) approve 403 `not_chosen_reviewer`; Tim approves 200; Dora notified (`revision.approved`, by Tim Three) … (d2) |
| D-29 | Org policy of allowed presets; "differs from the project default" marks | Live: policy `ruleSet: firm` → every system rule set `allowed:false`; switching A's BoQ to "ACME Ltd house rules" → 409 `preset_not_allowed` with name/kind/allow … (d2) |
| D-30 | A team dashboard and opt-in project-wide "Needs you" | Live: owner `GET /orgs/{id}/team` lists Tim's open review of House B with reviewers and age; member (not a lead) 403 `required: lead` … (d2) |
| D-31 | Teams, bulk staffing and copying members | Live: team "audit-d2 estimating" (estimator) → `members/bulk {teamIds}` adds Dora and Tim as estimators `viaTeam`; copy from House A skips existing members … (d2) |
| D-32 | Model version list: used by, notes, compare summaries, delete | UI: House A's model page lists v1/v2 with notes, "Used by" BoQ links, Archive, tick boxes for compare (`d2/d32-model-versions.png` … (d2) |
| D-34 | Scope rules per model editable | UI: Setup tab "Edit scope" opens "Scope of Architecture … For this BoQ only … Leave out a kind of element…" (`d2/d34-scope-dialog.png`) … (d2) |
| D-35 | Library depth: rebase on latest, unarchive, rename ids across documents, structured version diff, "keep other columns" on import | Subset per DEC-216; rest in D-35b. Unarchive: `library.test.ts:139`; structured diff `structured-diff.ts` + test green … (d2) |
| D-35b | Library depth II: rebase a "Based on it" clone on the latest original; rename ids across documents | `GET/POST /presets/{id}/parent-rebase`, `/rename-id`; scenario `library.test.ts:347` (clone pinned to v1 rebased on v2, per-entry conflict, 403 for members … (d2) |
| D-36 | Stale-edit detection: an edited line whose engine quantity moved is flagged in the sheet | Live: A's partition edited to 117.04 on v1 (engine 106.4, `engineQuantityAtEdit` 106.4) … (d2) |
| D-37 | Measurement aids for work not in the model: lines from other lines, block import, item templates | Engine `test_expr.py`, `test_boq_import.py` passed; scenario `line-edits.test.ts:276` (`line("X") * 0.1` follows X and its edit; 20-line CSV imports) … (d2) |
| D-38 | Client template / previous-BoQ import | Engine `test_codelist_import.py::test_a_client_workbook_becomes_a_classification_a_boq_uses` passed (codes, item texts, units, order reported … (d2) |
| D-39 | Setup wizard "start from your last BoQ" | `POST /orgs/{id}/setup/from-boq` (`SetupFromBoq.java`), wizard option "Or from a BoQ you made" (`setup-wizard.tsx`); scenario `setup.test.ts:65` … (d2) |
| D-40 | Export formats I: a format adapter with CSV, PDF and a dimension sheet | Engine registry renders all: PDF 3 landscape A4 pages (MediaBox 841.89×595.28) for Duplex; CSV `,` / `;` by the firm's decimal (`64,42` with comma format) … (d2) |
| D-41 | Export formats II: GAEB DA XML, ÖNORM A 2063, IfcCostSchedule (after a sourcing check) | `export_ifc_cost.py`: Duplex → IFC4, 1 IfcCostSchedule, 45 IfcCostItem, `ifcopenshell.validate` 0 issues (`d2/s05-ifc-dot.ifc`) … (d2) |
| D-42 | Faces and rooms: recesses from geometry, openings placed on faces, per-face embedded intersection, 2nd-level space boundaries | Engine `test_openings_on_faces.py` (niche + one-sided opening by hand, S07-style opening beside its wall) passed … (d2) |
| D-42b | Faces II: per-face embedded intersection, 2nd-level space boundaries | Engine `test_faces_embedded_boundaries.py` (column on one face reduces only that face; through-wall both; 2nd-level boundaries are the room's faces … (d2) |
| D-45 | Cancellation inside long native calls | `test_worker.py::test_a_cancel_inside_a_long_native_call_frees_the_worker_within_seconds` passed (HTTP worker parse in a child, terminated on cancel … (d2) |
| D-48 | Per-org data export and account deletion | `npm run local:suites -- --suite scenarios --filter account-data`: 5/5 passed (export zip via signed URL with every table + model file + manifest; member 403 … (d3) |
| D-50 | Scoped storage identity for workers | `docker exec boqlet-local-engine-1 env` → only `ENGINE_STORAGE=presigned` (no `AWS_*`); 314 jobs succeeded in the last hour … (d3) |
| D-52 | Coordinate alignment between federated models | `pytest engine/tests/test_federation_alignment.py` 9 passed (10 m offset asked, answered `align` gives the single-model BoQ; id from model pair); D194/DEC-234 … (d3) |
| D-57 | Admin console: ops links, webhook failures and bounces tracked, support inbox and announcements | Live: support message from `audit-d3` reached `/admin/support-messages` with sender and org (`d3/admin.out`); `/admin/health` gives numbers (`billingWebhookFailures: 1` … (d3) |
| D-60 | Pricing module, slice 1: a firm rate library keyed by item code | Module in `com.boqlet.pricing` + `apps/app/src/modules/pricing`; own Flyway location `db/migration-pricing`; core Java names it only in Spring's auto-config list … (d3) |
| D-61 | Pricing module: pricebooks and the firm's estimate (F20) | F20 AC1–AC5 each named in `tests/modules/pricing-estimates.test.ts`; `PricebookImportTest`, `EstimateMathTest`; app `pricing.test.tsx` passed … (d3) |
| D-62 | Pricing module: vendors (F17), including the admin vendors section | F17 AC1–AC3 in `pricing-vendors.test.ts`; `VendorBoundaryTest`, `VendorTokensTest`; admin Vendors section via `admin.sections` (`admin-vendors.tsx`) … (d3) |
| D-63 | Pricing module: offer requests (F11) | F11 AC1–AC5 in `pricing-offers.test.ts`; `OfferMathTest`, `OfferImportTest`; no packages/sealed bids/award (P34) (d3) |
| E-01 | Consolidate the new items into packages; settle the open decisions | 137 N rows, none open; D204–D212 present with alternatives (decisions.md 113, 164–171); DEC-246…256; operator checklist in pilot.md:26; `check-blueprint.py` OK … (e1) |
| E-02 | A reported `Gross*` area is the element's gross area; net is gross less openings | 6bca46bf; measure.py `gross_stated`; `test_reported_quantities.py::test_e02_*` (100 → gross 100, net 96, no question) pass (e1) |
| E-03 | Footing formwork loses the faces that touch another model's elements | 16efbdf7; `federation._footings_across`; `test_federation.py::test_e03_*` pass; F01 unchanged (no S08 footing within 4 cm of S07 solids, D214, recorded) (e1) |
| E-04 | ArchiCAD's English quantity set read and cross-checked (S10) | 46a3280a; `ArchiCADQuantities*` in quantity_sources.json; Area removed (plan area, D215); S10 baseline: 2,362 trace elements cite `ArchiCADQuantities[…].Net Volume` … (e1) |
| E-07 | Imperial output: exact factors, and the display unit on every list of lines | f6fa0d8f; units.ts from 0.3048/0.0254/0.45359237, units.json ft² 10.763910416709722 (= 1/0.3048²); `display` on affected lines, diff snapshots, trace shares … (e1) |
| E-08 | Fewer questions and warnings with one cause; groups answered at once | d308f841 + 9d3e4ec8; baseline: S07 landing 1 blocking question (thickness only), S10 1 `unhosted_opening` warning, S10 1 untyped-proxy question … (e1) |
| E-09 | Line keys carry what the classification map reads | 916b8695 + d45cf47a; no `mixed_line` on paint-walls / wall-layers in any of the 33 engine baselines (remaining ones are ground-slabs / concrete / steel) (e1) |
| E-10 | The trace names every decision and source behind a line | a07c9d43; `test_trace_sources.py` (name/unmatched answers, parts, room_solid, face inputs) pass; F01 baseline: all 11 lines fed by a dup conflict are to confirm … (e1) |
| E-12 | The change report: real causes, a name per pair of runs, print setup | 03b0ba2c; xfail gone from test_diff.py; live: diff of two runs exported as `…_changes_run20261202-072418-20261202-081532.xlsx`; all three sheets landscape … (e1) |
| E-14 | Term labels in every seed language, and in descriptions | 71033846 + 46ab792c; 81 terms × de/fr/nl/sr (test); S05 CLI: 0 descriptions with term ids (e1) |
| E-16 | Richer example item texts | 401088f8; `test_item_texts.py` pass; no `{x}`/None. Leftover: Revit placeholder "fire resistance FireRating" printed in client item texts (N-157; seen in my issue PDF … (e1) |
| E-17 | Storeys in building order | a8eb8dc3; live client sheet grouped by Storey: T/FDN, Level 1, Level 2, Roof, Several storeys; server grouping API `groupBy=~storey`: T/FDN, Level 1, Level 2, Roof … (e1) |
| E-19 | Federation settings drafts checked before publishing | 08346f13; `presets.check` federation branch, FEDERATION in Library.java:28; `local:suites --filter library` 29 passed (e1) |
| E-20 | Parse: in-model intersections paired by box; the kernel's threads as a setting | 5f143a86 + b053cb12; `geometry.box_pairs` used in parse; `BOQLET_KERNEL_THREADS` in environment.md; nfr.md S07 peak 1,589 vs 1,222 MB, S06 60 vs 113–151 s … (e1) |
| E-21 | Client code lists: their own order, and units in the editor | 7aab11f8; live (classification copy): Codes table headers Code, Title, **Unit**, …; 47 `code-unit` cells … (e1) |
| E-22 | The PDF in any script, with Cover and Calculation pages | 4d999c32; live PDF exports: fonts NotoSans-Regular/Bold embedded; "To send, with the calculation" = Cover + 4 BoQ pages + 22 "How every quantity was calculated" pages … (e1) |
| E-23 | The dictionary's unused `flags` field leaves the editor | dbca8d61; live (dictionary copy, Advanced → Values read from names): no Flags field, labels list in `e1/pw2.out`; type keeps `flags` deprecated; tests pass (e1) |
| E-24 | The legacy OIDC/Keycloak sign-in path removed | No `keycloak`/`legacy-identity`/realm file in app, `ops/local`, `ops/pilot` compose (git grep); `apps/app/src/auth/adapters/` has only `native*` … (e2) |
| E-24b | The Java OIDC path removed once the test harness signs in natively | No `OidcConfiguration`/`ProviderSessionRevocations`/`BOQLET_OIDC_*`/`BOQLET_PILOT_EMAILS` in `services/api` or workflows … (e2) |
| E-25 | An admin closes a plan request with a reason | `AdminSupport.closePlanRequest` audited `org.plan_request_closed`; V53 migration; app `plan-requests.tsx:74`, billing page `billing-settings.tsx:182` … (e2) |
| E-26 | Archived model versions; the model list in one query | `Models.java:80-86` (DISTINCT ON), `:317-330` archive; V54; scenario "an archived version is marked for the pickers, its BoQ keeps it and opens … (e2) |
| E-28 | The public share: no version ids, and storey and rule groupings | Live: links with `~storey` and `~rule` created; `GET /public/shares/{t}`, `/lines`, `/lines/by-key`, `/scene` contain 0 UUIDs; `models:[{"model":1,…}]` … (e2) |
| E-29 | bSDD lookup and name suggestions behind a platform switch | DB `platform_settings.bsdd_lookup_allowed/name_suggestions_allowed` default false … (e2) |
| E-30 | Edits and built-in groupings on the server-grouped sheet | `RunReads.java` (`~storey`/`~rule` groupBy), `large-sheet.tsx`; nightly 46832066121 (HEAD): `perf.spec.ts:207` "above the threshold a person edits a quantity … (e2) |
| E-31 | Elements and lines in the command palette's search | Live: `GET /orgs/{org}/search?q=2O2Fr$t4X7Zf8NOew3FK80` → `kind:"element"` with `lineKey`; `q=B.01`, `A.01`, `D.02` → `kind:"line"` hits with code … (e2) |
| E-32 | The scope dialog previews what each rule selects | Live `POST /model-versions/{v}/scope-preview` → `{"elements":239,"exclude":[{"count":61,…IfcFurnishingElement},{"count":0,"classes":[]}],"include":[{"count":57,…IfcWall}] … (e2) |
| E-35 | Forms: inline, localised validation; short lists shown in full | Live: empty sign-in submit → form `noValidate`, inline "Enter your email address." (`e35-signin-empty.png`); `noValidate` on `native.tsx:326`, `native-links.tsx:155` … (e2) |
| E-36 | Presets: pickers when a project is created, a language-seed hint, per-entry dictionary rebase, one line for newer versions | Live: new-project form prefilled from `GET /orgs/{org}/project-defaults` (rule set "As modelled v2", Global seed dictionary) with Add… pickers (`e36-new-project.png`) … (e2) |
| E-38 | Invitations: a role per project; who staffed whom | V52 `project_member_via_team`; `invite-projects.test.ts` passed; projects scenario "an invitation to two projects with two roles joins each with its own" passed on the st … (e2) |
| E-39 | A favicon from the owner's logo; the pseudo-locale only in development | `app/icon.svg` (light/dark via `prefers-color-scheme`), `app/apple-icon.png`; live `<link rel="icon" href="/icon.svg…">`, `apple-touch-icon` … (e2) |
| E-40 | Browser specs: the replace warning, the export profiles | `e2e-java/replace-warning.spec.ts` (two sessions, dialog names Erin, bell count +1), `export-profiles.spec.ts` (issue → [Cover, BoQ]; share dialog Excel → [Cover, BoQ]) … (e2) |
| E-41 | Tooling and docs: compare-baseline past 400 differences, a path-free Duplex import, two notes | `compare_baseline.py:218-238,540-541` counts beyond the cap ("N beyond the 400 listed"), uncapped line summary `:462-502`; `engine/pyproject.toml:44 pythonpath = ["."]` … (e2) |
| E-42 | Strict mypy: the engine's baseline burned down | `engine/pyproject.toml` `[tool.mypy] strict`, no module override; mypy: "Success: no issues found in 45 source files" … (e2) |
| E-42b | Strict mypy on the geometry kernel | Same mypy run covers parse/measure/geometry; 33 `type: ignore[code]` each with a reason comment; `untyped_calls_exclude` names six functions (DEC-330 … (e2) |
| E-43 | Error Prone's warnings fixed and gated | `services/api/pom.xml:137-147` `-Xep:<Check>:ERROR` list incl. `FutureReturnValueIgnored:ERROR` … (e2) |
| E-45 | Consolidate the new items found in Phase E; settle the open decisions | Every N row has a final status (133 rows, none open); all ten "→ known limitation" rows (N-103,104,105,111,113,114,121,123,145,146) are in `known-limitations.md` … (e2) |

**Deviated, acceptable** (implemented differently from the plan, by a recorded decision; not gaps):

| Item | Title | What was verified | Decision |
|---|---|---|---|
| A-07 | Plausibility warnings on what an element is and how big it is | S07: `implausible` on Pad 2 (name) and 600mm Diameter (6.002 m thick, 0.296 m wide; "pile"); S08: piles and caps; S03, S05, S09: none … (a1) | DEC-85 |
| A-12 | Reveals belong to finishes and are counted once per face | S05-standard paint 743.81 (= 712.66 + 31.14 reveals); `wall_add_reveals` gone, `finish_add_reveals` on paint … (a1) | DEC-90 |
| A-14 | In-situ concrete from a slab's concrete layers, not the whole build-up | S08 "In-situ concrete, Insitu Concrete" 35.94 m3; S09 has no in-situ concrete line (DEC-93: screed / precast are not in-situ) … (a1) | DEC-93 |
| A-24 | Breakdown `material` gives each material its own gross volume; parts sum to the element | material groups = layers (243.70 m³, not 1,094); 239.76 ±0.1 % unreachable by the item's own rule (DEC-96, D90) … (a2) | DEC-96, D90 |
| A-27 | Expression length and nesting caps; `RecursionError` becomes a user error | live `POST /presets/check` with 2,000 brackets → 200 `ok:false` "nested too deeply at 65 (at most 64 levels)" (not 400, DEC-97) … (a2) | DEC-97 |
| A-36 | Shared secret on the engine worker's HTTP `/jobs` and `/rpc` | live from the api container: `/rpc/check_preset` and `/jobs/parse` without or with a wrong token → 401, with the token → reaches the handler … (a2) | DEC-101 |
| A-38 | A real Content-Security-Policy | live headers on /sign-in, /, /s/x: nonce + `strict-dynamic`, `frame-ancestors 'none'`, `report-uri`; Chromium pass over dashboard … (a2) | DEC-103 |
| A-43 | Publishing a stale library draft can't drop a promoted answer | `library-publish.test.ts` "A-43 stale drafts" 4/4 live green (merge keeps promoted entry, conflict 409 + rebase) … (a2) | DEC-108 |
| B-09 | CI gates and supply-chain scanning | deploy `needs` all 8 jobs (`ci.yml:221`); actions pinned by SHA; Dependabot npm/pip/maven/actions; `audit` job (npm audit --omit=dev … (b) | D157, D208 |
| B-18 | The line list without traces; traces on demand; compression; a non-blocking search | Live, own org Duplex run: `/lines` 72.6 KB summary vs 200.9 KB `include=trace`; gzip on (`Content-Encoding: gzip`, 7.4 KB = 3.7 % of today's full) … (b) | DEC-123 |
| B-22 | Parse memory bounded: meshes streamed to the sidecar, `too_complex` before OOM | DEC-127 (measured: the peak is the geometry kernel's; streaming meshes saves ≤ ~90 MB); delivered: `too_complex` guard (`BOQLET_PARSE_MEMORY_MB` … (b) | DEC-127 |
| B-23 | Parse CPU: volume once, vectorised hull, cached property reads, parallel post-processing | Mass properties once per mesh (643e625); DEC-124: kernel alone 25.6 s of S06's 38.5 s and post-processing overlaps it, so 60 % is out of reach … (b) | DEC-124 |
| C-21 | A print-ready workbook and a watermark that means something | openpyxl on API exports (`c1/issue.xlsx`, `c1/working.xlsx`): every visible sheet is landscape, fitToWidth 1 / fitToHeight 0, print area set … (c1) | DEC-147, DEC-340 |
| C-23 | Item numbers in Ref as numbers; shipped classifications carry example item texts | Ref holds the position (`A.01.1`, `B.01.2`…); group codes only on group rows; "No." column dropped; item texts present (`c1/working.xlsx`) … (c1) | DEC-150, DEC-151 |
| C-36b | Wizard step 2: which item for which line, "Suggest codes" | With a code list in the wizard's draft: 33 rows (18 with lines, "15 more items, not in this model") … (c2) | DEC-181, D142 |
| D-03 | Steel section tables as data (UB/UC/IPE/HE/PFC/CHS/SHS) | No mass table (rule 8, DEC-188/D144); `data/sections.json` patterns + dimension computation; S08 200UB25.4 trace "4.2426 x 25.4 = 107.762 kg" … (d1) | DEC-188, D144 |
| D-04 | More contradiction kinds (IsExternal, material) and `classification_conflict` answers that act | No sample has an IsExternal clash after A-21 (S01 CLI: only 2 unknown-name questions), so acceptance shown on built walls (DEC-189) … (d1) | DEC-189 |
| D-06b | A bSDD lookup that proposes terms, confirmed by a person | Scenario replaced by `NameProposalsTest` with stub clients (DEC-198); E-29 platform switch added (D210). Live … (d1) | DEC-198, D210 |
| D-15 | `PaymentProvider` interface with a stub; checkout, portal and webhooks go through it | DEC-202 (no portal page): checkout `200 {"outcome":"requested"}`, portal `409 portal_unavailable`, unsigned webhook `400 invalid_signature` … (d1) | DEC-202 |
| D-17 | Downgrade handling: excess becomes read-only, invites blocked, users told | DEC-206 (most recently active stays writable, no grace period). Live org on Professional with 3 projects → Free: 1 active … (d1) | DEC-206 |
| D-20 | Seats counted by role (reviewer/viewer seats as plan data) | DEC-203 (two booleans). Live plan `audit-d1-seats`: viewer joins beyond 1 seat, estimator change `402` … (d1) | DEC-203 |
| D-21 | Admin revenue and "orgs on a paid plan" | DEC-204 (no comped flag). Live: 120/yr plan on one org → `pricedOrgs=1 manualOrgs=1`, revenue €10.00/month "shown, not charged" … (d1) | DEC-204 |
| D-33 | Open an earlier run read-only | `?run=` in the workspace instead of a new route (DEC-215). UI: Versions tab has "open-run" … (d2) | DEC-215 |
| D-44 | Tool coverage: ArchiCAD quantity names verified; design options and renovation phases from more tools | `test_tool_coverage.py` (S11 ArchiCAD quantities match geometry, renovation status read) passed. Design options through the model scope … (d2) | DEC-226 |
| D-46 | IDS input checks per preset | IDS on the rule set (`inputRequirements`), checked on every run, failures as `ids` warnings with GUIDs (Show in 3D) — DEC-228 instead of a model-page … (d2) | DEC-228 |
| D-51 | Enterprise SSO and SCIM | OIDC per org only, SAML not built (D192, N-100 declined via DEC-255; written in known-limitations). `--filter scim`: 2/2 passed (token once … (d3) | D192, DEC-255 |
| E-05 | Members whose material is a bare `metal` are asked, not billed by length | be1a155c; one non-blocking `name:material:Metal Stud Layer` (61 elements) on S08 instead of one per type (DEC-258/D216) … (e1) | DEC-258, D216 |
| E-11 | IsExternal checked on openings and slabs | 6f1e5574; doors/windows vs host wall (S07 `contradiction:external_host:IfcDoor:800 x 2100`); `test_more_contradictions.py::test_e11_*` pass … (e1) | DEC-317 |
| E-13 | Names block only where they can change a quantity; build-ups as answers | 1936504d; S03 0/6 names blocking; S07 5/22 (engine); S10 build-ups have no layers → `build_up` term measures the element whole (DEC-324/D279) … (e1) | DEC-324, D279 |
| E-18 | A firm's contradiction preferences in its resolution settings | 6b69788d; slot, application, trace "per the firm's resolution settings", project answer wins, test passes … (e1) | DEC-331, D285 |
| E-27 | An interrupted upload resumes after a reload | `ObjectStorage.uploadedParts` (ListParts), `upload-button.tsx`, `md5.ts`; uploads scenario (ETags = MD5, sizes) passed on SeaweedFS … (e2) | DEC-284 |

**Other checks verified**

| Check | Result |
|---|---|
| Feature matrix (BLUEPRINT §7.2, 123 rows) | Every row marked missing / partial / diverges maps to items that are done, deviated (acceptable) or skipped (decided), except the rows whose items have open gaps: FM-34 (D-55 → G-006), FM-29 (B-19 → G-003, G-004), FM-10 (D-47 → G-007), FM-76 (D-49 → G-002), FM-50 (C-49 → G-009), FM-113 (A-35 → G-001), FM-89 (D-43 → G-013). Rows FM-01…FM-123 marked built still work (keep-and-reinforce below); FM-107, FM-108 are non-goals; FM-52's real provider is out of scope (DEC-04). |
| Keep and reinforce (K1–K28) | All hold. K1, K2, K3, K24 probed live (table above); K5 uploads: S13, S14 and the five edge cases refused with coded reasons, `.ifczip` single-file rule enforced; K6/K7/K10/K17/K18/K28 by their Java tests in the green CI `mvn verify`; K9/K11/K13/K15/K16/K26/K27 by compare-baseline, verify-quantities and the Duplex acceptance test; K12/K19/K20/K22/K23/K25 confirmed in the app by the C verifiers. One defect next to K2: G-014 (a missing required sign-in field answers 500). |
| Baseline differences | `compare-baseline` reports **0 differences** on both layers against the baseline recaptured at the Phase E end check (engine run 20261201-195357, stack 20261201-203054, PROGRESS baseline log), so there is nothing unexplained and no `regressed` gap from the baseline. Every recapture since the review started is logged in PROGRESS with its item ids (WP-A1 … WP-E12). |
| Quantity accuracy | `verify-quantities --strict`: 33 OK / 0 KNOWN / 0 FIXED, exit 0 (all KNOWN rows of the review are FIXED). |
| Discovered items (PROGRESS "New items discovered", N-01…N-157) | Every row has a final status: → E item (all those E items checked above), fixed (hashes verified, two without a hash → G-044), declined with a decision, → known limitation (each one present in `known-limitations.md`), → roadmap (each in `roadmap.md`), → operator checklist (each in `pilot.md`). Two rows are stale against today's facts: N-105 (D-55's pick, now measured red → G-006) and N-58's line detail fix (verified fixed in adaa571e). |
| Split packages | 77 packages in the tracker: 73 done, 4 skipped (WP-D1b, WP-D10b, WP-D13b, WP-D14b, each with its decision). Every split (B2b, B5b, B5c, B6b, C8b, C8c, C12b, D2b, D2c, D4b, D7b, D8b, D11b, E7b, E8b, E10b) is done; every blueprint package has a tracker row. |
| Leftovers (TODO / FIXME / stub / placeholder added since `8c540653`) | One `TODO(owner)` (G-045). The payment-provider stub (D-15) is the intended exception. The terms/privacy placeholder pages (D-10) are intended until the admin publishes texts and are on the operator checklist. Leftovers found inside items are listed as `leftover` gaps. |

---

## 3. Skipped by decision

Not gaps; not worked on (reversing a recorded decision is the owner's call). Each decision exists and the limitation
or operator step it names is written down.

| Item / package | Title | Decision | Where the limitation / step is written |
|---|---|---|---|
| D-01 (WP-D1b) | Accuracy validated against professional BoQs | DEC-186, DEC-195 (owner, 2026-11-30: no reference project, Q36) | `known-limitations.md:18` (Validation row); `open-questions.md` Q36; roadmap |
| D-41b (WP-D10b) | GAEB DA XML and ÖNORM A 2063 export | DEC-223, D207 ("not at launch") | `known-limitations.md:48`, `:140`; Q12 in `open-questions.md` |
| D-53 (WP-D13b) | Pull models from CDEs (ACC, Trimble Connect) | DEC-242, DEC-248, D206 | `roadmap.md:77` |
| D-56 (WP-D14b) | Pilot operations: off-host backups, alert destination, error tracking, traces | DEC-243, D208 | `docs/operations/pilot.md` operator checklist (`:42`, `:52`) |
| D-58 (WP-D14b) | A staging environment | DEC-243, D204 (P51 kept) | `known-limitations.md:282` |
| D-59 (WP-D14b) | On-premise packaging | DEC-243, D205 | `known-limitations.md:284` |
| C-36, criterion 12 only | The timed first-setup run with a new person (v1-12) | DEC-171 (the timed person check stays the owner's) | `known-limitations.md:381`; `pilot.md` operator list (`known-limitations.md:287`) |

---

## 4. Gap tracker

`/fix-gaps` reads and updates this table. Status: `open` → `in progress` → `fixed` / `blocked`.

| ID | Source | Title | Type | Severity | Depends on | Status | Commit |
|---|---|---|---|---|---|---|---|
| G-001 | A-35 | Item-text read-back runs a backtracking regex built from user text (shared-engine ReDoS) | partial | high | — | fixed | 4536ec55 |
| G-002 | D-49 | Refused calls are never audited: the audit write needs a transaction the error handler doesn't have | partial | high | — | fixed | add8726d |
| G-003 | B-19, E-30b | Large sheet (> 20,000 lines): clicking a line no longer opens its detail | regressed | high | — | fixed | 30a6cff6 |
| G-004 | E-30b | Large-sheet gate (E-30b): the group tick isn't immediate, the paged change report takes 3.4 s, 50,000 lines never measured | partial | medium | G-003 | fixed | cd8b24ed |
| G-005 | E-33 | Search typing gate (E-33) fails on GitHub's runners: 146–200 ms against 100 ms | partial | medium | — | fixed | 3cc695eb |
| G-006 | D-55 | 200k-element viewer (D-55): the pick takes 760 ms and selects nothing on the nightly | partial | medium | — | fixed | 1fd6fd0c |
| G-007 | D-47 | SSO sign-in skips the second factor, including for platform admins | partial | medium | — | fixed | 4cf39b68 |
| G-008 | C-43, D-20 | Billing page shows "No limit" for seat flags that are off (Free claims viewers and approvers use no seat) | regressed | medium | — | fixed | 5636606a |
| G-009 | C-49 | BoQ and review emails don't name the project, the submitter's message or the open questions | partial | medium | — | fixed | 32163e35 |
| G-010 | C-18, C-34 | The sample project's decision shows its raw question id and "reported" | partial | medium | — | fixed | 3e0448c0 |
| G-011 | E-15 | Engine messages format numbers in the UI locale, not the firm's number format | partial | medium | — | fixed | 32dfdec7 |
| G-012 | E-46 | Settings-answered questions (E-46): planned Java and scenario tests missing; no link from "How it is calculated" | partial | medium | — | fixed | 7f96d99c |
| G-013 | D-43 | S07 "Pad 2" can't be measured as terrain (D-43 acceptance), and no decision drops it | partial | medium | — | fixed | 377fd72f |
| G-014 | K2 (keep and reinforce); A-37 | Sign-in without the required `deviceLabel` answers 500 instead of 400 | partial | low | — | fixed | b2f60931 |
| G-015 | A-44 | Project-default pickers: no app unit test; a stale known-limitations line still says they are missing | untested | low | — | fixed | 10450bd1 |
| G-016 | C-14 | No UI test that a viewer sees the Changes tab | untested | low | — | fixed | b567776a |
| G-017 | C-32 | Member empty state: untested, and the Projects page points members to a button they don't have | untested | low | — | fixed | 60e7ad5d |
| G-018 | C-52, C-58b | Tooltips: hint-type `title=` attributes remain and no test covers the Tooltip (C-52, C-58b) | partial | low | — | fixed | c0063366 |
| G-019 | C-51 | The project's Activity tab names only the entity type, not the subject | partial | low | — | fixed | 98f08d32 |
| G-020 | C-53 | Two primary buttons on the Models page | partial | low | — | fixed | a08626d9 |
| G-021 | C-55 | One hard-coded colour left in the viewer | partial | low | — | fixed | f9338a3b |
| G-022 | D-09 | Imperial output: no scenario test of the project unit system through the worker | untested | low | — | fixed | e0f36221 |
| G-023 | D-11 | Help menu, support contact and checkout-error link: no e2e test | untested | low | — | fixed | fe6be01b |
| G-024 | D-54 | Shared viewer/sheet filter bar: the planned e2e-java spec is missing | untested | low | — | fixed | d4c495f7 |
| G-025 | E-37 | A second debounce implementation remains | partial | low | — | fixed | 48dfaf55 |
| G-026 | E-34 | Ten consecutive green accessibility sweeps never recorded | partial | low | — | fixed | 94c72569 |
| G-027 | E-44 | Seven nightly API-budget runs not yet observed and recorded | partial | low | — | blocked | e25f5a9f |
| G-028 | E-47 | TF-159 ×10 acceptance run never done | partial | low | — | fixed | 44f3bbfa |
| G-029 | E-06 | Building measures: S07 and S09 floor areas not checked against an independent hand outline | partial | low | — | fixed | f8354677 |
| G-030 | A-21 | Walls the dictionary resolves to `wall.internal` are coded "Z.99 To be classified" in ACME | leftover | low | — | fixed | dd27a9e0 |
| G-031 | A-32 | The engine CLI prints a Python traceback for a truncated or non-IFC file | leftover | low | — | fixed | d70b72ad |
| G-032 | A-28 | Unit-check message reads "the quantity is a area" | leftover | low | — | fixed | 908ea33b |
| G-033 | B-23 | Parse CPU (B-23): vectorised hull and cached property reads neither done nor declined | leftover | low | — | fixed | 5f472776 |
| G-034 | B-01 | CI's compare-baseline subset doesn't run the engine invariants strictly | leftover | low | — | fixed | 412304a9 |
| G-035 | D-36 | The stale-edit question says "Its elements feed no line yet" | leftover | low | — | fixed | f89efaff |
| G-036 | D-40 | The engine CLI writes Excel only (no CSV, PDF, dimension sheet or IFC cost schedule) | leftover | low | — | fixed | 88087258 |
| G-037 | D-60, D-61, D-62, D-63 | No CI job builds the core without the pricing module or runs the module suite | leftover | low | — | fixed | 7936169b, 34cd4261 |
| G-038 | E-16 | Revit placeholder fire ratings ("FireRating") printed in client item texts | leftover | low | — | fixed | 082578b8 |
| G-039 | E-18 | A detached doc comment drops `plausibility`'s description from the resolution-settings schema | leftover | low | — | fixed | 9ac23b19 |
| G-040 | C-11 | An ASCII "m3" in a preset setting label shown to clients | leftover | low | — | fixed | aa949c94 |
| G-041 | C-01 | The one-line BoQ header truncates the run figures at 1440 px | leftover | low | — | fixed | 371c0341 |
| G-042 | C-56 | The Models page overflows at 390 px (423 px wide) | leftover | low | — | fixed | f6755f5e |
| G-043 | C-36b | Wizard step 2 may show another code's item text until the preview reruns (unconfirmed) | leftover | low | — | fixed | 0935b088 |
| G-044 | B-16, B-17, E-24, D-31, D-51, D-55, E-01 | Stale docs: Keycloak in pilot.md, wordmark note, roadmap "Later", known-limitations lines, PROGRESS hashes | leftover | low | — | fixed | c32d56a9 |
| G-045 | Leftovers check (P58) | A `TODO(owner)` left in the marketing page | leftover | low | — | fixed | 07db1306 |
| G-046 | B-08 (load tolerance); checks run by this audit | Wall-clock assertions in the unit suites fail on a loaded machine | leftover | low | — | fixed | b2a213e8 |
| G-047 | Found by G-001 (A-35) | Edits import reads a position Ref with a regex built from the workbook's separator (quadratic per cell) | partial | medium | — | fixed | 51d67c98 |
| G-048 | Found by G-008 (C-43, D-18) | An org on a private plan sees its plan id as the plan's name and no card with its own terms | partial | medium | — | fixed | f5820434 |
| G-049 | Found by G-010 (C-18, C-57) | Decisions table: the header's columns don't line up with the rows', and "Decided" overflows into "Note" | regressed | low | — | fixed | c3ee3f6a |
| G-101 | G-015 (found while fixing) | F02's status block still says the project's unit system has no effect | leftover | low | — | fixed | 1e7067d5 |
| G-102 | C-56 (found while fixing G-042) | The shell's top bar is 4 px wider than a 360 px screen (the account menu) | leftover | low | — | fixed | 7e98a323 |
| G-103 | G-102 (found while fixing) | The dashboard's Projects heading row is 14 px wider than a 320 px screen | leftover | low | — | fixed | 6f3abb7f |
| G-104 | G-029 (found while fixing) | Building floor areas count site pads, piles, reference levels and landscape walls (S07 677 m2 for 346, S09 226 for 86) | partial | medium | — | fixed | 3a53133a |
| G-050 | Found by G-013 (D-43, A-07) | With terrain measured by area, A-07 still asks whether a Revit pad the terrain item measures is a slab | leftover | low | — | fixed | 65e8fed4 |
| G-052 | Found by G-004 (E-30b, B-19) | Server-grouped sheet at 50,000 lines: the groups, a search and a group's lines take 2-3 s (each read decompresses every line's JSON) | partial | medium | G-004 | fixed | 46ffe836 |
| G-051 | Found by the orchestrator's batch check (B-01) | The engine's dependencies aren't pinned: a rebuild picks up new geometry-library releases and moves results | leftover | medium | — | fixed | 16bd6f0f |
| G-105 | G-012 (found while fixing) | Once a project answers a question the firm's settings answered, the next run still lists it under "Answered by your firm's resolution settings" with the firm's sentence | leftover | low | — | fixed | 5882cffb |
| G-106 | G-033 (found while fixing) | S06's parse bills 3.2x the CPU seconds at the default kernel threads (every CPU) for 2x the speed; no decision weighs CPU against time | leftover | low | — | fixed | 743d30e5 |
| G-053 | Nightly 47003980125 (G-004, E-30b) | G-004's large-sheet gate still red on the nightly: the change report takes 2.3 s and a ticked line's position number stays empty | regressed | medium | — | fixed | 3f49828c |
| G-054 | The owner (2026-12-03, CI wall time) | CI takes 55–66 minutes: one job runs the shared scenarios, the browser smoke and the resilience tests one after another | leftover | medium | — | fixed | d184310d |
| G-107 | Nightly 47257459057 (found by G-027, E-44) | 50,000-line run ingestion stalls for about 100 s in one of several nightly runs (98,981 ms on 11-27, 111,625 ms on 12-04, all in indexing); the median gate hides it | partial | medium | — | fixed | b413f72b |
| G-055 | G-005 (found while fixing) | The 4,000-line sheet's first row went from 2.2–2.7 s to 3.6–3.8 s on the nightly between `487a20c9` and `25840e6c`, against its 4 s gate | regressed | medium | — | blocked |  |
| G-108 | The owner (2026-12-04, lane 2 may run the harness, DEC-371) | The native harness's app port is fixed at 3100: two harnesses can't run side by side | leftover | low | — | fixed | 2f2a6ac1 |
| G-056 | Orchestrator's batch check (2026-12-04, batch 5) | On Windows the queue worker stalls after a job's child fails to start (WinError 5): later jobs stay queued and the local shared scenarios time out | leftover | low | — | fixed | 6ddcc027 |
| G-120 | CI 47349513463 (2026-12-04, the first run after the repo went public) | The D-45 cancel test never held its parse: a fork-server child doesn't see the variable the test set, and the Duplex parse beat the 3 s cancel on 4-vCPU runners | regressed | high | — | fixed | 77703272 |
| G-109 | G-006 (found while fixing, DEC-372) | 200k-element viewer without a GPU: recolouring and orbiting hold the page 1.5–3.4 s a frame (4x MSAA and the edge outlines rasterised in software) | partial | medium | — | fixed | 029ee571 |
| G-110 | The orchestrator's batch-3 `npm run test` (G-046, G-001) | Engine read-back timing gate (50 ms of `process_time`) flakes on Windows: the clock ticks 15.6 ms and a loaded machine adds ticks | leftover | low | — | fixed | a64a78af |
| G-057 | G-052 (found while fixing, E-30) | Saving a manual line in the server-grouped sheet (above 20,000 lines) turns the page into "Not found": the sheet opens the new line's detail, which the run doesn't have yet (404) | partial | medium | — | fixed | 42dcc96c |
| G-058 | Nightly 47415666574 (found by G-055's check) | Opening a line of a fresh 50,000-line run takes 43 s: two `GET /lines/by-key` reads of the nightly's 50,000-line run took 43,259 and 43,983 ms, a third 49 ms | regressed | medium | — | fixed | f19665c4 |
| G-059 | G-058 (found while fixing, nightly 47415666574) | Indexing a 50,000-line run of real (Duplex-shaped) lines takes 33–43 s, four to nine times the 10 s target the synthetic ingestion meets | partial | medium | — | fixed | fbf03624 |
| G-060 | G-059 (found while fixing) | A run line's trace is stored twice (its JSON and its view) and sent whole with every line of a `/lines` page: 480 MB written for a 50,000-line Duplex run, 6 MB read for 4,000 lines | leftover | low | — | fixed | 9409dc47 |
| G-061 | CI run 47468605346 (after the final verification) | The browser smoke's C-30 test failed on its first navigation (`page.goto /onboarding`: `net::ERR_ABORTED`) in main's CI run 47468605346, and a rerun passed: an unexplained flake, not retried because it is not a timeout | leftover | low | — | fixed | fc6266a2 |
| G-062 | CI runs 47451542691, 47468605346, 47496655538 | CI and the deploy fetch Maven dependencies from Maven Central with too little retry: three red runs on 2026-12-05 were its `429 Too Many Requests`, each green on a rerun | leftover | low | — | fixed | 12e2610c |
| G-121 | QA plan draft (1cb23688, QA-PLAN.md) | Product docs contradict the code: the pricing module "not built", S39's route, F09's Changes tab and in-review editing, F10's and F19's status, outcomes O1 and O9, S01's checksum | leftover | low | — | fixed | 730fab5c |

---

## 5. Gap details

### G-001 · Item-text read-back runs a backtracking regex built from user text (shared-engine ReDoS)
- **Source:** A-35 · **Type:** partial · **Severity:** high · **Depends on:** — · **Effort:** S
- **Blueprint expected:** A-35 — user-controlled patterns run in linear time (RE2) with caps, because "any viewer can
  stall the shared engine" (ENG-006). FM-113.
- **What exists (evidence):** dictionary and selector patterns run on RE2 (`user_regex.py`; `(.|.)*X` on 40 chars in
  0.16 ms; `test_user_regex.py` green). But `engine/ifc_boq/templates.py:117-127` `_read_back` builds a pattern with
  one `([\s\S]*?)` per blank from the item-text template and runs `re.fullmatch(pattern, filled)` on Python `re`.
  `template` (≤ 10,000 chars) and `filled` (≤ 20,000 chars) come from `POST /presets/item-texts/sample`
  (`LibraryController.java:150-153`, any signed-in user, 240 calls/min, ≤ 500 items per call) through the rpc
  `item-text-sample` (`rpc.py:141`). Measured in-process (`_scratch/audit/a2/tmpl_probe.py`): template
  `"{f0} {f1} {f2} {f3} Z"` against `"a " * 100` → 0.38 s; growth O(n^blanks): 4 blanks × 200 tokens ≈ 6 s,
  5 blanks × 200 tokens > 120 s. `re` holds the GIL, so one call freezes the rpc engine for every tenant. (Not
  triggered on the shared stack on purpose.)
- **Missing / wrong:** a regex built from user input runs on the backtracking engine with no bound.
- **Fix approach:** read back without backtracking: split `filled` by the template's literal pieces left to right
  (a linear scan), or escape the literals and run the built pattern through `user_regex` (RE2 supports lazy groups and
  full match); cap the number of blanks per template.
- **Files:** `engine/ifc_boq/templates.py`, `engine/tests/test_templates*.py` or `engine/tests/test_user_regex.py`.
- **Acceptance criteria:** a template with 10 blanks against a 20,000-character non-matching text returns in < 50 ms;
  every shipped template's read-back gives the same values as today; no `re` call on user-built patterns remains in
  `engine/ifc_boq` (`git grep -n "re\.\(fullmatch\|match\|search\|compile\)" engine/ifc_boq` reviewed).
- **Tests:** a bounded-time test like A-35's (`test_a_catastrophic_pattern_returns_at_once…`); an equality test over
  every shipped template's read-back.
- **Resolution:** `_read_back` no longer builds a regex: the text must start with the template's first literal piece
  and end with its last, and each piece in between is found with `str.find` after the previous one. That is exactly
  the decomposition the lazy groups chose under `re.fullmatch` (the shortest first value that still lets the rest fit,
  then the next: the earliest occurrence of each piece always leaves the most room for the rest), in time linear in
  the text. Measured: 4 blanks × 200 characters 0.01 ms (was 0.38 s), 10 blanks × 20,000 characters 0.007 ms (was
  hours), 2,401 blanks in a 9,604-character template 0.4 ms (5 ms for the whole sample); a 500-item page of the
  10 × 20,000 case through the worker's `/rpc/item-text-sample` in 0.42 s, mostly JSON. No blank cap: the scan's cost
  does not depend on the number of blanks, and a cap would only take values away from long legitimate templates.
  Tests in `engine/tests/test_editor_rpc.py`: `test_a_read_back_that_cannot_match_returns_at_once` (4 cases, CPU
  time < 50 ms so a loaded machine doesn't fail it, cf. G-046; on the unfixed code the first case failed at 0.21 s
  and the 10-blank cases did not return within the 60 s run limit), `test_every_shipped_template_reads_back_as_before`
  (all 81 strings with blanks in the shipped rule sets and code lists, 8 filled texts each incl. ambiguous and
  non-fitting ones, against the old regex kept in the test as reference) and a Hypothesis property over random
  templates and texts (400 examples). `git grep -n "re\.\(fullmatch\|match\|search\|compile\)" engine/ifc_boq`
  reviewed: every other call uses a constant pattern or engine data files (`data/sections.json`,
  `data/quantity_sources.json` through `fnmatch.translate`), except `sheets/boq_import.py:190`, which builds
  `(.+)<escaped separator>\d+` from the uploaded workbook's `_boqlet` head: not exponential but quadratic (10 s for one
  32,767-character Ref with separator `1`), recorded as **G-047**. Checks: entry `npm run test:engine`-equivalent
  pytest 839 passed / 3 skipped, `verify-quantities` 33 OK; exit: the touched modules' tests
  (`test_editor_rpc.py`, `test_item_texts.py`, `test_names.py`) 111 passed, ruff and mypy on `engine/` clean.
  Not run (owner's per-gap check plan): the full engine suite, the engine layer of compare-baseline and
  verify-quantities at exit; the diff (`engine/ifc_boq/templates.py`, `engine/tests/test_editor_rpc.py`, docs) changes
  only `_read_back`, called only by `templates.sample`, called only by the `item-text-sample` rpc, never by
  parse → get_boq → export, so no quantity or baseline can move; the batch's run of those checks covers it. The
  running stack's engine image needs a rebuild to serve the fix (no Playwright: the "Reads as" values are the same by
  the equality tests; checked through the worker's HTTP app in-process instead).
  Batch 1 check: `scenarios/library-publish.test.ts` "F10 §6 preview" failed, but in its `beforeAll`, waiting for
  the Duplex parse (`version … still processing` after 180 s), before any preview or read-back ran; with
  `scenarios/models.test.ts` F03-AC1 (60 s timeout, `BOQLET_TEST_TIME_FACTOR` unset) and the four tests that read its
  version. Load, not this diff: three Duplex parses took 97 s, 95 s and 81 s (6–17 s before and after in the same
  run) and the HTTP dispatch runs them one at a time; the filtered rerun of both files was green.

### G-002 · Refused calls are never audited: the audit write needs a transaction the error handler doesn't have
- **Source:** D-49 · **Type:** partial · **Severity:** high · **Depends on:** — · **Effort:** S
- **Blueprint expected:** D-49 — "a cross-org 404 writes one audit row per minute per actor/route" (route pattern,
  never the ids), counted on the admin health page; scenario `isolation.test.ts`. FM-76.
- **What exists (evidence):** `ApiErrors.apiFailure` (`services/api/.../http/ApiErrors.java:45-55`) calls
  `DeniedAccessAudit.denied` (`audit/DeniedAccessAudit.java:55-60`) → `AuditWriter.record`, which is
  `@Transactional(propagation = MANDATORY)` (`AuditWriter.java:41`). The `@RestControllerAdvice` runs after the
  request's transaction ended, so **every** call throws `IllegalTransactionStateException: No existing transaction
  found for transaction marked with propagation 'mandatory'`, swallowed as `WARN Could not audit a refused call`
  (`docker logs boqlet-local-api-1 | grep -c "Could not audit a refused call"` grew 601 → 624 during four probes).
  `SELECT count(*) FROM audit_events WHERE action = 'access.denied'` → 0, ever; `GET /admin/health` →
  `deniedAccess24h: 0`. The rate-limit window is claimed before the write (`windows.compute`, line 55), so a failed
  write also eats the minute. The only test (`DeniedAccessAuditTest.java:27`) mocks `AuditWriter`; no scenario or
  integration test exists (`git grep access.denied tests/` → nothing).
- **Missing / wrong:** the feature never writes a row; the admin tile reports a reassuring 0.
- **Fix approach:** write the row in its own transaction (`@Transactional(propagation = REQUIRES_NEW)` on a public
  method called through the proxy, or a `TransactionTemplate` with `PROPAGATION_REQUIRES_NEW`); claim the rate-limit
  minute only after the write succeeds.
- **Files:** `services/api/src/main/java/com/boqlet/api/audit/DeniedAccessAudit.java`, possibly
  `http/ApiErrors.java`; `tests/scenarios/isolation.test.ts` (or a Testcontainers test like `AccountSecurityTest`).
- **Acceptance criteria:** a signed-in person's cross-org `GET /orgs/{other}/projects` (404) writes exactly one
  `access.denied` row (route pattern, resource type, status, code; no foreign id), five more in the same minute write
  none; a 403 likewise; `/admin/health.deniedAccess24h` counts it; no "Could not audit a refused call" in the log.
- **Tests:** a scenario in `isolation.test.ts` (probe another org, read the count through `/admin/health` or the audit
  API) that runs in `mvn verify` and `local:suites`; the unit test keeps the rate limit.
- **Resolution:** `DeniedAccessAudit` writes the row through a `TransactionTemplate` with `PROPAGATION_REQUIRES_NEW`
  (built from the `PlatformTransactionManager`), so `AuditWriter.record` stays `MANDATORY` for every other caller and
  the refusal's row commits on its own; a write that throws gives the minute back (`windows.remove(key, outcome)`), so
  the next refusal tries again; `ApiErrors` is unchanged (it still logs and answers if the write fails). Tests:
  `AccountSecurityTest.g002ARefusedCallWritesOneAccessDeniedRowAMinute` (Testcontainers; six cross-org
  `GET /orgs/{orgId}/projects` 404s → exactly one row: route pattern, `entity_type` `orgs`, no org, no entity, status,
  code, no foreign id; three member `PATCH /orgs/{orgId}` 403s → one row; no "Could not audit a refused call"),
  `DeniedAccessAuditTest.aFailedWriteDoesNotUseUpTheMinute`, and the scenario `isolation.test.ts` "a cross-org 404
  raises deniedAccess24h" (it checks a rise, not +1: the count is platform-wide and suites run alongside; the exact
  rule is the Java test's). Without the fix (the constructor given `TransactionOperations.withoutTransaction()`, the
  minute not given back) both Java tests fail ("Expected size: 1 but was: 0", and the log shows the old WARN); with
  it they pass. The scenario can't rise on the old code (the old stack had 1,899 failed audit writes and 0
  `access.denied` rows). Checks: entry `DeniedAccessAuditTest` + `AccountSecurityTest` 18 passed; exit
  `DeniedAccessAuditTest`, `AccountSecurityTest`, `CoreArchitectureTest`, `ErrorResponsesTest` 22 passed;
  `npm run typecheck -w @ifc-boq/tests` clean; `local:up` (the stack now runs this code), then
  `local:suites --suite scenarios --filter isolation` 10 passed. Running app: a fresh stranger's six cross-org 404s
  left one row (`{"code":"not_found","route":"/api/v1/orgs/{orgId}/projects","method":"GET","status":404}`, no org,
  no entity id), `GET /admin/health` → `deniedAccess24h: 1`, the admin health page's "Refused calls, last 24 h"
  tile showed 1 (Playwright); 0 "Could not audit a refused call" lines in the rebuilt API's log. Slow checks for the
  batch: `mvn verify` with the CI variables (`services/api` and `tests/scenarios` changed; it runs the new scenario
  on the CI stack). Not affected (diff: `audit/DeniedAccessAudit.java`, two Java tests, `isolation.test.ts`, docs):
  the engine layer of compare-baseline and verify-quantities (no engine input changed); the stack layer is formally
  in scope (an API change) but the diff only adds the refused call's audit write, after the response is decided, so
  no quantity, export or baseline can move; `npm run test` (app and engine untouched; the tests workspace
  type-checks).

### G-003 · Large sheet (> 20,000 lines): clicking a line no longer opens its detail
- **Source:** B-19, E-30b · **Type:** regressed · **Severity:** high · **Depends on:** — · **Effort:** S
- **Blueprint expected:** B-19 / DEC-126 — above 20,000 lines the sheet opens server-grouped, groups collapsed, first
  rows ≤ 2 s, and a line opens its detail (formula, elements) without loading every line; `perf.spec.ts:179-205`
  checks it. K12 (traceability) on large BoQs.
- **What exists (evidence):** nightly 46832066121 on `25840e6c`: `perf.spec.ts:179` fails at `:203` —
  `expect(getByTestId('line-detail')).toBeVisible()` "element(s) not found" after `sheet-line.first().click()`
  (groups and first rows fine: median 1,738 ms). The same test passed in nightly 46724839921 on `487a20c9`
  ("✓ … opens grouped on the server … (9.5 s)"). In between, E-30b (912084df) made the item, description, unit and
  quantity cells editable in place; their buttons stop the row's click (`large-sheet.tsx:655-689`, `:711-735`), so a
  click in a row edits a cell instead of opening the line. WP-E8b's exit check did not run the `@perf` specs
  (PROGRESS WP-E8b row), so this was not caught. Log: `_scratch/audit/nightly-46832066121.log`.
- **Missing / wrong:** a large-sheet line can't be inspected (or the spec clicks a target that no longer selects the
  line; either way the gate is red and the UX change is undocumented).
- **Fix approach:** decide how a large-sheet row opens its detail, as the full sheet does (a click on a non-editable
  cell — position, source, line number — selects; editing stays on the cells' own buttons / F2), implement it in
  `LargeSheet`, and make the spec click that target. Reproduce with the 25,000-line harness
  (`BOQLET_BROWSER_PERF=1 BOQLET_BROWSER_SMOKE_FILTER=@perf`, `/_test/runs/{id}/inflate`).
- **Files:** `apps/app/src/features/boq-sheet/large-sheet.tsx`, `apps/app/e2e-java/perf.spec.ts`.
- **Acceptance criteria:** `perf.spec.ts:179` ("opens grouped on the server … ≤ 2 s") green in the nightly; a line
  opened from a large-sheet group shows its detail without loading every line; in-place editing (E-30b) still works.
- **Tests:** an app unit test for `LargeSheet` row selection vs cell edit; the perf spec. Left to CI: the `@perf` spec
  (nightly, needs a quiet runner).
- **Resolution:** a large-sheet line now opens the way a full-sheet line does (TF-104): a click anywhere on the row
  selects it and opens its detail, on an editable cell too, after the double-click time (250 ms, `DOUBLE_CLICK_MS`, now
  shared from `edits.ts`) when the click lands on an editable cell of a line not selected yet, at once elsewhere; a
  double-click on Item, Description, Unit or Quantity edits that cell (and selects the line); the cells' buttons stay
  the keyboard's way in (Enter or Space edits at once, no mouse needed), and the cell being edited keeps its clicks
  (its picker's too). Chosen (D294) over the fix approach's "only non-editable cells select": a click in the middle of a row,
  what a person (and the perf spec) does, would still have edited a cell instead of opening the line, and the two
  sheets would have behaved differently. The sheet's note says "Double-click a cell (or press Enter on it) to edit it
  in place" (en, sr); F06's status block says the same. The perf spec clicks the first line's quantity cell and checks
  the detail opens with no editor; E-30/E-30b's in-place edits double-click their cells. Tests:
  `large-sheet-table.test.tsx` (7: a click on an editable cell selects after the double-click time and opens no
  editor, No. selects at once, the selected line at once, a double-click edits and selects once, Enter edits without
  selecting, clicks inside the editor stay there, a read-only line selects at once); 3 of them fail on the old
  `LineTable`. Confirmed in the running app (`next dev` over the local stack, the Duplex sample inflated to 25,000
  lines as `/_test/runs/{id}/inflate` does): a click on a quantity cell opens the detail with no editor, a click on a
  description selects that line, a double-click on a quantity edits it with the line selected, Enter on a focused
  unit cell edits it, a click on No. selects. Checks: the sheet and i18n unit tests (23 files, 172 tests), typecheck,
  `eslint .`, `check-locale sr boqs`. The diff touches only the app (`apps/app/src/features/boq-sheet`,
  `apps/app/messages`, `apps/app/e2e-java/perf.spec.ts`) and docs: no engine input, API, contract, worker or export,
  so compare-baseline (both layers), `verify-quantities` and `mvn verify` can't be affected; the batch needs the app's
  build (`build:app`, `bundle:check`) and the browser smoke (the sheet's double-click timing is shared with
  `sheet.tsx`, whose only change is importing it). Left to CI: the `@perf` spec (nightly, `BOQLET_BROWSER_PERF`; the
  harness's fixed app port 3100 was in use by the other lane here).

### G-004 · Large-sheet gate (E-30b): the group tick isn't immediate, the paged change report takes 3.4 s, 50,000 lines never measured
- **Source:** E-30b · **Type:** partial · **Severity:** medium · **Depends on:** G-003 · **Effort:** M
- **Blueprint expected:** E-30b — "on a 50,000-line run every sheet action works within B-19's budgets; Changes and
  the edits import never load all lines"; tests: `perf.spec.ts` @perf.
- **What exists (evidence):** nightly 46832066121 on `25840e6c` (the first run of these specs: PROGRESS WP-E8b says
  they were not run at the exit check):
  - `perf.spec.ts:234` (E-30b's own test) fails at `:244`: `locator.check: Clicking the checkbox did not change its
    state`. The group checkbox is controlled by `isTicked(g.path)` (`large-sheet.tsx:496-499`, `:523-528`), which turns
    true only after `checkSection` has fetched the group's keys from `/lines/keys`.
  - `perf.spec.ts:155` (paged change report, first lines ≤ 2 s): median 3,428 ms (runs 3,428 / 2,570 / 3,437).
  - The perf spec builds 25,000 lines; the acceptance names 50,000.
  The moves, positions, the shared filter and the paged edits import work (unit and scenario tests green; the
  E-30b scenario fixes of 606f7980 are green in CI).
- **Missing / wrong:** the gate E-30b planned has never passed.
- **Fix approach:** tick optimistically (show the group as ticked on click, roll back if `/lines/keys` fails) or make
  the control `aria-checked="mixed"` while loading and the spec wait for it; profile the paged change report's first
  page (`services/api/.../boq/Diffs.java` filters, the summary count; an index on the diff lines' page key) to get
  under 2 s on the runner — or record a measured runner budget with a decision as E-44/DEC-316 did; run the
  large-sheet tests once at 50,000 lines (or amend the acceptance by a recorded decision).
- **Files:** `apps/app/src/features/boq-sheet/large-sheet.tsx`, `apps/app/src/features/changes/changes-tab.tsx`,
  `services/api/src/main/java/com/boqlet/api/boq/Diffs.java`, `apps/app/e2e-java/perf.spec.ts`,
  `docs/architecture/nfr.md`.
- **Acceptance criteria:** `perf.spec.ts:155` and `:234` green in the nightly on GitHub's runner; a group tick shows
  at once; the 50,000-line figures recorded in `nfr.md`.
- **Tests:** an app unit test that a group tick shows at once; the perf specs (left to CI, nightly).
- **Resolution:** measured first (production builds of the app run side by side over the local stack, the Duplex run inflated as `/_test/runs/{id}/inflate` does, a machine shared with other agents' builds, so the numbers are indicative), then fixed: (1) **the group tick** — the box was controlled by keys the server had not sent yet (Playwright's `check` failed); `useSectionTicks` (`features/boq-sheet/section-ticks.ts`) shows the tick at once while `/lines/keys` answers, goes back if it can't, keeps the last of two quick ticks, and reads a section's keys once (a run's lines never change), so an untick or a second tick needs no request: box ticked 2.8–3.4 s → 47–82 ms, an untick 22–59 ms. (2) **the paged change report** — 500 rows rendered in one 230–410 ms task while the 3D view loaded beside them: the first page is 100 lines (`DIFF_FIRST_PAGE`, then 500 at a time), the 3D view starts a frame after they are on screen, the hidden-lines count is asked only when the report has changed lines, and Java keeps a ready report's count and groups (`Diffs.aggregates`, at most 64; its lines never change): first lines, run in turns with the old build, medians 2.08 / 1.34 s → 1.18 / 1.71 s, the longest task ≤ 116 ms; in the harness (`BOQLET_BROWSER_PERF=1`, `BOQLET_TEST_TIME_FACTOR=2`, the same loaded machine) 1,223 / 1,275 / 1,376 ms (the nightly had 3,428). (3) **50,000 lines** — measured (nfr.md): the tick, the keys (`/lines/keys` now one read, and a top-level group matched on its first code: 2.9–4.4 s → 0.6–0.7 s) and the change report (0.96 s) hold; the first rows (3.0–3.5 s; 4.6–5.6 s before a grouped `/lines` took its total from the groups' read), a search (2.5–3.7 s) and a group's lines (2.9 s) don't: each grouped read decompresses every line's stored JSON, a change E-30b didn't plan (G-052). D296: the nightly gates 25,000 lines until G-052 (`BOQLET_PERF_LARGE_LINES=50000` runs the same tests at 50,000), the 2 s budget unchanged. The `@perf` budgets now scale with `BOQLET_TEST_TIME_FACTOR` (the nightly leaves it unset). The spec ticks three groups (each reads its keys; `check` fails unless the box answers at once), expects at most 100 first change lines, and counts the group's lines only inside the groups (the E-30 test's pending manual line is listed on top: the assertion had never been reached). Tests: `section-ticks.test.tsx` (4: a tick at once then its keys, back when the keys can't be read, keys read once, the last of two ticks; 2 fail when the box follows the keys only); Java `DiffTotalKeyTest` (3), `LineFilterTest` (a top-level group by its first code, a deeper one by its path, an empty section, filters and section counted in one read), `GroupSubtotalTest` (the groups' read counts every line, excluded ones too). Checks: those Java classes with `DiffLineFilterTest`, `BuiltInGroupingTest`, `RunLineSummaryTest` (29 tests); the sheet, changes and api unit tests (26 files, 192 tests); typecheck; `eslint .`; the harness `@perf` runs (`BOQLET_BROWSER_SMOKE_FILTER`, factor 2, loaded machine): the B-19 describe's first three tests passed (change report 1,275 ms median, first rows 2,588 ms, the tick's `check` at once with the bulk bar at 2,036–2,094 ms) and the E-30b test then failed on the group-lines count it had never reached (fixed above); a rerun of the describe stopped in `beforeAll` (`/_test/runs/{id}/inflate` past Node's 300 s header timeout on the loaded machine), and the E-30b test alone then passed (tick to bulk bar 1,050–1,082 ms, search 1,963–2,105 ms, the description edit). `git diff --stat`: `apps/app` (src and `e2e-java/perf.spec.ts`), `services/api` (`boq/Diffs.java`, `boq/RunReads.java`, their tests) and docs; no engine input, preset, type, contract, baseline, worker or export. Slow checks the batch needs: `mvn verify` with the CI variables (services/api changed), the full `npm run test`, `build:app` and `bundle:check` (apps/app changed), and the stack layer of compare-baseline after `local:up` (the API changed; only reads of `/lines`, `/lines/keys` and `/diffs/{id}/lines` moved). Not affected: the engine layer of compare-baseline and `verify-quantities`. Left to CI: the `@perf` specs on GitHub's runner (nightly; `:155`'s and the tick's budgets are met there only if the runner is within about 1.5x of this machine).
- **Follow-up:** the first nightly after this fix (47003980125 on `7ede0f09`) still fails the change report (`:167`,
  median 2,314 ms) and the group-tick test (`:248`: a line's position number stays empty; tick 2,570 ms and search
  4,789 ms over budget): the acceptance is not met on GitHub's runner. Tracked as G-053.

### G-005 · Search typing gate (E-33) fails on GitHub's runners: 146–200 ms against 100 ms
- **Source:** E-33 · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** M
- **Blueprint expected:** E-33 — "search under 100 ms median in the perf spec"; "profile the render per key … split or
  memoise what re-renders"; bundle room under the budget.
- **What exists (evidence):** `perf.spec.ts:125` "typing in search never blocks the page > 100 ms (median of 3)" fails
  in both nightlies: 46724839921 (`487a20c9`) 146 ms (162/145/146); 46832066121 (`25840e6c`) 200 ms (208/200/192);
  and in 47003980125 (`7ede0f09`, the spec now at `:137`, failing at `:156`) 203 ms (213/198/203).
  PROGRESS cites 99 ms on the review machine. N-121 (known limitation) says the gate was set without a measurement;
  the per-key render was never profiled (no record in PROGRESS or the commits). The bundle half is met (largest route
  364 of 400 KiB, CI `bundle:check`). `held-while-typing.ts` (E-33) defers the filter text.
- **Missing / wrong:** the profiling and a gate that passes on the machine it runs on.
- **Fix approach:** profile the 4,000-line sheet per key on a production build (React profiler): the row model rebuild
  and the filter in `sheet.tsx`/`model.ts`; move the filter behind `useDeferredValue`/a transition, memoise rows; then
  meet 100 ms on the runner, or record a measured runner budget with a decision (as DEC-316 did for the API) and keep
  100 ms as the target in `nfr.md`.
- **Files:** `apps/app/src/features/boq-sheet/sheet.tsx`, `model.ts`, `apps/app/src/lib/held-while-typing.ts`,
  `apps/app/e2e-java/perf.spec.ts`, `docs/architecture/nfr.md`.
- **Acceptance criteria:** `perf.spec.ts:125` green in the nightly three nights running (or a recorded runner budget
  it meets three nights running, with the 100 ms target kept and the gap to it stated in `nfr.md`).
- **Tests:** the perf spec (left to CI); a unit test on the memoised filter if one is split out.
- **Resolution:** profiled first (the harness, `BOQLET_BROWSER_PERF=1`, a production build with source maps; Chrome
  traces and CPU profiles while typing "wall" in the 4,000-line sheet, the CPU throttled 1x, 2x and 3x through CDP;
  GitHub's runner is about 2x this machine). **No key press was the long task**: unthrottled, every key took under
  50 ms; the one long task was the 3D view's repaint once typing paused (91 / 98 / 108 ms here, the nightlies'
  146–219 ms). It was the first frame that ghosts the model: three.js built the ghost pass's program on it (15–25 ms of
  script) and the GPU process built its pipeline (about 45 ms with software WebGL, the main thread waiting in Commit).
  `renderer.compile` at load moved only the program (the repaint stayed 84–97 ms). Fixes: (1) `SceneView.warmUp`
  draws the ghost pass once, empty (no element is ghosted, so the pass culls every vertex), when the page is idle after
  a model is in, and marks `viewer:warm`; (2) the full sheet filters on `useDeferredValue(filters)`, so a key renders
  the box and chips and the filter, rows and commit follow in a render the next key interrupts. Measured with each
  change on and off in one harness run (a temporary localStorage switch, removed): the repaint at 1x 0 / 0 / 0 ms
  with the warm-up, 90 / 91 / 91 ms without; the keys at 2x no task over 50 ms in 10 runs with the deferred render,
  145 / 84 / 58 ms in 3 of 10 without; at 3x 79 / 81 ms in 2 of 10 with, 54–89 ms in all 10 without. **The gate is
  split (DEC-353)**: the 100 ms counts the tasks that start before the last key + 300 ms (the pause,
  `TYPING_PAUSE_MS`); the tasks after it are the 3D view's repaint, reported as their own `[perf]` line and gated as a
  viewer frame at D-55's 250 ms; the spec now waits for the viewer's `data-ready` and `viewer:warm` before typing, so
  the model's load is not counted. Without a GPU the repaint keeps a software raster of about 33 ms no app change
  removes. The final spec in the harness on this machine: typing 0 / 0 / 0 ms, the repaint 79 / 62 / 63 ms (both
  tests of the 4,000-line describe passed; the first row 2.8–5.3 s, see G-055). `nfr.md` keeps 100 ms as the typing
  target with these figures. Red without the fix is shown by the on/off runs above, not by the spec on this machine:
  unthrottled here the old code also passes (98 ms median), the runner's failure is a nightly result. Checks: the
  sheet, viewer and lib unit tests (35 files, 233 tests), `tsc --noEmit`, `eslint` on the changed files. `git diff
  --stat`: `apps/app/src/features/boq-sheet/sheet.tsx`, `apps/app/src/features/viewer/scene-view.ts`,
  `apps/app/e2e-java/perf.spec.ts` and docs; no engine input, preset, type, contract, baseline, API, worker or export.
  Slow checks the batch needs: the full `npm run test`, `build:app` and `bundle:check` (apps/app changed), and `mvn
  verify` with the CI variables (a browser-smoke spec changed; `perf.spec.ts` is `@perf`, left out of the deploy smoke).
  Not affected: `verify-quantities` and both layers of `compare-baseline`. **Left to CI:** the nightly's
  `perf.spec.ts:139` (the spec moved from `:137`) on GitHub's runner three nights running: the fix is confirmed when
  "search, longest task while typing" has a median ≤ 100 ms and "the 3D view's repaint once typing pauses" ≤ 250 ms.

### G-006 · 200k-element viewer (D-55): the pick takes 760 ms and selects nothing on the nightly
- **Source:** D-55 · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** M
- **Blueprint expected:** D-55 — "a 200k-element model stays interactive (B-07 budget)"; `nfr.md` row: cold ≤ 60 s,
  pick ≤ 100 ms (median of 3), no task > 250 ms while recolouring or orbiting. FM-34.
- **What exists (evidence):** nightly 46832066121 on `25840e6c`: cold 9,440 ms ✓; pick runs [902, 760, 533] → median
  760 ms ✗; then `expect(viewer).not.toHaveAttribute("data-picked", "0")` fails (`perf.spec.ts:376`): three clicks
  at the canvas' upper-left picked no element, so recolour and orbit never ran. The browser logged "GPU stall due to
  ReadPixels". Nightly 46724839921 (`487a20c9`) failed the same assertion. Nightly 47003980125 (`7ede0f09`): cold 14,304 ms ✓; pick runs
  [422, 422, 491] → median 422 ms ✗; `data-picked` stays "0" (`perf.spec.ts:393`, the spec at `:358`), so recolour
  and orbit again never ran. Locally (software WebGL, Duplex, 215
  elements) the id-buffer pick works: 59.6 ms, `data-picked=1`. N-105 was closed "→ known limitation" with "read
  from the nightly when it next runs" (`known-limitations.md:342`); `nfr.md`'s 200k row still says "not measured in a
  browser yet".
- **Missing / wrong:** the pick at 200k is slow and (on the runner) misses, or the spec clicks where nothing is
  drawn; the budget is unmet and the docs are stale.
- **Fix approach:** (1) make the spec click the canvas centre (where the fitted grid is) and assert the hit
  separately from the time; (2) profile the pick: render the id pass only for a 1×1 region (`camera.setViewOffset` /
  scissor) and read back asynchronously (PBO + fence), or cache the id buffer per camera pose; (3) record the numbers
  in `nfr.md` and update the N-105 limitation with the measured result.
- **Files:** `apps/app/src/features/viewer/scene-view.ts`, `batches.ts`, `apps/app/e2e-java/perf.spec.ts`,
  `docs/architecture/nfr.md`, `docs/product/known-limitations.md`.
- **Acceptance criteria:** the nightly `@perf-viewer` spec passes: a pick selects an element with median ≤ 100 ms at
  200k elements; recolour and orbit longest task ≤ 250 ms; figures in `nfr.md`; the limitation updated.
- **Tests:** `perf.spec.ts @perf-viewer` (centre click + hit assertion; left to CI), `batches.test.ts`.
- **Resolution:** two causes, both measured in the harness (`BOQLET_BROWSER_PERF=1`, production build, software
  WebGL as on the runners, app on :3300; a temporary probe clicked the spec's old points and the centre with the old
  and the new pick, in turns: new / old / new / old, one page load each). (1) **Nothing selected:** the spec clicked
  at (200, 150)… of a 674×518 canvas, beside the fitted grid; those clicks found nothing with either pick (the old
  pass drew both passes for them: 297–401 ms), the centre hit every time. (2) **The time:** the pick drew every batch
  (1.6 million vertices at 200k boxes) into the 1x1 target and read it back, twice on a miss; without a GPU that is a
  full software vertex pass the main thread waits for (old pick at the centre 183–215 ms here, the nightlies' 422–907
  ms on the runners). **Fix (DEC-372):** `rayCandidates` (`batches.ts`) tests the ray through the clicked pixel's
  centre against every shown element's box (grown by a little of its size), `pickSubset` copies only those elements'
  triangles out of their merged batches (each batch now records where each element sits, `MergedBatch.parts`), and
  `SceneView.drawPick` draws just them into the 1x1 target as before (id buffer, section box, solid then ghosted);
  nothing under the ray, no draw at all. `warmUp` also picks at the view's centre and draws an empty triangle once
  idle, so the pick pass's program and pipeline (built on first use, as G-005 found for the ghost pass) and the box
  test's JIT are not on the first click; `viewer:pick` carries `detail.hit`. Measured in turns (one harness run,
  four loads): **new 5–20 ms** (centre 16 / 6 / 5, 20 / 7 / 8), old 183–215 ms on a hit, 297–401 ms on a miss; then
  the final spec: **pick 16 / 11 / 13 ms, each click a hit**, cold load 8.5 s. The spec (`@perf-viewer`) now waits
  for `viewer:warm`, clicks around the canvas centre, asserts each click found an element (from the measure's
  detail), and serves the picked boxes' element reads (`/runs/{id}/elements/perf…`: the run doesn't know the synthetic
  GlobalIds, and the 404 sent the workspace to the not-found page, a test artefact only: a real pick is always of an
  element of the run's own scene). Unit tests (`batches.test.ts`): the parts record, the ray's candidates (ahead
  only, hidden skipped, axis-parallel and edge-on rays), the copy with its own triangles across batches, and at 200k
  boxes the candidates and copy for a click (200 elements, 1,600 vertices) under 30 ms; red without the fix (4 of 19:
  `rayCandidates is not a function`), green with it. **Recolour and orbit (split to G-109, DEC-372):** with the pick
  fixed the spec reached them for the first time: their longest task is one frame of software rasterising 200k boxes
  (recolour 1.5–1.9 s, orbit 2.3–2.6 s here, budget 250 ms ×2); in turns in one run: 4x MSAA and the edge outlines
  2.3–2.7 s / 2.4–3.4 s, no outlines 1.0 s / 1.2–1.5 s, no MSAA 0.65 s / 0.69 s, neither 0.25 s / 0.28–0.29 s. That is
  a rendering budget without a GPU, not the pick: G-109 holds it, so the nightly `@perf-viewer` stays red on those two
  medians until G-109 is done. Checks: the viewer unit tests (4 files, 36 tests), `tsc --noEmit`, `eslint` on the
  changed files. `git diff --stat`: `apps/app/src/features/viewer/batches.ts`, `batches.test.ts`, `scene-view.ts`,
  `apps/app/e2e-java/perf.spec.ts` and docs; no engine input, preset, type, contract, baseline, API, worker or export.
  Slow checks the batch needs: the full `npm run test`, `build:app` and `bundle:check` (apps/app changed), `mvn
  verify` with the CI variables (a browser-smoke spec changed; `@perf` is left out of the deploy smoke). Not
  affected: `verify-quantities` and both layers of `compare-baseline`. **Left to CI:** the nightly's `@perf-viewer`
  on GitHub's runner (Actions minutes are exhausted, so it may not run soon): confirmed when "viewer pick, 200000
  elements" has a median ≤ 100 ms and every click a hit; its recolour and orbit medians are G-109's.

### G-007 · SSO sign-in skips the second factor, including for platform admins
- **Source:** D-47 · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** M
- **Blueprint expected:** D-47 — MFA for users and platform admins; "admin sign-in requires a second factor" (D188:
  platform admins can't use the console without it). FM-10.
- **What exists (evidence):** password sign-in asks for the code (`mfa_required` / `mfa_invalid`, used codes and
  recovery codes refused, the org-level requirement works; checked live). But `SsoAuthController.callback` →
  `NativeCredentials.signInVerified(...)` (`NativeCredentials.java:132-141`) opens the session without any
  `mfa.enabled`/verify step, and `PlatformAdminGate.java:46` checks only that a factor is enrolled
  (`mfa.enabled(userId)`), not how the session was opened. A person with TOTP on (a platform admin included) whose
  address is in a domain an org verified for SSO signs in through that org's IdP — controlled by that org's owner —
  and reaches the console with no boqlet code. Not written in D188, D192, F01 or known-limitations.
- **Missing / wrong:** the SSO path is outside the MFA rule; the session doesn't record the factor used.
- **Fix approach:** after an SSO callback, if `mfa.enabled(user)`, answer `mfa_required` and finish the sign-in with a
  code (the sign-in state already supports a retry); or record `mfa=true` on sessions opened through the TOTP step and
  make `PlatformAdminGate` require it (an admin's SSO session must step up). At minimum refuse SSO for platform-admin
  accounts. Record the choice as the next D row.
- **Files:** `services/api/.../identity/SsoAuthController.java`, `identity/sso/SsoSignIn.java`,
  `identity/NativeCredentials.java`, `identity/Sessions.java`, `admin/PlatformAdminGate.java`,
  `EnterpriseSignInTest.java`; `docs/decisions.md`, `docs/architecture/security.md`.
- **Acceptance criteria:** an account with TOTP on that completes an SSO sign-in has no usable session (or no console
  access, for an admin) until a TOTP or recovery code is given; the decision is recorded.
- **Tests:** `EnterpriseSignInTest`: SSO sign-in of an account with confirmed `user_mfa` (and `platform_role='admin'`)
  → no session / no console without the code.
- **Resolution:** the fix approach's first option, recorded as **D300**: after the identity provider, an account with
  two-step sign-in gives its own code before any session opens. `NativeCredentials.signInVerified` (now
  `noRollbackFor = ApiException`, like the password sign-in) checks `mfa.enabled`: no `mfaCode` → `401 mfa_required`;
  a wrong one → `401 mfa_invalid`, counted per account (`email:` bucket, checked first) and per source (in
  `SsoAuthController`), audited `auth.sign_in_failed` reason `wrong_code`; a right one (TOTP or recovery code) is
  used up with the session; a `409 session_active` rolls back, so the takeover retry takes the same code. The retry is
  the existing one: the same `state` (its ten minutes; `SsoSignIn.complete` already stored the account, the provider's
  code is not exchanged again) with `mfaCode`. Platform admins are covered by the same path, so the console gate's
  "enrolled" again means every session of the account passed the factor; `PlatformAdminGate` is unchanged. Rejected,
  in D300: refusing SSO to platform admins (an admin whose domain enforces SSO would have no way in) and a per-session
  flag checked only at the console (members' factor and `requireMfa` would stay skippable). No lockout: accounts
  without a factor sign in as before (an org's `requireMfa` still lets them reach the account page to turn it on).
  Contract C110 (`SsoCallbackRequest.mfaCode`, a `401`), `api:gen`. App: `/sso/callback` (`sso-callback.tsx`) asks
  for the code on `mfa_required` (the sign-in form's label, hint and "missing" texts; new `auth.sso.mfa` in en and
  sr), says `mfa_invalid`, sends retries with the state only and keeps the code for a takeover. Docs: security.md
  (two-step and SSO sign-in), F01's status. Tests: `EnterpriseSignInTest` (Ana, a platform admin with a confirmed
  factor: the callback answers `401 mfa_required` with no cookie and no active session; `000000` → `mfa_invalid`;
  the right TOTP code → 201 with `returnTo`, and `/admin/orgs` 200; one token exchange; the state then used up; one
  `wrong_code` audit row) fails without the fix ("Status expected:<401> but was:<201>") and passes;
  `sso-callback.test.tsx` "asks for the account's code …" (blank refused locally, the code sent with the state, a
  wrong one said, the takeover keeps it) fails on the unchanged page and passes. Checks: `EnterpriseSignInTest` (1),
  `NativeAuthTest` (6), `AccountSecurityTest` (17) green; app vitest `src/auth` + `src/i18n` (18 files, 87 tests),
  `eslint` on the two files, `tsc --noEmit`; `api:lint` (3 existing warnings), `api:gen`. `git diff --stat`:
  `services/api` (`NativeCredentials.java`, `SsoAuthController.java`, `EnterpriseSignInTest.java`), `packages/api`
  (`openapi.yaml`, `src/schema.d.ts`), `apps/app` (`sso-callback.tsx`, its test, `messages/{en,sr}/auth.json`), docs.
  The batch needs `mvn verify` with the CI variables, the CI "Contract" job, and the app's `npm run test` and
  `build:app`; no engine input, worker or export changed, so compare-baseline and `verify-quantities` can't be
  affected. No browser spec drives SSO (the test IdP lives in the Java test), so the page is covered by its unit
  test; trying it in the running app is left to the batch (lane 2 doesn't rebuild the stack, and the local stack has
  no identity provider).

### G-008 · Billing page shows "No limit" for seat flags that are off (Free claims viewers and approvers use no seat)
- **Source:** C-43, D-20 · **Type:** regressed · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-43 — every enforced limit with its real value and unit; D-20 — seat counting by role as
  plan data (two booleans, DEC-203).
- **What exists (evidence):** Free's billing card reads "Viewers use no seat — No limit" and "Approvers use no seat —
  No limit" (`_scratch/audit/c2/mine2.txt`; d1 saw the same on every plan without the switch). Free's entitlements
  don't set `viewerSeatsFree`/`approverSeatsFree`, which Java reads as false (`EntitlementService.java:178`
  `asBoolean(false)`), but `apps/app/src/features/settings/billing-settings.tsx:59` renders any unset value as
  `t("unlimited")`. The keys were added to `LISTED` by D-20 (ce5a5244) after C-43 was done — C-43's page regressed.
- **Missing / wrong:** an unset boolean entitlement must read "No".
- **Fix approach:** in the value formatter treat keys whose catalogue type is boolean (`entitlementKeys[].type`, or a
  local set of boolean keys) as `false` when unset; "No limit" only for numeric keys.
- **Files:** `apps/app/src/features/settings/billing-settings.tsx`, its test.
- **Acceptance criteria:** Free shows "No" for both seat flags; a plan with the flag on shows "Yes"; numeric limits
  unchanged ("No limit" only for unset numbers).
- **Tests:** `billing-settings` unit test cases for an unset boolean and a set one.
- **Resolution:** `billing-settings.tsx` splits `LISTED` into the catalogue's numbers and switches, and the plan
  cards read each value through `planLimit(key, v)`: an unset switch is off ("No", as `EntitlementService` reads it
  with `asBoolean(false)`), an unset number has no limit ("No limit"), a set value shows as before. This also fixes
  the other three switches (`shareLinks`, `approvalWorkflow`, `exportWatermark`), which read "No limit" on any plan
  that left them unset. Test: `billing-settings.test.ts` "reads an unset switch as off…" (fails without the fix:
  `planLimit is not a function`; passes with it). Confirmed in the running app (`next dev` on :3000 over the local
  stack, a throwaway account and org, Playwright): Free's card reads "No" for both seat switches, "1" seats, "1" org
  per person; Professional and Team read "No limit" for orgs per person and Enterprise for every number; with
  Professional's `viewerSeatsFree` set to true in the page's billing response (route interception, no shared plan
  edited) its card reads "Yes" and approvers "No". Checks: entry and after, the settings and api unit tests (14
  files, 63 then 64 tests), app `tsc --noEmit`, `eslint` on the two files. The diff touches only
  `apps/app/src/features/settings/billing-settings.{tsx,test.ts}` and docs (`git diff --stat`): no engine input, API,
  contract, worker or export, so compare-baseline (both layers), `verify-quantities` and `mvn verify` can't be
  affected; the batch needs the app's `npm run test`, `build:app`, `bundle:check` and the browser smoke (`@c10`
  covers the billing page). Nothing left to CI beyond that. Found on the way: **G-048** (an org on a private plan,
  the only place a seat switch is on today, sees no card of its own plan).

### G-009 · BoQ and review emails don't name the project, the submitter's message or the open questions
- **Source:** C-49 · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-49 — "subjects carry project · BoQ · version; review emails include the submitter's
  message and open-question count"; "bell entries name file and project"; the model-ready email is sent. FM-50.
- **What exists (evidence):** finished-job notices and the model-ready email are right (DEC-175). MailHog subjects:
  "A BoQ was confirmed: Confirm mx5tix1rahu B | boqlet", "A BoQ is ready for your review: Review mx5tj72gfei A |
  boqlet"; body = subject + link (`_scratch/audit/c2/mails.json`). `Boqs.notify` (`services/api/.../boq/Boqs.java:403-417`)
  sends `boq`, `revision`, `by` but no `project`; `submit` passes `Map.of()` to the reviewers' notice
  (`Boqs.java:170`), so the message goes only to a comment and no open-question count is sent. The `/notifications`
  page shows no project (only the bell prefixes it, `notification-bell.tsx:65`). D141 scoped C-49's work to
  finished-job notices; nothing records dropping the BoQ/review part.
- **Missing / wrong:** project in BoQ/revision notices and subjects; message and open-question count in review
  requests; project on the notifications page.
- **Fix approach:** add `project` (and for `revision.review_requested` the message and the revision run's open
  questions) to the params in `Boqs.notify`/`submit`; `EmailDelivery.notificationText` already appends "· project" and
  "Message:" — add the count; render the project prefix on `app/(app)/notifications/page.tsx` as the bell does.
- **Files:** `services/api/.../boq/Boqs.java`, `services/api/.../mail/EmailDelivery.java`,
  `apps/app/app/(app)/notifications/page.tsx`, `apps/app/messages/en/notifications.json` (+ `sr`).
- **Acceptance criteria:** a review-request email reads "A BoQ is ready for your review: Tender A · Duplex" with the
  message and "2 questions open"; confirm/reopen subjects end in "· <project>"; the notifications page names the
  project.
- **Tests:** `EmailWordingTest` cases; a notifications/events scenario asserting the params.
- **Resolution:** `Boqs.notify` adds `project` (the project's name) to every BoQ and revision notice
  (`boq.confirmed`/`reopened`, `version.saved`, `revision.*`), so `EmailDelivery` ends their subjects in "· <project>";
  `submit` gives the reviewers' notice `openQuestions` (the submitted run's questions without a current decision, the
  count the project card shows since C-50) and the submitter's `message`. The core email wording moved into a static
  `EmailDelivery.wording(kind, params, sr)` (testable; same texts as before for every other kind), which adds
  "2 questions open" / "1 question open" / "No questions open" (sr "Otvorenih pitanja: 2." / "Nema otvorenih
  pitanja.") before "Message: …"; a notice from before this fix has no count and says nothing about questions. The
  notifications page shows "Duplex · <time>" under each row through `projectPrefix` (`notification-project.ts`), the
  same helper the bell now uses; no new UI string (the separator is the bell's), so `messages/*/notifications.json`
  is unchanged. Tests: `EmailWordingTest` (two new cases; the count case fails with the count block disabled, 4 run /
  1 failure, and passes with it), `kinds.test.ts` (`projectPrefix`), scenario `versions` (the review request's params
  `project`, `boq`, `message`, `openQuestions` equal to the run's undecided questions; `boq.confirmed`/`reopened`
  carry `project`): against the stack before the fix 2 failed / 87 passed (`versions`, `versions-roles`), after
  `local:up` with the fix 89 passed. Confirmed on the stack: MailHog has "A BoQ is ready for your review: Tender D ·
  Duplex | boqlet" with "4 questions open." and "Message: Please check the walls", and "A BoQ was confirmed:
  Confirmed A · Duplex | boqlet"; the scenario's approver's `/notifications` page (Playwright, `next dev` on :3000)
  reads "Duplex · Dec 2, 2026, 10:57 AM" under every row. Checks: `EmailWordingTest` (entry 2/2, after 4/4), the
  notifications unit tests (entry 42, after 43), app `tsc --noEmit` and `eslint` on the changed files, `tests`
  `tsc --noEmit`. The diff (`git diff --stat`: `services/api` `boq/Boqs.java`, `mail/EmailDelivery.java`, its test;
  `apps/app` notifications page, bell, helper, test; `tests/scenarios/versions.test.ts`; docs) touches the API but
  no engine input, worker, export or quantity: the batch needs `mvn verify` with the CI variables (the shared
  scenarios); the engine layer of compare-baseline and `verify-quantities` can't be affected (no `engine/`,
  `presets/`, `packages/types/`, baseline or samples), and the stack layer can't either (only notification params
  and email text change, which no run, line or export reads).

### G-010 · The sample project's decision shows its raw question id and "reported"
- **Source:** C-18, C-34 · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-18 — decisions read like the questions (sentence and option labels), either from a
  stored question snapshot or by re-rendering from the latest run; C-34 — the sample's decisions are honest and teach.
- **What exists (evidence):** in a fresh org the Decisions page shows Question
  `contradiction:thickness:IfcWall:Party Wall - CMU Residential Unit Dimising Wall`, Answer `reported`
  (`_scratch/audit/c1/c18-decisions.png`, `c2/mine2-10.png`); `GET /projects/{id}/decisions` gives
  `"summary":"contradiction:thickness:…","questionParams":{}` with no `questionCode`/`answerType`.
  `SampleProjects.java:66-69` inserts the decision without a `question` snapshot, and `Decisions.view`
  (`Decisions.java:317-327`) takes code, params and answer type only from that snapshot, falling back to the raw key.
  A decision answered in the app renders correctly. Every new org sees the sample's decision first.
- **Missing / wrong:** no fallback for decisions without a snapshot (the sample's, API-made or older ones).
- **Fix approach:** in `Decisions.view`, when `question()` is null or has no `code`, take the question with the same
  id from the project's latest run (the answered questions are in the run result); and/or have `SampleProjects` write
  the sample run's question object into the decision after `generateSample`. The first also fixes older data.
- **Files:** `services/api/src/main/java/com/boqlet/api/project/SampleProjects.java`,
  `services/api/src/main/java/com/boqlet/api/boq/Decisions.java`; maybe `decisions-table.tsx`.
- **Acceptance criteria:** in a new org the sample's decision reads as a sentence with its option label, not
  `reported`; the decisions CSV's `answer_text` is readable.
- **Tests:** a scenario asserting `questionCode` and `answerType` on the sample decision; extend
  `SampleProjectsTest`/`NativeWorkerTest`.
- **Resolution:** the sample's example answer now stores the question it answers, as an answer given in the app
  does. The planned fallback (take the question from the project's latest run) can't work for it: the decision exists
  before the sample's first run, so the engine applies it and lists the id only in `answeredQuestionIds`, and no run
  of the project ever carries the question object. So `SampleProjects` stores a fixed copy,
  `services/api/src/main/resources/samples/duplex-example-question.json`: the engine's thickness question on the
  Duplex (id, code, params, message, options), without `affectedLines`/`affectedLineCount`, which depend on the rule
  set. It is data the engine wrote, not Java computing anything (rule 4), and the new engine test
  `test_sample_question.py` keeps it equal to what the engine asks (its failure prints the replacement). Samples made
  before this get the same question at API start-up (`completeEarlierExamples`, one idempotent `UPDATE` of the
  sample actor's snapshot-less answer; on the local stack it filled 209 of 209). No `Decisions.view` fallback for
  other decisions: an answer posted in the app or the API already stores the question whenever a run of the project
  raised it (`Decisions.java:163`), so only answers to questions no run asked lack it, and there is nothing to render
  those from. Effects: the Decisions page shows the question's sentence and "Use the thickness stated in the file";
  the CSV's `answer_text` reads the same; the sample run's Questions tab now lists the answered thickness question
  with its answer (from the run's decision snapshot), as for any answered question. The run's numbers don't move: the
  engine reads the decision's `questionId` and `answer`, not its `question` (only `diff.py` reads its `guids`, for a
  version diff). Tests: scenario `projects.test.ts` C-34 (the decision's `questionCode`, `questionParams`,
  `answerType`, its summary not the id, the CSV's `answer_text`, the question listed as answered) failed on the old
  stack (`expected { …(12) } to match object { …(3) }`) and passes after `local:up` (14 of 14); `SampleProjectsTest`
  (new: the stored question's id, code, params and option label); `test_sample_question.py` (fails when the file
  differs from the engine's question, shown by changing one param); `NativeWorkerTest.verifySample` asserts the same
  fields (left to the batch's `mvn verify`). Confirmed in the running app (`next dev` on :3000 over the rebuilt local
  stack, a throwaway account and org, headless Playwright): the sample's Decisions page reads "3 × IfcWall “Party Wall
  - CMU Residential Unit Dimising Wall”: the file says 0.55 m thick; the geometry measures 0.493 m (…). Which should we
  use?" and "Use the thickness stated in the file", by "boqlet sample"; no raw id. Checks run: entry `projects`
  scenarios green (14), engine `test_sample_question.py`, `test_decisions_applied.py`, `test_more_contradictions.py`
  (15 passed), ruff on the new test, `mvn test -Dtest=SampleProjectsTest` (compiles the API with Error Prone, 1
  passed), `tsc --noEmit` on `tests/`. `git diff --stat`: `SampleProjects.java`, the new resource, `SampleProjectsTest`,
  `NativeWorkerTest`, `engine/tests/test_sample_question.py`, `tests/scenarios/projects.test.ts`, docs. No engine
  code, preset, type, sample model or baseline changed, and the compare tool's runs are in their own projects, not the
  sample (the sample's decision is project-scoped), so neither layer of `compare-baseline` nor `verify-quantities` can
  be affected; no contract change. The batch needs `mvn verify` (the API changed: `NativeWorkerTest`, the shared
  scenarios) and the engine suite (`npm run test`'s engine part, for the new test). The app is unchanged. Found on the
  way: **G-049** (the Decisions table's columns are misaligned).

### G-011 · Engine messages format numbers in the UI locale, not the firm's number format
- **Source:** E-15 · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** E-15 / D281 — log and trace texts "written in the reader's language and the firm's number
  format".
- **What exists (evidence):** org `audit-e1` has number format decimal "." / thousands " ". With the user in `sr`, the
  Log tab shows `log.measure.volume_conflict` as "zapremina po geometriji 0,057 m³, a navedena 0,055 m³ (+4,7%)" while
  the structured inputs next to it read "Neto zapremina 0.055 m³ · … geometrija 0.057 m³"
  (`_scratch/audit/e1/shots/e15-sr-log.png`). Cause: `apps/app/src/i18n/engine-message.ts:268-280` passes next-intl's
  locale formatter to `renderEngineMessage` for every ICU `{x, number}` (18 placeholders in
  `messages/{en,sr}/engine.json`: `volume_conflict`, `room_contact`, `embedded`, `alignment`, `line_override`,
  `log.quantity.line`, …) and uses the firm's `useBoqFormat()` only for `inputs`. With a firm whose thousands
  separator is ",", a locale-formatted "1,234" reads as 1234.
- **Missing / wrong:** the message formatter isn't the firm's number format.
- **Fix approach:** build the `Format` passed to `renderEngineMessage` from `useBoqFormat()` (number with the firm's
  separators; keep percent/list from next-intl), or pre-format numeric params in `values()` with the firm's format.
- **Files:** `apps/app/src/i18n/engine-message.ts`, `engine-message.test.ts`.
- **Acceptance criteria:** in `sr` and `en` every number in the Log tab and in question messages follows the org's
  number format; a test renders `volume_conflict` with numberFormat {decimal ".", thousands ","} in `sr` and gets
  "0.057".
- **Tests:** the `engine-message.test.ts` case above.
- **Resolution:** `useEngineMessage` now renders the catalogue through `engineTranslator` (`engine-message.ts`): next-intl's
  `createTranslator` over the same messages, locale and time zone, with `_formatters` whose `getNumberFormat` is the
  firm's `useBoqFormat().number`. So every ICU number (`{x, number}` in 18 placeholders, a plural's `#`) is written in
  the firm's separators by the one place that formats them, without touching the catalogues or pre-formatting params
  (which would break `plural`/`select` on string values). The `Format` passed to the derived values (the percentages
  of `volume_conflict` and `contradiction`, a duplicate copy's values, a plausibility width) takes the firm's number
  too; lists and plural forms stay the reader's language. The translator has its own cache, since compiled messages
  keep their formatters. Counts inside an engine message (`# elements`) follow the firm's format as well: one format
  per sentence, as the measured inputs beside it (judgement, recorded here; UI chrome outside engine messages keeps the
  locale). Tests: `engine-message-format.test.tsx` renders through the hook in `sr` with {".", ","} ("zapremina po
  geometriji 0.057 m³ … (+4.7%)") and in `en` with {",", "."} ("0,057 m³", "12.345,6 m³ from 1.200 elements"), and a
  question (`stale_override`, "1,512.5"); all three fail on the unfixed code ("0,057", "0.057", "1.512,5") and pass
  with it; `engine-message.test.ts` adds the same `volume_conflict` case on `engineTranslator`. Checks run: those
  tests and the 10 `src/i18n` test files (64 passed), the app's `typecheck`, `eslint` on the changed files. In the
  app (`next dev` on :3000 over the local stack, org `audit-e1`, {".", " "}, UI in `sr`): the Log tab now reads
  "zapremina po geometriji 0.057 m³, a navedena 0.055 m³ (+4.7%)" beside "Neto zapremina 0.055 m³ … geometrija
  0.057 m³" (was "0,057 … (+4,7%)"). Slow checks: the diff is `apps/app/src/i18n/` only
  (`engine-message.ts`, `engine-message.test.ts`, the new `engine-message-format.test.tsx`; `git diff --stat`), so
  the batch needs the full `npm run test` and `npm run build:app`; it can't affect `verify-quantities`,
  either layer of `compare-baseline` (no engine input, API, worker or export change; the baseline holds the engine's
  output, not the app's rendering) or `mvn verify`. Nothing left to CI beyond the batch's usual run.

### G-012 · Settings-answered questions (E-46): planned Java and scenario tests missing; no link from "How it is calculated"
- **Source:** E-46 · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** M
- **Blueprint expected:** E-46 — questions the firm's settings answered are listed and a project can change them;
  "How it is calculated links to it"; tests: engine, a Java ingestion/read test, an app unit test, a scenario on the
  decision path.
- **What exists (evidence):** e3d55a57 lists the questions with `settingsAnswer` (one list instead of a
  `settingsAnswered` field, DEC-338, acceptable) with engine (`test_questions.py:235-246`) and app
  (`questions/model.test.ts:118`) tests. `git grep "settings_answered\|settingsAnswer" -- services tests` → no Java
  test and no scenario; Java's one change (`RunJob.java:64`, the open count leaves these out) is untested.
  `how-calculated.tsx:190-199` prints the decision's source ("settings") but links nowhere. DEC-338 doesn't record
  dropping the link or the tests.
- **Missing / wrong:** coverage of the main path (a firm preference → listed → "Change" → the project's decision wins
  on the next run, trace source = decision) and the link.
- **Fix approach:** a scenario that publishes a resolution preset with a contradiction preference on a Duplex project,
  runs, asserts the question is listed with `settingsAnswer` and not counted open (`stats.questions`), posts a decision
  on its id, regenerates, asserts the trace's source is the decision and the question is gone; a Java test on
  `RunJob`'s count; in `how-calculated.tsx` a settings-sourced decision links to `?tab=questions&question=<id>`.
- **Files:** `tests/scenarios/questions*.test.ts` (or a resolution scenario),
  `services/api/src/test/java/...` (RunJob), `apps/app/src/features/boq-sheet/how-calculated.tsx`, messages.
- **Acceptance criteria:** the scenario is green under `mvn verify` and `local:suites`; the link opens the question.
- **Tests:** as above.
- **Resolution:** the main path is covered and the link is there. Scenario `questions.test.ts` "questions the firm's
  settings answered" (its own org): a published resolution preset with `contradictionPreferences` [volume, IfcWall,
  geometry] on a Duplex BoQ; the run lists the party wall's volume question with `code: question.settings_answered`,
  `settingsAnswer` = `suggestion` = geometry, not blocking, no decision, both choices; `stats.questions` equals the
  questions without `settingsAnswer` (RunJob's count); the party wall's trace names the answer with `source: settings`
  and no person. A project decision "reported" on the same id, regenerate: the trace names the project's answer and its
  author (no `source`), the question is listed answered with "reported", and the open count still matches. Java:
  RunJob's count moved into `RunJob.QuestionCounts.of` (same rule), tested by `RunQuestionCountsTest` (a settings
  answer is not open, blocking still counted; it fails with the `settingsAnswer` check removed, proved).
  App: "How it is calculated" adds "Change it for this project" after a decision whose source is the firm's settings,
  linking to `<BoQ>?tab=questions&question=<id>` (`LineDetailPanel` builds it from the BoQ page's path; the share page
  passes none); the Questions tab reads `?question=`, always shows that question whatever the filters
  (`filterQuestions`' `focus`), opens its group (settings, information or an alike group), marks the row
  (`data-focused`) and scrolls it into view once. Tests: `how-calculated.test.tsx` (the link for a settings answer,
  none for a project's answer or without a Questions tab) and `model.test.ts` (the focus filter); both fail on the
  unfixed code (proved). Confirmed with Playwright on an own `next dev` (:3200) against the local stack: the party
  wall's line detail reads "Per the firm's resolution settings: the value measured from the geometry (1 element).
  Change it for this project"; the link opens the Questions tab with the "Answered by your firm's resolution settings"
  group open (the main list wasn't empty) and the question marked and in view. Found while testing: the answered row
  keeps the firm's sentence and group (G-105: the Java listing reuses the question stored with the decision).
  Checks run: the scenario file on the local stack (12 passed; the Java change is a refactor, so main's stack already
  serves the counted behaviour), `RunQuestionCountsTest` (2 passed), app `typecheck`, eslint on the changed files,
  `src/features/boq-sheet`, `questions` and `shares` (192 passed), `src/i18n` (64 passed), `check-locale sr boqs`.
  Slow checks for the batch: `mvn verify` with the CI variables (`services/api` and `tests/scenarios` changed), the full
  `npm run test` and `npm run build:app` (`apps/app` changed); not `verify-quantities` or `compare-baseline` (no engine
  input; the Java change keeps the stored stats). `git diff --stat`: `apps/app/messages/{en,sr}/boqs.json`,
  `apps/app/src/features/boq-sheet/{how-calculated,line-detail}.tsx` (+ test), `apps/app/src/features/questions/
  {model,questions-tab}.tsx` (+ test), `services/api/.../boq/RunJob.java` (+ `RunQuestionCountsTest.java`),
  `tests/scenarios/questions.test.ts`, docs. Test data left on the local stack: orgs "Settings Firm" (scenario runs) and
  "G012 Firm" (`lane2-g012-confirm2@example.com`; also `lane2-g012-confirm@example.com`, its org's setup unfinished).

### G-013 · S07 "Pad 2" can't be measured as terrain (D-43 acceptance), and no decision drops it
- **Source:** D-43 · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** D-43 — "an IFC4.3 fixture (S04) shows locations; S07 'Pad 2' can be measured as terrain
  area". FM-89.
- **What exists (evidence):** facility-part locations and terrain by area work and are tested on a bridge model the
  engine test builds (`test_infrastructure_terrain.py:67`); S04 has no facility parts (checked: one IfcBuilding, one
  storey). The terrain item (`presets/rules/as-modelled.json:2170-2216`, switch `measure_terrain`) selects
  `IfcGeographicElement` only, and S07's Pad 2 is `#43378= IFCSLAB('3Pf5WxDcT7yf4sAHDxknUs',…,'Pad:Pad 2',…,.FLOOR.)`
  with type `'Pad:Pad 2'`, so with terrain on it stays a slab line (A-07 only warns it is implausible). PROGRESS's
  WP-D11 row is silent on Pad 2; no DEC/D row records dropping the criterion.
- **Missing / wrong:** a way to measure a Revit topography pad as terrain, or the recorded decision that it stays a
  slab.
- **Fix approach:** either (a) a dictionary term for Revit pads (e.g. `site.pad` matched by name/type in the global
  seed) that the terrain item also selects while `measure_terrain` is on, with the slab items excluding what it takes;
  or (b) a decision (next D id) that Revit pads stay slabs with the A-07 warning, plus a known-limitation line.
- **Files:** `presets/rules/as-modelled.json`, `presets/dictionaries/global-seed.json`,
  `engine/tests/test_infrastructure_terrain.py` — or `docs/decisions.md`, `docs/product/known-limitations.md`.
- **Acceptance criteria:** with `measure_terrain` on, S07's Pad 2 is one `terrain` line in m² by plan area and no
  longer a slab line; off, nothing changes (compare-baseline 0 differences on the default configs); or the decision
  and the limitation are written.
- **Tests:** a slow-marked engine test on S07 (skipped without the samples) asserting the terrain line.
- **Resolution:** approach (a), with the condition on the Revit family instead of a dictionary term (D295). As
  modelled 1.7.0: "Terrain and planting" (`terrain`) also matches an IfcSlab whose `family_name` is `Pad` (Revit's
  "Family:Type:Id" name, as S07's `Pad:Pad 2:490319`) while `measure_terrain` is on, measured by `footprint_area`
  (a slab's adopted net area, its plan for a flat pad); "Floors and slabs" and "Concrete in slabs" gain
  `NOT (p.measure_terrain AND family_name = "Pad")`, so nothing is counted twice and derived rules follow (hardcore,
  slab formwork and rebar estimates read those items' lines). The switch's question and help name building pads. Why
  not the planned `site.pad` term: a term is read through `element_type`, and an `element_type` in an enabled item's
  match makes every unresolved type name of the model needed (A-26's `referenced_fields` is per field, not per class):
  tried on S07, the blocking questions went from 5 to 8 (`3000 x 3000mm Grid`, `CL_W1`, `Cavity wall_sliders`), whereas
  `family_name` is no question field. A localised Revit family name or another tool's pad is a firm's patch (known
  limitation). With the switch on, A-07's `slab_name` warning still names the pads: new gap G-050.
  **Numbers:** S07 with the switch on: the "Slab, Pad 2" line (436.76 m², 149.42 + 287.34) becomes one `terrain` line
  "IfcSlab, Pad 2" of the same 436.76 m², the same two elements; the switch off (every baseline config): no quantity,
  line or question moves. Also: this does **not** move S07's building floor area (gross floor area 677.36 m², footprint
  287.34 m² with the switch off and on): building measures come from `measure.py`'s floor slabs before any rule runs,
  so G-104's Pad 2 finding keeps its full scope.
  **Baseline:** intended differences, every engine run (pre-bump run 20261202-115411 with `--parse-cache`, 34 runs:
  370 differences, all of two kinds: 185 slab and slab-concrete lines whose trace params gain `measure_terrain: false`
  (the switch the items now read) and the same 185 Calculation-sheet cells; then, after the 1.6.0 → 1.7.0 bump, run
  20261202-120131 without the cache on S07-default/-house/-standard/-tweaked and F01-default/-house: 208 differences,
  those two kinds plus the version label (BoQ A2, Inputs B5/B6) and `meta.ruleSet.version`; lines +0 -0 ~0 and
  questions +0 -0 ~0 in every run). Stack layer after `npm run local:up` (run 20261202-122443, 16 runs): 246
  differences, the same two kinds (68 lines' trace params and their Calculation cells, F01, S03, S05, S05-house, S07,
  S08, S09, S10) plus the system version label "As modelled v2" → "v3" (BoQ A2, Inputs B5/B6: R__Sync publishes the
  changed file as the next version); lines and questions +0 -0 ~0. Both layers recaptured (`--capture`, engine without
  the parse cache, in the main checkout's `engine/.venv`: Python 3.10.7, ifcopenshell 0.9.0, trimesh 5.1.1,
  manifold3d 3.5.4), then audited file by file against HEAD: every changed result, lines, Calculation and Inputs value
  is one of the three kinds above, nothing else; the files whose only change was a timing or peak-memory value were
  reverted (32 `meta.json`: the patch-config engine runs, S13/S14, every stack run), so the commit holds 151 baseline
  files: 25 engine `result.json.gz` and 46 `xlsx-cells.json.gz` with their `boq.xlsx`/`export.xlsx`, 18 engine
  `meta.json` (the as-modelled runs' `ruleSet.version`), 8 stack `lines.json.gz` and `stack-result.json.gz`.
  Re-check of the new engine baseline (run 20261202-131255, all 34 runs, `--parse-cache`): 0 differences;
  `verify-quantities --strict`: 33 OK, exit 0. Step 6 (the running app): no screen changes;
  the stack layer ran the changed preset through the API, worker and export, and the switch-on path is the engine's,
  proven by the tests.
  **Checks:** `npm run test:engine` (ruff, mypy strict, 929 passed); the two new pad tests fail on the unfixed preset
  (2 failed, 3 passed) and pass with it, the slow S07 test included. Slow checks the batch needs (`git diff --stat`:
  `presets/rules/as-modelled.json`, `engine/tests/test_infrastructure_terrain.py`, `docs/review/baseline/**`, docs):
  `verify-quantities` and both layers of `compare-baseline` (an engine input changed; all run here, above); `mvn verify`
  not needed (no `services/api`, contract, scenario or browser-spec change; the API image only copies the presets, which
  the stack layer exercises); `npm run test` / `build:app` not needed (no `apps/app` or `packages/` change).

### G-014 · Sign-in without the required `deviceLabel` answers 500 instead of 400
- **Source:** K2 (keep and reinforce); A-37 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** K2 — strict request validation (`400` for a bad body); every failure answers its real status
  (TF-071, A-37).
- **What exists (evidence):** `curl -X POST /api/v1/auth/sign-in -H "Origin: http://localhost:3000" -d
  '{"email":"…","password":"<right>","takeover":true}'` → `500 {"code":"internal"}`; with `deviceLabel` → 201. The
  contract requires `deviceLabel` (`openapi.yaml` sign-in body `required: [email, password, deviceLabel]`). API log:
  `TransactionInterceptor: Application exception overridden by commit exception — ApiException: A valid session
  device is required.` then `UnexpectedRollbackException`. `Sessions.open` (inner `@Transactional`,
  `identity/Sessions.java:55-56`) throws `invalid_body`, marking the transaction rollback-only;
  `NativeCredentials.signIn` (outer, `noRollbackFor ApiException`) then commits and fails. The app always sends
  `deviceLabel`, so only API clients see it. (Found by the main session; confirmed by three verifiers.)
- **Missing / wrong:** a 400 becomes a 500; the same pattern may hit any `ApiException` thrown in an inner
  transaction under an outer `noRollbackFor`.
- **Fix approach:** validate `deviceLabel` before the transaction (in `NativeAuthController.signIn`, or mark the body
  field `minLength: 1` so the generated validation answers 400), and make `Sessions.open` not mark the outer
  transaction rollback-only for its own refusals (`noRollbackFor = ApiException.class` on it too); grep for other
  inner `@Transactional` methods that throw `ApiException` under an outer `noRollbackFor`.
- **Files:** `services/api/.../identity/NativeAuthController.java`, `identity/Sessions.java`,
  `identity/NativeCredentials.java`, `packages/api/openapi.yaml` (if `minLength` is added; contract first).
- **Acceptance criteria:** sign-in without `deviceLabel` (or blank) answers `400 invalid_body`; a correct sign-in is
  unchanged; no `UnexpectedRollbackException` in the log.
- **Tests:** a contract/scenario case for the missing field; a `NativeAuthTest` case.
- **Resolution:** two fixes, both needed. (1) `NativeAuthController.signIn` checks `deviceLabel` (missing, blank or over
  120 characters → `400 invalid_body`) before the sign-in's transaction, like the email; the contract says so
  (`deviceLabel` `minLength: 1` and a description, contract change C108, `npm run api:gen`: only the generated
  description changes). (2) `Sessions.open` is `@Transactional(noRollbackFor = ApiException.class)`: its own refusals
  no longer mark the caller's transaction rollback-only, so the caller's rule decides (the password sign-in commits on
  an `ApiException` and now answers the refusal; the SSO and set-password callers still roll back). The grep for the
  pattern: `NativeCredentials.signIn` is the only `noRollbackFor` in `services/api`, and its inner transactional calls
  are `Mfa.verify` (returns a boolean, throws nothing) and `Sessions.open` (fixed). Tests: `NativeAuthTest`
  `aSignInWithoutAUsableDeviceLabelIsABadRequest` (missing, `""`, blank, 121 characters → 400 `invalid_body` and no
  cookie; `NativeCredentials.signIn` called past the controller with no device throws the `invalid_body` refusal, not
  `UnexpectedRollbackException`; no session row; a right sign-in 201): before the fix 500 (`UnexpectedRollbackException`
  in the log), with only (1) the direct call still failed with `UnexpectedRollbackException`, with both it passes;
  `tests/contract/auth.test.ts` "a sign-in without a device label, or with a blank one, answers 400 invalid_body"
  (before the fix it answers 401 for the unknown address; runs in the batch's `mvn verify` against Java, type-checked
  here). Checks: `NativeAuthTest`, `EnterpriseSignInTest`, `AccountSecurityTest` green (6, 1, 17 tests, Error Prone in
  the compile), `api:lint` (the 3 warnings are the existing ones), `api:gen`, `typecheck -w @ifc-boq/tests`. `git diff
  --stat`: `services/api` (`NativeAuthController.java`, `Sessions.java`, `NativeAuthTest.java`), `packages/api`
  (`openapi.yaml`, `src/schema.d.ts`: a description), `tests/contract/auth.test.ts`, docs. The batch needs `mvn verify`
  with the CI variables (the shared contract suite against Java) and the CI "Contract" job (`api:check`); the
  generated TS type gains a comment only, so the app's `npm run test`/build can't be affected beyond type-checking;
  no engine input, worker or export changed, so compare-baseline and `verify-quantities` can't be. Confirming against
  the running stack is left to the batch (lane 2 doesn't rebuild the stack).

### G-015 · Project-default pickers: no app unit test; a stale known-limitations line still says they are missing
- **Source:** A-44 · **Type:** untested · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** A-44 — default pickers at project creation and in project settings, with "app unit tests for
  the pickers"; known-limitations updated when a gap closes.
- **What exists (evidence):** the pickers work (project settings "Defaults for new BoQs", `_scratch/audit/a2/04-project-settings.png`;
  `projects.test.ts` scenario green). The only app test added is `features/library/newer-presets.test.ts` (version swap,
  notices); the settings section (`app/(app)/[org]/projects/[projectId]/settings/page.tsx`) has no test.
  `docs/product/known-limitations.md:174` still says "No default-preset pickers in project creation or settings (F02)",
  contradicting line 203.
- **Missing / wrong:** the planned unit test; a stale limitation line.
- **Fix approach:** a component test that the settings section sends `PATCH /projects/{id}` `defaults` with the chosen
  version ids; delete `known-limitations.md:174`.
- **Files:** the settings page (or an extracted component) + its test; `docs/product/known-limitations.md`.
- **Acceptance criteria:** a test fails if the picker sends the wrong version id; no doc line claims the pickers are
  missing.
- **Tests:** as above.
- **Resolution:** the settings section moved to `apps/app/src/features/projects/project-defaults.tsx` (`ProjectDefaults`,
  with the page's refresh hook in `use-refresh-project.ts`), since the app's unit tests run only under `src/`; the page
  renders it unchanged. `project-defaults.test.tsx` renders it with the real rule-set and ordered pickers over a fake
  catalogue and checks the `PATCH /projects/{id}` body: an older rule-set version, another rule set (its latest
  version), an added classification (after the chosen ones), "Use version 2" (swaps the one default behind), and no
  request and disabled pickers without the edit right. Proof it guards the id: with the body built as
  `{ ...patch, ...ids }` (the old ids win) 4 of 5 fail; with the fix 5 pass. Stale lines removed: known-limitations
  "No default-preset pickers…", F02's "No default-preset pickers at creation" (built by E-36) and overview O2's "no
  per-project default-preset pickers". Checks run: the new test (5 passed), `src/features/projects`, `boqs`,
  `library/newer-presets` (11 files, 38 tests), app `lint` and `typecheck` green. Slow checks this diff needs in the
  batch: the app build (`build:app`) and `npm run test`'s app suite; it can't affect the engine, Java, the contract,
  `verify-quantities` or `compare-baseline` (`git diff --stat`: only `apps/app/app/(app)/[org]/projects/[projectId]/settings/page.tsx`,
  `apps/app/src/features/projects/*` and `docs/`). Confirmed in the running app (own `next dev` on :3100 against the local stack, Playwright): project settings
  shows "Defaults for new BoQs" with its pickers as before. New gap found: G-101 (F02 still says the unit system has
  no effect).

### G-016 · No UI test that a viewer sees the Changes tab
- **Source:** C-14 · **Type:** untested · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-14 — the Changes tab for everyone who can view the BoQ; tests: scenario
  `versions-roles.test.ts` plus an e2e-java viewer check.
- **What exists (evidence):** the API scenario exists (`tests/scenarios/versions-roles.test.ts:172`); the tab has no
  permission check (`boqs/[boqId]/page.tsx:77`). No e2e or unit test renders the BoQ page as a viewer
  (`grep tab-changes apps/app/e2e-java` → only an owner flow in `batch6.spec.ts:92`).
- **Fix approach:** an e2e-java step that adds a project viewer, opens `?tab=changes`, picks the earlier run and sees
  `changes-report`.
- **Files:** `apps/app/e2e-java/` (e.g. `workspace.spec.ts` or a roles spec).
- **Acceptance criteria:** the test fails if the tab is hidden from viewers again.
- **Tests:** the e2e above.
- **Resolution:** new `apps/app/e2e-java/roles.spec.ts` (`@roles @g016-viewer-changes`): the owner's sample Duplex BoQ is
  generated twice (`POST /revisions/{id}/runs`), a member is added to the project as **viewer**, and in the browser the
  viewer sees a read-only sheet (`data-editable=false`), opens the Changes tab, picks the earlier run in `changes-from`
  and gets `changes-report` with its diff id. Proven in lane 2's harness (G-108's port, `BOQLET_JAVA_APP=
  http://localhost:3300`, `BOQLET_NATIVE_QUEUE_TEST=1`, `BOQLET_TEST_TIME_FACTOR=2`), in two runs shared with G-017,
  G-023 and G-024 (`BOQLET_BROWSER_SMOKE_FILTER="@roles|@g017-member-empty|@d11-help|@d54-filters"`): **red** 09:17–09:39
  with the tab hidden from those who can't edit BoQs (`(k !== "changes" || can("editBoqs"))` in the BoQ page's tab
  filter): failed at `tab-changes` (both attempts); **green** 09:50–10:06 on the restored code: passed first time
  (26.7 s). The red run spent its test timeout on the click, so the spec now asserts the tab visible first (fails in the
  expect timeout). Checks: app `typecheck` and `eslint` of the spec. Slow checks at batch time: `mvn verify` with the CI
  variables (a new browser-smoke spec; it raises the smoke's overall limit by 2 min × factor) and `npm run test`
  (`apps/app` changed: only `e2e-java`). Not affected: `build:app` output, `verify-quantities`, both layers of
  `compare-baseline` (diff: `apps/app/e2e-java/roles.spec.ts`, docs).

### G-017 · Member empty state: untested, and the Projects page points members to a button they don't have
- **Source:** C-32 · **Type:** untested · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-32 — "an invited estimator sees the member empty state" (who to ask), and an org setting
  for who may create projects; tests: `projects.test.ts`, `permissions.test.ts`.
- **What exists (evidence):** the dashboard's member state works ("ask {owner}", checked live) and
  `projects.test.ts:182` covers `projectCreation` and the 403. Nothing tests `not-added-yet` (`[org]/page.tsx:147`);
  `permissions.test.ts` has no `projectCreation` row. On the Projects page a member who may not create projects reads
  "No projects here. Start one with “New project”…" with no such button (`_scratch/audit/c2/c32-member-2.png`).
- **Fix approach:** a member variant of the Projects page's empty text when `projectCreation` forbids them; extend
  `live.spec.ts` after the one-screen join to expect `not-added-yet` naming the owner; a `permissions.test.ts` row for
  `leads_and_admins`.
- **Files:** `apps/app/app/(app)/[org]/projects/page.tsx` (empty state), messages, `apps/app/e2e-java/live.spec.ts`,
  `tests/scenarios/permissions.test.ts`.
- **Acceptance criteria:** a member who may not create projects never sees "New project" copy; the e2e fails if the
  owner's "Create your first project" state shows to a member.
- **Tests:** as above.
- **Resolution:** **Product:** the Projects page's empty text has a member variant (`projects-empty`,
  `data-variant="member"`): when `useCanCreateProjects()` is false it reads "No projects here. Projects show here once
  someone adds you to one: ask an owner or admin of {org}, or change the search or the filter." (`list.emptyMember`, en
  and sr; en-XA is generated) instead of pointing to "New project". **Tests:** `e2e-java/live.spec.ts`
  (`@g017-member-empty`): the org restricts `projectCreation` to `leads_and_admins`; after the one-screen join the
  colleague's dashboard shows `not-added-yet` with "Ask Olga Owner to add you", no `empty-dashboard` and no "Create your
  first project" / "New project", and the Projects page shows the member variant naming the org and no "New project"
  (soft assertions, so every one reports); the rest of F06-AC10 runs on unchanged. `tests/scenarios/permissions.test.ts`
  row **O6b**: with `projectCreation: leads_and_admins` (set for the one call, set back to `everyone` whatever it
  answers) OWN, ADM and LEAD (who leads the matrix project) create, LIB, MEM, EST, APR and VIEW get 403; TF-013 accepts
  O6b's refusal naming the setting (`{"setting": "projectCreation"}`, the code's answer) instead of `required`, and
  `docs/domain/permissions.md` "Errors" lists that answer (the doc followed the code). **Proof** (lane 2's harness,
  `BOQLET_JAVA_APP=http://localhost:3300`, queue transport, factor 2; browser runs shared with G-016, G-023, G-024):
  **red** 09:17–09:39 with `waiting = false` on the dashboard and the Projects page's old text: all five soft
  assertions failed (no `not-added-yet`; `empty-dashboard` count 1; no `projects-empty` twice; "New project" count 1);
  **red** 09:39–09:50 (`BOQLET_NATIVE_SCENARIOS=1`, `BOQLET_SCENARIO_FILTER=permissions`, through the harness's shared-
  scenarios switch) with `Projects.requireProjectCreation` returning at once: exactly the five O6b 403 cells failed
  (1,669 passed); **green** 09:50–10:06 on the restored code: `live.spec` passed (35.5 s) and `permissions` 1,674 of
  1,674. Checks: app `typecheck`, `eslint`, `check-locale sr projects` OK, the `src/__tests__` and `src/features/projects`
  unit tests (16 files, 77 tests; one run beside the harness had one failure under the load, two reruns green), `tsc` of
  `tests`. Slow checks at batch time: `npm run test`, `build:app` (`apps/app` changed), `mvn verify` with the CI
  variables (`tests/scenarios` and an `e2e-java` spec changed). Not affected: `verify-quantities`, both layers of
  `compare-baseline` (no engine input, API, worker or export changed; diff: the Projects page, two message files,
  `live.spec.ts`, `permissions.test.ts`, docs).

### G-018 · Tooltips: hint-type `title=` attributes remain and no test covers the Tooltip (C-52, C-58b)
- **Source:** C-52, C-58b · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** M
- **Blueprint expected:** C-52 — a Tooltip component and visible reasons for disabled actions; "`title=` count < 20
  (legitimate long names)". C-58b — glossary tooltips with an app unit test. DEC-177 says the browser suite tests the
  tooltip itself.
- **What exists (evidence):** the Tooltip works on focus and hover (Library kind tabs, Settings tab; `_scratch/audit/c2/tipdark.txt`).
  ≈ 36 native `title=` remain, several hover-only hints on non-focusable elements: `library-list.tsx:72-73` and
  `preset-page.tsx:121-122` (starred/default), `changes-tab.tsx:343`, `create-boq-dialog.tsx:166`,
  `preset-page.tsx:181`, `sheet.tsx:484`, `:486`, `source-tag.tsx:29`. No e2e touches a tooltip
  (`grep -n -i tooltip apps/app/e2e-java/*.ts` → nothing); unit tests mock it; 814d2cef (C-58b) added no tooltip test.
- **Fix approach:** move hint-type titles to `Tooltip` on focusable triggers; keep `title` only for the full text of
  truncated values; one browser test (hover, focus, Esc) and a unit test that the kind tabs pass `hint`.
- **Files:** the files above; `apps/app/e2e-java/a11y-layout.spec.ts` (or a new spec).
- **Acceptance criteria:** native `title` only on truncated values (< 20 in `apps/app/src`); the tooltip tests exist
  and pass.
- **Tests:** as above.
- **Resolution:** native `title`s on DOM elements in `apps/app/src` went from 41 to 19 (counted on the element each
  `title=` sits on, component props such as a section's or a dialog's `title` left out). Hints moved to the `Tooltip`:
  - on a focusable trigger: the Library's starred and default tags (list and preset page) and the Changes tab's
    "engine: …" line through the new `HintMark` (`components/ui/hint-mark.tsx`: a `cursor-default` button around the
    mark, the hint its `aria-describedby`, as the presence avatars already did), `NavLink`'s new `hint` prop (the
    rule-set questions' "used by" links), the item story's parts and the usage bars (already focusable);
  - hover only, the element itself the trigger, where a Tab stop would be wrong and the text is reachable another way:
    the sheet's quantity cell (its note, or the measured value in another unit; the sheet is one Tab stop and the line
    detail says the same), the source tag and the status mark (the text is their accessible name), the activity's
    exact time, a question's stored name, and the ids behind their labels in the Library editors (item and class
    chips, "now" values, filled blanks);
  - disabled reasons as visible text: the preset page's "Default for new projects" toggle says "Publish a version
    first." beside it; the New BoQ dialog's unavailable code list already said so in its label, so its `title` went.
  The 19 left: truncated values' full text (the sheet's description, the run summary, file names, notes, team
  members, model labels), element GUIDs and line keys behind names (line detail, How it is calculated, Log, Changes),
  the sheet's row presence, cell edit hints, resize handle and in-cell editor (the one-Tab-stop grid; left as they
  were to keep the sheet's change small), a class row's "uncoded", and two cells of the pricing module (left alone,
  G-037's area). The `Tooltip`'s doc and `design-guidelines.md` ("Hints") say which to use. Tests:
  `components/ui/title-count.test.ts` (new: fewer than 20 native titles, none on a tag; fails on the old code, 41),
  `features/library/library-list.test.tsx` (new: each kind tab passes its glossary hint to the tooltip; the starred and
  default tags are focusable marks with the hint as tooltip and description and no `title`; the second fails on the old
  code), `status-mark.test.tsx` updated (no `title`), and the browser spec `a11y-layout.spec.ts` "review C-52, C-58b
  (G-018)" (hover shows the Classifications tab's hint, leaving hides it, Tab focus shows it, Esc hides it with focus
  kept). Running app (own `next dev` :3200, the local stack, the lane-2 account): those same steps pass on the Library
  (hover, leave, focus, Esc), no `title` left in the Library's main area, and the sample BoQ's sheet renders (21
  lines, 7 status marks, no page error) with a mark's tooltip "To confirm" on hover. A `HintMark` was not seen live:
  the lane-2 org has no org preset to star (system presets refuse it, 403); the unit test covers it. Checks run: vitest
  on `features/library`, `boq-sheet`, `changes`, `settings`, `projects`, `boqs`, `audit` and `components` (60 files,
  315 tests, green after updating `status-mark.test.tsx`), app `tsc --noEmit` (includes `e2e-java`), eslint on every
  changed file. The browser spec needs the harness: it runs in the batch's `mvn verify`. Slow checks for the batch:
  `mvn verify` with the CI variables (a browser-smoke spec changed; the sheet, Library and Changes pages changed), the
  full `npm run test` and `npm run build:app` (`apps/app` changed); not `verify-quantities` or `compare-baseline` (no
  engine input, API or export: `git diff --stat`: 20 files under `apps/app/src` and `apps/app/e2e-java`, 3 new ones
  (`hint-mark.tsx`, `title-count.test.ts`, `library-list.test.tsx`), `docs/development/design-guidelines.md`, docs).
  Batch 3 smoke: the spec failed at "Tab focus shows it" with a strict-mode violation, `[data-slot="tooltip"]`
  resolving to two popups: the Rule sets tab's tip, opened by the spec's `focus()` and closing as Tab left it
  (`data-closed data-ending-style`, still mounted for its fade-out), and the Classifications tab's open tip. Not a
  product bug: the page snapshot taken after the failure holds only the Classifications tip, so the closing one
  unmounted on its own. The spec now asserts on the open tooltip (`[data-slot="tooltip"][data-open]` has the hint:
  exactly one open, and it is this tab's) and on the hint's own popup being hidden after the pointer leaves and after
  Esc, plus no open tooltip then. `NativeWorkerTest#browserSmokeAgainstJava` with the whole of `a11y-layout.spec.ts`
  (7 tests) green; no product code changed.

### G-019 · The project's Activity tab names only the entity type, not the subject
- **Source:** C-51 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-51 — "each activity row names and links its subject".
- **What exists (evidence):** the project overview's recent activity does ("Generated a BoQ “Duplex quantities”");
  the Activity tab (`app/(app)/[org]/projects/[projectId]/activity/page.tsx` → `AuditView`) shows ON = "Run", "BoQ",
  "Model version" with no name or link (`_scratch/audit/c2/mine2-9.png`), although the payload carries
  `AuditEvent.subject` (DEC-176).
- **Fix approach:** render `subject` (name + link) in `AuditView`'s ON column as `activity-list.tsx` does.
- **Files:** `apps/app/src/features/audit/audit-view.tsx` and its test.
- **Acceptance criteria:** every Activity-tab row with a subject shows its name as a link.
- **Tests:** a unit test for the audit row.
- **Resolution:** the Activity tab's "On" column names the subject after its kind, linked to its page:
  "Model version “Duplex architecture v1”", "BoQ “Duplex quantities”" (`AuditView`, `audit-view.tsx`). The overview's
  rendering moved into `ActivitySubject` (`activity-list.tsx`), which both lists use: the name quoted, a link to
  `/{org}/{subject.path}` when the subject has a page, a decision named by its question's subject, plain text when
  there is no path. The column is a share of the width (it was a fixed 7rem) and a long name wraps (the virtual rows
  are measured); the org audit (Settings → Audit log, same component) shows it too. No API change: `AuditEvent.subject`
  is filled for the project and the org audit alike (`AuditReader`). Test: `apps/app/src/features/audit/audit-view.test.tsx`
  (new; four rows: a run's and a model version's subject linked, a decision's named without a link, a row without a
  subject shows its kind alone); it fails without the fix (no subject in the column). Running app (own `next dev` on
  :3200, the local stack, the lane-2 account's sample project at 1440×900): all 8 rows show their subject as a link,
  "Model version “Duplex architecture v1”" wraps to two lines instead of being cut, header and cells aligned.
  Checks run: vitest `src/features/audit` and `src/features/projects` (30 passed), app `tsc --noEmit`, eslint on the
  changed files. Slow checks for the batch: the full `npm run test` and `npm run build:app` (`apps/app` changed); not
  `mvn verify`, `verify-quantities` or `compare-baseline` (no API, contract, e2e spec, engine input or export:
  `git diff --stat`: `apps/app/src/features/audit/audit-view.tsx`, `audit-view.test.tsx`,
  `apps/app/src/features/projects/activity-list.tsx`, docs).

### G-020 · Two primary buttons on the Models page
- **Source:** C-53 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-53 — one primary per screen.
- **What exists (evidence):** 16 of 17 screens checked have one; on the Models page the drop zone's "Choose files…"
  and an empty model row's "Upload IFC" are both `bg-action` (`_scratch/audit/c2/ax1440.txt`, `ax1440-5.png`).
- **Fix approach:** the empty model row's "Upload IFC" as `outline`, like "Upload new version".
- **Files:** `apps/app/app/(app)/[org]/projects/[projectId]/models/page.tsx` (or the upload button component).
- **Acceptance criteria:** one `bg-action` button on the Models page with an empty model present.
- **Tests:** a unit or layout assertion counting primaries on the page.
- **Resolution:** the Models page's row upload is always `outline` ("Upload IFC" on an empty model, "Upload new
  version" otherwise); the drop zone's "Choose files…" stays the one primary
  (`apps/app/app/(app)/[org]/projects/[projectId]/models/page.tsx`). Test: `e2e-java/a11y-layout.spec.ts` "review C-53
  (G-020)" lists a project with one empty model and expects one visible `bg-action` button, `model-drop-choose`. The
  browser smoke needs the Java harness (`/_test`), so the spec itself runs in the batch's `mvn verify` with
  `BOQLET_NATIVE_*`; its locators were run against the app instead (own `next dev` on :3100, the local stack,
  Playwright): before the fix two primaries ("Choose files…", "Upload IFC"), after it one (`model-drop-choose`),
  the row holding its one (secondary) button. Checks run: app `lint`, `typecheck` (covers `e2e-java`),
  `src/features/models` unit tests (10 files, 56 tests) green. Slow checks this diff needs in the batch: the app
  build and the browser smoke (`mvn verify` with the CI variables); it can't affect the engine, Java code, the
  contract, `verify-quantities` or `compare-baseline` (`git diff --stat`: the models page and `e2e-java/a11y-layout.spec.ts`
  only, plus docs).
  Batch 1 check (`mvn verify`, a heavily loaded machine): `areas.spec.ts` `@c11-titles` failed with the model page
  and the Models page both titled "Models · Duplex (sample) · boqlet". Not this diff (it touches neither page's title):
  the model page names itself only once `useModel` answers, and the spec read the title 300 ms after it left
  "boqlet"; the trace shows the page's first compile took 8.3 s and the model's `GET` answered about 1.3 s after the
  read. The spec now waits, on the four pages whose title leads with their data's name (model, version, BoQ, rule
  set), until that name leads it (a stricter check, no fixed pause); rerun green.

### G-021 · One hard-coded colour left in the viewer
- **Source:** C-55 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-55 — viewer colours from the design tokens; "no hard-coded colours in `features/viewer`".
- **What exists (evidence):** dark viewer works; `apps/app/src/features/viewer/scene-view.ts:193` box-select band
  `border:1px solid #1e4fb8;background:rgba(30,79,184,.12)`. (`palette.ts` hex values are the light-theme fallback.)
- **Fix approach:** take `--data-blue` (and a translucent mix) from `paletteFrom`/CSS variables.
- **Files:** `apps/app/src/features/viewer/scene-view.ts`.
- **Acceptance criteria:** `git grep -nE "#[0-9a-fA-F]{6}|rgba\(" apps/app/src/features/viewer -- ':!palette.ts'` empty.
- **Tests:** none beyond the grep (optionally a palette unit test).
- **Resolution:** the box-select band takes `var(--data-blue)` for its border and
  `color-mix(in srgb, var(--data-blue) 12%, transparent)` for its fill (`scene-view.ts`), so it follows the tokens and
  the theme like the rest of the viewer. New `src/features/viewer/colours.test.ts` reads every non-test file of
  `features/viewer` except `palette.ts` and fails on a `#rrggbb` or `rgb(a)(` colour: it failed on `scene-view.ts:193`
  before the fix and passes after. The acceptance grep is empty for product code; it still matches
  `links.test.ts:128`, a dark theme's token values given to `paletteFrom` as test input, which is not a colour of the
  viewer (kept). The three.js lights' white and ground grey (`0xffffff`, `0x8a8f94`) are lighting, not design colours,
  and stay. Confirmed in the running app (own `next dev` on :3100, the local stack, Playwright, the sample Duplex's
  viewer, shift-drag): the band's border is `rgb(30, 79, 184)` (= `--data-blue`) with a 12 % fill, in light and in dark
  mode (the model's geometry itself didn't load there: local storage's CORS allows only the stack's :3000 origin). Checks run: `src/features/viewer` unit tests (4 files, 32 tests), app `lint` and `typecheck` green. Slow checks
  this diff needs in the batch: the app build (and the browser smoke's viewer specs); it can't affect the engine,
  Java, the contract, `verify-quantities` or `compare-baseline` (`git diff --stat`: `scene-view.ts` and the new test,
  plus docs).

### G-022 · Imperial output: no scenario test of the project unit system through the worker
- **Source:** D-09 · **Type:** untested · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** D-09 — imperial output on the unit registry; tests include a scenario.
- **What exists (evidence):** imperial works in the CLI (`S05-imperial` baseline run), the Excel and a live stack run
  (d1 set a project to imperial and back). No scenario covers project `unitSystem` → run job → worker → `display`
  on lines (`git grep -i imperial tests/scenarios` → nothing).
- **Fix approach:** a scenario: set a Duplex project to imperial, regenerate, assert `display` units (ft², ft³) on area
  and volume lines and metric `quantity` unchanged.
- **Files:** `tests/scenarios/` (new or `boqs.test.ts`).
- **Acceptance criteria:** the scenario green under `mvn verify` and `local:suites`.
- **Tests:** as above.
- **Resolution:** `boqs.test.ts` "the project's unit system through the worker": a Duplex BoQ run on a metric project
  has no `display` on any line; the project is set to imperial (`PATCH /projects/{id}`, the job input's `unitSystem`,
  `Runs.java`), the BoQ regenerated: keys, units and quantities equal the metric run's line for line, and every m2, m3
  and m line carries `display` in ft2, yd3 and ft (the registry's counterparts, `IMPERIAL_DISPLAY`: a volume shows in
  cubic yards, not ft3 as the gap's sketch said), converted exactly (0.3048 m to the foot, 0.9144 m to the yard, to 5
  decimals); counts (`nr`) have none; the project is set back to metric in a `finally`. It exercises the path: with
  the project left metric the test fails ("walls | Exterior - Brick on Block … m2: expected undefined to be
  defined", proved on the local stack). Checks run: `tests` `tsc --noEmit`; the scenario file on the local stack
  (16 passed). Slow checks for the batch: `mvn verify` with the CI variables (`tests/scenarios` changed); not
  `verify-quantities`, `compare-baseline`, `npm run test` or `build:app` (no engine input, API, export, app or
  package: `git diff --stat`: `tests/scenarios/boqs.test.ts`, docs). Test data: the file's own "BoQ Firm" orgs.

### G-023 · Help menu, support contact and checkout-error link: no e2e test
- **Source:** D-11 · **Type:** untested · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** D-11 — in-product help, a short guide and a support contact; tests include e2e.
- **What exists (evidence):** Help menu (Guide, How boqlet measures, Contact support) works live (d1 screenshot); no
  e2e-java spec opens it (`grep -il "help" apps/app/e2e-java/*.ts` finds no menu test), nor the support mailto or the
  checkout-error link.
- **Fix approach:** an e2e-java case: open the Help menu, follow Guide, check the support link target.
- **Files:** `apps/app/e2e-java/` (shell or account spec).
- **Acceptance criteria:** the test fails if the Help menu or its links disappear.
- **Tests:** as above.
- **Resolution:** new `apps/app/e2e-java/help.spec.ts` (`@d11-help`): a platform admin sets a support address
  (`PUT /admin/settings`, put back in `finally`: other tests read it); in an owner's org the top bar's Help menu shows
  its three items, Contact support's `href` names the page it was opened on (`/help/contact?from=%2F<org>`), Guide opens
  `/help` with its Support section and the support line's `mailto:` link to that address, How boqlet measures opens
  `/help/measuring`, Contact support opens the form with `from=/help/measuring`; then a plan change whose checkout
  answers 503 (routed in the browser) shows the error and, under it, the support line with the `mailto:` link (D-11's
  checkout-error link). Proof (lane 2's harness, `BOQLET_JAVA_APP=http://localhost:3300`, factor 2; runs shared with
  G-016, G-017, G-024): **red** 09:17–09:39 with `<HelpMenu />` taken out of `shell-frame.tsx`: failed at `help-menu`
  (not visible; not retried, not a timeout); **green** 09:50–10:06 on the restored code: passed first time (16.0 s).
  Checks: app `typecheck`, `eslint` of the spec. Slow checks at batch time: `mvn verify` with the CI variables (a new
  browser-smoke spec, +2 min × factor on the smoke's limit) and `npm run test` (`apps/app/e2e-java`). Not affected:
  `build:app` output, `verify-quantities`, both layers of `compare-baseline` (diff: `help.spec.ts`, docs).

### G-024 · Shared viewer/sheet filter bar: the planned e2e-java spec is missing
- **Source:** D-54 · **Type:** untested · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** D-54 — viewer filter bar shared with the sheet (class, type, material, "changed since");
  tests: app unit tests and e2e-java.
- **What exists (evidence):** works live ("Show only IfcWall" in 3D → sheet "Filtered: 13 of 44 lines", and back);
  `shared-filter.test.tsx` 13/13. `git grep -i "material\|changed since\|D-54" apps/app/e2e-java` → nothing.
- **Fix approach:** a `workspace.spec.ts` case: set IFC class in the sheet's Filters, open the viewer, assert the chip and
  `data-scope`; "show only" on a picked element, back to the sheet, assert "Filtered: n of m".
- **Files:** `apps/app/e2e-java/workspace.spec.ts`.
- **Acceptance criteria:** the e2e passes in the browser smoke.
- **Tests:** as above.
- **Resolution:** a `workspace.spec.ts` case (`@d54-filters`) at 1440×900 on the sample Duplex: the sheet's Filters set
  an IFC class (a wall class from the scene index) → the sheet's chip and "Filtered: n of m lines" (0 < n < m); the 3D
  view's filter bar shows the same chip and, once the models are drawn, `data-scope` is above 0 and below
  `data-meshes`; the chip removed there clears the scope; then, with a measured line focused (`?tab=viewer&line=`), a
  picked element's "show only" on its class puts the chip in the 3D view's bar, and back on the sheet the chip and
  "Filtered: n of m lines" (same m) show. Proof (lane 2's harness, `BOQLET_JAVA_APP=http://localhost:3300`, factor 2;
  runs shared with G-016, G-017, G-023): **red** 09:17–09:39 with the 3D view on filters of its own (`useState` instead
  of `useSharedFilters` in `viewer-tab.tsx`): failed at the 3D view's `filter-chip-ifcClass` ("IfcWall" expected, not
  there); **green** 09:50–10:06 on the restored code: passed first time (26.2 s). The acceptance ("passes in the browser
  smoke") is met there; the full smoke at batch time confirms it with the other specs. Checks: app `typecheck`, `eslint`
  of the spec. Slow checks at batch time: `mvn verify` with the CI variables and `npm run test` (`apps/app/e2e-java`).
  Not affected: `build:app` output, `verify-quantities`, both layers of `compare-baseline` (diff: `workspace.spec.ts`,
  docs).

### G-025 · A second debounce implementation remains
- **Source:** E-37 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** E-37 — one debounce hook; "no other debounce implementation (grep)".
- **What exists (evidence):** `apps/app/src/lib/use-debounced.ts:5` ("The one debounce in the app") and
  `apps/app/src/lib/held-while-typing.ts:20-24` (E-33, written in a parallel worktree) with its own `setTimeout`
  debounce of the search text.
- **Fix approach:** build `useHeldWhileTyping` on `useDebounced(text, delay)`, keeping its pass-through for non-typing
  changes.
- **Files:** `apps/app/src/lib/held-while-typing.ts`, its test.
- **Acceptance criteria:** `git grep setTimeout apps/app/src/lib` shows only `use-debounced.ts`;
  `held-while-typing.test.tsx` green.
- **Tests:** the existing test, unchanged and green.
- **Resolution:** `useHeldWhileTyping` takes the settled search text from `useDebounced(text, delay)` and keeps its
  pass-through (a change while the text is unchanged reaches the caller at once); its own `setTimeout` effect is gone
  (`apps/app/src/lib/held-while-typing.ts`). `held-while-typing.test.tsx` unchanged and green. New guard in
  `use-debounced.test.tsx` ("one debounce"): no file in `src/lib` but `use-debounced.ts` starts a timer; it fails on
  `held-while-typing.ts` before the fix and passes after. `git grep setTimeout apps/app/src/lib` → only
  `use-debounced.ts`. Checks run: `src/lib` and `src/features/boq-sheet` (the hook's one user, `sheet.tsx`) unit tests
  (26 files, 174 tests), app `lint` and `typecheck` green. Slow checks this diff needs in the batch: the app build;
  it can't affect the engine, Java, the contract, `verify-quantities` or `compare-baseline` (`git diff --stat`:
  `apps/app/src/lib/held-while-typing.ts`, `use-debounced.test.tsx`, plus docs). Not user-visible (same timing), so no
  browser check.

### G-026 · Ten consecutive green accessibility sweeps never recorded
- **Source:** E-34 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** E-34 — "the sweep green ten runs in a row".
- **What exists (evidence):** the rest of E-34 is in the code (column widths by keyboard, grid roles, read-only
  Library); PROGRESS WP-E9: "observed once (the full smoke); the rest at the next runs"; DEC-301 leaves it to the
  integrator; nothing records it since. (axe over 17 screens at 1440 px and 5 at 390 px in this audit: 0 serious or
  critical.)
- **Fix approach:** run `sweep.spec.ts` with `--repeat-each=10` against the native harness once (or count ten green
  CI browser smokes) and record the run ids in PROGRESS.
- **Files:** `docs/review/PROGRESS.md` (or `docs/testing/README.md`).
- **Acceptance criteria:** ten consecutive green sweeps recorded with their run ids.
- **Tests:** none.
- **Resolution:** run once against the native harness, as the fix approach says, with `--repeat-each=10` through a new
  harness variable: `playwright.java.config.ts` reads `BOQLET_BROWSER_SMOKE_REPEAT_EACH` (a whole number from 1,
  Playwright's `repeatEach`; anything else stops the config with the variable's name), documented in
  `docs/testing/README.md`'s `BOQLET_BROWSER_SMOKE` row. The run: lane 2's worktree, 2026-12-04 10:06–10:54 (`mvn test
  -Dtest=NativeWorkerTest#browserSmokeAgainstJava`, `BOQLET_JAVA_APP=http://localhost:3300` (G-108),
  `BOQLET_NATIVE_QUEUE_TEST=1`, `BOQLET_TEST_TIME_FACTOR=2`, `BOQLET_BROWSER_SMOKE_FILTER="@sweep|TF-159"`,
  `BOQLET_BROWSER_SMOKE_REPEAT_EACH=10`; shared with G-028): **40 passed, 0 failed, 0 retried, 0 flaky** in 46.0 min;
  the sweep's three tests (axe on the app's screens against `axe-known.json`, the `en-XA` and the `sr` screens) green
  in each of the ten repeats (repeat indices 0–9 of that run; axe 1.7–3.2 min, `en-XA` 21–37 s, `sr` 19–53 s each);
  no known axe entry reported gone. Recorded in `docs/review/PROGRESS.md` (WP-E9's row). A local run, not ten CI
  runs: the acceptance asks for ten consecutive green sweeps with their ids, and repeats in one run on a loaded
  developer machine (the scenarios and other work beside it) are the stricter test of flakiness; the sweep keeps running
  in every CI browser leg. Checks: app `typecheck` and `eslint` of the config. Slow checks at batch time: `mvn verify`
  with the CI variables (the browser suite's config changed; CI leaves the variable unset, so `repeatEach` stays
  Playwright's default) and `npm run test` (`apps/app` changed: the config only). Not affected: `build:app` output,
  `verify-quantities`, both layers of `compare-baseline` (diff: `playwright.java.config.ts`, docs).

### G-027 · Seven nightly API-budget runs not yet observed and recorded
- **Source:** E-44 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** E-44 — "seven nightlies in a row green, with the spread recorded in nfr.md".
- **What exists (evidence):** the API job is green in 46724839921 and 46832066121 only (the schedule hasn't fired
  every day); `docs/architecture/nfr.md:43` still says the spread "is recorded here" after seven. DEC-316 let the
  package close before.
- **Fix approach:** after seven nightly API jobs, record their ingestion medians and spread in `nfr.md:43`.
- **Files:** `docs/architecture/nfr.md`.
- **Acceptance criteria:** seven run ids with ingestion medians in `nfr.md`, all ≤ 15 s.
- **Tests:** none. Blocked by time until seven nightlies have run (then mark `fixed`).
- **Blocked (2026-12-04):** four of the seven nightly API jobs with E-44's measurement (the median of 3, gated at
  15 s) have run, all green (`gh run list --workflow=nightly.yml`, the `"run ingestion` line of each API job's log):

  | Run | Date | Ingestion median (runs) |
  |---|---|---|
  | 46724839921 | 2026-12-01 | 7,057 ms (8,132 / 7,043 / 7,057) |
  | 46832066121 | 2026-12-02 (on demand) | 5,918 ms (7,083 / 5,918 / 5,456) |
  | 47003980125 | 2026-12-03 | 6,988 ms (8,098 / 6,988 / 6,555) |
  | 47257459057 | 2026-12-04 | 7,761 ms (7,761 / **111,625** / 6,802) |

  The four green API jobs before them (45805779183, 46135330460, 46252274900, 46411008362; 11-26 to 11-30) measured
  one ingestion each, not a median, and 45985755149 (11-27) failed at 98,981 ms, so they don't count toward the
  acceptance's "seven run ids with ingestion medians". The schedule (02:17 UTC) fires once a day, hours late: the
  seventh median is expected with the nightly of about 2026-12-07 if the next three API jobs are green. Then add the
  seven to `nfr.md:43` and mark this `fixed`. 47257459057's second run stalled 111.6 s in indexing (as 11-27's 99 s
  did) while its median passed: G-107.

### G-028 · TF-159 ×10 acceptance run never done
- **Source:** E-47 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** E-47 — "TF-159 passes 10 of 10 with `--repeat-each=10` against the native harness".
- **What exists (evidence):** the fix (d14f26f0, `expect.poll` on `/overrides`) is right by reading; PROGRESS WP-E12:
  "Not run: … TF-159 ×10 (E-47; it passed in the full smoke)".
- **Fix approach:** run `resilience.spec.ts -g TF-159 --repeat-each=10` against the native harness
  (`BOQLET_BROWSER_SMOKE_FILTER`) once and record it.
- **Files:** `docs/review/PROGRESS.md`.
- **Acceptance criteria:** 10/10 recorded.
- **Tests:** none.
- **Resolution:** run once against the native harness with `--repeat-each=10` (G-026's `BOQLET_BROWSER_SMOKE_REPEAT_EACH`,
  the same run): lane 2's worktree, 2026-12-04 10:06–10:54, `mvn test -Dtest=NativeWorkerTest#browserSmokeAgainstJava`
  with `BOQLET_JAVA_APP=http://localhost:3300` (G-108), `BOQLET_NATIVE_QUEUE_TEST=1`, `BOQLET_TEST_TIME_FACTOR=2`,
  `BOQLET_BROWSER_SMOKE_FILTER="@sweep|TF-159"`, `BOQLET_BROWSER_SMOKE_REPEAT_EACH=10`: **TF-159 passed 10 of 10**
  (`resilience.spec.ts:105`, repeat indices 0–9; 32.5, 23.3, 16.7, 37.8, 29.4, 24.2, 50.2, 30.0, 37.9, 28.5 s), none
  retried or flaky; the run's 40 tests all passed. Recorded in `docs/review/PROGRESS.md` (WP-E12's row). No code
  changed for this gap (the variable is G-026's). Slow checks at batch time: none of its own (docs only); it can't
  affect `npm run test`, `build:app`, `mvn verify`, `verify-quantities` or `compare-baseline` (diff: `PROGRESS.md`,
  `GAPS.md`, `changelog.md`).

### G-029 · Building measures: S07 and S09 floor areas not checked against an independent hand outline
- **Source:** E-06 · **Type:** partial · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** E-06 — "S07 and S09 floor areas within a stated tolerance of a hand outline; differences
  recorded".
- **What exists (evidence):** PROGRESS WP-E3 compares S07's footprint 287.34 m² with its external walls' outer outline
  "as the envelope measures it" and S09 with its own slab outlines (146.2 m²) — the engine's own outlines; no hand
  figure or tolerance stated. S05 matches the hand value (156.64 ≈ 157 m²).
- **Fix approach:** derive S07's and S09's ground-floor outlines by hand from the models' wall coordinates; record value
  and tolerance (D217 / `engine.md`); optionally add them as `verify_quantities.py` rows.
- **Files:** `docs/decisions.md` (D217), `docs/architecture/engine.md`, optional
  `engine/tests/independent/verify_quantities.py`.
- **Acceptance criteria:** hand values and tolerance written; engine values within it (or the difference explained).
- **Tests:** optional verify-quantities rows.
- **Resolution:** hand outlines read from the models and written with the engine's values and a tolerance (0.5 % of
  the hand value per storey) in `engine.md` "Building floor areas against hand outlines". Floor slabs are read from
  their STEP profiles by the new `docs/review/tools/hand_outlines.py` (ifcopenshell's entity reader, the placement chain
  and shoelace; no engine code, no geometry kernel); S09's enclosure from its walls' and curtain-wall members'
  coordinates. Within tolerance: S09's two storeys against their slabs (146.20, 80.26: equal), S07 Living Rm. (92.22).
  Not within it, each explained: S07 Level 1 287.34 for 144.37 (the storey's slab union takes Revit's site pad "Pad 2",
  #63531, exactly 287.3375 m2: so the footprint PROGRESS WP-E3 called "the external walls' outer outline" is in fact
  that pad), Level 2 147.10 for 109.49 (the wall band is closed by landscape retaining walls flagged external), the
  "Ceiling" reference level 147.10 for none (the same band again), Foundation 3.60 for none (pile caps and piles as
  IfcSlab): GFA 677.36 for 346.08; S09's ground floor 146.20 against an enclosure of 85.60 (the slab reaches 1.5 m past
  the walls; the curtain wall has no body of its own, so the walls never close) and its roof-void floor counted as a
  storey: GFA 226.46 for 85.60. Fixing them moves baseline values (the `building` block of S07, S09 and F01 runs), so
  that is new gap G-104 for lane 1, not this one. `known-limitations.md`'s building row now gives these figures and
  points to G-104. No `verify_quantities.py` rows (optional): that tool checks BoQ lines, not the `building` block, and
  every row would be KNOWN until G-104; G-104 lists them as its test. Nothing in the engine changed. Checks run:
  `hand_outlines.py` on both samples (values above), ruff on it. Slow checks for the batch: none (`git diff --stat`:
  `docs/review/tools/hand_outlines.py` (new, not on any check's path), `docs/architecture/engine.md`,
  `docs/product/known-limitations.md`, docs).

### G-104 · Building floor areas count site pads, piles, reference levels and landscape walls
- **Source:** found while fixing G-029 (E-06) · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** M
- **Blueprint expected:** E-06 / D217 — a storey's floor area is the building's outline on that storey, within a
  stated tolerance of a hand outline.
- **What exists (evidence):** `engine.md` "Building floor areas against hand outlines" (G-029): S07 gross floor area
  677.36 m2 for 346.08 by hand, S09 226.46 for 85.60. Causes, in `measure.building_measures` / `floor_slabs` /
  `envelope_volume`: (1) a Revit site pad exported as IfcSlab ("Pad:Pad 2", S07 #63531, 287.34 m2) is a floor slab, so
  it is S07's Level 1 floor area and footprint; (2) pile caps and piles exported as IfcSlab ("M_Pile Cap", "M_Pile")
  give the Foundation level 3.60 m2; (3) a reference level with no floor of its own (S07 "Ceiling", 2.7 m) takes the
  wall band above it, counting Level 2's 147.10 twice; (4) landscape retaining walls flagged IsExternal close S07's
  3.0–4.1 m band (147.10 for the house's 109.49); (5) S09's curtain wall (IfcCurtainWall, body in its members and
  plates) is not in the envelope, so its walls never close and the ground floor takes the slab that reaches 1.5 m past
  them (146.20 for 85.60); (6) S09's roof-void floor ("4 - Roof" space above it) counts as a storey, and the void's
  76.47 m2 is in `net_floor_area`. No shipped preset reads `building.*`; a firm's formula on it would be off by 2x.
- **Missing / wrong:** the floor-area outline is not limited to the building.
- **Fix approach:** leave out of `floor_slabs` slabs whose type or name says pad, pile or cap (dictionary terms, not
  preset ids: rule 3), and storeys with no floor slab of their own from the wall bands; read an IfcCurtainWall's outline
  from its parts' meshes; leave walls a dictionary or name marks as retaining / landscape out of the envelope; a
  storey whose spaces are all roof voids gets no floor area (or ask). Each with its own decision (D217 follow-up).
- **Files:** `engine/ifc_boq/measure.py`, `presets/dictionaries/global-seed` (terms), `engine/tests/test_building*.py`,
  `engine/tests/independent/verify_quantities.py` (building rows), `docs/architecture/engine.md`.
- **Acceptance criteria:** S07 and S09 storeys within 0.5 % of the hand outlines in `engine.md` (or each remaining
  difference explained); the Duplex unchanged (156.64 per storey); `compare-baseline` differences only in the
  `building` block, recaptured (DEC-74: a batch of its own).
- **Tests:** `verify_quantities.py` rows for the building values (new check kind), unit tests per cause.
- **Resolution:** `measure.building_measures` limits the floor area to the building (D302, DEC-354), one fix per cause: (1, 2) `floor_slabs` leaves out a slab whose dictionary term is `building_pad`, `pile` or `pile_cap` (`type_term`: the element's `element_type`, else its Revit `family_name` read through the same type-name entries, because S07's pile types are named by size; the element's own `element_type` is not changed by the family, so no line, code or question moves), and a slab whose parent is an IfcRoof (3: S07's "Ceiling" level then has no floor; no rule on storeys without a slab was needed); (4) walls named `wall.retaining` (the seed's existing `rx-retaining-wall`) join `wall.foundation` outside the envelope; (5) a curtain wall without its own mesh encloses by its parts' meshes (the note counts walls, not parts); (6) a storey whose spaces are all `space.roof_void` has no floor area (the volume keeps it) and a roof void no `net_floor_area`. Global seed 0.8.0: terms `building_pad`, `pile`, `pile_cap`, `space.roof_void` (labels in de/fr/nl/sr) and entries `rx-pile-cap`, `rx-pile`, `rx-building-pad` (slabs only) and `rx-roof-void` (a space named only "Roof", "Roof void", "Roof space", "Dachraum", "Spitzboden", "vliering", "combles perdus"). Planned approach changed: "storeys with no floor slab of their own from the wall bands" needed nothing beyond (3), and a slab-top-below-its-storey rule for the remaining terrace slab was not taken (DEC-354). **Against the hand outlines** (engine.md table, updated): S09 ground floor 85.18 for 85.60 (−0.49 %, within), Roof none (was 80.26); S07 Living Rm. 92.22 (equal), Level 2 127.47 = the walls' outer outline read from their STEP points (`hand_outlines.py --filled`, new: faceted walls; G-029's 109.49 was the slabs inside them, its "the SIP walls do not close" wrong: they touch at their corners), Ceiling none, Foundation none; S07 Level 1 214.45 for 144.37 stays explained: #64549 "Floor:Insitu Concrete 225mm" (70.08 m2) is a lower terrace slab outside the house, 0.6 m below the level, an ordinary floor in the model, and the walls are open at Level 1. Totals: S07 677.36 → 434.14 (hand 364.06), footprint 287.34 → 214.45; S09 226.46 → 85.18; Duplex 313.28 / 156.64 unchanged. **Tests:** new `engine/tests/test_building_floor_areas.py` (21: the seed's names, one per cause with its counter-case); red without the fix (15 failed: the seed names, every cause test; the 6 negative-name cases pass either way), green with it; `test_gross_volume.py`, `test_names.py`, `test_plausibility.py`, `test_scope_recess_building.py`, `test_infrastructure_terrain.py`, `test_duplex.py` green (127 passed); ruff clean. `verify_quantities.py` gains a `building` check kind and S07: rows S05 GFA / footprint (OK), S09 GFA (OK), S07 GFA and footprint (KNOWN, the terrace slab); `--strict` on the current engine: OK 36, KNOWN 2. **Baseline (intended differences, recaptured):** engine run 20261204-130620 (`--parse-cache`, 34 runs): differences only in S05-* (7 runs), S06-default, S07-* (4), S09-* (4), F01-default, F01-house, F02-default; every run lines +0 -0 ~0; kinds: the `building` block (S07 GFA 677.36 → 434.14, footprint 287.34 → 214.45, volume 2271.14 → 1978.16; S09 GFA 226.46 → 85.18, footprint 146.20 → 85.18, NFA 152.57 → 76.11, volume 432.65 → 281.77; the Duplex NFA 375.75 → 240.59 (its space "Roof" over the flat roof); S06 NFA 762.06 → 616.34; F01 GFA 729.04 → 457.18, footprint 287.34 → 259.06, volume 1706.89 → 1136.89; F02 NFA 1137.81 → 856.93) and its notes; the names log (S07 "Pad 2" → `building_pad`, "Roof" → `space.roof_void`); the non-blocking question `name:space_name:Roof` gone in S05, S06, S09 and F02 (S06's "Roof MEP Space" now suggests `space.roof_void` first); the room log line naming the term; the summary counts; and the Questions and Log sheets' rows shifting. Recaptured without the parse cache (19 runs). Stack run 20261204-132918 (16 runs, after `npm run local:up`): the same kinds in S05-default, S05-house, S06-default, S07-default, S09-default, F01-default, nothing else; recaptured those six. **Slow checks for the batch:** `verify-quantities --strict` and the full engine and stack layers of `compare-baseline` (engine, presets and the baseline changed); `mvn verify` not affected (no `services/api`, contract, scenario or browser-smoke change: the API reads the seed through its preset sync, unchanged), `npm run test` / `build:app` not affected (no `apps/app` or `packages/`). Nothing left to CI beyond those.

### G-030 · Walls the dictionary resolves to `wall.internal` are coded "Z.99 To be classified" in ACME
- **Source:** A-21 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** A-21 / DEC-95 — wall codes follow the dictionary type first, then IsExternal; only walls with
  neither go to the catch-all.
- **What exists (evidence):** S04 default log: `type_name 'house - inner wall' -> wall.internal (… rx-internal-wall)`
  then `'Wall, house - inner wall, 200 mm' -> Z.99 To be classified (map rule 'walls-to-classify')`.
  `presets/classifications/acme-cost-codes/map.json:182` `internal-walls` lists `wall.partition`, `wall.lining`,
  `wall.party` (or `is_external = false`) but not `wall.internal` (a term added later by C-16 / D-06); the guard of
  `external-walls` (`:165`) omits it too, so a `wall.internal` wall with IsExternal TRUE would be coded external.
  Classification only, no quantity moves.
- **Fix approach:** add `UNDER(element_type, "wall.internal")` to `internal-walls` and to the exclusion in
  `external-walls`; check `demo-trades` and `uniclass` the same way; publish the map version.
- **Files:** `presets/classifications/acme-cost-codes/map.json` (and siblings), `engine/tests/test_classify_walls.py`.
- **Acceptance criteria:** S04 "house - inner wall" coded D.02; a `wall.internal` wall with IsExternal TRUE gets D.02
  plus a `code_check` warning; every quantity identical (rule 6: compare-baseline shows code cells only, recaptured).
- **Tests:** parametrise `test_acme_places_a_wall_by_type_then_is_external` with (`wall.internal`, None → D.02) and
  (`wall.internal`, True → D.02).
- **Resolution:** ACME's map (`presets/classifications/acme-cost-codes/map.json`, version 2026.1 → 2026.2) lists
  `UNDER(element_type, "wall.internal")` first in `internal-walls` and in `external-walls`' exclusion, so a wall the
  dictionary calls internal is D.02 whatever IsExternal says, and IsExternal TRUE on it keeps the D.02 with a
  `code_check` warning (`internal-walls`' `expect`). `demo-trades` needs no change (its `drywall` rule is for
  partitions and linings by kind of build; an internal wall goes by material, as before) and `uniclass2015-ef` has one
  code for every wall. The user guide's ACME wall wording (`docs/product/guides/classifications.md`) names internal
  walls. Tests: `engine/tests/test_classify_walls.py`: the two parametrised cases (`wall.internal`, None → D.02;
  `wall.internal`, True → D.02) and `test_an_internal_wall_flagged_external_warns` (D.02 plus one `code_check` from
  `internal-walls`); all three fail without the map change (Z.99, D.01, no warning) and pass with it (15 passed).
  Which runs it reaches: only S04 has a wall the dictionary resolves to `wall.internal` (S07/F01 list the term only as
  a name question's candidate), and the map's version is in no baseline file. **Engine compare** `--only S04-default
  S07-default`: S07 0 differences; S04 167 differences, all from the one line "Wall, house - inner wall, 200 mm"
  (15.23 m2) moving from Z.99 to D.02 "Internal walls and partitions": its code, title, path and map rule, its new
  D.02 item text ("Internal wall or partition: Wall, house - inner wall, 200 mm; built complete with fixings at head
  and base."), the classify log line, and the workbook's rows re-ordered by code (BoQ, Lines, Calculation, Log
  sheets); lines +0 -0 ~0, no quantity moved (rule 6). Recaptured (`--capture --only S04-default`; meta differs only
  in timing). **Stack compare** `--only S04-default` after `local:up` (the map synced as a new system version): 0
  differences, as expected: the stack's default org has no classification, and its one classified run (S05-house)
  has no `wall.internal` wall. Slow checks this diff needs in the batch: the engine layer of compare-baseline and
  `verify-quantities` (a preset changed); the stack layer (presets are synced into the API). It can't affect the app,
  Java or the contract (`git diff --stat`: `presets/classifications/acme-cost-codes/map.json`,
  `engine/tests/test_classify_walls.py`, `docs/review/baseline/engine/S04-default/*`, docs).

### G-031 · The engine CLI prints a Python traceback for a truncated or non-IFC file
- **Source:** A-32 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** A-32 — specific parse error codes; A-31 — the CLI runs the same path as the worker.
- **What exists (evidence):** the product path is right (S13 → `truncated_file` with line and byte; S14 → `not_ifc`;
  checked live). `npm run boq -- docs/review/_samples/S14-not-an-ifc.ifc` (and S13) print a full traceback ending in
  `ifc_boq.parse.IfcFileError: …`, exit 1.
- **Fix approach:** catch `IfcFileError` in `cli.py`; print `error (<code>): <message>`; a distinct documented exit code.
- **Files:** `engine/ifc_boq/cli.py`, a CLI test, `docs/development/commands.md`.
- **Acceptance criteria:** no traceback; code and message on stderr; exit code documented.
- **Tests:** a CLI test on S13-like bytes (generated in the test).
- **Resolution:** `cli.py` catches `IfcFileError` around the parse and prints one line on stderr,
  `error (<code>): <file>: <message>`, and exits **3** (`EXIT_REFUSED_FILE`); 0 (complete) and 2 (needs input) are
  unchanged. The exit codes are in the module's help text and `commands.md`'s `npm run boq` row. Live:
  `npm run boq -- S13-truncated-duplex.ifc` → "error (truncated_file): …S13-truncated-duplex.ifc: The file stops at line
  16,216 (byte 1,000,000) …", exit 3; S14 → "error (not_ifc): …", exit 3; no traceback. Tests: `engine/tests/test_cli.py`
  (new): the Duplex cut in half and an HTML file, generated in the test, each give one stderr line with the code, no
  traceback, nothing on stdout, exit 3; both fail without the fix (the `IfcFileError` escapes). Checks run: pytest
  `test_cli.py` + `test_adversarial.py` (10 passed), `ruff check .` and `mypy` (45 files) green. Slow checks this diff
  needs in the batch: none beyond the engine tests (`npm run test` runs `test_cli.py`); the CLI is not on the worker's
  path (`worker.py` calls `parse_file` itself), so it can't affect `verify-quantities`, `compare-baseline`, the app,
  Java or the contract (`git diff --stat`: `engine/ifc_boq/cli.py`, `engine/tests/test_cli.py`,
  `docs/development/commands.md`, docs).

### G-032 · Unit-check message reads "the quantity is a area"
- **Source:** A-28 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** A-28 — unknown or wrong-dimension units refused with a clear message.
- **What exists (evidence):** live `/presets/check`: "unit 'cm' measures length, but the quantity is a area (area)";
  asserted verbatim in `engine/tests/test_units.py:47`.
- **Fix approach:** "an area" (or drop the article); update the test string and the message key if it is in
  `messages/*/engine.json`.
- **Files:** `engine/ifc_boq/units.py` (or wherever `integrity()` words it), `engine/tests/test_units.py`.
- **Acceptance criteria:** the message reads correctly in `en`; tests green.
- **Tests:** the updated assertion.
- **Resolution:** `units.unit_problem` picks the article from the kind ("an area", "a volume", "a length", "a count",
  "a perimeter", "a mass"); the message has no key in `messages/*` (the check's text goes out as the `rule_set`
  warning's and `/presets/check`'s problem string), so the engine is the one place. Baseline guard: the text is in no
  file of `docs/review/baseline/` (plain or gzipped; every shipped rule set passes the unit check) and feeds no question
  id (it is a warning and a check problem, never a question). Test: `test_units.py`'s wrong-dimension case asserts
  "the quantity is an area (area)" (failed on the old text) and a new case "a volume (volume)"; `test_units.py` +
  `test_presets*.py` 39 passed, ruff and mypy green. Slow checks for the batch: by the rule for `engine/` changes,
  `verify-quantities`, both layers of `compare-baseline` and `npm run test` (expected: 0 differences, as no baseline
  run carries the message); not `build:app` or `mvn verify` (`git diff --stat`: `engine/ifc_boq/units.py`,
  `engine/tests/test_units.py`, docs).

### G-033 · Parse CPU (B-23): vectorised hull and cached property reads neither done nor declined
- **Source:** B-23 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** B-23 — volume once, vectorised hull, cached property reads per type, parallel
  post-processing (the CPU is billed).
- **What exists (evidence):** mass properties once per mesh (643e625); DEC-124 shows the 60 % wall-time target is
  kernel-bound. But `parse.py:145-160` is still the pure-Python `_hull2d`, `pset_dict` (`parse.py:308`) is not cached,
  and no decision declines them; CPU time (billed minutes) is not wall time.
- **Fix approach:** do the two (numpy/scipy hull, a per-type pset cache) and measure CPU seconds on S06 with
  compare-baseline 0 differences — or add the decline to DEC-124 / a D row.
- **Files:** `engine/ifc_boq/parse.py` (or `docs/decisions.md`).
- **Acceptance criteria:** either the change with baseline numbers unchanged (0 differences) and S06 CPU seconds
  recorded, or a recorded decline.
- **Tests:** an oriented-box equality test (`test_mesh_repair.py`) if the hull changes.
- **Resolution:** declined with measurements (DEC-352); no engine code changed. Measured on S06 on the review
  machine (12 CPUs, 2026-12-03, `time.process_time` over `parse_file`, every thread of the process counted): parse
  **481 CPU s, 77 s wall** at the default kernel threads (532 CPU s / 87 s on a second run). In it `_hull2d` runs 968
  times in **1.73 s** (median 48 points, p90 188, max 2,693) and `pset_dict` 9,702 times over 6,438 distinct sets in
  **2.10 s**: together 0.8 % of the CPU. A per-set cache can save only the 3,264 repeat reads (≈ 0.7 s); a vectorised
  hull at most its 1.7 s; and both run on the main thread while the kernel's threads work (DEC-124), so wall time
  would not move. cProfile agrees: `run_geometry`'s own time (the kernel) 37.4 s, `half` 1.97 s, `prop_value` 2.5 s
  of 76.9 s. The hull can't be made "vectorised" with 0 differences cheaply: scipy isn't in the pinned engine
  (G-051; a new package changes the locked image, lane 1's), and shapely's GEOS hull decides near-collinear points
  with exact predicates where the chain uses floats, so on a rectangle footprint a different hull can let another of
  its equal-area edges win and flip `obbAxes`' sign. Found on the way (**G-106**): the billed CPU is the kernel's
  threads, not Python: S06 at `BOQLET_KERNEL_THREADS=1` 152 CPU s / 157 s wall, 4 threads 369 / 82, 12 threads
  481–533 / 77–87. Slow checks for the batch: none (`git diff --stat`: `docs/review/GAPS.md`,
  `docs/review/BLUEPRINT.md`, `docs/changelog.md`; no `engine/`, `presets/`, `packages/`, `apps/app` or
  `services/api` file), so not `verify-quantities`, either layer of `compare-baseline`, `npm run test`, the build or
  `mvn verify`.

### G-034 · CI's compare-baseline subset doesn't run the engine invariants strictly
- **Source:** B-01 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** B-01 — engine result invariants checked on every result; a violation fails tests.
- **What exists (evidence):** `IFC_BOQ_STRICT_INVARIANTS` is set only by `engine/tests/conftest.py`; the CI step
  `ci.yml:131` (`compare-baseline --layer engine --only S01-default …`) and `compare_baseline.py` don't set it, so a soft
  violation on S01–S05/S09 is only a log entry there.
- **Fix approach:** `env: IFC_BOQ_STRICT_INVARIANTS: "1"` on that CI step (or have `compare_baseline.py` set it for the
  engine layer).
- **Files:** `.github/workflows/ci.yml` (or `docs/review/tools/compare_baseline.py`).
- **Acceptance criteria:** a forced invariant violation fails the CI compare step.
- **Tests:** none beyond CI.
- **Resolution:** `compare_baseline.py` sets `IFC_BOQ_STRICT_INVARIANTS=1` for itself unless the caller set it (`=0`
  turns it off for an investigation), so the engine layer runs strictly everywhere: in CI's subset step and in every
  local compare or `--capture` (a capture can no longer take a violation into the baseline as a log line). Chosen over
  an `env:` on the CI step: one place, and the local exit checks get the same rule. The stack layer (the Docker worker)
  is unchanged. Found on the way: without the fix a *new* soft violation already failed the step, through the log
  difference it makes (a forced one on S01: 406 differences, exit 1); what was open was a violation captured into the
  baseline, which would then compare equal. Proof with a temporary forced soft violation in `invariants.py` (reverted):
  with the fix S01-default ends `error InvariantError` with "forced violation" named in the differences, exit 1;
  `IFC_BOQ_STRICT_INVARIANTS=0` gives back the old log-only behaviour. No engine baseline run (all 34) holds a
  `log.invariants.violation` entry, so strict mode can't change a clean run: the CI subset (S01–S05, S09) gives 0
  differences, exit 0, with the fix. `engine.md` says compare-baseline runs strictly. Slow checks for the batch: the
  engine layer of `compare-baseline` (its tool changed; the CI subset already run here, 0 differences); not
  `verify-quantities`, the stack layer, `npm run test`, the build or `mvn verify` (`git diff --stat`:
  `docs/review/tools/compare_baseline.py`, `docs/architecture/engine.md`, docs).

### G-035 · The stale-edit question says "Its elements feed no line yet"
- **Source:** D-36 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** D-36 — an edited line whose engine quantity moved is flagged with a non-blocking
  `stale_override` question.
- **What exists (evidence):** on Duplex v2 the edited line gets the question (106.4 → 96.38) and the stale mark; the
  Questions tab prints "Its elements feed no line yet." under it (`_scratch/audit/d2/d24-questions-fail.png`):
  `engine/ifc_boq/overrides.py:66` builds the question without `affectedLines`, and `questions-tab.tsx:392` prints
  `affectsNone` for any question without them.
- **Fix approach:** give `stale_override` an `affectedLines` entry for its line (key, description, unit, quantity), or
  skip the "feeds no line" text for kinds keyed to a line (`stale_override`, `orphan_override`).
- **Files:** `engine/ifc_boq/overrides.py` or `apps/app/src/features/questions/questions-tab.tsx`.
- **Acceptance criteria:** the stale question names its line (or shows no such text), never "feed no line".
- **Tests:** `test_overrides.py` asserts `affectedLines` on the stale question, or a questions-tab unit test.
- **Resolution:** the cause is wider than the stale question: the engine gives `affectedLines` only to questions that
  name elements (`pipeline.affected_lines`, by `guids`; checked: the stale question carries neither), but the Java
  contract model defaults the list to `[]` (`QuestionWithDecision.affectedLines = new ArrayList<>()`), so every question
  without elements (`stale_override`, `orphan_override`) reached the tab with an empty list and read "Its elements feed
  no line yet". Fixed in the app (the gap's second approach, chosen over giving the stale question an `affectedLines`
  in the engine: its message already names the line and both values, the fix covers the orphaned edit too, and no
  engine output, question text or id changes): `model.affectsShown(q)` says `lines` when the list has lines, `none`
  only when the question names elements (`guids`) that feed none, and nothing otherwise; `questions-tab.tsx` uses it.
  Test: `model.test.ts` "affectsShown" (a stale and an orphan question with the API's empty list show nothing; failed
  with the old rule `affectedLines ? … : …` put back, 1 of 22). Checks run: vitest `src/features/questions` (5 files,
  33 passed), eslint, `tsc --noEmit`. Not confirmed in the running app: a stale question needs a second model version
  under an edited line, i.e. an upload and parse on the shared stack, and the rendered branch is the helper's result
  alone. Slow checks for the batch: the full `npm run test` and `npm run build:app` (`apps/app` changed); not
  `verify-quantities`, `compare-baseline` or `mvn verify` (`git diff --stat`:
  `apps/app/src/features/questions/model.ts`, `model.test.ts`, `questions-tab.tsx`, docs).

### G-036 · The engine CLI writes Excel only (no CSV, PDF, dimension sheet or IFC cost schedule)
- **Source:** D-40 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** D-40 — an export-format adapter (CSV, PDF, dimension sheet; D-41 IFC); CLAUDE.md names the CLI
  as the way to run the engine without the backend.
- **What exists (evidence):** every format exports through the API (checked; IfcCostSchedule validates with 0
  issues). `npm run boq -- --help` shows only `--out OUT write Excel here` and `--json`; `cli.py:24,95` imports
  `export_xlsx.export` directly instead of `export_formats.FORMATS`.
- **Fix approach:** `--format` (default from the `--out` extension, else xlsx) rendering through
  `FORMATS[fmt].render(result, meta)`.
- **Files:** `engine/ifc_boq/cli.py`, `docs/development/commands.md`.
- **Acceptance criteria:** `npm run boq -- S05.ifc --out x.pdf` writes the landscape PDF; `--format csv` the CSV.
- **Tests:** a CLI test per format (bytes start `%PDF`, `ISO-10303-21;`, BOM + header row).
- **Resolution:** `cli.py` renders `--out` through the export registry, `FORMATS[fmt].render(result, meta)` (the
  worker's path), instead of importing `export_xlsx.export`. New `--format xlsx|csv|pdf|dimsheet|ifc`; without it the
  format follows `--out`'s extension (`.csv`, `.pdf`, `.ifc`; anything else, including `.xlsx`, the workbook, so
  existing calls are unchanged); the dimension sheet (also an .xlsx) is only named. `--format` without `--out` is a
  usage error. Documented in the module's help text and `commands.md`. Tests: `engine/tests/test_cli.py`
  "test_every_export_format_from_the_command_line" (the Duplex, parsed once and read back as JSON): `.xlsx` → `PK`,
  `.pdf` → `%PDF` with landscape pages, `.ifc` → `ISO-10303-21;`, `--format csv` → BOM and a header row with
  Quantity and Unit, `--format dimsheet` → one "Dimensions" sheet; and "test_format_needs_out". Without the fix 5 of
  them fail (unknown `--format`; `.pdf`/`.ifc` written as a workbook). Checks run: pytest `test_cli.py` +
  `test_export_formats.py` (16 passed), `ruff check .`, `mypy` (45 files) green. Slow checks this diff needs in the
  batch: none beyond the engine tests; the CLI is not on the worker's or `compare-baseline`'s path (both call
  `parse_file`/`get_boq`/the renderers directly), so it can't affect `verify-quantities`, `compare-baseline`, the app,
  Java or the contract (`git diff --stat`: `engine/ifc_boq/cli.py`, `engine/tests/test_cli.py`,
  `docs/development/commands.md`, docs).

### G-037 · No CI job builds the core without the pricing module or runs the module suite
- **Source:** D-60, D-61, D-62, D-63 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** M
- **Blueprint expected:** WP-D15/WP-D16 exit — "the core builds and passes every test with the module removed (P36)";
  `docs/architecture/modules.md:105` — "a CI job must build and test the core without it on every change".
- **What exists (evidence):** boundaries hold (ArchUnit `CoreArchitectureTest`, the ESLint rule, `PricingSwitchTest`,
  entitlement); the module suite passed once in the shared exit check (49 passed). No removal build is recorded;
  `.github/workflows/ci.yml` has no "core without the module" job and never runs `tests/modules`.
  `known-limitations.md:319-321` says so, and still says the module suite was "not run in its session" (stale).
- **Fix approach:** a CI job that deletes `services/api/src/main/java/com/boqlet/pricing`, `db/migration-pricing`, the
  auto-config line, `apps/app/src/modules/pricing`, its messages and the `src/modules.ts` import, then runs
  `npm run test`, `build:app`, `mvn verify`; a nightly job with `BOQLET_MODULES_PRICING_ENABLED=true` and
  `MODULE_PRICING=1` running `node tests/run.mjs modules`; fix the stale sentence.
- **Files:** `.github/workflows/ci.yml` (or `nightly.yml`), `docs/product/known-limitations.md`.
- **Acceptance criteria:** both jobs exist and are green; the limitation line is current.
- **Tests:** the jobs themselves.
- **Resolution:** two jobs. **`core-only`** in `ci.yml` (parallel with the others, a deploy gate, 40 min limit): `npm ci`,
  then the new `scripts/remove-modules.mjs` removes the pricing module exactly as modules.md's removal checklist says
  (the app's `src/modules/pricing` and `messages/*/pricing.json`, the Java package and its tests, `db/migration-pricing`,
  `packages/pricing-api`, `tests/modules`; the lines naming it in `src/modules.ts`, `src/module-namespaces.ts`,
  `next.config.ts` and the auto-configuration list), failing if a path or line it names has moved; then `typecheck`,
  `lint`, `test:app`, `build:app` and the API's `mvn verify` (no native suites: they run in `api` with the module
  present and off). **`module-suite`** in `nightly.yml`: `npm ci` (with the engine venv the workbook tests read with),
  `npm run local:up` with `BOQLET_MODULES_PRICING_ENABLED=true`, `npm run local:suites -- --suite modules`. Nightly, as
  the gap planned, not a deploy gate (the module is off on the pilot); the app's `MODULE_PRICING=1` is not needed by
  this API suite. Docs: modules.md (the checklist names the script; the boundary rows), testing/README.md (the CI
  table, the boundary paragraph, O10's row), backend.md, frontend.md, and the stale known-limitations sentence ("not
  run in its session") now says what runs where. The job's commands were run locally first, in this worktree (the
  module removed by the script, then restored with `git checkout -- .`): the script removed 9 paths and rewrote 7 lines;
  `npm run typecheck` (types, app, tests) green; `test:app` 148 files, 772 tests green (the module's own test file
  gone); `build:app` green; `eslint .` green (a first run counted errors only in a local `.next-lane2` build folder, which
  CI doesn't have); Java: main and tests compile without the package and `CoreArchitectureTest`,
  `CoreTestsArchitectureTest`, `CoreModulesTest` pass (4 tests; the full `mvn verify` without the module is left to
  CI). Left to CI: both jobs' first runs (`core-only` on the batch's push; `module-suite` on the next nightly or a
  `workflow_dispatch`); the module suite could not run here, the local stack runs with the module off and lane 2 may not
  restart it. Slow checks for the batch: none beyond what CI runs (the diff is workflows, a script nothing else calls,
  and docs: `git diff --stat`: `.github/workflows/ci.yml`, `.github/workflows/nightly.yml`,
  `scripts/remove-modules.mjs`, docs); it can't affect `verify-quantities`, `compare-baseline`, `mvn verify`, the app
  build or `npm run test`.
- **Follow-up (CI 46919706978):** `core-only`'s first run on `7ede0f09` failed at its first real step:
  `remove-modules: apps/app/messages/en-XA/pricing.json is missing`. `en-XA` is the pseudo-locale
  `apps/app/scripts/pseudo-locale.mjs` generates from `messages/en` (git-ignored, absent in a fresh checkout); the run
  above was in a working tree that had it. The script now requires only tracked paths and removes generated ones
  (`en-XA/pricing.json`) when present; the pseudo-locale is regenerated from `en` before typecheck and build, so without
  `en/pricing.json` no pricing namespace comes back (checked: none after `typecheck`), and a stale copy is deleted
  (checked with one planted). modules.md's checklist says so. The whole job was then run in a fresh detached worktree of
  `main` (no `en-XA`, as on CI), step by step with the job's env (`IFC_BOQ_SKIP_ENGINE_SETUP=1`): `npm ci` green; the
  script removed 8 tracked paths and rewrote 7 lines; `npm run typecheck` green; `npm run lint` green; `test:app` 152
  files, 793 tests green; `build:app` green; `mvn -B -ntp -f services/api/pom.xml verify` BUILD SUCCESS (193 tests, 8
  skipped: the native suites, off without `BOQLET_NATIVE_*` as in the job), locally on Java 22 (the job uses 21) and
  Windows. Nothing else in the job was wrong.

### G-038 · Revit placeholder fire ratings ("FireRating") printed in client item texts
- **Source:** E-16 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** E-16 — richer example item texts (no junk values in what a client reads).
- **What exists (evidence):** issue PDF of the Duplex (`_scratch/audit/e1/duplex-issue-calc.pdf`, page 4): "Window
  M_Fixed, 819mm x 759mm, fire resistance FireRating; …"; doors "fire resistance Fire Rating". N-157 routes doors to
  the roadmap (DEC-323, DEC-340) but the issue is a junk value, not a missing feature.
- **Fix approach:** in `classify.fill_item_texts` (or the `COALESCE` input) treat a `fire_rating` equal to its property
  name (case/space-insensitive) as missing.
- **Files:** `engine/ifc_boq/classify.py`, `engine/tests/test_item_texts.py`.
- **Acceptance criteria:** Duplex doors and windows have no "fire resistance" clause; a real "30 min" still prints;
  compare-baseline differences only in item texts (intended, recaptured).
- **Tests:** a `test_item_texts` case.
- **Resolution:** `classify.fire_rating(props)` (new, used by `fill_item_texts`) returns the element's first
  `*.FireRating` that states something: a value equal to the property's own name, ignoring case, spaces, `_` and `-`
  ("FireRating", "Fire Rating", Revit's unfilled placeholders), or a blank one, counts as absent, so the code lists'
  `IF(fire_rating, ", fire resistance " + fire_rating, "")` adds nothing. A real value ("30 min", "R90", "30 minuten
  brandwerend") prints as before. BR-11 (`docs/domain/business-rules.md`) says so. Tests:
  `engine/tests/test_item_texts.py` `test_a_fire_rating_that_only_repeats_its_property_name_states_nothing` (the
  helper: placeholders and blanks → None, "30 min" kept, a placeholder followed by a real value gives the value) and
  `test_the_duplex_doors_and_windows_print_no_placeholder_fire_rating` (every Duplex door and window line has an ACME
  text and none says "fire resistance"); both fail without the fix (the first on the missing helper, the second on
  "Window M_Casement, 819mm x 759mm, fire resistance FireRating"), 7 passed with it. Checks run: pytest
  `test_item_texts.py`, `ruff check`, `mypy` (45 files) green. Which runs it reaches: the baseline's "fire resistance"
  texts are placeholders only in the Duplex runs (S05 with a classification, and F02); S10 ("30 minuten brandwerend")
  and S12 ("R90") carry real values. **Engine compare** `--only S05-default S05-duplexproject S05-house S05-imperial
  S05-standard S05-tweaked S05-noclass F02-default S12-default`: 300 differences, every one an item text losing ",
  fire resistance FireRating" (5 window lines) or ", fire resistance Fire Rating" (4 door lines) in the result and the
  workbook's BoQ / Lines / `_boqlet` sheets: 40 in each run with ACME, 60 in S05-house (ACME and demo-trades);
  S05-noclass and S12-default 0; lines +0 -0 ~0 everywhere. **Stack compare** `--only S05-default S05-house` after
  `local:up`: S05-house 90 differences, the same text change (ACME and demo-trades, lines, export); S05-default 0 (no
  classification). Recaptured both layers (`--capture` on those runs; meta differs only in timing). `HAND_BOQ` has no
  item text, so it is unchanged. Slow checks this diff needs in the batch: the engine and stack layers of
  compare-baseline and `verify-quantities` (an engine change); it can't affect the app, Java or the contract
  (`git diff --stat`: `engine/ifc_boq/classify.py`, `engine/tests/test_item_texts.py`, the baselines named,
  docs). Left to CI: `test_export_libreoffice.py` (needs `soffice`; the texts are shorter, so the BoQ still fits its
  three pages).

### G-039 · A detached doc comment drops `plausibility`'s description from the resolution-settings schema
- **Source:** E-18 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** types keep their docs (types first; codegen writes them into the JSON Schema).
- **What exists (evidence):** `packages/types/src/dictionary.ts` ~217–229: the new `contradictionPreferences` comment and
  property sit between the `plausibility` comment and `plausibility?:`, so `resolution-settings.schema.json` lost the
  plausibility description.
- **Fix approach:** move `contradictionPreferences` above the plausibility comment; `npm run codegen`.
- **Files:** `packages/types/src/dictionary.ts`, the generated schema.
- **Acceptance criteria:** the schema's `plausibility` carries its description again; `test_result_matches_the_typescript_contract` green.
- **Tests:** the contract test.
- **Resolution:** in `packages/types/src/dictionary.ts`, `contradictionPreferences` (its comment and property) now sits
  above `plausibility`'s doc comment, so the comment belongs to `plausibility?:` again. `npm run codegen`: the only
  generated change is `resolution-settings.schema.json`'s `plausibility` getting its description back ("Plausibility
  warnings (review A-07): …"). Tests: `engine/tests/test_plausibility.py`
  "test_the_settings_schema_keeps_every_settings_doc" (new): every `ResolutionSettings` property except `name` has a
  description, and `plausibility`'s is the A-07 text. It fails without the fix. `test_result_matches_the_typescript_contract`
  (2 cases) is green. Checks run: pytest `test_plausibility.py` + `test_duplex.py` (70 passed, slow ones deselected),
  `ruff check .`, `mypy` (45 files), `tsc -p packages/types` green. Slow checks this diff needs in the batch: since
  `packages/types` changed, the **engine layer of compare-baseline** (by the rule; only a schema description changed,
  so it can't move a number) and `npm run test`. Codegen changed no app or engine type file (`git diff --stat`:
  `packages/types/src/dictionary.ts`, `packages/types/schema/resolution-settings.schema.json`,
  `engine/tests/test_plausibility.py`, docs), so it can't affect the app build, Java, the contract or the stack layer.

### G-040 · An ASCII "m3" in a preset setting label shown to clients
- **Source:** C-11 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-11 — line-detail numbers rounded and with units (unit symbols relabelled, DEC-139).
- **What exists (evidence):** "Settings used" in the line detail and on the share page shows "m3 from wall thickness
  0.25" — preset data (`presets/rules/as-modelled.json:476`), not a number the app formats.
- **Fix approach:** "m³ from wall thickness" in the preset (and any copies in `acme-house-rules` etc.); publish the
  preset version.
- **Files:** `presets/rules/as-modelled.json` (and siblings).
- **Acceptance criteria:** no ASCII unit in shipped slot labels (`git grep -nE '"label": "[^"]*\bm[23]\b' presets`);
  compare-baseline differences only in labels/versions (recaptured).
- **Tests:** none beyond the compare.
- **Note (lane 2, 2026-12-02):** moved to lane 1: changes the baseline. The label "m3 from wall thickness" is in the
  engine baseline's `xlsx-cells.json.gz` of 46 runs (the workbook's settings rows), and publishing the preset version
  changes `meta.ruleSet.version` ("1.6.0", a `STABLE_META` field compared on every run); so the fix must recapture the
  baseline in a batch of its own (DEC-74). Nothing changed here.
- **Resolution:** every text people read in the shipped rule sets writes m² / m³ (DEC-139), not only the one label:
  in `as-modelled` the slot label "m³ from wall thickness", the wall-unit option labels ("m² (area)", "m³ (volume)",
  "m³ from a thickness, m² below it"), "Volume (m³)", and the questions, help and example texts that said m2/m3
  (rebar rates, recesses, slab concrete, opening thresholds, demolition); `demo-custom`'s label "Walls at least this
  thick are measured in m³" and its description; `demo-tweaked`'s description. The `unit` values (`m2`, `kg/m3`)
  are ids and stay. Why wider than the label: the same slot's question and option labels sit beside it in the
  wizard and the Library, and none of them reaches the baseline apart from the label. Versions published as patch
  releases (texts only, no measuring change): `as-modelled` 1.7.0 → 1.7.1, `demo-custom` and `demo-tweaked` 0.1.0 →
  0.1.1; `docs/product/guides/rules.md` quotes the new option and question texts. Test (beyond the gap's plan, cheap
  and it keeps the rule): `engine/tests/test_presets.py` `test_shipped_rule_sets_write_unit_symbols_in_their_texts`
  walks every shipped rule set's label, option labels, question, help, example and description for `m[23]`;
  it fails without the change (20 texts) and passes with it; the gap's `git grep` finds nothing. **Engine compare**
  (all 34 runs, since every run but S13/S14 uses `as-modelled` or a rule set on it): 140 differences, all labels and
  versions: the Inputs sheet's "m3 from wall thickness" → "m³ from wall thickness" (32 runs), `meta.ruleSet.version`
  1.7.0 → 1.7.1 (as-modelled runs) and 0.1.0 → 0.1.1 (the 4 tweaked runs), and the rule chain's versions in the BoQ
  sheet's header and the Inputs sheet; lines +0 -0 ~0 in every run. **Stack compare** (all 16 runs, after
  `local:up`): 56 differences, the same label in the export's Inputs sheet and the system versions the sync published
  (As modelled v3 → v4 on this database, and in S05-house its children ACME house rules and Standard-style example v3
  → v4, re-published because their parent has a new version); lines +0 everywhere. Both layers recaptured in full.
  Slow checks this diff needs in the batch: the engine and stack layers of compare-baseline and `verify-quantities`
  (presets changed); it can't affect the app, Java or the contract (`git diff --stat`: `presets/rules/as-modelled.json`,
  `presets/rules/demo-custom.json`, `presets/rules/demo-tweaked.json`, `engine/tests/test_presets.py`,
  `docs/review/baseline/**`, docs).

### G-041 · The one-line BoQ header truncates the run figures at 1440 px
- **Source:** C-01 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-01 — a one-line header (DEC-128).
- **What exists (evidence):** at 1440×900 the header shows "44 li…" for "44 lines · generated 26 minutes ago"
  (`_scratch/audit/c1/ws-1440-daytoday.png`, `c08-pending.png`); the status line and actions take the room.
- **Fix approach:** let the figures shrink last (`shrink-0` on the line count) or move "generated …" to a tooltip.
- **Files:** the BoQ workspace header component (`apps/app/src/features/boq-sheet/…header`).
- **Acceptance criteria:** at 1440×900 the line count reads in full.
- **Tests:** a layout assertion in the workspace e2e.
- **Resolution:** reproduced first (own `next dev` on :3200 against the local stack, Playwright, the sample Duplex
  BoQ at 1440×900): the summary span was 66 px wide and cut ("44 line…") beside Complete, "5 lines to confirm",
  "3 optional questions" and three actions. The run summary in `boqs/boq-header.tsx` (`CurrentRunSummary`) is now two
  pieces: the line count (`run-line-count`, `shrink-0`, no wrap) and "· generated …" (`run-generated`, `min-w-0
  truncate`), so the time gives way first and the count never does; the whole sentence stays the hover title. New
  message keys `boqs.run.lineCount` and `boqs.run.generatedWhen` (en, sr; `summary` stays as the title). After the fix
  at 1440×900 the count reads "44 lines" in full (62 px, not cut) and the time collapses; at 1920 and 1024 px (where
  the header wraps) both read in full. No decision row: DEC-128's one line is kept. Tests: `e2e-java/workspace.spec.ts`
  "@c1-layout C-01" now expects `run-line-count` to read "N lines" and not be cut at 1440×900 (it fails without the
  fix: the element doesn't exist and the old span was cut); it runs in the batch's browser smoke, since the e2e-java
  harness (`/_test`) isn't on the local stack. Checks run: eslint on the two files, app `tsc --noEmit`, vitest
  `src/i18n` + `src/features/boqs` (13 files, 71 tests) green. Slow checks this diff needs in the batch: **the app
  build** and **the browser smoke** (`mvn verify` with the CI variables) for `workspace.spec.ts`. It can't affect the
  engine, Java, the contract, `verify-quantities` or `compare-baseline` (`git diff --stat`:
  `apps/app/src/features/boqs/boq-header.tsx`, `apps/app/messages/{en,sr}/boqs.json`,
  `apps/app/e2e-java/workspace.spec.ts`, docs).

### G-042 · The Models page overflows at 390 px (423 px wide)
- **Source:** C-56 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-56 — the 390 px chrome fits.
- **What exists (evidence):** the four audited screens fit; the Models page is 423 px wide at 390 px ("Upload new
  version" overflows its row, `_scratch/audit/c2/ax390-5.png`).
- **Fix approach:** wrap the row's actions below 480 px; add the Models page to the 390 px layout check.
- **Files:** `apps/app/app/(app)/[org]/projects/[projectId]/models/page.tsx`, `apps/app/e2e-java/a11y-layout.spec.ts`.
- **Acceptance criteria:** no horizontal scroll on the Models page at 390 px; the check covers it.
- **Tests:** the layout spec.
- **Resolution:** reproduced first (own `next dev` on :3200 against the local stack, Playwright, the sample project's
  Models page at 390×844): the document was 440 px wide, the row's "Upload new version" button reaching 440 px (the
  grid's `1fr` column kept the unbreakable file name `Ifc2x3_Duplex_Architecture.ifc` at its min-content width beside
  the button). The model row in `models/page.tsx` is now one column below 480 px (the upload button under the model,
  at its own width) and `minmax(0,1fr) auto` from 480 px; the name and discipline wrap, and a long file name breaks
  (`overflow-wrap: anywhere`). `UploadButton` takes a `className` for that. After the fix: 390 px wide at 390 px, and
  1440 px and 480 px unchanged in layout. Tests: `e2e-java/a11y-layout.spec.ts` "@c12b review C-56" now also visits
  the sample project's Models page at 390 px (it fails without the fix: 440 > 390); it runs in the batch's browser
  smoke (the e2e-java harness isn't on the local stack). New gap G-102: at 360 px the shell's account menu is 4 px past
  the edge on every page (not this page's row). Checks run: eslint on the three files, app `tsc --noEmit`, vitest
  `src/features/models` (12 files, 69 tests) green. Slow checks this diff needs in the batch: **the app build** and
  **the browser smoke** (`mvn verify` with the CI variables) for `a11y-layout.spec.ts`. It can't affect the engine,
  Java, the contract, `verify-quantities` or `compare-baseline` (`git diff --stat`:
  `apps/app/app/(app)/[org]/projects/[projectId]/models/page.tsx`, `apps/app/src/features/models/upload-button.tsx`,
  `apps/app/e2e-java/a11y-layout.spec.ts`, docs).

### G-043 · Wizard step 2 may show another code's item text until the preview reruns (unconfirmed)
- **Source:** C-36b · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-36b — which item for which line, with the item text the chosen code gives.
- **What exists (evidence):** the item text under a chosen code is the preview line's current text
  (`apps/app/src/features/setup/items-step.tsx:99`); with "Walls" → D "Walls" the row showed "Foundations: Wall,
  Foundation - Concrete…" while the preview was still "Running…" (`_scratch/audit/c2/c36b-3-accepted.png`). Not
  reproduced after the preview finished — confirm first.
- **Fix approach:** while the preview reruns after a code change, show the chosen code's own template text (or a
  pending state) instead of the old line text.
- **Files:** `apps/app/src/features/setup/items-step.tsx`, its test.
- **Acceptance criteria:** after choosing a code the row never shows another code's text; reproduce first, and close as
  `fixed` with "not reproducible" if it doesn't happen.
- **Tests:** a unit test of the row while the preview is pending.
- **Resolution:** confirmed first, so not closed as "not reproducible". In the running app (own `next dev` on :3200
  against the local stack, Playwright, a new org's wizard on the sample Duplex, step 2 after "Suggest codes" and the
  preview): "slabs" coded B.02 showed "Ground slab: Slab, 127mm Slab on Grade; …"; after choosing A.01 the row still
  showed that B.02 text while the preview was running, and only after the rerun "Site setup and welfare: …". Cause:
  the row printed the preview line's `codes[system].text` whatever code that line had. Now (`setup/items-step.tsx`)
  the preview's text shows only when its line has the chosen code (`engineText`, the check the Library's Codes per
  line tab already makes); until then the row shows the chosen code's own item text (`setup-item-text-pending`,
  `ItemTextWords`, filled from the line's values by the engine's item-text sample, as in the Library). After the fix,
  B.01 → C.01: during the rerun the row read "“Structural steel: {description}; …”" (C.01's own text, its blank
  filled a moment later), after it "Structural steel: Slab, 127mm Slab on Grade; …"; never another code's text. No
  new message keys. Tests: `setup/items-step-text.test.tsx` (new, jsdom): the filled text when the line has the code;
  after a new choice with the old preview, no other code's text and the chosen code's own; then the caught-up text.
  It fails without the fix ("expected … not to contain 'Foundations: Wall'"). `e2e-java/areas.spec.ts`'s wizard
  check (`setup-item-text` after "Use all suggestions" and the preview) is unchanged and still holds. Checks run:
  eslint on the two files, app `tsc --noEmit`, vitest `src/features/setup` + `src/features/library/classification`
  (6 files, 37 tests) green. Slow checks this diff needs in the batch: **the app build**; the browser smoke covers
  `areas.spec.ts`. It can't affect the engine, Java, the contract, `verify-quantities` or `compare-baseline` (`git diff
  --stat`: `apps/app/src/features/setup/items-step.tsx`, `apps/app/src/features/setup/items-step-text.test.tsx`,
  docs).

### G-044 · Stale docs: Keycloak in pilot.md, wordmark note, roadmap "Later", known-limitations lines, PROGRESS hashes
- **Source:** B-16, B-17, E-24, D-31, D-51, D-55, E-01 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** after each item the docs describe the current state (CLAUDE.md working rules).
- **What exists (evidence):**
  - `docs/operations/pilot.md:22` says in the present tense that Keycloak owns `boqlet_identity` and the Java API
    validates tokens through Keycloak (untrue since E-24b; the `boqlet_identity`/`auth.booqlet.com` names in ops files
    stay deliberately until the operator step N-154).
  - `docs/operations/pilot.md:101` "(today `identity` is left out: it needs `--profile legacy-identity` and is only for a
    Keycloak rollback)" — the profile no longer exists (B-16, D209).
  - `docs/development/design-guidelines.md:169` "Display: the wordmark (until its SVG exists)" — the SVG exists
    (`docs/brand/boqlet.svg`) (B-17).
  - `docs/product/roadmap.md:75-77` "Later (out of v1 by decision)" lists "teams" and "SSO / SCIM", built by D-31 and
    D-51 (only SAML is later).
  - `docs/product/known-limitations.md:342` (N-105, "read from the nightly when it next runs") — it has run (G-006).
  - `docs/review/PROGRESS.md` N-150 "fixed (the commit after eee85c03)" and N-156 "fixed (the commit that adds this
    row)" — no hashes (fixes verified in `dictionaryEditor.json:206`, `parse.py:190`) (E-01).
- **Fix approach:** correct each line to the current state; put the two hashes in PROGRESS.
- **Files:** the docs above.
- **Acceptance criteria:** none of the quoted statements remain; the N rows carry hashes.
- **Tests:** none.
- **Resolution:** each line now states the current state. `pilot.md` live-deployment paragraph: the API owns
  `boqlet`, sign-in is native (P50, D209), no token issuer or Keycloak; the go-live Keycloak role kept as a marked
  record with `boqlet_identity` left to the operator checklist (N-154). `pilot.md` operator commands: no `identity`
  service or `legacy-identity` profile today; start `db storage boqlet-web api engine`. `design-guidelines.md`: the
  wordmark left the Inter Tight "Display" row (it is the SVG, `components/shell/wordmark.tsx`). `roadmap.md` "Later":
  teams, OpenID Connect SSO and SCIM are built (D-31, D-51); SAML sign-in stays later. `known-limitations.md` N-105
  line: the two nightlies' measured results (viewer 200k pick 760 ms median and missing, G-006; search typing
  146–200 ms against 100 ms, G-005; the ingestion outlier waits for a slow run). PROGRESS N-150 → `2a8baa35`, N-156 →
  `4e978279` (each the commit that changed the cited file, `dictionaryEditor.json` and `parse.py`).
  `scope-and-acceptance.md` still lists "Teams" and "SSO / SCIM" as out of v1: that is the v1 scope record, true of
  v1.0.0, so kept. Checks: none apply (docs only; `git diff --stat`: five files under `docs/`); no slow check in the
  batch is affected. Integration note: G-006's fix also rewrites the N-105 known-limitations line.

### G-045 · A `TODO(owner)` left in the marketing page
- **Source:** Leftovers check (P58) · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** no TODO, FIXME, stub or placeholder left by the packages (the payment-provider stub is the one
  exception).
- **What exists (evidence):** `apps/app/app/(marketing)/page.tsx:12` `// TODO(owner): an Open Graph image and the
  canonical URL, once the domain is settled (P58).` (2a07bd59, during the review). The domain is booqlet.com (P51).
  The only TODO/FIXME added since `8c540653` (`git diff 8c540653..HEAD -U0 | grep -E "^\+.*\b(TODO|FIXME)\b"`).
- **Fix approach:** add the canonical URL (`https://booqlet.com`, from the app's URL setting) and an Open Graph image
  to the page's metadata, remove the TODO; or record in P58/a D row why it waits and move it to the roadmap.
- **Files:** `apps/app/app/(marketing)/page.tsx`, `apps/app/public/` (OG image).
- **Acceptance criteria:** no `TODO` in `apps/app/app` or `apps/app/src`; the landing page has `<link rel="canonical">`
  and `og:image`.
- **Tests:** a unit/e2e assertion on the landing page metadata.
- **Resolution:** the domain is settled (booqlet.com, P51), so the metadata is added rather than deferred. The landing
  page's `generateMetadata` uses `features/landing/landing-metadata.ts`: `metadataBase` = the app's public origin,
  `alternates.canonical` "/", Open Graph type, site name, title, description and URL. The origin is the new app
  variable `BOQLET_APP_URL` (`src/lib/app-url.ts`, read at run time; the same value the API checks as its Origin;
  `http://localhost:3000` in development, none in production when unset), set to `https://booqlet.com` on
  `boqlet-web` in `ops/pilot/compose.yaml` and documented in `environment.md` and `deployment.md`. The image is
  `app/(marketing)/opengraph-image.tsx` (`next/og`, 1200×630 PNG: the wordmark from `components/shell/logo.ts`, the
  page's title and description from `landing.meta`, the light tokens' values since an image can't read CSS variables);
  `og:image:alt` is the product name. The TODO is gone: `git grep TODO -- apps/app/app apps/app/src` is empty. No
  decision row: the variable and its default are documented where variables live. Tests: `app-url.test.ts` and
  `landing-metadata.test.ts` (5 tests, new modules); `e2e-java/landing.spec.ts` "P58" now expects a canonical link and
  an `og:image` under `/opengraph-image…` that answers 200 `image/png` (runs in the batch's browser smoke). Confirmed in
  the running app (own `next dev` on :3100, Playwright): before the fix no canonical and no `og:image`; after it
  canonical `http://localhost:3000`, `og:url` the same, `og:image` `/opengraph-image-pwu6ef?…` answering 200 PNG, the
  image rendered as intended. In development Next builds the file image's URL from the request's host (:3100), not
  `metadataBase`; on the pilot both are booqlet.com. Checks run: the two unit files, app `lint` and `typecheck` green.
  Slow checks this diff needs in the batch: **the app build** (first `next/og` route; it reads the locale cookie, so
  it is rendered per request) and the browser smoke (`mvn verify` with the CI variables) for `landing.spec.ts`; the
  pilot compose change takes effect on the next deploy. It can't affect the engine, Java, the contract,
  `verify-quantities` or `compare-baseline` (`git diff --stat`: `apps/app/app/(marketing)/*`, `apps/app/src/lib/app-url*`,
  `apps/app/src/features/landing/landing-metadata*`, `apps/app/e2e-java/landing.spec.ts`, `ops/pilot/compose.yaml`, docs).

### G-046 · Wall-clock assertions in the unit suites fail on a loaded machine
- **Source:** B-08 (load tolerance); checks run by this audit · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** B-08 / DEC-07 — suites tolerant of load: a timeout-only failure is a check problem, not a
  product one; `npm run test` is every package's entry and exit check (§5.0).
- **What exists (evidence):** in this audit's `npm run test` (Docker building, then ten verifiers on the machine):
  `apps/app/src/features/library/rule-set/rule-set-editor.test.tsx` "renders every item of a full rule set, and every
  Advanced tab" took 41–47 s against its 30 s timeout; `engine/tests/test_diff.py::test_large_diff_compares_40000_lines_under_five_seconds`
  `assert (936345.89 - 936335.531) < 5` (10.4 s; a verifier saw 5.3 s); `engine/tests/test_user_regex.py::test_a_catastrophic_pattern_returns_at_once_in_names_and_selectors`
  55 ms against 50 ms. All three pass on the quiet machine (2 passed in 0.86 s; 11/11) and in CI. B-08 made only
  `NativeWorkerTest` load-tolerant (`BOQLET_TEST_TIME_FACTOR`).
- **Missing / wrong:** these assertions measure the machine, so the standard entry/exit check goes red on a busy
  developer machine for no product reason.
- **Fix approach:** scale the three limits by the same `BOQLET_TEST_TIME_FACTOR` (or a pytest/vitest equivalent), or
  measure CPU time (`time.process_time`) instead of wall time for the engine pair; split the rule-set editor test into
  smaller renders or give it an explicit, justified timeout.
- **Files:** `engine/tests/test_diff.py`, `engine/tests/test_user_regex.py`,
  `apps/app/src/features/library/rule-set/rule-set-editor.test.tsx`, `docs/testing/README.md`.
- **Acceptance criteria:** the three pass with `BOQLET_TEST_TIME_FACTOR=3` while `npm run test` runs beside a
  `compare-baseline`; on a quiet machine they still fail if the code gets 10× slower.
- **Tests:** the tests themselves.
- **Resolution:** the three checks follow the existing `BOQLET_TEST_TIME_FACTOR` (B-08, DEC-07), so no new variable
  and no decision row. **App:** `apps/app/vitest.config.ts`'s `testTimeout` is `30_000 × timeFactor()` (the same
  `tests/support/time-factor.mjs` as the shared and browser suites). The rule-set editor test is also split into four
  parts ("renders every item of a full rule set (part n of 4)") plus "renders every Advanced tab of a full rule set",
  so no single test holds the whole render loop (it took about 4.9 s on a quiet machine). **Engine:** new
  `engine/tests/time_factor.py` (the same 1–10 validation). `test_diff`'s 40,000-line diff is measured in CPU time
  (`process_time`, which a loaded machine stretches far less than the wall clock), under 2 s × factor; it takes
  0.35–0.42 s here. That is tighter than the 5 s budget, so a 10× slower diff now fails: shown by repeating `compare`
  10 times, which fails at factor 1. `test_user_regex`'s RE2 bound is 50 ms × factor; the timed part takes about
  2 ms. Judgement call: the 50 ms bound is kept, not tightened to catch a 10× slowdown, because the regression it
  guards (backtracking) is minutes, not milliseconds, and a tighter wall-clock bound would make CI flaky. A factor
  outside 1–10 raises, as in JS. Documented in `docs/testing/README.md`'s `BOQLET_TEST_TIME_FACTOR` row. Checks run:
  pytest `test_diff.py` + `test_user_regex.py` (29 passed; also with factor 3), vitest `rule-set-editor.test.tsx`
  (15 passed, also with factor 3), eslint on the changed app files, app `tsc --noEmit`, `ruff check .`, `mypy` green.
  Not reproduced under load here: the "beside a `compare-baseline`" run of the acceptance is for the batch's exit
  check. Slow checks this diff needs in the batch: none beyond `npm run test`, which runs all three. Only test files,
  the app's vitest config and docs changed, so it can't affect the build, Java, the contract, `verify-quantities` or
  `compare-baseline` (`git diff --stat`: `apps/app/vitest.config.ts`,
  `apps/app/src/features/library/rule-set/rule-set-editor.test.tsx`, `engine/tests/test_diff.py`,
  `engine/tests/test_user_regex.py`, `engine/tests/time_factor.py`, `docs/testing/README.md`, docs).

### G-047 · Edits import reads a position Ref with a regex built from the workbook's separator (quadratic per cell)
- **Source:** found by G-001 (A-35's "no `re` on user-built patterns" review) · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** A-35 / ENG-006 — nothing a user sends can stall the shared engine; G-001's acceptance asks
  that no `re` call on user-built patterns remain in `engine/ifc_boq`.
- **What exists (evidence):** `engine/ifc_boq/sheets/boq_import.py:162` takes `separator` from the uploaded workbook's
  `_boqlet` head (`refs positions separator <text>`), and `section_of` (`:190`) runs
  `re.fullmatch(r"(.+)" + re.escape(separator) + r"\d+", ref_s)` on each line's Ref. With separator `1` and a Ref of
  `"1" * n + "x"` the backtracking is quadratic: n = 5,000 0.12 s, 10,000 0.47 s, 32,767 (Excel's cell limit) 9.9 s,
  per row, in the worker's edits-import job (`worker.py:409`), up to 250,000 rows. Not exponential, and only someone
  who can import edits into a BoQ can send it, but one workbook can hold a worker for hours.
- **Missing / wrong:** a pattern built from an uploaded value runs on the backtracking engine with no bound.
- **Fix approach:** split instead of matching: `head, sep, tail = ref_s.rpartition(separator)`, a number when `sep`
  and `tail.isdigit()` (ASCII digits, as `\d` matched Unicode digits before: check `isdecimal` vs the old behaviour);
  optionally refuse a separator longer than a few characters in the head.
- **Files:** `engine/ifc_boq/sheets/boq_import.py`, `engine/tests/test_boq_import*.py` (or the edits-import tests).
- **Acceptance criteria:** the 32,767-character Ref with separator `1` is read in < 50 ms; every existing edits-import
  test and the C-23 position-ref cases give the same sections as today.
- **Tests:** a bounded-time test on the crafted Ref; an equality test against the old regex on ordinary Refs.
- **Resolution:** `section_of` no longer builds a pattern from the workbook's separator: the new
  `boq_import.position_code(ref, separator)` finds the code with one `rfind` and a scan of the trailing decimals,
  linear in the Ref. It gives exactly what the old `re.fullmatch(r"(.+)" + re.escape(sep) + r"\d+", ref)` gave,
  including its corners (the last separator with only digits after it wins, as the greedy group did; a line break
  can't be in the code, as `.` stopped at it; Unicode decimals count, as `\d` matched them, `isdecimal` not
  `isdigit`; a separator made of digits, "a121" with "1" -> "a"). No length limit on the separator was needed.
  Tests (`engine/tests/test_boq_import.py`): the old pattern kept as the reference, equal on 27 listed Refs
  (C-23's "C.02.3", "0.4", the corners above) and on 600 generated Refs and separators (hypothesis); the crafted Refs
  read in under 50 ms of CPU time (× `BOQLET_TEST_TIME_FACTOR`; measured 0.002-0.9 ms, the old pattern 0.85-3.4 s on this machine); and
  the whole edits import of an exported Duplex workbook whose `_boqlet` head says separator "1", with a new row whose
  Ref is 32,767 characters (Excel's cell limit), read within 1 s of an ordinary one and the Ref kept as typed. On
  the old pattern the timing tests fail (the workbook read took 4.6 s more); the equality
  tests pass on both. The C-23 position-ref cases (`test_export_xlsx.py`) and the worker's import tests give the same
  sections as before. Checks run: pytest `test_boq_import.py`, `test_export_xlsx.py`, `test_worker.py` (106 passed),
  `ruff check`, `mypy` (45 files). Slow checks for the batch: by the rule (`engine/` changed) `verify-quantities` and
  the engine layer of `compare-baseline`, and the engine tests in `npm run test`; neither layer of the baseline runs
  the edits import, so no baseline number or text can move. Not `mvn verify`, the app build or the stack layer (no
  API, contract, app, export or measuring change: `git diff --stat`: `engine/ifc_boq/sheets/boq_import.py`,
  `engine/tests/test_boq_import.py`, docs).
### G-049 · Decisions table: the header's columns don't line up with the rows', and "Decided" overflows into "Note"
- **Source:** found by G-010 (C-18, C-57) · **Type:** regressed · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-18 — the Decisions page reads like the questions, `label-caps` headers over their columns;
  C-57 — the long lists (Log, Audit, Decisions, Activity) as `VirtualRows` with a sticky header.
- **What exists (evidence):** since C-57 the header and each row are separate CSS grids with the same template
  (`DECISION_GRID`, `decisions-table.tsx:33`), whose last column is `auto`: in the header it holds only the
  screen-reader "Actions" text, in a row the History/Edit/Clear/Propose buttons (393 px), so the `fr` columns get
  different widths. On a fresh org's sample at 1400 px (G-010 check, headless) the header starts its columns at x =
  244, 384, 705, 911, 1099, 1304, 1364 and the row's cells at 244, 384, 531, 627, 815, 911, 971: the answer sits under
  "Question", the decider under "Answer", "Used by latest runs" under "Note". The "Decided" cell is `whitespace-nowrap`
  in an 11rem column, so "boqlet sample, Dec 2, 2026, 11:31 AM" (281 px in a 176 px cell) runs over the note.
- **Missing / wrong:** one column sizing for the header and every row; a decider and date that fit their column.
- **Fix approach:** give the actions column a fixed width (or a measured one shared by header and rows) in
  `DECISION_GRID`, so header and rows resolve the same tracks, and let the "Decided" cell wrap (name, then date).
  Check the other `VirtualRows` lists (Log, Audit, Activity) for an `auto` track the same way.
- **Files:** `apps/app/src/features/decisions/decisions-table.tsx`; maybe the other `VirtualRows` users.
- **Acceptance criteria:** at 1400 px and 768 px every header label starts where its cells start (±2 px); nothing in a
  row overlaps the next cell.
- **Tests:** a browser spec measuring header and cell positions on the sample's Decisions page.
- **Resolution:** `DECISION_GRID` (`decisions-table.tsx`) has no content-sized track any more: from `xl` it is
  `8rem · 1.6fr · 1fr · 10rem · 1fr · 4rem · 13rem` with the action buttons wrapping inside the 13rem column; below
  `xl` the six data columns (`7rem · 1.6fr · 1fr · 9rem · 1fr · 4rem`) and the actions on a line of their own under
  the row (`col-span-full`, right-aligned), the header's screen-reader "Actions" cell placed the same way. "Decided"
  wraps in its column (name, then date: the message is unchanged, the cell no longer `whitespace-nowrap`); every cell
  breaks a long word instead of running over the next; "Used by latest runs" got 4rem (its header word "LATEST" was
  wider than 3rem). The other virtual tables had no content-sized track (Audit, Log; Activity has no header). Measured
  with Playwright on an own `next dev` (:3200) against the local stack, the lane-2 account's sample Decisions page:
  before, header lefts 244, 384, 705, 911, 1099, 1304, 1364 against the row's 244, 384, 531, 627, 815, 911, 971 at
  1400 px, and at 768 px 20, 160, 307, 404, 592, 688, 748 against 20, 160, 172, 184, 372, 384, 444 with four cells
  over their neighbours; after, identical lefts at 1400 (244, 384, 613, 760, 932, 1080, 1156), 1280 and 768 px, no
  cell's text inside another cell's box, no sideways scroll. Tests: `a11y-layout.spec.ts` "review C-18, C-57 (G-049)"
  (new browser spec: a fresh org's sample at 1400 and 768 px, every column within 2 px of its header, no overlap; the
  same measure as above, so it fails on the old grid); `virtual-rows.test.tsx` "no grid template of a virtual table
  sizes a track by its content" (new unit test over the files that render `VirtualRows` with a header; fails on the
  old `…_3rem_auto]`). Checks run: vitest `virtual-rows.test.tsx` (17 passed), app `tsc --noEmit` (includes
  `e2e-java`), eslint on the three files. The browser spec needs the harness: it runs in the batch's `mvn verify`.
  Slow checks for the batch: `mvn verify` with the CI variables (a browser-smoke spec changed), the full
  `npm run test` and `npm run build:app` (`apps/app` changed); not `verify-quantities` or `compare-baseline` (no
  engine input, API or export: `git diff --stat`: `apps/app/src/features/decisions/decisions-table.tsx`,
  `apps/app/src/components/virtual-rows.test.tsx`, `apps/app/e2e-java/a11y-layout.spec.ts`, docs).
  Batch 3 smoke: the spec failed waiting 120 s for a `decision-row`: it opened the fresh org's sample Decisions page
  right after creating the org, before the sample was provisioned (`SampleProjects` stores the example answer with
  the sample BoQ, once the Duplex is parsed), and the page doesn't refresh, so it stayed on "No decisions yet" (the
  failure's page snapshot). The lane-2 account used for the fix already had its sample. Not a product bug: the spec
  now waits for the sample BoQ's run (`complete` or `needs_input`, as the other sample specs do) and checks the
  decision is there through the API before opening the page. `NativeWorkerTest#browserSmokeAgainstJava` with the
  whole of `a11y-layout.spec.ts` (7 tests) green; no product code changed.

### G-101 · F02's status block still says the project's unit system has no effect
- **Source:** found while fixing G-015 (D-09) · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** after each item the docs describe the current state (CLAUDE.md working rules).
- **What exists (evidence):** `docs/product/features/F02-projects.md` "Not built / differs": "The project's unit
  system has no effect yet (EN-imperial, deferred)"; imperial output is built (review D-09, D156;
  `known-limitations.md` "Imperial projects … show and export quantities converted").
- **Missing / wrong:** a stale "not built" line.
- **Fix approach:** replace it with what differs today (no imperial presets or descriptions), linking known-limitations.
- **Files:** `docs/product/features/F02-projects.md`.
- **Acceptance criteria:** no feature doc says the unit system has no effect.
- **Tests:** none.
- **Resolution:** F02's "Not built / differs" line now says what differs today: an imperial project shows and exports
  quantities converted after measuring (review D-09, D156, linking F15), with no imperial presets or descriptions,
  linking known-limitations. The same stale claim in `overview.md`'s "Languages other than English" row ("imperial
  output is deferred") is corrected too. `grep -rni "no effect\|imperial output is deferred" docs/product/features docs/product/overview.md` is empty.
  Docs only: no check can be affected and none is needed in the batch (`git diff --stat`:
  `docs/product/features/F02-projects.md`, `docs/product/overview.md`, `docs/review/GAPS.md`, `docs/changelog.md`).

### G-048 · An org on a private plan sees its plan id as the plan's name and no card with its own terms
- **Source:** found by G-008 (C-43, D-18) · **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-43 — the billing page shows every enforced limit of the org's plan with its real value;
  D-18 — the org's own plan card shows the terms of the version it is on.
- **What exists (evidence):** `EntitlementService.plans()` (`EntitlementService.java:47`) lists only public plans
  (`WHERE p.public`), and `subscription()` fills `Subscription.plans` from it, so the D-18 own-version overlay
  (`:96`) finds nothing for an org on a private plan. The billing page then heads "audit-d1-seats plan" (the id, from
  `current?.name ?? planId` in `billing-settings.tsx`) and no card lists the org's own limits (seen in the G-008
  check: a throwaway org moved to the local private plan `audit-d1-seats`, cards free, professional, team,
  enterprise). Private plans are how custom deals are set (the admin's visibility switch), and today every plan with
  a D-20 seat switch on is private, so no owner sees a "Yes" for a seat switch on their own plan.
- **Missing / wrong:** the org's own plan is missing from the billing response when it isn't public.
- **Fix approach:** include the org's own plan in `Subscription.plans` (current version's terms, D-18) when it isn't
  public, without making it choosable (checkout and plan requests keep refusing private plans); the card shows
  "Current plan" as today. No contract change if it rides in `plans`; otherwise a `currentPlan` field (contract first).
- **Files:** `services/api/src/main/java/com/boqlet/api/billing/EntitlementService.java`,
  `apps/app/src/features/settings/billing-settings.tsx` (only if the card needs it), `tests/scenarios/billing*.test.ts`.
- **Acceptance criteria:** an org on a private plan sees the plan's name in the heading and its card with its limits;
  other orgs don't see that plan; choosing or requesting it is still refused.
- **Tests:** a billing scenario test for an org on a private plan (own card present, other org's list unchanged).
- **Resolution:** `EntitlementService.subscription` fills `Subscription.plans` from the new `plansFor(org)`: the public
  plans and, when it is hidden, the org's own plan, in the admin's order (one query; the row mapping shared with
  `plans()`); the D-18 overlay then gives the own card the terms of the org's version. `plans()` (`listPlans`, and the
  checkout's "a plan customers see" check) is unchanged, so choosing or requesting the hidden plan is still `404`. The
  billing page needed no change: its heading and its "Current plan" card read the plan from `plans`. Contract: a
  description on `Subscription.plans` (C109, `api:gen`: a comment in `schema.d.ts`); F14's status block says it. Tests:
  `ApiFoundationTest` `anOrgOnAHiddenPlanSeesItsOwnPlanAndNobodyElseDoes` (an org moved to a hidden plan, whose terms
  then moved to version 2: its billing lists the plan once, named, with version 1's `seats: 7` and `viewerSeatsFree`;
  another org's billing and `GET /plans` don't list it; checkout of it 404 for both) fails without the fix ("Expected
  size: 1 but was: 0") and passes with it; scenario `plans.test.ts` "an org on a hidden plan sees it among its billing
  plans …" (the same through the admin API, a version 2 published with `never`; runs in the batch's `mvn verify`,
  type-checked here). Checks: `ApiFoundationTest` (11), `StubPaymentProviderTest` (3) green, `api:lint` (the 3
  existing warnings), `api:gen`, `typecheck -w @ifc-boq/tests`. `git diff --stat`: `services/api`
  (`EntitlementService.java`, `ApiFoundationTest.java`), `packages/api` (`openapi.yaml`, `src/schema.d.ts`: a
  description), `tests/scenarios/plans.test.ts`, docs. The batch needs `mvn verify` with the CI variables and the CI
  "Contract" job; no app source changed (the generated type gains a comment), no engine input, worker or export, so
  compare-baseline and `verify-quantities` can't be affected. The billing page in the running app is left to the batch
  (lane 2 doesn't rebuild the stack, which serves main's API).

### G-102 · The shell's top bar is 4 px wider than a 360 px screen (the account menu)
- **Source:** found while fixing G-042 (C-56) · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-56 checks the chrome at 390 px; TF-172 reads the share page at 360 px; the guidelines ask for
  no sideways page scroll at phone width.
- **What exists (evidence):** at 360×800 (own `next dev`, the local stack, signed in, a project's Models page) the
  document is 364 px wide: the only element past the right edge is the top bar's `user-menu` button (right edge
  364 px). At 390 px it fits. The shell is on every signed-in page, so all of them scroll sideways by 4 px at 360 px.
- **Missing / wrong:** the top bar's items don't give way at 360 px.
- **Fix approach:** let the top bar's middle items shrink (or hide the org switcher's name / the search box's text
  below 380 px) so the account menu stays inside the screen; add 360 px to the C-56 layout check.
- **Files:** `apps/app/src/components/shell/*` (top bar), `apps/app/e2e-java/a11y-layout.spec.ts`.
- **Acceptance criteria:** no horizontal scroll on the dashboard and the Models page at 360 px.
- **Tests:** the layout spec at 360 px.
- **Resolution:** the top bar's gap between items is 8 px below 640 px (`gap-2 sm:gap-4` in `shell-frame.tsx`; 16 px
  from `sm` up, as before): its nine items and their gaps added up to 364 px at 360. Measured with Playwright on an own
  `next dev` (:3200) against the local stack, signed in, the C-56 spec's measure (`scrollWidth` against `innerWidth`):
  before, the dashboard and the Models page were 364 px wide at 360 and at 320, the user menu's right edge at 364; after,
  360 at 360 (user menu 294–344, the search and bell buttons back to their full 32 px instead of squeezed), 390 at 390,
  and the Models page 320 at 320. The dashboard at 320 is still 334 px wide, from its own Projects heading row, not the
  shell: new gap G-103. Test: `a11y-layout.spec.ts`'s `@c12b` C-56 check now also loads the dashboard and the Models page
  at 360 px (it fails on the old top bar by the measure above: 364 > 360). Checks run: app `tsc --noEmit` (includes
  `e2e-java`), eslint on both files. Slow checks for the batch: `mvn verify` with the CI variables (a browser-smoke
  spec changed; runs the new 360 px check), the full `npm run test` and `npm run build:app` (`apps/app` changed); not
  `verify-quantities` or `compare-baseline` (no engine input, API or export: `git diff --stat`:
  `apps/app/src/components/shell/shell-frame.tsx`, `apps/app/e2e-java/a11y-layout.spec.ts`, docs).

### G-103 · The dashboard's Projects heading row is 14 px wider than a 320 px screen
- **Source:** found while fixing G-102 (C-56) · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** C-56 / the guidelines: no sideways page scroll at phone width; WCAG 2.1 reflow (1.4.10) asks
  for 320 CSS px.
- **What exists (evidence):** at 320×800 (own `next dev`, local stack, signed in, an org with a project and the sample)
  the dashboard is 334 px wide: the Projects section's heading row (`app/(app)/[org]/page.tsx` ~88, the heading,
  "Explore the sample" and "New project" in one `flex` row without wrapping) puts `new-project`'s right edge at 334 px.
  The top bar fits at 320 since G-102; the Models page is 320 px wide.
- **Missing / wrong:** the heading row doesn't wrap.
- **Fix approach:** `flex-wrap` on that row (or the two buttons under the heading below 360 px); add 320 px to the
  C-56 layout check for the dashboard.
- **Files:** `apps/app/app/(app)/[org]/page.tsx`, `apps/app/e2e-java/a11y-layout.spec.ts`.
- **Acceptance criteria:** no horizontal scroll on the dashboard at 320 px.
- **Tests:** the layout spec at 320 px.
- **Resolution:** the dashboard's Projects heading row wraps (`flex-wrap`, 16 px between items in a line, 8 px between
  lines; `app/(app)/[org]/page.tsx`): at 320 px "Explore the sample" stays beside the heading and "New project" moves to
  the next line. Measured with Playwright on an own `next dev` (:3200) against the local stack, the lane-2 account (the
  sample and a project of its own), C-56's measure (`scrollWidth` against `innerWidth`): before, 334 px at 320 (the
  only element past the edge `new-project`, right edge 334); after, 320 at 320, 360 at 360, 390 at 390 and 1440 at
  1440 (one line from 360 up). Test: `a11y-layout.spec.ts`'s `@c12b` C-56 check now gives its org a project of its own
  (so the heading row has both buttons, as in the evidence) and loads the dashboard at 320 px too; by the measure above
  it fails on the old row (334 > 320). The spec needs the harness, so it runs in the batch's `mvn verify`. Checks run:
  app `tsc --noEmit` (includes `e2e-java`), eslint on both files. Slow checks for the batch: `mvn verify` with the CI
  variables (a browser-smoke spec changed), the full `npm run test` and `npm run build:app` (`apps/app` changed); not
  `verify-quantities` or `compare-baseline` (no engine input, API or export: `git diff --stat`:
  `apps/app/app/(app)/[org]/page.tsx`, `apps/app/e2e-java/a11y-layout.spec.ts`, docs).

### G-050 · With terrain measured by area, A-07 still asks whether a Revit pad the terrain item measures is a slab
- **Source:** found by G-013 (D-43, A-07) · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** A-07 — the `slab_name` warning flags a slab "a slab rule should not price as a floor"; D-43 /
  G-013 — with `measure_terrain` on, S07's "Pad 2" is a terrain line, not a slab line.
- **What exists (evidence):** with `measure_terrain` on, S07's two "Pad 2" slabs are on the `terrain` line (D295), yet
  the run still warns "2 x IfcSlab 'Pad 2': the name says 'pad'. Is it a slab? Check the class before pricing it as
  one." `plausibility.element_warnings` checks every IfcSlab a rule measures (`eng.matched`), whichever rule it is.
- **Missing / wrong:** the warning is noise once no slab rule prices the element.
- **Fix approach:** pass `element_warnings` only the elements on lines of item rules that measure them as planar
  floors (for example the guids on lines of items of family `planar`), or leave out elements a rule measures by a
  formula over `footprint_area`; keep the check rule-agnostic (no rule ids in Python).
- **Files:** `engine/ifc_boq/plausibility.py`, `engine/ifc_boq/pipeline.py`, `engine/tests/test_plausibility.py`.
- **Acceptance criteria:** S07 with `measure_terrain` on has no `slab_name` warning for "Pad 2"; off, the warning stays
  (`test_s07_warns_on_pad_2_and_the_600mm_piles`); compare-baseline 0 differences on the default configs.
- **Tests:** a case in `test_infrastructure_terrain.py` (the built pad) and the slow S07 case.
- **Resolution:** A-07's slab checks (`slab_name` and `slab_thickness`) now look only at slabs a **planar** item rule
  measures. The rule engine records which item rules take each element (`Engine.taken_by`) and
  `Engine.measured_as(family)` returns the elements an item rule of that declared `family` takes (a rule that
  declares no family counts as any, so a user rule set without families keeps every warning); the pipeline passes
  `measured_as("planar")` to `plausibility.element_warnings` instead of every matched element. Rule-agnostic, as
  planned: no rule id in Python, it reads the rule's own `family` (as-modelled's `terrain` is `countable`,
  `slabs` and `slab-concrete` are `planar`). Chosen over "leave out elements measured by a formula over
  `footprint_area`", which would key the check on a quantity expression. Every warned slab in the baseline (S07's
  "Pad 2", "600mm Diameter", "600 x 600 x 900mm"; S08's piles and pile caps) is taken by `slabs`, so the default
  configurations keep all their warnings. `docs/architecture/engine.md` (plausibility) says so. Tests:
  `engine/tests/test_infrastructure_terrain.py` `test_a_pad_the_terrain_item_measures_raises_no_slab_warning` (the
  built pad: one `slab_name` warning with the switch off, none on) and the slow
  `test_s07_pad_2_is_one_terrain_line_by_plan_area_with_the_switch`, extended: with the switch on "Pad 2" is no longer
  warned and "600mm Diameter" still is; both fail without the fix and pass with it. `test_plausibility.py` (incl. the
  slow `test_s07_warns_on_pad_2_and_the_600mm_piles`, switch off) green; `test_duplex.py` 60 passed; `ruff`, `mypy`
  green. **Engine compare** `--only S07-default S07-house S07-standard S07-tweaked S08-default F01-default F01-house`
  (every run with a slab warning): 0 differences. **Stack compare** `--only S07-default S08-default F01-default`
  after `local:up`: 0 differences. Nothing to recapture. Slow checks this diff needs in the batch: the engine and
  stack layers of compare-baseline and `verify-quantities` (an engine change); it can't affect the app, Java or the
  contract (`git diff --stat`: `engine/ifc_boq/rules.py`, `engine/ifc_boq/pipeline.py`,
  `engine/ifc_boq/plausibility.py`, `engine/tests/test_infrastructure_terrain.py`, docs).


### G-105 · Once a project answers a question the firm's settings answered, the next run still lists it under "Answered by your firm's resolution settings" with the firm's sentence
- **Source:** G-012 (found while fixing; E-46) · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **What exists (evidence):** G-012's scenario on the local stack: after a project decision "reported" on
  `contradiction:volume:IfcWall:Party Wall - …` and a new run, the engine no longer lists the question and the trace
  names the project's answer, but `GET /runs/{id}/questions` returns it with `code: question.settings_answered`,
  `settingsAnswer: geometry` and `decision.answer: reported`: `Decisions.questions` re-adds an answered question from
  the question stored with the decision (`snapshot.decisions[].question`), which was the settings-answered row the
  project answered. The Questions tab then shows it in "Answered by your firm's resolution settings" with "the volume
  measured from the geometry is used, as your firm's resolution settings say", while its choice shows the project's
  "stated in the file" (the one used). No number is wrong.
- **Missing / wrong:** an answered row that reads as the project's answer.
- **Fix approach:** when `Decisions.questions` re-adds a stored question for a decision the run applied, drop
  `settingsAnswer` and use the contradiction's own code and sentence (or let the app's `splitByEffect` put a question
  with a decision in the main list and word it as the project's answer); extend G-012's scenario to assert it.
- **Files:** `services/api/src/main/java/com/boqlet/api/boq/Decisions.java` or `apps/app/src/features/questions/`,
  `tests/scenarios/questions.test.ts`.
- **Acceptance criteria:** after the project answers, the next run's row has no `settingsAnswer` and is listed with the
  project's answered questions.
- **Tests:** the scenario's second-run assertion; a Java or app unit test.
- **Resolution:** fixed in the API, not the app (DEC-355): `GET /runs/{id}/questions` is what every client reads
  about a run, and `settingsAnswer` says the run used the firm's answer, which is false once a run applied the
  project's decision; regrouping in the app's `splitByEffect` would leave that statement wrong for every other client
  (and `stats.questions` reads the same field). Only `Decisions.questions` re-adds a stored question (the engine emits
  only the ids a decision answered, TF-137), so `Decisions.forProject` does it there: a stored question with
  `settingsAnswer` is listed without it, with a new message code `question.settings_for_project` ("{count} ×
  {ifcClass} “{typeName}”: your firm's resolution settings use the {quantity} {answer}. Which should this project
  use?") and the same id (rule 9), params, choices and suggestion; any other stored question is listed as asked, and
  the decision's own stored question (Decisions page, CSV) is untouched. The contradiction's own code was not
  possible (its stated and measured values are not in the stored question; the API computes nothing). Types first:
  `QuestionCode` gains the code (`npm run codegen`), the contract describes it on `QuestionWithDecision` (C111,
  `npm run api:gen`), and `messages/{en,sr}/engine.json` translate it. The app needed no code change: without
  `settingsAnswer` the row is in the main list, answered. Tests: `SettingsQuestionForProjectTest` (Java, 2: the
  settings row becomes the project's with the same id, params, choices and suggestion and the stored node unchanged;
  any other question as asked) fails with `forProject` returning the stored question (proved); the scenario
  `questions.test.ts` "questions the firm's settings answered" now asserts the second run's row has no
  `settingsAnswer`, `code: question.settings_for_project`, the first run's params and suggestion "geometry": red on
  the unfixed stack (`expected 'geometry' to be undefined`, 11 of 12 passed), green after `local:up` (12 passed) and
  on the native harness (`NativeWorkerTest#sharedScenariosPassAgainstJava`, `BOQLET_SCENARIO_FILTER=questions`,
  BUILD SUCCESS); `engine-message.test.ts` gains the code's example params (every `QuestionCode` must render).
  Confirmed with Playwright on `next dev` (:3000) against the rebuilt stack, on the scenario's "Settings Firm"
  BoQ: no "Answered by your firm's resolution settings" group; under "Show: Answered" the row reads "1 × IfcWall
  “Party Wall - CMU Residential Unit Dimising Wall”: your firm's resolution settings use the volume measured from the
  geometry. Which should this project use?", "Answer: Use the volume stated in the file", the geometry option marked
  suggested. Other checks: `RunQuestionCountsTest` (2 passed), app `typecheck` and `lint`, app
  `src/i18n` and `src/features/questions` (98 passed), `check-locale sr engine`, `tests` and `packages/types`
  typecheck, `api:lint`. Slow checks for the batch: `mvn verify` with the CI variables (`services/api`, the contract
  and `tests/scenarios` changed); the full `npm run test` and `npm run build:app` (`apps/app` and `packages/`
  changed); `verify-quantities` and the engine layer of `compare-baseline` only because `packages/types` changed (an
  added enum value the engine never writes: no quantity, text or question can move); the stack layer of
  `compare-baseline` because the API changed (only the questions listing, which the baseline does not hold). Nothing
  left to CI beyond the batch's usual run. `git diff --stat`: `apps/app/messages/{en,sr}/engine.json`, `apps/app/src/i18n/engine-message.test.ts`, `packages/types/src/{engine,messages}.ts`
  (+ the generated `boq-result.schema.json`), `packages/api/openapi.yaml` (+ `src/schema.d.ts`),
  `services/api/.../boq/Decisions.java` (+ `SettingsQuestionForProjectTest.java`), `tests/scenarios/questions.test.ts`,
  docs (17 files, +141 -15). Test data left on the local stack: one more "Settings Firm" org per scenario run (two
  today); `settings-answered-mx90zrh8-7fvp@example.com` (org `settings-mx90zsl3s9p`) has the password "a long g105
  check password" and its setup marked done for the Playwright check.


### G-051 · The engine's dependencies aren't pinned: a rebuild picks up new geometry-library releases and moves results
- **Source:** found by the orchestrator's merged-batch check during `/fix-gaps all` (B-01, the baseline's reproducibility) · **Type:** leftover · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** B-01 — the baseline reproduces the product's numbers; CLAUDE.md rule 7 (a number changes only on purpose, with `HAND_BOQ` and the baseline updated in the same commit).
- **What exists (evidence):** `engine/pyproject.toml` and `engine/requirements.txt` give only lower bounds (`ifcopenshell>=0.8.0,<0.9.99`, `trimesh>=4.4`, `manifold3d>=2.5`, `numpy>=1.26`, …); CI (`ci.yml:35,151`), the nightly (`nightly.yml:41,81`) and the pilot's engine image (`ops/pilot/engine.Dockerfile:10`, `pip install -e .`) install whatever is newest. A fresh `npm install` on 2026-12-02 resolved ifcopenshell 0.9.0 → 0.9.0.post1, trimesh 5.1.1 → 5.2.2, manifold3d 3.5.4 → 3.5.5 (and others). On the same code, `compare-baseline --layer engine` then gave 124,477 differences in S06-default, S10-default, S10-nl and F02-default, all in `result.checks` (which elements are "not watertight" / had "inconsistent face winding": e.g. S06 gains "3 IfcFlowSegment element(s) are not watertight"); with the older set the same four runs gave 0 differences. No line or question moved in these four runs, but the geometry kernel decides measured volumes too, so a library release can move a quantity with no commit in this repository.
- **Missing / wrong:** no lock: the numbers a firm gets depend on the day the image was built, and the review baseline can drift without a code change.
- **Fix approach:** a pinned lock for the runtime (e.g. `engine/requirements.lock` from `pip-compile`/`uv pip compile`, hashes optional) used by `scripts/setup-engine.mjs`, both workflows and `ops/pilot/engine.Dockerfile`; upgrades become deliberate commits that rerun `compare-baseline` and capture intended differences; pin to the versions the current baseline was captured with (ifcopenshell 0.9.0, trimesh 5.1.1, manifold3d 3.5.4, numpy 2.2.6, …: `pip freeze` of an environment that reproduces the baseline with 0 differences). Keep the dependency audit (`pip-audit`) running against the lock.
- **Files:** `engine/requirements*.txt` / a new lock, `engine/pyproject.toml`, `scripts/setup-engine.mjs`, `.github/workflows/ci.yml`, `.github/workflows/nightly.yml`, `ops/pilot/engine.Dockerfile`, `docs/development/local-setup.md`, `docs/architecture/engine.md`.
- **Acceptance criteria:** a fresh `npm install` in a new worktree and the CI and pilot images install exactly the locked versions; `compare-baseline --layer engine` in a fresh worktree gives 0 differences; the docs say how to upgrade a dependency (lock, compare, capture, commit).
- **Tests:** a check (CI step or engine test) that the installed versions of the geometry libraries match the lock.
- **Resolution:** the engine's packages are pinned (D301). `engine/requirements.lock` (the runtime's closure, 46
  lines) and `engine/requirements-dev.lock` (`-r` it, plus the dev tools, 18) were resolved in a new Python 3.10 venv
  from `requirements.txt` constrained by `pip freeze` of the main checkout's `engine/.venv` (the environment that
  reproduces the baseline): all 63 packages at its versions (ifcopenshell 0.9.0, trimesh 5.1.1, manifold3d 3.5.4,
  numpy 2.2.6, shapely 2.1.2, networkx 3.4.2, …), except two taken for `pip-audit` findings that no number reads:
  opentelemetry-api 1.45.1 → 1.45.3 (FastAPI's tracing API, a ReDoS advisory) and pillow, pinned per Python
  (12.3.0 on 3.10, 13.0.0 from 3.11: the fix for its 58 advisories needs 3.11; the image runs 3.12). One lock for
  every Python, not one per version: every pin has binary wheels for CPython 3.10, 3.12 and 3.13 on manylinux x86_64
  and Windows x64 (and macOS arm64), checked with `pip install --dry-run --only-binary=:all: --platform …
  --python-version …`; `exceptiongroup`/`tomli` (`python_version < "3.11"`) and `tzdata`/`colorama` (`sys_platform ==
  "win32"`) carry markers. Installs: `scripts/setup-engine.mjs` installs `requirements-dev.lock` and then the engine
  `--no-deps` (its stamp now hashes the two locks and `pyproject.toml`, so `npm install` after a pull that moves a pin
  reinstalls); CI's core job and the nightly's two jobs `pip install -r engine/requirements.lock` then `--no-deps -e`;
  the workbooks job the dev lock; the engine matrix through `npm ci`; `ops/pilot/engine.Dockerfile` (so the local
  stack too) installs the lock in its own layer, then the engine `--no-deps`; `pip-audit` reads
  `engine/requirements.lock`. The check: `engine/tests/test_dependency_lock.py` (in every `test:engine`, so all three
  CI legs) fails when an installed version differs from a lock (naming each package and its pin), when a package is
  pinned twice for one environment, or when a requirement of `pyproject.toml` is not locked within its range. Docs:
  `docs/development/engine-dependencies.md` (the files, the wheels, how to upgrade: lock, compare, capture, commit),
  linked from local-setup, commands, the docs index, engine.md, overview.md and the testing README's CI table.
  Acceptance, on this machine: a fresh venv from the lock (Python 3.10.7, `scratchpad/g051/venv-fresh`) holds
  exactly the baseline's 63 versions; `compare_baseline.py --layer engine` with it (`PYTHONPATH=engine`) gave
  0 differences in all 34 runs (S06-default, S10-default, S10-nl and F02-default, which had moved with the newer releases, included; run 20261202-143514, before the two changes below); the lane's `engine/.venv`, deleted and recreated by `setup-engine.mjs` (as `npm install` does),
  installed the locked versions (it had ifcopenshell 0.9.0.post1, trimesh 5.2.2, manifold3d 3.5.5 before) and
  `test_dependency_lock.py` passes there (3 passed); in the old venv it failed naming ifcopenshell, trimesh,
  manifold3d and eleven others. `pip-audit` on the lock: no known vulnerabilities as Python 3.12 on Linux resolves it
  (the audit job's and the image's); on 3.10 only pillow 12.3.0's advisories (no fixed release for 3.10). The
  final lock's two changes after the full comparison (opentelemetry-api, and pillow 13 which a 3.10 venv doesn't
  install) were installed into that venv and S01, S05, S09 and S05-imperial rerun: 0 differences (run 20261202-145334). Checks run: ruff on the new test, `test_dependency_lock.py`, `test_duplex.py`,
  `test_export_formats.py`, `test_worker.py` (78 passed) on the locked venv. Slow checks for the batch: the engine
  layer of `compare-baseline` and `verify-quantities` (an engine input changed: the installed libraries; this lane's
  run above already gives 0), the stack layer after `npm run local:up` (the engine image now installs the lock), the
  full `npm run test` (engine tests). Not affected: `mvn verify`, `build:app` (no `services/api`, contract, scenario,
  `apps/app` or `packages/` change). Left to CI: the 3.12 and 3.13 legs (pillow 13 there) and the image build.
  `git diff --stat`: `.github/workflows/{ci,nightly}.yml`, `ops/pilot/engine.Dockerfile`, `scripts/setup-engine.mjs`,
  `engine/requirements.txt` (a comment), `engine/requirements{,-dev}.lock` (new), `engine/tests/test_dependency_lock.py`
  (new), docs. `package-lock.json` unchanged.
- **Batch 4 check (orchestrator):** the stack layer's baseline had always been captured on a Docker engine image built from the unpinned requirements (newer geometry libraries than the engine layer's venv), so with the locked image S06-default and S10-default moved: 103,705 differences, all geometry checks (`checks[].elementIds`, the "not watertight" sets) and the log entries that shift with them; lines and questions +0 -0 ~0. Comparing against the pre-G-013 stack baseline (0c47abc2) gave the same differences, so G-013's capture was not the cause. The two runs were recaptured with the locked image (`--layer stack --only S06-default S10-default --capture`); S10's `lines.json.gz` changes only trace values in the sixth decimal (e.g. one wall's net area 24.87827 → 24.878264 m²), every line quantity identical (2,191.45 / 3,363.8 / 1,537.21). Full stack layer afterwards: 0 differences; engine layer from a fresh locked venv: 0 differences.

---

### G-052 · Server-grouped sheet at 50,000 lines: the groups, a search and a group's lines take 2-3 s (each read decompresses every line's JSON)
- **Source:** found by G-004 (E-30b's 50,000-line acceptance, B-19's budgets) · **Type:** partial · **Severity:** medium · **Depends on:** G-004 · **Effort:** L
- **Blueprint expected:** E-30b — "on a 50,000-line run every sheet action works within B-19's budgets" (2 s).
- **What exists (evidence):** G-004 measured the 50,000-line sheet (the Duplex run inflated as `/_test/runs/{id}/inflate` does, production build, the local stack; nfr.md "BoQ sheet, 50,000 lines"): first rows 3.0–3.5 s, a search 2.5–3.7 s per request, a group's first lines 2.9 s; the change report's first lines (0.96 s) and a group tick (at once, keys 0.9 s) are within budget. Every grouped read (`RunReads.groups` / `builtInGroups`, the `query` filter, the section filter, the page) reads `run_lines.line`, about 4.8 KB of JSON per line stored compressed: one read of 50,000 lines decompresses about 240 MB (0.5 s of SQL for the cheapest scan here; the search predicate reads it twice, the groups once more). D296 keeps the nightly at 25,000 lines until this holds.
- **Missing / wrong:** E-30b's acceptance at 50,000 lines is not met for the first rows, the shared filter's search and a group's lines.
- **Fix approach:** give the grouped reads narrow stored data written once per run: generated stored columns on `run_lines` (the codes, unit, quantity, excluded, display, storey/location, rule, source flags, and a search text with description, codes, titles and item texts, lower-cased) or a per-run summary table filled by `RunIndex` at ingestion; point `RunReads.where`, `section`, `groups` and `builtInGroups` at them (the full JSON only for the page's own lines). Measure the ingestion cost against the 50,000-line budget (nfr.md, E-44) and the migration's time on the pilot's `run_lines`. Then set the nightly's `BOQLET_PERF_LARGE_LINES` default to 50,000 (D296).
- **Files:** `services/api/src/main/resources/db/migration/V59__*.sql` (V58 is G-107's), `services/api/.../boq/RunReads.java`, `RunIndex.java`, `apps/app/e2e-java/perf.spec.ts`, `docs/architecture/nfr.md`, `docs/architecture/database.md`.
- **Acceptance criteria:** at 50,000 lines the `@perf` large-sheet tests pass in the nightly (`BOQLET_PERF_LARGE_LINES=50000`, then the default); 50,000-line ingestion stays within its nightly gate; the same lines, groups, subtotals and totals as today (`LineFilterTest`, `GroupSubtotalTest`, the `sheet` scenarios).
- **Tests:** the Java read tests above; the nightly `@perf` specs (left to CI).
- **Resolution (2026-12-04, DEC-357, D303):** fixed in the schema and two reads. (1) **V59** adds two stored, generated
  columns to `run_lines`: `head` (`line - 'trace'`, `STORAGE MAIN`: 0.8 KB kept in the row uncompressed, against the
  line's 4.6 KB, 1.5 KB compressed out of line) and `find` (the description and each code's code, title and item text,
  lowercased). Every read over a whole run reads them instead of the line: `RunReads.where` (each filter), `section`
  (a built-in section, a top code, a path), `groups`, `builtInGroups`, `/lines/keys`, the position numbers
  (`BoqExports.NUMBERING`), and also the share page's search and `BoqReadService.resolve`. A search tests `find` first
  and then each field of the head as before (`RunReads.findable`: only for a query without `"`, `\` or control
  characters, which `find`'s JSON text escapes), so the same lines match. Generated columns rather than a per-run
  table filled by `RunIndex` (DEC-357): one definition, rows indexed before the migration get them, an older image's
  COPY still fills them, nothing new to delete or key to `run_lines` (G-107's note). (2) **The page of `/lines`**
  (`RunReads.page`) reads its rows one position at a time (`CROSS JOIN LATERAL (… LIMIT 1)`): found in the harness's
  trace, a group's first 500 lines still took 2.7 s with the heads; with statistics that don't know a fresh run (every
  run read right after its indexing, G-107's note) the planner joined the whole run once per page line
  (1,503,000 rows read for a 501-line page of a 3,000-line run in the test; 3.2 s for 500 of 50,000 in SQL).
  **Measured** (nfr.md, native harness, production build, `BOQLET_PERF_LARGE_LINES=50000`, a machine about 2.3x slower
  than G-004's figures by the untouched change report, 2,220–2,303 ms against 964): first rows 4,126 → 2,153 ms, then
  1,661 ms with the page fix; tick to bulk bar 3,081 → 227 ms; search 7,766 → 435 ms; a group's first 500 lines'
  request 4,953 → 687 ms. SQL on the local stack's 50,000-line run: groups 4.1–6.0 → 0.22–0.55 s, position numbers
  3.9–8.1 → 0.09–0.11 s. **Costs:** the migration rewrites `run_lines` once (8–32 s per 50,000 lines on the loaded
  machine; the pilot keeps only recently read runs' lines, `Maintenance.pruneIndex`); ingestion: the generated
  expressions measured within noise in SQL (parsing 50,000 lines 17.2 s without, 17.3 s with, medians of 5); COPY of
  the 50,000 lines into `run_lines` with and without V59, alternating, 7 pairs on the loaded machine: +2.4 s median on
  21–44 s (about 8 %, at most 21 %). The harness's own 50,000-line ingestions took 40–80 s in every run on this machine
  today (V59 in all of them; G-107 had 5.8–6.4 s here this morning), and `apiPerformanceAgainstJava` stopped at its
  CRUD latencies (p95 440 ms on `GET /me`) before the ingestion, so the gate is left to CI.
  **D303:** the nightly's `@perf` large sheet now runs at 50,000 lines (`perf.spec.ts` default; `docs/testing`),
  superseding D296. **Found on the way:** G-057 (saving a manual line above 20,000 lines turns the page into "Not
  found": `perf.spec.ts:246` failed in all three harness runs, with and without this change); notes for G-053 (the
  inflate endpoint leaves `runs.stats.lines` at 76, so after the E-30 test's edits the BoQ header reads every line in
  the background of the tick and search measurements; the page plan above). **Red/green:** `LineFilterTest`
  `theWholeRunReadsNeverReadALinesWholeJson` runs every whole-run read as a role that may not read `line` or `view`:
  red with the reads on `line` (permission denied), green with the fix; `aPageOfARunTheStatisticsDontKnowYetReadsEachOfItsLinesOnce`
  red with the join (1,503,000 rows read), green with LATERAL (≤ 501); `aSearchFindsWhatAFieldHoldsAndNothingAcrossTwo`
  guards the quick test's equivalence (quotes, backslash, non-ASCII, numeric code, line break, text across two
  fields). `LineFilterTest` and `GroupSubtotalTest` now build `run_lines` with V59 itself (`RunLinesTable`).
  **Checks:** `LineFilterTest` (8), `GroupSubtotalTest` (17), `RunLineSummaryTest`, `DiffLineFilterTest`, `BuiltInGroupingTest`, `BackupRestoreTest` (a dump and restore with V59's generated columns), `ApiFoundationTest` (Flyway to V59), `CoreArchitectureTest` (ErrorProne compile), `NativeWorkerTest#duplexUploadRunsWorkerAndServesModelArtifacts` (the Duplex's pages, groups, numbers and index restoration on Java; factor 2); `local:up` applied V59 to the local stack's populated `run_lines` (46 s for its 135,622 lines, each given its head and find; the API started healthy); the harness `@perf`
  describe at 50,000 three times (before, after, after with the page fix; the tick-and-filter test passed with its
  position-number assertion). `git diff --stat`: `services/api` (V59, `RunReads`, `BoqExports`, `PublicShares`,
  `BoqReadService`, three test files), `apps/app/e2e-java/perf.spec.ts` (the default size only), docs. Slow checks
  the batch needs: `mvn verify` with the CI variables (services/api changed; the sheet scenarios hold the same lines,
  groups and totals); the stack layer of compare-baseline after `local:up` (a migration and the API's reads; no number
  or text can move); the full `npm run test` and `build:app` only for the spec file's default (no app source changed).
  Not affected: `verify-quantities` and the engine layer of compare-baseline (no engine input). **Left to CI:** the
  nightly UI job at 50,000 lines: the first rows, tick and search tests within 2 s (the change report's first lines
  stay G-053's, the E-30 test G-057's); the nightly API job: 50,000-line ingestion median ≤ 15 s and slowest ≤ 30 s
  with V59's generated columns.

### G-053 · G-004's large-sheet gate still red on the nightly: the change report takes 2.3 s and a ticked line's position number stays empty
- **Source:** nightly 47003980125 on `7ede0f09` (G-004, E-30b) · **Type:** regressed · **Severity:** medium · **Depends on:** — · **Effort:** M
- **Blueprint expected:** E-30b — "on a 50,000-line run every sheet action works within B-19's budgets" (2 s); G-004's
  acceptance — "`perf.spec.ts` change report and group-tick specs green in the nightly on GitHub's runner".
- **What exists (evidence):** the first nightly after G-004 (cd8b24ed, an ancestor of `7ede0f09`), job "UI performance
  budgets", 25,000 lines (D296), `BOQLET_TEST_TIME_FACTOR` unset; 4 failed (the previous nightly 46832066121 had 5: "opens
  grouped on the server …" now passes, first rows median 1,649 ms):
  - `perf.spec.ts:167` (paged change report, first lines ≤ 2 s) fails at `:188`: median 2,314 ms, runs 3,252 / 1,794 /
    2,314 (46832066121: 3,428). G-004 measured 1,223–1,376 ms in the local harness and noted the budget holds on the
    runner "only if the runner is within about 1.5x of this machine"; it isn't.
  - `perf.spec.ts:248` (a group ticked by key, the shared filter, a description edited in its cell) fails at `:285`:
    `expect(line.getByTestId("position-no")).not.toBeEmpty()` — the first `sheet-line` after opening the first group
    (`sheet-group-toggle`, `clear-filters` just before) renders `<td data-testid="position-no"></td>` for 20 s
    (`large-sheet.tsx:781-782`, `l.positionNo ?? ""`). The timings it reported before failing are over budget too, so
    the spec fails at `:291-292` once `:285` passes: a group tick to the bulk bar median 2,570 ms (2,582 / 2,526 / 2,570),
    the shared filter by search median 4,789 ms (7,422 / 4,789 / 2,999), against 2,000. In the harness G-004 had
    1,050–1,082 ms and 1,963–2,105 ms.
  - The other two failures of the run are open gaps: `:137` search typing 203 ms (G-005), `:358` the 200k pick (G-006).
- **Missing / wrong:** G-004's acceptance is not met: the change report's first page and the tick/filter budgets on the
  runner, and a line of an opened group shows no position number (a product bug if the server's grouped page drops
  `positionNo`; a spec bug if the first `sheet-line` is a line that has none).
- **Fix approach:** (1) the empty No.: reproduce on the 25,000-line run (`/_test/runs/{id}/inflate`): open the first
  group after clearing a search and read the `/lines` page it requests; check that the section page carries
  `positionNo` (`RunReads.java:599`, `RunLineViews.line`, `BoqExports.numbers` per page) for a grouped read with a
  section filter, and that the client keeps it after the filter is cleared (a stale filtered page cached under the
  group's key would be a product bug); if every line has its number, make the spec pick a line of the group
  (`sheet-group` → `sheet-line`), not the first on the page. (2) the times: profile the runner's change report first
  page and a group's tick (bulk bar) and search on a production build with the trace the nightly uploads
  (`test-results/java/perf-a-25-000-line-BoQ-*/trace.zip`): split server time (`Diffs`, `/lines/keys`, grouped
  `/lines`, G-052's decompression) from render; cut what dominates, or record a measured runner budget with a decision
  as DEC-316 did, keeping 2 s as the target in `nfr.md`.
- **Files:** `apps/app/src/features/boq-sheet/large-sheet.tsx`, `section-ticks.ts`, `apps/app/src/features/changes/changes-tab.tsx`,
  `services/api/src/main/java/com/boqlet/api/boq/RunReads.java`, `Diffs.java`, `apps/app/e2e-java/perf.spec.ts`,
  `docs/architecture/nfr.md`.
- **Acceptance criteria:** `perf.spec.ts:167` and `:248` green in the nightly on GitHub's runner (or each against a
  recorded runner budget, with 2 s kept as the target in `nfr.md`); every line of an opened group shows its position number.
- **Tests:** a unit or Java test that a grouped page with a section filter (after a cleared search) carries
  `positionNo`; the `@perf` specs (left to CI, nightly).
- **Note from G-052 (2026-12-04):** (1) the tick-and-filter test (`perf.spec.ts:273`) runs after the E-30 test
  (`:246`), which leaves a quantity edit and a manual line pending; the BoQ header then counts the pending edits from
  every line of the run (`boq-header.tsx:94-95`, `useLines`) because `/_test/runs/{id}/inflate` (`SuiteSupport.java`)
  leaves `runs.stats.lines` at the Duplex's 76, so `countable` is true: in G-052's harness trace the app read
  `/lines?limit=20000` (20.9 s for the first page at 50,000 lines) in the background of the test that follows. A
  real 25,000-line run has `stats.lines` 25,000 and never does this. The nightly's tick (2,570 ms) and search
  (4,789 ms) were measured beside that read; have the inflate endpoint set `stats.lines` to the inflated count before
  profiling them. (2) G-052 made every page of `/lines` read its rows one position at a time (`RunReads.page`): as a
  join, a page of a run the statistics did not know yet read the whole run per line of the page (2.7–4.9 s for a
  group's first 500 lines at 50,000), which also hit the first page after a group was opened. In G-052's harness run
  (50,000 lines, loaded machine) the E-30b test's own position-number assertion (`:285` then) passed.
- **Resolution (2026-12-04, DEC-358):** (1) **The empty No. was the spec's line, not the product's.** The E-30 test
  before saves a manual line; in the same worker the E-30b test then opens a BoQ whose pending manual lines are listed
  on top (`large-sheet-pending`, a `LineTable` of `sheet-line`s), and a pending line has no position number until the
  next run places it (E-30, by design). `page.getByTestId("sheet-line").first()` was that line. The nightly passed the
  E-30 test, so its line was there; G-052's harness runs failed the E-30 test (G-057), the worker restarted with a new
  BoQ, and the assertion passed. Every line of an opened group carries its number: the server numbers by sort index
  over the whole run (`BoqExports.numbers`), whatever the page's filter. The spec now adds its own pending manual line
  through the API (so the case holds whether or not E-30 ran in its worker), checks it is listed without a number, and
  takes the line it edits from the opened group (`sheet-group` → `sheet-line`). (2) **`/_test/runs/{id}/inflate`
  writes `stats.lines`** (the run row and the stored result) as a run of that size has it: with the Duplex's 76 the
  BoQ header counted the pending edits from every line, in the red run below `/lines?limit=20000` three times (9.7 +
  7.7 + 4.3 s at 50,000) beside the tick and search being measured; with the fix no such read. (3) **The change
  report keeps its code and its 2 s budget.** Profiled at 50,000 lines (harness, production build, the Changes tab
  opened 3 times after the report was computed, resource timings): the page's boot about 0.55 s, then session → project
  → BoQ and revisions → compare → the report's first 100 lines (and the changed-lines count) → render, each request
  0.02–0.21 s: a chain that does not grow with the run. The runner had 1,660 ms at 25,000 on 47257459057 (2,314 ms the
  night before, same code), and the tick (1,543 ms) passed there too; the search (2,542 ms) failed there before G-052
  and beside the header's full read. Neither of the gap's two options (a cut, a runner budget) is warranted by that:
  the nightly at 50,000 decides, and a red change report there becomes a gap for the BoQ page's request chain (the
  compare starts only after the BoQ and its revisions are read, about 0.2 s). **Measured** (native harness,
  `BOQLET_PERF_LARGE_LINES=50000`, factor 2, the machine shared with another lane's `mvn verify`), the unfixed run →
  the fixed run: change report's first lines 2,276 → 1,739 ms, first rows 1,560 → 2,113 ms (spread 1,519–2,395 over
  both: noise), tick 223 → 222 ms, search 280 → 295 ms; nfr.md. **Red/green:** the E-30b test (`perf.spec.ts`, its
  own pending line, the harness at 50,000) failed at the position-number assertion with the old locator (81 times
  `<td data-testid="position-no"></td>`, as the nightly's 44) and passed with the group's line (the three tests run of the
  describe passed: change report, first rows, tick-and-filter; E-30 left out, G-057). **Test:** `NativeWorkerTest#duplexUploadRunsWorkerAndServesModelArtifacts`
  (`verifyGroupPagesNumbered`): on the 20,500-line run a group's page, with a search and without, gives each line the
  number the whole run gives it, every line not excluded one; green on the unfixed product (the product was right),
  a guard for the server half. **Checks:** that test (factor 2), the harness `@perf` describe twice (above), `eslint`
  and `tsc` of the app (the spec). `git diff --stat`: `apps/app/e2e-java/perf.spec.ts`, `services/api/src/test`
  (`SuiteSupport.java`, `NativeWorkerTest.java`), docs; no `services/api/src/main`, contract, app source, engine
  input or baseline. Slow checks the batch needs: `mvn verify` with the CI variables (test sources and a browser-smoke
  spec changed). Not affected: both layers of compare-baseline and `verify-quantities` (no engine input, API, worker
  or export), `build:app` (no app source; the spec is only run by the harness). **Left to CI:** the nightly UI job at
  50,000 lines: `perf.spec.ts` "its change report pages" (first lines ≤ 2 s) and "a group is ticked by key …" (tick
  and search ≤ 2 s, the group's line numbered, the description edited) green on GitHub's runner.
### G-106 · S06's parse bills 3.2x the CPU seconds at the default kernel threads (every CPU) for 2x the speed; no decision weighs CPU against time
- **Source:** G-033 (found while fixing; B-23 "the CPU is billed", E-20) · **Type:** leftover · **Severity:** low ·
  **Depends on:** — · **Effort:** S
- **What exists (evidence):** S06 parsed in a fresh process per setting on the review machine (12 CPUs, 2026-12-03,
  `time.process_time` over `parse_file`): `BOQLET_KERNEL_THREADS=1` 152 CPU s, 157 s wall; 4 threads 369 CPU s, 82 s;
  12 (the default, every CPU) 481–533 CPU s, 77–87 s. Past 4 threads the wall time no longer falls while the CPU
  seconds grow by a third. `nfr.md`'s kernel-threads table (E-20) records time and peak memory only, and its default
  ("every CPU") was chosen for time; DEC-124 / N-41 treat the kernel as a time bound, not as the billed CPU.
- **Missing / wrong:** no measurement of CPU seconds per thread count on the pilot's worker, and no decision on the
  default that weighs billed CPU against the parse's time.
- **Fix approach:** measure S06 and S07 CPU seconds and wall time at 1, 2, 4 and every CPU on the pilot worker's
  image (or the stack's worker), add a CPU column to `nfr.md`'s table, and record the default (`BOQLET_KERNEL_THREADS`
  in the pilot's compose, or the code's default) with a decision.
- **Files:** `docs/architecture/nfr.md`, `docs/decisions.md`, the pilot compose / `engine/ifc_boq/parse.py`
  (`kernel_threads`) if the default changes.
- **Acceptance criteria:** CPU seconds per thread count recorded for S06 and S07 on the worker's image; the default
  chosen and recorded with its reason.
- **Tests:** none beyond the measurement; a changed default must leave both layers of compare-baseline at 0
  differences (unverified that the kernel's results are independent of its thread count).
- **Resolution (2026-12-04, D310, DEC-374):** two changes. (1) Unset `BOQLET_KERNEL_THREADS` is now
  `parse.usable_cpus()`: the affinity mask and a container's CPU quota (cgroup v2 `cpu.max`, v1
  `cpu.cfs_quota_us`/`cpu.cfs_period_us`, rounded up) cap `cpu_count()`, which inside a container counts the host's
  CPUs (8 on the pilot, for a worker allowed 2). (2) `ops/pilot/compose.yaml` sets `BOQLET_KERNEL_THREADS:
  ${ENGINE_QUEUE_KERNEL_THREADS:-1}` on `queue` and `queue-interactive` (`pilot.md` "Worker capacity"; the operator
  applies it with the next Compose update). Measured on the engine image under the queue worker's `--cpus 2
  --memory 4g`, a fresh container per parse, S06 and S07 at 1, 2, 4 and 8 threads, four interleaved rounds (1–2 by the
  previous agent, 6–7 here, in a 45-minute box): 1 thread used the fewest CPU seconds in all 8 sample-and-round pairs
  (35–85 % of 2 threads'), the least memory (S07 1.0 GB; 1.7 at 2, 2.4 at 8, against the 3.4 GB parse limit), and its
  wall time was the same or better in 3 of 4 rounds (round 1, the most loaded, 40 % slower). Above 1 thread the
  cgroup was throttled 130–1,060 s a parse with both CPUs busy and no gain in time. **Noise:** lane 1's harness and
  builds and this lane's own scenario runs loaded the machine throughout, so wall times range 2–4x; the decision rests
  on CPU seconds and memory, which favoured 1 thread in every pair. The code's default stays the quota rather than 1,
  because without a quota threads buy time (S06 84 s at 1 thread, 23 s at 4). `nfr.md` has the table with a CPU
  column; `environment.md`'s row says what unset means.
  - Tests: `test_federation_index.py::test_the_default_kernel_threads_are_the_container_cpu_quota_not_the_hosts_cpus`
    (cgroup v1 and v2 files in a temp root) and `test_pilot_capacity.py::test_the_queue_workers_parse_with_one_kernel_thread`
    (the resolved pilot Compose file); both red without their change (the first with `parse.py` reverted, the second
    with the compose file reverted), green with it. ruff and mypy clean.
  - Results do not depend on the thread count: the engine layer of `compare-baseline` at `BOQLET_KERNEL_THREADS=2`
    (34 runs) and at `=1` (S01–S14 `-default`, 14 runs, the samples' every parse): 0 differences each.
  - Slow checks at batch time: `verify-quantities` and the engine layer of `compare-baseline` (`engine/ifc_boq/parse.py`
    changed; on CI's unlimited runners the default is still every CPU, so nothing moves) and its stack layer. Not
    affected: `mvn verify` (no `services/api`, contract or scenario change), `npm run test` / `build:app` (no `apps/app`
    or `packages/`).
  - Left to the operator, not CI: a timing on the pilot's Linux host (or a quiet Linux machine with `--cpus 2`) would
    firm the numbers up; no job measures it, and the setting is an operator variable, so it is noted, not a new gap.

### G-054 · CI takes 55–66 minutes: one job runs the shared scenarios, the browser smoke and the resilience tests one after another
- **Source:** the owner, during `/fix-gaps all` (2026-12-03; every push batch waits for CI) · **Type:** leftover ·
  **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** B-08 (tests that run in the time the runner has); the batch workflow of `/fix-gaps` (a batch
  is pushed only after the previous run on `main` is green), so CI's wall time paces every batch.
- **What exists (evidence):** run 46889212330 (`main`, green): "Core API, PostgreSQL workers and HTTP contract"
  66 min, every other job ≤ 6 min (in parallel), the deploy 10 min; run 46919706978: 55 min. Of the 66, the step
  "Verify the core and the native workflow" (`mvn verify`, `ci.yml:40-58`) is 64, and of those
  `NativeWorkerTest` is 61 (3,668 s for 8 tests): `sharedScenariosPassAgainstJava` (`BOQLET_NATIVE_SCENARIOS`, about
  20 min on the review machine), `browserSmokeAgainstJava` (`BOQLET_BROWSER_SMOKE`, the `e2e-java` specs) and the
  resilience tests (`BOQLET_NATIVE_RESILIENCE`) run in one JVM, one after another, on a 2-CPU runner with
  `BOQLET_TEST_TIME_FACTOR=2`. A docs-only push (the batches' commit-hash commits) runs the same 55–66 minutes.
- **Missing / wrong:** the slow parts are independent but serial; nothing skips them for a change that can't affect them.
- **Fix approach:** split the job into parallel jobs, each setting only its own switch: (1) `mvn verify` with the
  queue and resilience tests, (2) the shared scenarios (`BOQLET_NATIVE_SCENARIOS=1`), (3) the browser smoke
  (`BOQLET_BROWSER_SMOKE=1`); keep each job's setup cached (Maven, npm, pip, Playwright browsers) and make the deploy
  `needs:` all three. If the longest is still over about 30 min, shard it (Playwright `--shard`, a scenario filter
  list via `BOQLET_SCENARIO_FILTER`). Optionally, a path filter that skips the three for a push touching only
  `docs/` (decide with care: every push deploys, P51; record it as a decision). Keep the job names the branch
  protection and `docs/testing/README.md` name, or update both.
- **Files:** `.github/workflows/ci.yml`, `docs/testing/README.md` (CI section), possibly
  `services/api/src/test/java/com/boqlet/api/NativeWorkerTest.java` (only if a switch must be split further).
- **Acceptance criteria:** a green CI run on `main` whose wall time (push to deploy start) is ≤ 35 min, with the same
  tests run as before (the scenario and browser-smoke counts in the job summaries equal the last run's); the
  deploy still waits for every test job.
- **Tests:** the CI run itself (compare test counts against run 46889212330).
- **CI result (2026-12-04):** run 47294430366 on `0e3645a3` (the batch that pushed G-054): every test leg green (core 10 min, scenarios 1/2 and 2/2 13 and 12 min, browser smoke 1/2 and 2/2 14 and 26 min); push to the deploy job 26 min, within the 35. The deploy job itself was not started (the account's GitHub Actions minutes are used up), so booqlet.com stays on the last deployed version until the minutes are back.
- **Resolution (2026-12-04, DEC-370):** `ci.yml`'s `api` job is a matrix of five legs that run in parallel, each
  on its own runner with the same harness (`NativeWorkerTest`'s PostgreSQL, object storage, MailHog, HTTP and queue
  workers), `BOQLET_NATIVE_QUEUE_TEST=1` and `BOQLET_TEST_TIME_FACTOR=2` as before, and only its own switch.
  Measured in run 47200346639's log (69 min, `NativeWorkerTest` 3,810 s): the browser smoke took about 35 min
  (20:59:52–21:34:38), the scenarios about 24 (21:35–21:59), the rest of the class about 5 and the other Java classes
  about 3. Split by switch only, the browser leg alone would still be about 40 min with its setup, so the fix
  approach's shard step is taken for both long suites, with each tool's own split (a new file or spec is never left
  out, unlike a `BOQLET_SCENARIO_FILTER` list): `tests/run.mjs` passes `BOQLET_SCENARIO_SHARD` (scenarios only) to
  Vitest's `shard`, `playwright.java.config.ts` passes `BOQLET_BROWSER_SMOKE_SHARD` to Playwright's `shard`; the
  variables reach the Node processes through `NativeWorkerTest`'s inherited environment, so no Java changed.
  **The same tests, none lost, none doubled** (`NativeWorkerTest`'s eight methods and its switches):

  | Test | Switch | Before (one job) | After |
  |---|---|---|---|
  | every other Java test class | — | ran | `core` (`mvn verify`); the other legs run `-Dtest=NativeWorkerTest#<one>` |
  | `workerRefusesCallsWithoutTheToken`, `duplexUploadRunsWorkerAndServesModelArtifacts` (with the shared contract suite), `realtimeReachesClientsOfAnotherApiInstance`, `usageMinutesAreTheTimeOfTheJobsThatRan` | none | ran | `core` |
  | `jobsSurviveTheWorkerAndTheDatabaseGoingAway` | `BOQLET_NATIVE_RESILIENCE` | ran | `core` only (the only leg that sets it) |
  | `sharedScenariosPassAgainstJava` | `BOQLET_NATIVE_SCENARIOS` | ran, all 34 files | scenarios 1/2 and 2/2 (Vitest's split of the same 34 files); skipped in `core` |
  | `browserSmokeAgainstJava` | `BOQLET_BROWSER_SMOKE` | ran, 82 tests in 21 files | browser 1/2 (43 tests, 10 files) and 2/2 (39, 11), `--list` at this commit; skipped in `core` |
  | `apiPerformanceAgainstJava` | `BOQLET_API_PERF` | skipped (nightly) | skipped in `core` (nightly) |

  Each test is self-contained (its own people and orgs, `suiteUsers()` seeds the suites' people per context), and a
  suite alone is the documented local run (`BOQLET_SCENARIO_FILTER`, the nightly's `-Dtest=…#browserSmokeAgainstJava`),
  so a leg on its own database changes no test's state. A one-test leg fails if its surefire report doesn't show
  `tests="1" skipped="0"` (a switch lost in a later edit can't turn it into a green no-op), and writes its suite's
  counts (Vitest's `Test Files`/`Tests`, Playwright's `passed`/`flaky`) to the job summary, so runs can be compared from
  now on (the old job never printed them). Setup cached per leg: Maven and npm as before, pip now
  (`engine/requirements.lock`), Playwright's Chromium per Playwright version (on a hit only `install-deps`); the `core`
  leg no longer installs Playwright (no test of it opens a browser). The deploy's `needs: api` waits for every leg.
  Branch protection can't be read (`gh api …/branches/main/protection`: 403, the plan has none on a private repo), so
  no required check names exist to keep; the `core` leg keeps the old job's name, and `docs/testing/README.md`'s CI
  section and its variable table name the legs and the two shard variables. **No docs-only path filter** (DEC-370).
  Checks here: actionlint 1.7.7 (Docker) and `@action-validator/cli` clean on `ci.yml`; the guard and summary shell run
  against sample reports (pass on `tests="1" skipped="0"`, fail on skipped or none); the shard proofs: `--list` with
  `BOQLET_BROWSER_SMOKE_SHARD=1/2` gives 82 tests on the old config and 43 on the new; Vitest 5.1.0's `startVitest`
  with `shard` splits a five-file sample 3 + 2; `tsc` of `apps/app` and `tests`, eslint of the config. Slow checks
  at batch time: `npm run test` and `build:app` by the rule (`apps/app` changed, though only in the Java browser
  suite's Playwright config, which neither reads); `mvn verify` with the CI variables is this push's own CI run (it
  runs the changed `tests/run.mjs` and config). Not affected: `verify-quantities` and both layers of
  `compare-baseline` (no engine input, API, worker or export changed; diff: `ci.yml`, `playwright.java.config.ts`,
  `tests/run.mjs`, docs). **Left to CI:** the next push's run: green, every leg ≤ 35 min after the push with the deploy starting by then (estimate:
  browser legs about 25 min, scenario legs about 17, `core` about 15), scenario legs' `Tests` summing to one full
  run's and browser legs' `passed` + `flaky` summing to 82 (43 + 39), and `core` reporting `Tests run: 8 … Skipped: 3`
  for `NativeWorkerTest` (before: `Skipped: 1`). Cost: four more runners per push, about 5 min of setup each.

### G-107 · 50,000-line run ingestion stalls for about 100 s in one of several nightly runs (98,981 ms on 11-27, 111,625 ms on 12-04, all in indexing); the median gate hides it
- **Source:** nightly 47257459057, found while recording G-027 (E-44, N-39) · **Type:** partial · **Severity:** medium ·
  **Depends on:** — · **Effort:** M
- **Blueprint expected:** `nfr.md` "API and UI": run ingestion of 50,000 lines ≤ 10 s; E-44 split each run into reading
  the result, indexing and lock-and-commit so a slow night can be explained.
- **What exists (evidence):** the API job of 47257459057 (2026-12-04, `c73cd4af`): run 1/3 7,761 ms, run 2/3
  111,625 ms (reading the result 637 ms, indexing 111,624 ms, lock and commit 1 ms), run 3/3 6,802 ms; median 7,761 ms,
  green. 45985755149 (2026-11-27) took 98,981 ms in its one run (before the split; N-39 called it a stall). Two stalls in
  the 17 ingestions the nightly measured since 11-26, the rest 5.5–8.1 s. The 15 s gate is on the median, so a stall in
  one run of three passes.
- **Missing / wrong:** the cause of a 14x slower indexing phase is unknown (garbage collection, a database checkpoint
  or autovacuum, lock waits, the runner); a person whose run hits it waits about two minutes for the BoQ.
- **Fix approach:** make the nightly say what the stall is: log GC (`-Xlog:gc`) and a thread dump when an ingestion
  passes 30 s, and the database's `pg_stat_activity` / `pg_stat_bgwriter` around it; then fix the cause in the indexing
  (`RunIndex`) or bound it, and gate the slowest run as well as the median (for example ≤ 30 s).
- **Files:** `services/api/src/test/java/com/boqlet/api/NativeWorkerTest.java` (`apiPerformanceAgainstJava`),
  `services/api/src/main/java/com/boqlet/api/boq/RunIndex.java`, `.github/workflows/nightly.yml`,
  `docs/architecture/nfr.md`.
- **Acceptance criteria:** the stall's cause named with evidence from a nightly; fixed, or bounded and recorded; seven
  nightly API jobs in a row with every run (not only the median) ≤ 15 s.
- **Tests:** the nightly API job with the slowest-run gate.
- **Resolution (2026-12-04, DEC-356):** cause found and fixed in the schema, not bounded. Reproduced on the native
  harness (`apiPerformanceAgainstJava`, `BOQLET_INGEST_RUNS=6`, then with `auto_explain` on the test's PostgreSQL):
  one ingestion took 105,773 ms, of which `run_line_elements` 94,841 ms. The links' foreign key to
  `run_lines(run_id, line_key)` checks each link with a query on `run_lines`; an autovacuum of `run_lines` landed while
  the links were written (the run's 50,000 lines written but not committed, so no statistics know the run), and from
  then on each check was planned on `run_lines_run_id_sort_index_key` with `line_key` as a filter (13,159 logged
  checks, 3–25 ms each: the whole run read per link). That is the nightly's "one run in several": whether the
  autovacuum lands in that window. Not GC (a 1,792 MB heap, the runner's default, stayed under 1 GB live), not lock
  waits (the backend was always active or `ClientRead`), not a checkpoint. A two-session psql replay on the dump
  (lines inserted, `VACUUM ANALYZE run_lines` from another session, then the links) turns 0.9 s into over 120 s, and
  0.37 s with V58. The same key also made the harness's delete of 50,000 lines take 451 s (one cascade per line on a
  stale cached plan; the nightly's 3.5 min between runs), and `Maintenance`'s pruning and org purges cascade the same
  way. Fix: V58 keys `run_line_elements` to `runs(id)` (`ON DELETE CASCADE`); `Maintenance.pruneIndex` deletes a pruned
  run's links (they no longer cascade from its lines); `RunIndex` clears a run's links before writing them (links an
  older image left when pruning during a rollback) and logs each table's time at INFO when an indexing passes 10 s.
  The test vacuums `run_lines` as soon as the links' COPY starts in every run (the worst case each time, instead of
  one night in several), reports it per run (`vacuumedDuring`), and gates the slowest run at `BOQLET_INGEST_MAX_MS`
  (twice the budget unless set; `nightly.yml` 30,000: a stall is about 100 s, the runners' spread 5.5–8.1 s) beside
  the median. **Red/green:** the new test without V58 (`BOQLET_INGEST_RUNS=1`): 134,279 ms (`run_line_elements`
  128,512 ms), the slowest-run gate failed; with it: 6,388 / 5,846 / 5,981 ms, each with the vacuum landing, passed
  (the loaded review machine). `duplexUploadRunsWorkerAndServesModelArtifacts`' index-restoration step now asserts the
  links go with a pruned run's lines and come back once each: red without the `Maintenance` line (339 links left),
  green with it. Checks: those two `NativeWorkerTest` methods, `LineFilterTest`, `GroupSubtotalTest`,
  `RunLineSummaryTest`, `DiffLineFilterTest`, `BackupRestoreTest`, `CoreArchitectureTest` (ErrorProne compile
  included). `git diff --stat`: `services/api` (`RunIndex`, `Maintenance`, V58, `NativeWorkerTest`),
  `.github/workflows/nightly.yml`, docs. Slow checks the batch needs: `mvn verify` with the CI variables
  (services/api changed) and the stack layer of compare-baseline after `local:up` (the API's indexing and a
  migration; no number or text can move: the same rows are written). Not affected: `verify-quantities`, the engine
  layer of compare-baseline, `npm run test`, `build:app` (no engine input, type, contract, app or baseline change).
  **Left to CI:** the nightly API job (GitHub Actions minutes exhausted): green with every run ≤ 30 s and each run's
  `vacuumedDuring` true; the acceptance's seven nightlies with every run ≤ 15 s are read from their summaries.
  **For G-052:** V58 is taken (its migration is V59). The links have no key to `run_lines` any more: a new table of
  per-line data should key to `runs` as well, and whoever deletes a run's lines deletes its rows. Reads that filter
  `run_lines` by `(run_id, line_key)` right after an ingestion can be planned the same way while the statistics don't
  know the run (an index on `(run_id, sort_index)` beside the key); a narrower per-run read avoids the question.

### G-055 · The 4,000-line sheet's first row went from 2.2–2.7 s to 3.6–3.8 s on the nightly between `487a20c9` and `25840e6c`, against its 4 s gate
- **Source:** found while fixing G-005 (review B-07, B-18; DEC-114) · **Type:** regressed · **Severity:** medium ·
  **Depends on:** — · **Effort:** M
- **Blueprint expected:** B-18/B-19 work the first row of a 4,000-line sheet to 2 s; the nightly gates it at 4 s
  (`perf.spec.ts` "the first sheet row is visible <= 4 s after navigation", a regression gate, DEC-114).
- **What exists (evidence):** the nightly's `first sheet row, 4000 lines` (median of 3): 46411008362 (11-30) 2,695 ms
  [2695, 3070, 2492]; 46724839921 (`487a20c9`, 12-01) 2,241 ms [2433, 2241, 2197]; then 46832066121 (`25840e6c`,
  12-02) 3,676 ms [3624, 3927, 3676]; 47003980125 (`7ede0f09`) 3,824 ms [4140, 3824, 3527]; 47257459057 (12-04)
  3,557 ms [4035, 3557, 3321]. On the review machine in the harness (2026-12-04, quiet): 2.8 / 3.5 / 5.3 s with G-005
  and 4.0 / 4.2 / 4.9 s without it (`nfr.md` recorded 2.18–2.79 s on 11-25). G-005's changes don't move it.
- **Missing / wrong:** the first row lost 1.3–1.5 s on the runner in one push batch and sits at its gate; one more
  slip turns the nightly red.
- **Fix approach:** bisect the commits between `487a20c9` and `25840e6c` with the `@perf` first-row test in the harness
  (`BOQLET_BROWSER_SMOKE_FILTER='first sheet row'`); profile the navigation (trace: the line request, its parse, the
  sheet's first render, the dynamic chunks of E-33) and fix what moved; record the figures in `nfr.md`.
- **Files:** to be found by the bisect (likely `apps/app/src/features/boq-sheet/`, `apps/app/src/api/hooks/sheet.ts`,
  or the line read in `services/api`), `docs/architecture/nfr.md`.
- **Acceptance criteria:** the nightly's first row back at its earlier spread (median ≤ 2.8 s) three nights running.
- **Tests:** the perf spec (left to CI).
- **Diagnosis (lane 2, 2026-12-04; not fixed, left open for lane 1: the cause is in the API's line read):**
  - **The nightlies:** the UI job's API access log (`com.boqlet.api.access`) times the 4,000-line `GET
    /runs/{id}/lines?limit=20000` of each navigation: 781–1,215 ms (46411008362, 11-30) and 812–963 ms (46724839921,
    `487a20c9`), then 1,759–2,590 ms (46832066121, `25840e6c`), 1,773–2,199 ms (47003980125) and 1,898–2,084 ms
    (47257459057). That read is +1.0–1.1 s of the first row's +1.3–1.5 s; the requests around it (the BoQ, its
    revisions, questions, overrides, the `limit=1` total) kept their times. So the slip is the server's read, not the
    sheet's render.
  - **On the review machine it does not reproduce** (the harness on :3300, `BOQLET_BROWSER_PERF=1`, a temporary
    probe opening the sheet six times per run; `487a20c9` in a scratch worktree, its harness port patched): the
    payload 6,346 KB at `487a20c9` against 6,421 KB now (+1.2 %); the read by the access log 1.9–2.5 s at
    `487a20c9` (its quiet part) against 1.4–2.6 s now; the browser's part after the response 0.25–0.59 s in both.
    Locally the read is dominated by Windows' Docker network path to PostgreSQL (6 MB of rows), which hides a CPU
    change of the runner's size, and the load from the other lanes moved single runs by 2–5x; a commit-by-commit
    bisect here would not separate a 1 s step.
  - **What changed in the range for that read:** the unfiltered `/lines` query and its Java mapping are the same text
    (E-30b moved the filters into `RunReads.where`, which builds the same SQL without filters; the summary SQL and
    `RunLineViews` did not change); the stored lines grew about 5 % (E-15's `noteCode` / `noteValue` per trace
    element, E-17's `location.elevation`, E-21's code `order`); the classpath changed (E-24b:
    `spring-boot-starter-oauth2-resource-server` replaced by `nimbus-jose-jwt`). None of these explains a 2x read by
    itself.
  - **Next:** time the read on Linux: the nightly UI job at `487a20c9`, `25840e6c` and halfway (it needs GitHub
    Actions minutes, exhausted on 2026-12-04), or the summary query's `EXPLAIN (ANALYZE, BUFFERS)` and the Java
    mapping timed apart in a Linux container, for both commits; then fix what moved and record the figures in
    `nfr.md`.
- **Nightly 47415666574 (2026-12-04, `319cd768`, with G-052's LATERAL page read; started by hand):** the first row
  2,809 ms [2809, 2766, 3086], green under the 4 s gate and down from 3.6–3.8 s; the 4,000-line `/lines` read in
  the UI job's access log 1,200–1,441 ms (from 1.8–2.6 s; 0.8–1.2 s before `25840e6c`). Most of the slip is gone;
  the acceptance (median ≤ 2.8 s three nights running) is not met yet: one night, 9 ms above.
- **Blocked (2026-12-04):** waits for the scheduled nightlies of 12-05 to 12-07. Three medians ≤ 2.8 s close it
  as fixed by G-052 (`46ffe836`); otherwise the read's remaining +0.3 s against `487a20c9` is the next lead (the
  summary query's `EXPLAIN (ANALYZE, BUFFERS)` in a Linux container at both commits).
- **Note from G-060 (2026-12-05):** the page no longer summarises each line's JSON on every read: it sends the summary
  stored at indexing (V61). On the local stack the 4,000-line `/lines?limit=20000` read went from 794–849 ms to
  158–176 ms (the same bytes). Runs indexed before keep the old read; the nightly inflates its run afresh, so its next
  first-row figures include the change.
### G-108 · The native harness's app port is fixed at 3100: two harnesses can't run side by side
- **Source:** the owner, during `/fix-gaps` (2026-12-04): lane 2 may run the native harness on its own ports (DEC-371),
  because the harness was lane 1's bottleneck · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** B-08 (tests that run in the time there is); the `/fix-gaps` lanes (`.claude/commands/fix-gaps.md`)
  kept the harness in lane 1 only because its app port is fixed.
- **What exists (evidence):** `NativeWorkerTest.java:61` hard-codes `APP = "http://localhost:3100"` (the browser smoke's
  `next dev --port`, Java's `BOQLET_APP_URL` and the suites' Origin); `playwright.java.config.ts:24` and
  `e2e-java/helpers.ts:11` already read `BOQLET_JAVA_APP`, but the harness always passes 3100. G-003's `@perf` run was
  left to CI because "the harness's fixed app port 3100 was in use by the other lane".
- **Fix approach:** read the app origin from `BOQLET_JAVA_APP` (default `http://localhost:3100`, so CI is unchanged);
  check every other resource two concurrent harnesses in two checkouts could share.
- **Files:** `services/api/src/test/java/com/boqlet/api/NativeWorkerTest.java`, `docs/testing/README.md`,
  `docs/development/environment.md`, `docs/testing/test-plan.md`.
- **Acceptance criteria:** a harness run with `BOQLET_JAVA_APP=http://localhost:3300` serves the app on 3300 and passes;
  with the variable unset everything is as before.
- **Tests:** a browser-smoke subset on the new port.
- **Resolution:** `NativeWorkerTest.APP` is `appOrigin(BOQLET_JAVA_APP)`: unset, `http://localhost:3100` as before;
  set, an `http` origin with an explicit port (a path or a missing port is refused with the variable's name, since
  `playwright.java.config.ts` starts `next dev --port` on its port). The harness passes it on as before
  (`BOQLET_APP_URL`, `BOQLET_SUITE_ORIGIN`, `BOQLET_JAVA_APP`, the bucket's CORS origin). **Nothing else collides
  between two checkouts** (checked in `NativeWorkerTest` and the `e2e-java` setup): the containers (PostgreSQL,
  SeaweedFS, MailHog, Testcontainers' Ryuk) have generated names and random mapped ports; the HTTP worker takes a free
  port (`ServerSocket(0)`), both Java instances `server.port=0`, the queue workers no port; the Next build folder
  (`.next-java`, `.next-java-perf`), the pseudo-locale messages, Playwright's `test-results/java` and the logs
  (`services/api/target`) are inside the checkout; MailHog, the suites' people and orgs are per harness. Two
  harnesses in **one** checkout would still share those folders: not supported (one checkout, one harness).
  Documented: `docs/testing/README.md` (a `BOQLET_JAVA_APP` row), `docs/development/environment.md` (test harness),
  `docs/testing/test-plan.md` (ports); the lane rule in `.claude/commands/fix-gaps.md` (DEC-371). **Proof:** lane 2's worktree, `BOQLET_JAVA_APP=http://localhost:3300`,
  `BOQLET_BROWSER_SMOKE_FILTER="P58: signed out"`, `mvn test -Dtest=NativeWorkerTest#browserSmokeAgainstJava`:
  1 passed, `BUILD SUCCESS` (2 min); the browser log names only `localhost:3300`. Later lane-2 runs of this session
  (G-016…G-028) used the same port. Slow checks at batch time: `mvn verify` with the CI variables (a test class
  changed; CI leaves the variable unset, so its legs run on 3100 as before). Not affected: the app's build and unit
  tests (only a comment in `playwright.java.config.ts`), `verify-quantities`, both layers of `compare-baseline` (no
  engine input, API, worker or export changed; diff: `NativeWorkerTest.java`, the config's comment, docs).

### G-056 · On Windows the queue worker stalls after a job's child fails to start (WinError 5): later jobs stay queued and the local shared scenarios time out
- **Source:** the orchestrator's local batch check of the fifth push batch (2026-12-04; GitHub Actions minutes used up, so `mvn verify` with the CI variables ran on the review machine, Windows 11, harness port 3400) · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **What exists (evidence):** `NativeWorkerTest#sharedScenariosPassAgainstJava` failed three times in a row on the same step: the full run (3 tests in `boqs`, `admin`, `orgs`, `versions-roles`), a rerun of those four files (`orgs` only: "version … still queued", `orgs.test.ts:255` via `support/models.ts:30`) and `orgs` alone. `services/api/target/queue-worker-ifc.log` ends with a spawned child's `PermissionError: [WinError 5] Access is denied` in `multiprocessing.reduction.DupHandle.detach` (unpickling its pipe end) and another child's `BrokenPipeError: [WinError 232]` in `worker_queue._process` `send.send`; the IFC queue worker logs nothing after that, so every later upload stays `queued`. On Windows `_job_context()` falls back to `spawn` (no `forkserver`); `_execute` closes the parent's `send` right after `child.start()`, but a spawned child duplicates that handle from the parent only while it unpickles its arguments, so closing it first can make the duplication fail. Linux (CI, the pilot) uses `forkserver` and is not affected; CI's scenario legs were green on `0e3645a3` (run 47294430366). The batch under test changed no engine or worker file (`git diff --name-only 0e3645a3 44f3bbfa` outside `apps/app` and `docs`: the harness's `NativeWorkerTest.java` port variable, `tests/scenarios/permissions.test.ts`, `.claude/commands/fix-gaps.md`), and the other 2,041 scenario tests passed.
- **Missing / wrong:** local Windows runs of the queue worker (the native harness, the shared scenarios) can stall; and after a child fails before reporting, the worker stops taking jobs instead of failing that one job (`engine_process_failed`) and moving on.
- **Fix approach:** on `spawn`, keep the parent's `send` open until the child has signalled it is running (or until `receive.poll` sees EOF/its first message), then close it; make `_execute` treat a child that exits without a result as `engine_process_failed` in every case (check `child.exitcode` in the poll loop, not only `EOFError`), so the worker always returns to its loop. Reproduce with the shared scenarios on Windows (`BOQLET_SCENARIO_FILTER=orgs`), and add a unit test that a child dying at start fails the job and the worker takes the next.
- **Files:** `engine/ifc_boq/worker_queue.py`, `engine/tests/test_worker_queue*.py`.
- **Acceptance criteria:** the shared scenarios pass on the review machine (Windows) three runs running; a child killed at start fails its job and the next job runs.
- **Tests:** as above.

- **Resolution (fixed, lane 2, 2026-12-04; DEC-375):** `worker_queue._execute` now ends every job whose process
  exits without a result: when the pipe is quiet it checks `child.exitcode` and, after reading anything the child
  sent before it exited, fails the job `engine_process_failed` (retryable, logged with the exit code); an `OSError`
  on the pipe counts as its end, and a child that can't be started fails its job the same way. The slot then goes
  back to its claim loop. Why it stalled: a spawned child that dies before it unpickles its end of the pipe leaves
  that end open in the worker (CPython's Windows `reduce_pipe_connection` duplicates the handle into the parent at
  pickling time and the child steals the copy), so no EOF ever came and the slot waited out the 30-minute limit.
  **The planned approach (keep `send` open until the child signals) was not taken:** closing the original after
  `start()` cannot touch the copy the child steals, and the first logged failure was in `spawn_main` duplicating
  spawn's own pipe handle, before any argument is unpickled. Which worker handle is closed under two concurrently
  spawning slots (`WinError 5`) is not pinned down: 120 jobs in two threads with the real `_execute`, engine
  imports and 20 % cancels did not reproduce it, so no speculative serialisation of starts was added; the
  limitation is reworded in known-limitations.md. Linux (forkserver) behaves as before.
  - Test: `engine/tests/test_worker_logging.py::test_a_job_whose_process_dies_before_taking_its_pipe_fails_at_once_instead_of_holding_the_slot`
    (a job argument whose unpickling calls `os._exit(3)` in the child, before it takes its pipe end). Red without
    the fix on Windows: `parse_timeout` after the 40 s limit; green with it in about 1 s. The TF-192 test's thread
    stand-in gained `exitcode`. ruff and mypy clean.
  - Native harness on port 3300 (`NativeWorkerTest#sharedScenariosPassAgainstJava`, `BOQLET_SCENARIO_FILTER=orgs,model-versions,federation`, the ifc worker at two slots):
    four runs, 3 green (35/35 each) and 1 with one `orgs` D-30 test timed out "version … still processing": the
    worker was busy throughout (my G-106 bench and lane 1 loaded the machine, parses took 13-23 s), and that version's
    parse was claimed after the test's fixed 180 s wait and succeeded 15 s later; no job failed, stalled or stayed
    queued. 293 jobs ran in all, every one `succeeded`; the `WinError 5` did not recur in them, so the new failure
    path is proven by the unit test, not by the harness. Not "three green runs in a row" as the acceptance asks: the
    one red was the load, not the worker (logs: scratchpad `g056/worker-run*.log`, `g056/scen-*.log`).
  - Slow checks at batch time: the stack layer of `compare-baseline` (the worker changed). Not affected:
    `verify-quantities` and the engine layer (no engine input: `parse`/`measure`/`rules`, presets, types, baseline
    and samples unchanged), `mvn verify` (no `services/api`, contract or scenario change), `npm run test` /
    `build:app` (no `apps/app` or `packages/`). `git diff --stat`: `3e68869e`: `engine/ifc_boq/worker_queue.py` 41, `engine/tests/test_worker_logging.py` 40, `docs/architecture/engine-worker.md` 5, `docs/product/known-limitations.md` 7, `docs/changelog.md` 1, `docs/review/BLUEPRINT.md` 1 (6 files, +78 −17).
  - Left to CI: nothing new; CI's Linux scenario legs exercise the same `_execute` loop through the forkserver.

### G-120 · The D-45 cancel test never held its parse: a fork-server child doesn't see the variable the test set, and the Duplex parse beat the 3 s cancel on 4-vCPU runners
- **Source:** CI 47349513463, re-run 2026-12-04 ~16:37 UTC right after the repository was made public: the engine jobs on
  Python 3.10, 3.12 and 3.13 each failed one test, `test_worker.py::test_a_cancel_inside_a_long_native_call_frees_the_worker_within_seconds`
  (`assert 'succeeded' == 'cancelled'`), which blocked the deploy · **Type:** regressed · **Severity:** high (main red) ·
  **Depends on:** — · **Effort:** S
- **Blueprint expected:** D-45 (DEC-227): a cancel during a long native call frees the HTTP worker's slot within
  `CANCEL_GRACE_S`; the test holds the parse 60 s and cancels after 3 s.
- **What exists (evidence):** the hold was `IFC_BOQ_TEST_PARSE_DELAY_S`, read in `worker._parse` and set by the test with
  `monkeypatch.setenv`. On Linux each isolated job is a child of the fork server (`worker_queue._job_context`, TF-134),
  and a fork-server child inherits the fork server's environment, fixed when the first isolated job of the pytest
  process started it, not the parent's current `os.environ`. In the suite the fork server is always started earlier
  (`test_signed_storage.py`'s parse and, inside `test_worker.py`, `test_worker_duplex_http`'s `/jobs/parse`), so the
  child never saw the variable and parsed unheld; the test passed only while the warm Duplex parse took longer than the
  3 s timer. Proof in Docker (`python:3.12`, the pinned dev lock, the worktree mounted): a probe child forked after the
  variable was set reads `None` while the parent reads `'20'`, and an isolated parse with the 20 s hold "set" succeeds in
  5.2-5.6 s (`--cpus 4`, `--cpuset-cpus 0-3`, `--cpus 2`). The review machine parses the Duplex in about 5 s, so the
  unchanged test stays green there (as it did on CI's 2-vCPU runners: the green run 47294430366 on the same commit and
  image `ubuntu-26.04` 20261129.15.1 took 215 s against the red run's 117 s); with its timer moved past the parse
  (10 s) the unchanged test fails exactly as CI did after `test_signed_storage.py` (`assert 'succeeded' == 'cancelled'`)
  and passes run alone (then the test itself starts the fork server, with the variable set). The public repository's
  standard runner has 4 vCPUs instead of 2 and parses the Duplex in under 3 s. On Windows (spawn) the child copies
  the parent's current environment, so the test held there. Production is not affected: nothing in the worker changes
  its environment after start (only the queue child pops `ENGINE_QUEUE_DSN` in itself), so a fork-server child sees the
  worker's configuration.
- **Missing / wrong:** the test didn't test what it claimed and raced the machine's speed; a test hook in product code
  that only works under some start methods and test orders.
- **Fix approach:** the child holds itself: the test runs the isolated job with a child-side target of its own (a
  module function, so the fork server or spawn imports it by name) that replaces `worker.parse_file` in the child with a
  60 s hold, reports a `test-held` stage first, and cancels when that stage arrives (no timer racing the parse); the
  product's environment hook is removed (DEC-380).
- **Files:** `engine/tests/test_worker.py`, `engine/ifc_boq/worker.py`.
- **Acceptance criteria:** the test fails if the child is not held and passes whatever the machine's speed, start method
  or test order; the engine suite green on Linux and Windows; no test hook left in the worker.
- **Tests:** `test_a_cancel_inside_a_long_native_call_frees_the_worker_within_seconds` (rewritten).
- **Resolution:** as the fix approach (DEC-380). The test asserts the child reached the hold, the result is `cancelled`
  and the slot is free within `CANCEL_GRACE_S + 2` s of the cancel. **Red/green on Linux in Docker (`--cpus 4`):** the
  unchanged tree with the timer past the parse, after `test_signed_storage.py`: `1 failed` (`'succeeded' == 'cancelled'`);
  the fixed test after `test_signed_storage.py` (the fork server already running): `5 passed`, and alone at `--cpus 1`
  passed in 5.3 s. **Windows** (spawn): `test_signed_storage.py` and `test_worker.py`, `14 passed`. Full engine suite on
  Linux (`python:3.12`, `--cpus 4`): `964 passed, 12 skipped, 3 deselected` (`-m "not libreoffice"`, no `soffice` in the image) in 419 s; the test after `test_signed_storage.py` on `python:3.10` and
  `python:3.13`: `test_signed_storage.py` and `test_worker.py` `14 passed` on both, and the unchanged test (timer 10 s) `1 failed` on both as on CI. `ruff check` and `mypy` (strict) clean. Slow checks at batch time: none beyond CI's
  engine job, which runs `verify-quantities` and the engine layer of `compare-baseline` on every push; they can't move
  (the removed line ran only with a variable nothing sets). Not affected: the stack layer of `compare-baseline`,
  `mvn verify`, the app's tests and build (diff: `engine/ifc_boq/worker.py`, `engine/tests/test_worker.py`, docs).
### G-057 · Saving a manual line in the server-grouped sheet (above 20,000 lines) turns the page into "Not found": the sheet opens the new line's detail, which the run doesn't have yet (404)
- **Source:** found by G-052 in the native harness (2026-12-04, `BOQLET_BROWSER_PERF=1`, `BOQLET_PERF_LARGE_LINES=50000`) ·
  **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** S
- **Blueprint expected:** E-30 — above the threshold a person adds a manual line, listed on top until the next run
  places it (`perf.spec.ts:246`, "adds a manual line").
- **What exists (evidence):** `perf.spec.ts:246` failed at `:270` (`large-sheet-pending` never shown) in three harness
  runs, with and without G-052's change; the page's snapshot is the app's "404 / Not found". The trace: `POST
  /boqs/{id}/manual-items` 201, then `GET /runs/{run}/lines/by-key?key=manual-…` 404. `large-sheet.tsx:464` selects
  the saved line (`setSelected(rec.item.id)`), `LineDetailPanel` reads it with `useLine` (`/lines/by-key`), the run has
  no such line until the next run, and `query-client.ts:51` throws a 404 to the route's error boundary
  (`throwOnError`), which replaces the BoQ page with "Not found". The nightly passed this test at 25,000 lines
  (47003980125): a race, the pending list was on screen before the 404 came back; on the loaded review machine the 404
  wins every time.
- **Missing / wrong:** after saving a manual line in a large BoQ the person lands on "Not found" (the line is saved).
- **Fix approach:** give the detail panel the pending line the sheet already has (`selectedLine` from `pending`) and
  read `/lines/by-key` only for lines of the run, or let `useLine` handle its 404 in the panel ("not in this run
  yet") instead of the route; check the small sheet's manual-line flow (`sheet.tsx`) for the same path. An app unit
  test: saving a manual line in the large sheet selects it and shows its detail without a `/lines/by-key` read.
- **Files:** `apps/app/src/features/boq-sheet/large-sheet.tsx`, `line-detail.tsx`, `apps/app/src/api/hooks/sheet.ts`.
- **Acceptance criteria:** after a manual line is saved in the large sheet its detail shows and the page stays;
  `perf.spec.ts:246` green in the harness on a loaded machine.
- **Tests:** the unit test above; `perf.spec.ts:246` (harness, nightly).
### G-109 · 200k-element viewer without a GPU: recolouring and orbiting hold the page 1.5–3.4 s a frame (4x MSAA and the edge outlines rasterised in software)
- **Source:** found while fixing G-006 (review D-55, B-07; DEC-372) · **Type:** partial · **Severity:** medium ·
  **Depends on:** — · **Effort:** M
- **Blueprint expected:** D-55 — "a 200k-element model stays interactive (B-07 budget)"; `nfr.md`: no task > 250 ms
  while recolouring or orbiting (medians of 3). FM-34.
- **What exists (evidence):** G-006's harness runs (2026-12-04, review machine, software WebGL as on GitHub's runners,
  production build, the synthetic 200,000-box model of `perf.spec.ts`): the spec's recolour longest task 1,505 /
  1,611 / 1,891 ms and orbit 2,590 / 2,417 / 2,281 ms (budget 250 ms ×2). In turns in one run, with temporary
  switches: antialias on and edge outlines on, recolour 2.3–2.7 s, orbit's longest frame 2.4–3.4 s; outlines off
  1.0 s / 1.2–1.5 s; antialias off 0.65 s / 0.69 s; both off 0.25 s / 0.28–0.29 s. Each is one frame: the main thread
  waits for the GPU process to rasterise every box (`WebGLRenderer({ antialias: true })`: 4x MSAA; the merged
  `LineSegments` outlines, as many vertices again). After load each batch's outlines arriving re-renders the scene:
  1.2–2.5 s long tasks every 2–3 s for 20–35 s with outlines, none without. With a GPU none of this is measured
  (no such runner); the nightly never reached these steps before G-006 (its clicks missed).
- **Missing / wrong:** without a GPU (CI's runners; virtual machines and remote desktops without one) a 200k-element
  model is not interactive; the nightly `@perf-viewer` stays red on recolour and orbit.
- **Fix approach:** detect a software renderer once (`WEBGL_debug_renderer_info`: SwiftShader, llvmpipe, Microsoft
  Basic Render) before the context is made, and there draw without MSAA, skip or cap the edge outlines above a size,
  and draw at a lower pixel ratio while the camera moves; then measure on the runner and either meet 250 ms or record
  a runner budget with a decision (as DEC-353 did for the search), keeping 250 ms as the target in `nfr.md`.
- **Files:** `apps/app/src/features/viewer/scene-view.ts`, `webgl.ts`, `apps/app/e2e-java/perf.spec.ts`,
  `docs/architecture/nfr.md`, `docs/product/known-limitations.md`.
- **Acceptance criteria:** the nightly `@perf-viewer` recolour and orbit medians ≤ 250 ms (or a recorded runner
  budget they meet) three nights running; no long task after load from the outlines.
- **Tests:** `perf.spec.ts @perf-viewer` (left to CI); a unit test of the renderer detection.
- **Resolution:** the planned approach (no MSAA, fewer outlines, a lower pixel ratio while moving) is not enough, by
  measurement, so the frames are moved off the page's thread instead (DEC-373). A bench of `SceneView` with the spec's
  200k boxes in headless Chromium (software WebGL, as on the runners): `renderer.render` returns in 1–49 ms while the
  task lasts 1.2–3.1 s, i.e. the page waits at the frame's end while the browser reads the canvas back for its software
  compositor ("GPU stall due to ReadPixels"). Cheaper frames: MSAA and outlines off 0.25–0.39 s, half the pixel ratio
  0.20–0.24 s (vertex-bound), back-face culling no gain: still over 250 ms on runners 2–4x slower than this machine.
  **Fix:** `webgl.ts` `softwareWebGL` tells a software renderer once (unmasked renderer name: SwiftShader, llvmpipe,
  Basic Render Driver; or a context refused for a major performance caveat); there `SceneView` (1) makes its context
  without MSAA, (2) draws each frame into a render target, fences it, asks the fence once an animation frame and copies
  the frame to the canvas (a textured quad, outside any section box) only once it is drawn, one frame in flight at a
  time (a change meanwhile draws one more; a resize meanwhile drops the stale frame), (3) leaves the outlines out while
  the camera moves (`start` / `end` of the controls) and draws them again when it stops, (4) picks a click made while a
  frame is in flight once that frame is shown (its read-back would wait for the rasteriser), and warms the ghost and
  pick passes into the pick target, not while a frame is in flight. With a GPU the path is the old one, unchanged.
  `viewer:shown` marks the latest frame on the canvas; `viewer:pick` carries `detail.waited`. **Measured in the
  harness** (`BOQLET_BROWSER_PERF=1`, app on :3300, production build, time factor 2, the machine loaded by the other
  lanes), the `@perf-viewer` spec run four times in one session, off screen / straight to the canvas / off screen /
  straight, the mode forced by a temporary switch: recolour longest task 0 / 76 / 0 and 0 / 65 / 0 ms against
  1,560 / 1,700 / 1,910 and 1,639 / 1,761 / 1,833 ms; orbit 0 / 0 / 0 and 0 / 55 / 0 ms against 2,654 / 2,714 / 2,483
  and 2,842 / 2,666 / 2,471 ms; the recoloured frame shown 196–596 ms after the change (1,414–1,877 ms straight, the
  page held meanwhile). Those turns showed the pick waiting for the previous click's selection frame (20 / 412 / 189
  ms), hence (4). The final spec (switch removed): cold 7.8 s, pick 22 / 20 / 20 ms each a hit (waited 331 / 313 /
  151 ms for a frame, page free), recolour 0 / 84 / 0 ms (shown after 220 / 676 / 601 ms), orbit 169 / 0 / 0 ms:
  every median within 250 ms at factor 1. No long task from the outlines' arrival after load (bench: none in 40 s
  off screen, 7 up to 2.2 s straight). **Picture:** with a GPU (the review machine's Iris Xe, `--use-angle=d3d11`)
  `softwareWebGL` is false and the frames are drawn as before: before and after an orbit out and back 0 pixels
  differ. Without a GPU, at 2,000 boxes from the same camera, off screen against straight to the canvas without MSAA:
  faces within 1/255 (189 pixels), the translucent outlines blended in linear light in the sRGB target, up to 25/255
  on 24,513 outline pixels (not visible side by side); before and after an orbit out and back 0 pixels differ; during
  the orbit the outlines are off, after it they are back (screenshots of the app's Viewer tab during and after, all
  four turns). The spec now waits for the recolour's frame (`viewer:shown`) inside the measured window and waits for
  each click's `viewer:pick`, printing the frame delay and the clicks' waits as `[perf]` lines without a budget.
  **Tests:** `webgl.test.ts` (3 new: the software names, GPU names with and without the debug extension, the caveat
  refusal and no WebGL), red without the fix (3 of 5: `softwareWebGL is not a function`), green with it; the
  `@perf-viewer` spec red straight to the canvas (turns 2 and 4 failed on recolour and orbit) and green off screen
  (turns 1, 3 and the final run). Checks: the viewer unit tests (6 files, 52 tests), `tsc --noEmit`, `eslint` on
  the changed files, and in the same harness the browser-smoke specs that draw the viewer (F07 areas, TF-106, C-03
  drawer, D-54 shared filters): 5 passed. `git diff --stat`: `apps/app/src/features/viewer/scene-view.ts`,
  `webgl.ts`, `webgl.test.ts`, `apps/app/e2e-java/perf.spec.ts` and docs; no engine input, preset, type, contract,
  baseline, API, worker or export. Slow checks the batch needs: the full `npm run test`, `build:app` and
  `bundle:check` (apps/app changed), `mvn verify` with the CI variables (a browser-smoke spec changed, and every
  viewer spec on CI now takes the off-screen path). Not affected: `verify-quantities` and both layers of
  `compare-baseline`. **Left to CI:** the nightly `@perf-viewer` on GitHub's runners (Actions minutes exhausted):
  confirmed when recolour and orbit "longest task" medians are ≤ 250 ms and the pick ≤ 100 ms, three nights running;
  its "frame shown after" line gives the runner's frame delay.

### G-110 · Engine read-back timing gate (50 ms of `process_time`) flakes on Windows: the clock ticks 15.6 ms and a loaded machine adds ticks
- **Source:** the orchestrator's `npm run test` of `/fix-gaps` batch 3 (2026-12-04), on code the batch did not touch;
  follows G-046 (load tolerance) and G-001 (the read-back) · **Type:** leftover · **Severity:** low · **Depends on:** — ·
  **Effort:** S
- **Blueprint expected:** B-08 / DEC-07 — a timing check fails for slow code, not for a busy machine; G-001's acceptance:
  a read-back that cannot match returns within 50 ms.
- **What exists (evidence):** `engine/tests/test_editor_rpc.py::test_a_read_back_that_cannot_match_returns_at_once[2401-blanks]`
  failed with `assert (131.265625 - 131.1875) < 0.05`: 78 ms of `time.process_time()` for a call that takes 3.5–4.6 ms
  of wall time; 5 of 5 reruns passed. G-046 had moved it to CPU time. On Windows `process_time` (`GetProcessTimes`)
  counts 15.6 ms timer ticks charged to whichever thread runs when the tick fires, so the 50 ms gate leaves three
  ticks. Measured here, the 2401-blank case 1,000 times in one process: quiet, the old gate failed once (78.1 ms);
  with 36 CPU burners on 12 cores, twice (one reading 1.92 s). The reading is wrong both ways: a 60 ms busy loop added
  to the read-back read 31.25 ms once. `test_boq_import.py::test_a_crafted_position_ref_is_read_at_once` (G-047) has
  the same 50 ms `process_time` gate.
- **Missing / wrong:** the engine suite, every package's entry and exit check, goes red now and then for no product
  reason, and a CPU reading can't be trusted to a tick in either direction.
- **Fix approach:** measure so that neither the 15.6 ms tick nor a one-off decides it (the quickest of a few runs, or
  a reading that isn't quantised); keep 50 ms, so the backtracking regression (0.19 s to hours) still fails.
- **Files:** `engine/tests/time_factor.py`, `engine/tests/test_editor_rpc.py`, `engine/tests/test_boq_import.py`,
  `docs/testing/README.md`.
- **Acceptance criteria:** the gate stays green with every core oversubscribed, in pytest and over hundreds of runs in
  one process; it fails on the backtracking read-back and on a read-back 60 ms slower.
- **Tests:** the two tests themselves.
- **Resolution:** new `cpu_per_call(call, limit, tries=3, span=0.2)` in `engine/tests/time_factor.py`: the
  `thread_time` CPU seconds of one call, averaged over as many calls as use 0.2 s of CPU between them (about 13
  ticks), the least of up to three such batches, stopping at the first under the limit. Both 50 ms gates use it (the
  read-back's four cases and the position Ref's five), times `BOQLET_TEST_TIME_FACTOR` like their siblings (G-046;
  CI's 2 makes it 100 ms, under the 0.19 s of the fastest backtracking case). **Why CPU time averaged over a batch:**
  a first version took the wall-clock time of the quickest of five runs (wall time is exact and never below a call's
  cost). In-process it passed 1,000 of 1,000 at every load, but inside pytest with 24 CPU burners on 12 cores one of
  five rounds failed (quickest 51.2 ms): a probe in the same pytest run measured the 2,401-blank call over 300 runs
  at a wall median of 14 ms, p90 188 ms, 100 of 300 over 50 ms, while its mean thread CPU time was 11.5 ms (10.6 ms
  quiet). A loaded machine stretches every call's wall time, so G-046 was right to use CPU time; only its
  single-reading quantisation was wrong. Averaged over a batch the tick error shrinks to a tick over the batch's calls
  (about 1.5 ms for a 10 ms call), and a one-off hiccup spoils one batch, not three. A green gate costs 0.2 s of CPU a
  case. `test_user_regex`'s 50 ms bound is left as it was (wall clock, one run, times the factor): its resolver and
  pattern caches would let a repeat measure the cache instead of the match. `test_diff`'s 2 s CPU limit is far above
  a tick. **Proof, green under load:** `test_editor_rpc.py` and `test_boq_import.py` five times in a row with 24 CPU
  burners on 12 cores: 161 passed each round (155–188 s a round); the wall-clock version failed one of five rounds.
  In-process, the 2,401-blank case 300 times with 36 burners: 0 failures, the worst per-call mean 13.5 ms. **Red:** with the pre-G-001 backtracking read-back put back
  temporarily, 4-blanks fails at 0.1875 s; with 60 ms of CPU added to each linear read-back, all four cases fail at
  0.0625 s (45 ms added passes, as it should under 50 ms); with the pre-G-047 position-Ref regex put back, three of
  five crafted Refs fail at 1.6–7.5 s (`all-ones` and `unicode-digit` are fast on the old pattern too). Checks:
  `pytest tests/test_editor_rpc.py tests/test_boq_import.py tests/test_user_regex.py tests/test_diff.py` (190
  passed), `ruff check .`, `mypy`. Slow checks at batch time: none beyond the engine tests of `npm run test` (only
  engine test files and docs changed: `git diff --stat` `engine/tests/time_factor.py`, `test_editor_rpc.py`,
  `test_boq_import.py`, `docs/testing/README.md`, docs). Not affected: `verify-quantities`, both layers of
  `compare-baseline`, `mvn verify`, the app's tests and build.
- **Resolution (2026-12-04, DEC-359):** both of the fix approach's options, for different cases. (1) **A pending manual
  line has its own detail.** The small sheet already showed a pending line without the run's detail; that aside is now
  `PendingLineDetail` (`line-edits.tsx`: the description, "Saved: this manual line gets its quantity and codes when the
  BoQ is generated again", the line's actions, and a close button the small sheet's lacked), used by both sheets. The
  large sheet shows it when the selected line is one of its pending lines (just saved: `useSaveManualItem` reads the
  manual lines again before the sheet selects the saved one; or picked from the list on top, which hit the same 404),
  and mounts `LineDetailPanel` only for other lines, so the run is never asked for a line it can't have. No new UI
  string. (2) **The line detail keeps its 404.** `useLine` sets `throwOnError: false`: a line the run doesn't have (a
  `?line=` link to a key of another run, a pending line selected before the manual lines load) is the panel's inline
  error with Try again, never the route's "Not found" (`docs/architecture/frontend.md` rule 6 names the exception).
  **Test:** `large-sheet-pending.test.tsx` renders `LargeSheet` with the app's real query client (its global 404
  `throwOnError`), a stub API and a route error boundary: saving a manual line selects it, its pending detail shows,
  the page stays and no `/lines/by-key` is requested; closed and picked again from the list on top, the same; a
  `?line=` the run doesn't have shows the panel's inline error, not the boundary. Red without the fix (both tests: the
  boundary's "Not found"), green with it. `vitest.config.ts` inlines `@tanstack/react-query` (hoisted to the root with
  the root's React 18, it could not render under the app's React; the whole app suite, 154 files, passes with it).
  **E-30 in the harness:** `perf.spec.ts:246` now also checks the saved line's detail (`data-pending="true"`, its
  description), that the large sheet is still on the page and that no `/lines/by-key` was requested. The `@perf`
  describe at 50,000 lines (`BOQLET_BROWSER_PERF=1`, `BOQLET_BROWSER_SMOKE_FILTER='line BoQ \(review B-19'`, factor 2,
  the machine shared with another lane's `mvn verify`): 4 passed, E-30 included (8.5 s); before the fix it failed in
  all three of G-052's harness runs (the 404 page). Timings beside it (noise, not this change): change report's first
  lines 2,041 ms, first rows 2,209, tick 183, search 293. The harness run was not repeated with the fix reverted (the
  unit test is the red/green; G-052's runs are the harness's red). **Checks:** the new test, `src/features/boq-sheet` and
  `src/api` (27 files), the whole app unit suite (154 files), `tsc --noEmit` and `eslint` of the changed files.
  `git diff --stat`: `apps/app/src` (`large-sheet.tsx`, `line-edits.tsx`, `sheet.tsx`, `api/hooks/sheet.ts`, the new
  test), `apps/app/vitest.config.ts`, `apps/app/e2e-java/perf.spec.ts`, docs. Slow checks the batch needs: the full
  `npm run test` and `build:app` (app source); `mvn verify` with the CI variables (a browser-smoke spec changed; only the
  `@perf` E-30 test, which the CI smoke leaves out). Not affected: both layers of compare-baseline and
  `verify-quantities` (no engine input, API, worker or export). **Left to CI:** the nightly UI job's E-30 test at
  50,000 lines green (on the runner the 404 lost the race at 25,000; it now has no 404 to race).

### G-121 · Product docs contradict the code: the pricing module "not built", S39's route, F09's Changes tab and in-review editing, F10's and F19's status, outcomes O1 and O9, S01's checksum
- **Source:** the QA plan's draft (`1cb23688`, `docs/review/QA-PLAN.md` "Doc and code disagreements found") ·
  **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **What exists (evidence):** eight places where the docs say otherwise than the code: (1) the pricing module is built
  (`services/api/src/main/java/com/boqlet/pricing`, `apps/app/src/modules/pricing`, `packages/pricing-api/openapi-pricing.yaml`,
  WP-D15, WP-D16) but `overview.md`, `screens.md`, `flows.md`, `plans-and-limits.md` and F13's status say it isn't;
  (2) `screens.md` gives S39 as `/`, the code has it at `/app` (`apps/app/app/app/page.tsx`; `/` is the marketing page);
  (3) F09's status hides the Changes tab from viewers, the workspace shows it to every project role (review C-14, G-016);
  (4) editing in review: `state-machines.md` says any edit withdraws, F09's status that the version is read-only, while the
  API withdraws on edits and answers (`Boqs.withdrawIfReview`) and refuses Generate and the edits import
  (`BoqAccess.checkOpen(scope, false)` in `Runs.java`, `ImportEdits.java`: `409 revision_in_review`); (5) F10's and F19's
  status blocks contradict themselves (rename and rebase both built and "not built"; a suspended org's write actions
  both hidden and "visible"); (6) `overview.md` lists coordinate alignment (O1) and MFA (O9) as not built (D194, D-47);
  (7) `00-context.md` gives S01's SHA-256 as S04's.
- **Missing / wrong:** the docs (the code wins, CLAUDE.md).
- **Fix approach:** verify each claim against the code, then correct the docs minimally, linking to the doc that owns
  the topic.
- **Files:** `docs/product/*`, `docs/domain/*`, `docs/architecture/{backend,database,frontend}.md`, `docs/review/00-context.md`.
- **Acceptance criteria:** none of the eight left; no code changed.
- **Tests:** none (docs only).
- **Resolution (2026-12-04):** every claim held against the code; none was wrong. (1) **Pricing:** `overview.md`
  (problem 5, the vendor row of the access table, O10 now built and optional, the "Intended vs built" row replaced by
  the module's remaining gaps), `screens.md` (the intro says built and points at F11/F17/F20's status; S14/S15 are the
  workspace's Offers tab, S32 and S37 `/{org}/settings/pricing`, S33 `/vendor/invite/[token]`; the module's nav
  entries), `flows.md` (FL-4, FL-5 built, with their routes), `plans-and-limits.md` (no seeded plan has
  `pricingModule`, so it is off until the admin sets it; the two limits are not registered), F13's status (the module's
  `pricing.*` kinds from `VendorMail` and `register.tsx`, unlike the spec's table; no `deadline_soon`, no batching).
  The same "deferred, P48" was in `architecture/backend.md` (the package row, and the `extension` row's "no module
  registered"), `database.md` and `frontend.md` (the module's folder and registrations, `modules.ts`, the areas
  route): corrected there too, each linking `modules.md`. (2) S39 `/app`. (3) F09's Changes-tab bullet removed (F08,
  C-14 and `screens.md` S12d already said so). (4) `state-machines.md` owns it now: edits and answers withdraw the review
  (reviewers told), the app shows the version read-only in review with Withdraw as the way back, Generate and the edits
  import are refused with `409 revision_in_review`; BR-23 and F09 (status and §4) say the same in one clause and link
  there. (5) F10's stale "Not built" bullet becomes the remaining limit ("Rename everywhere" doesn't rewrite edits,
  answers or decisions keyed by the old id, as known-limitations says); F19's "the buttons stay visible" removed (C-46,
  D140: hidden). (6) O1 states the alignment as built (asked from shared GlobalIds or map conversions, D194; grids not
  read), O9 drops "no MFA" (D-47); the "Intended vs built" rows on alignment and admin MFA say the same. Found in the
  same table and corrected with it, each against the code or its own status block: the "server-side grouping above
  20,000 lines" row (built, B-19/E-30; now the filters still open there), the "earlier run read-only; searching
  elements and line texts" row (built, D-33/E-31; now element names, earlier runs and saved versions), and O4's
  "no AI name suggestions" (the opt-in and the operator's suggester seam are built, D-07; none ships). (7) S01
  `73b0e45d…7832`, as `fetch-samples.sh`. `known-limitations.md` needed no change (it already said built for the
  pricing module, MFA and alignment). `QA-PLAN.md`'s list notes the fix. Left unchanged: `roadmap.md` item 8 and the
  v1 scope's "out" rows in `scope-and-acceptance.md` (still accurate as the remaining alignment work and as the v1
  record). **Slow checks:** none: only `docs/` changed (no engine input, API, worker, export, app or contract).

### G-058 · Opening a line of a fresh 50,000-line run takes 43 s: two `GET /lines/by-key` reads of the nightly's 50,000-line run took 43,259 and 43,983 ms, a third 49 ms
- **Source:** nightly 47415666574 (2026-12-04, `319cd768`), read while checking G-055 · **Type:** regressed ·
  **Severity:** medium · **Depends on:** — · **Effort:** M
- **Blueprint expected:** B-18/E-30: a line's detail opens at once at any size (`nfr.md`: reads under 300 ms at
  p95); the whole trace "one `/lines/by-key` call away" (`RunReads`).
- **What exists (evidence):** the UI job's API access log (`com.boqlet.api.access`) for the run inflated to 50,000
  lines (`01a242b1-a1b1-…`): `GET /runs/{id}/lines/by-key` 200 in 43,259 ms (ended 20:16:44.573Z) and 43,983 ms
  (ended 20:16:48.981Z), started about 20:16:01 and 20:16:05, while the `@perf` E-30/E-30b tests ticked a group,
  edited lines and saved overrides (`POST …/overrides/batch` 151 ms at 20:16:06); a third read of the same run at
  20:16:16 took 49 ms. Every other request around them stayed under 0.6 s. No `@perf` budget covers the detail read,
  so the job was green.
- **Likely cause (to confirm):** `RunReads.detail` runs two `run_log_entries` reads (by `lineKey`, and the
  `measure` entries whose `guid` is `IN (SELECT guid FROM run_line_elements …)`); both have indexes (V7's
  `run_log_by_line`, V26's `run_log_measure_by_guid`). The slow reads came seconds after the run's 50,000 lines and
  their elements were written and the fast one after, the pattern of a plan chosen on statistics autovacuum had not
  refreshed yet (as G-107's per-row FK check). A real ingestion of a large run leaves the same window.
- **Missing / wrong:** a user opening a line in a large run just after it finished can wait most of a minute.
- **Fix approach:** reproduce with `/_test/runs/{id}/inflate` and `EXPLAIN (ANALYZE, BUFFERS)` of the detail's
  queries before and after `ANALYZE`; then make the read plan-proof (for example `ANALYZE` the run tables at the end
  of indexing, or a query shape whose index use doesn't depend on the statistics) and record the figures in `nfr.md`.
- **Files:** `services/api/src/main/java/com/boqlet/api/boq/RunReads.java`, the run indexing (`RunIndex` or its
  equivalent), possibly a migration; `docs/architecture/nfr.md`.
- **Acceptance criteria:** the line detail of a run inflated to 50,000 lines reads in ≤ 300 ms right after the
  inflate, with no `ANALYZE` in between; a test that fails without the fix.
- **Tests:** a `NativeWorkerTest` (or the API perf suite's) timing of `/lines/by-key` straight after an inflate;
  the nightly's access log (left to CI).
- **Resolution (2026-12-04, DEC-381):** the cause confirmed, one query: the element log. **Reproduced** on a
  PostgreSQL 16 copy of the schema (V59) whose statistics knew only four small runs (`run_line_elements` 1,854 rows,
  `run_log_entries` 4,663), as CI's database right after the inflate: the inflated Duplex run (50,000 lines, 385,164
  links, 261 measure entries) written in one transaction, then the detail's queries. The old element log
  (`… entry->>'guid' IN (SELECT guid FROM run_line_elements …) ORDER BY seq LIMIT 201`) took **37,351 ms**: a nested
  loop semi join walking the run's measure entries on `run_log_entries_pkey` in `seq` order (261 rows) and, for each,
  `run_line_elements_by_guid` with only `run_id` as its index condition and the line key as a filter (369,503 rows
  removed per loop, 96 million in all, 59.5 million buffers hit). After `ANALYZE` the planner reads the line's links
  first (the nightly's third read, 49 ms). The line's own log with `ORDER BY seq` likewise walked the run's whole log on
  the primary key (0.6 ms there; 17–22 ms on a 120,000-entry run). The local harness never showed it (21–84 ms over
  four runs at 50,000 lines, also with only the large describe and with autovacuum off): there the planner chose the
  line-first plan, by statistics or timing this machine doesn't share with CI's runner; the reproduction above and
  the test set the statistics explicitly instead. Ruled
  out: lock waits on the overrides the tests saved meanwhile, the proxy (a 1.5 s sleep in
  `RunReads.detail` showed as 1.5 s in the access log), the index pruning and the position-number cache.
  **Fix:** `RunReads.ELEMENT_LOG_SQL` reads the line's links on `run_line_elements_by_line` (or `_by_model`), then
  each element's measure entries on `run_log_measure_by_guid` (`CROSS JOIN LATERAL (… OFFSET 0)`, `DISTINCT ON (seq)`
  for an element linked twice, same order and limit); `RunReads.LINE_LOG` and the share's line log in `PublicShares`
  read without `ORDER BY` (only `run_log_by_line` answers) and sort in Java. On the same stale statistics: the element
  log 0.05–1.1 ms for lines of a few elements and 8.9 ms for an 86-element line (86 index lookups), the line log
  0.05 ms, custom and generic plans alike. A line detail over 1 s now logs its split (access, position numbers, line,
  log, element log, comments) at INFO. The inflate re-stores the run through `RunIndex.ensure`, as an ingestion does,
  and the new shape doesn't use the statistics' view of the run, so it holds for a real ingestion too. Not chosen:
  `ANALYZE` at the end of indexing (DEC-381). **Test:** `LineDetailReadTest` (Testcontainers PostgreSQL 16, the run
  tables and their indexes, autovacuum off, five small runs analysed, then a fresh run of 6,000 elements): on the
  custom and the generic plan, for a 3-, a 3-with-a-duplicate- and a 500-element line, `EXPLAIN (ANALYZE)` of each
  query reads no more `run_log_entries` rows than the line's own entries or links and no more links than the line
  has; and the element log equals the old query's result (order, dedup, limit). **Red/green:** with the old two
  queries put back in `RunReads`: 2 of 3 failed (custom plan, the line log: 12,000 rows read for the line's 3; generic
  plan, the element log: 6,000 measure entries for 3 links), with only the old element log: failed (custom plan,
  12,000 entries for 3 links); with the fix 3/3 green. Targeted: `LineDetailReadTest`, `LineFilterTest`,
  `PublicShareLineTest`, `RunLineSummaryTest`, `GroupSubtotalTest`, `CoreArchitectureTest` green; the app's
  `eslint` and `tsc --noEmit` clean. **Harness** (`perf.spec.ts`, the `line BoQ (review B-19` describe at 50,000
  lines, factor 1): green (4 passed); the run indexed in 34,996 ms, its three `/lines/by-key` reads 68 / 47 / 36 ms in the access log (the first right after the inflate, no `ANALYZE` between), the new `line detail` perf line 1,093 ms page to panel (2 s), the other lines within budget (first rows 974 ms, change report 1,258 ms, tick 149 ms, search 142 ms). **Perf gate:** `perf.spec.ts` now times the first line detail after the
  inflate in the server-grouped test (B-19's 2 s, `BUDGET.largeActionMs`, a perf-report line). **Slow checks at batch
  time:** `mvn verify` with the CI variables and the stack layer of `compare-baseline` (a `services/api` change).
  **Can't affect:** `verify-quantities`, the engine layer of `compare-baseline`, the engine and app unit tests and
  `build:app` (diff: `RunReads.java`, `PublicShares.java`, the new test, `apps/app/e2e-java/perf.spec.ts`, which only
  the harness runs, and docs; `git diff --stat`: 9 files, 315 insertions, 19 deletions: `RunReads.java` 65, `PublicShares.java` 13, `LineDetailReadTest.java` 166 (new), `perf.spec.ts` 12, docs 79). **Left to CI:** the nightly's UI job: its access log's
  `GET …/lines/by-key` of the 50,000-line run ≤ 300 ms (the acceptance on CI's fresh database), and the new
  `line detail` perf line ≤ 2 s; a slower read logs its split. **Found on the way:** G-059 (indexing that run takes
  33–43 s).

### G-059 · Indexing a 50,000-line run of real (Duplex-shaped) lines takes 33–43 s, four to nine times the 10 s target the synthetic ingestion meets
- **Source:** found while fixing G-058 (2026-12-04, nightly 47415666574's UI job and the native harness) ·
  **Type:** partial · **Severity:** medium · **Depends on:** — · **Effort:** M
- **Blueprint expected:** `nfr.md` "Run ingestion (50k lines) ≤ 10 s" (E-44, G-107); a new model version takes
  minutes, not days (overview).
- **What exists (evidence):** `/_test/runs/{id}/inflate` re-stores the Duplex run grown to 50,000 lines through
  `RunIndex.ensure`, as an ingestion does, and `RunIndex` logs its split above 10 s. Nightly 47415666574, UI job:
  `Indexed run 01a242b1-… (50000 lines) in 43091 ms: run_lines 29588 ms, run_line_elements 13458 ms`; the native
  harness on the review machine (2026-12-04, G-058's five runs): 33,170 / 34,996 / 37,208 / 38,507 / 42,881 ms, of
  which `run_lines` 23,240–32,411 ms and `run_line_elements` 9,830–10,515 ms. The nightly API job's ingestion of its
  synthetic 50,000-line result (33,900 links, short traces) took 4,707 ms median the same night. The inflated Duplex run has 385,164 links and each line
  carries the Duplex line's full trace, so the gate measures a run lighter than a real one of the same size.
- **Missing / wrong:** a large real run sits in "indexing" for most of a minute after the engine finished; the
  ingestion gate doesn't measure such a run.
- **Fix approach:** split `run_lines`' COPY time (the stored JSON, V59's `head`, the indexes it maintains) on the
  inflated run with `EXPLAIN`-free timing per column or a `pg_stat_statements` read; trim what the index stores per
  line or build it after the COPY; then gate the API job's ingestion on a Duplex-shaped result (or the inflate's
  timing in the UI job) and record the figures in `nfr.md`.
- **Files:** `services/api/src/main/java/com/boqlet/api/boq/RunIndex.java`, the run tables' migrations,
  `NativeWorkerTest#apiPerformanceAgainstJava`; `docs/architecture/nfr.md`.
- **Acceptance criteria:** indexing the run inflated to 50,000 lines ≤ 10 s on the review machine and the nightly's
  runners; a gate that measures a Duplex-shaped run.
- **Tests:** the nightly API job's ingestion on a Duplex-shaped result.
- **Resolution (2026-12-04, DEC-382, D311):** diagnosed, cut by 40 %, and the target and gate set for real lines.
  **Where the time went** (the local stack's 50,000-line inflated Duplex run: 50,000 lines, 385,164 links; the review
  machine shared with another agent's Maven/Testcontainers runs, so the database backend's CPU from `/proc/<pid>/stat`
  per COPY variant, repeated, rather than single wall clocks): server-side COPY of the lines from a file 13.1–13.6 s of
  CPU (pglz), 10.2 s with lz4; per 10,000 lines the view about 0.85 s, the generated `head`/`find`/`search` about 0.5 s,
  the jsonb parse about 0.6 s, the two indexes and the lines' key to `runs` under 0.1 s; the links' COPY 9.6–12.1 s of
  CPU with their foreign key to `runs` (V58) and 3.0–3.7 s without it (indexes and rows 2.1–2.5 s). On the API's side
  `PostgresCopy` sent one COPY per megabyte and waited for each, so rendering the views (2.6 s) and writing the JSON text
  and its quoting (about 2 s) ran in series with the database. **Fix:** V60 replaces the links' foreign key with an
  `AFTER DELETE` trigger on `runs` that deletes the run's links (directly or through a cascade from its revision,
  project or org), and sets lz4 on `run_lines.line` and `view` (new rows; no rewrite; guarded for a server without
  lz4); `PostgresCopy` writes each table as one streamed COPY (64 K-character chunks, cancelled cleanly when the caller or
  the database fails). **Measured:** a Testcontainers harness indexing the run's own lines through `RunIndex` (median of
  5): 31,905 ms (run_lines 22.0 s, links 9.8 s) → 19,352 ms (15.9 s, 3.4 s); V60 alone 24.6 s; the database backend busy
  for the whole indexing after the fix (20.1 s of CPU in 20.4 s), and views rendered in parallel beforehand changed
  nothing (run_lines 15.4 s): the rest is one PostgreSQL backend's work on 480 MB. The gate, now on the Duplex lines:
  36,475 ms [36,563 / 36,475 / 35,671] without the fix → 22,012 ms [20,893 / 22,012 / 22,469] with it (reading the result
  1.0–2.4 s included). **The target (D311):** 10 s was set and met on a run 92 % manual lines without elements; for
  Duplex-shaped lines it is 25 s, the nightly gating the median at 30 s and the slowest run at 60 s. Not chosen: several
  writers (rows visible before the run is indexed, partial rows after a failure), dropping the view or the generated
  columns (DEC-382). **Gate:** `apiPerformanceAgainstJava` indexes the perf run's Duplex lines (source not `manual`)
  repeated to 50,000, asserts more than 250,000 links, and reports the link count; `TARGET_INGEST_MS` 25,000 is the
  default budget; `nightly.yml` sets 30,000 / 60,000. **Tests (red without the fix, green with it):** `PostgresCopyTest`
  (one COPY statement for 25 MB of rows, counted by a statement trigger: one per megabyte without; a COPY failing half way leaves no
  rows and the connection usable, the megabyte COPYs had committed the first rows, and keeps the duplicate key's
  SQLSTATE for D91's `result_invalid`; a null) and
  `RunTablesWriteCostTest` (no foreign key or trigger on `run_line_elements`; a run's links go with it deleted directly
  or through its revision, another run's stay; lz4 for a long line and its view): 4 of 6 fail with the old
  `PostgresCopy` and an empty V60, 6 of 6 pass with the fix. The gate: red at a median of 36,475 ms against 30,000
  without the fix, green at 22,012 ms with it. **Checks:** those two, `LineDetailReadTest` (3, G-058's reads),
  `LineFilterTest` (8, G-052's), `GroupSubtotalTest` (17), `RunLineSummaryTest`, `DiffLineFilterTest`,
  `PublicShareLineTest`, `BackupRestoreTest` (a dump and restore with V60's trigger), `ApiFoundationTest` (Flyway to
  V60), `CoreArchitectureTest` and `CoreTestsArchitectureTest` (ErrorProne compile), `JobDispatcherTest`, `NativeWorkerTest#apiPerformanceAgainstJava`
  (`BOQLET_API_PERF=1`, the CRUD p95s 53–143 ms and the 500-line page 251 ms as well) and
  `#duplexUploadRunsWorkerAndServesModelArtifacts` (factor 2: pruning a run's index deletes its links, they come back
  once each). `git diff --stat`: 16 files, about 370 insertions and 42 deletions: `services/api` (V60 28, `PostgresCopy.java` 57, `RunIndex.java` a comment, `NativeWorkerTest.java` 32, the two new tests 99 and 89), `.github/workflows/nightly.yml` 11 and docs. **Slow checks the batch needs:** `mvn verify` with the CI variables (`services/api`
  changed: a migration, `PostgresCopy`, which `DiffJob` uses too) and the stack layer of `compare-baseline` after
  `local:up` (V60 on the stack's `run_lines`; the same rows are written, no number or text can move). **Not affected:**
  `verify-quantities`, the engine layer of `compare-baseline`, `npm run test`, `build:app` (no engine input, type,
  contract, app or baseline change). **Left to CI:** the nightly API job: the ingestion of the Duplex lines with a median
  ≤ 30 s, every run ≤ 60 s and about 385,000 links (its summary line); the UI job's inflate (`Indexed run … (50000
  lines)` in its log) about half its 43 s. **Found on the way:** G-060 (each trace stored twice and sent with every page
  line).

### G-060 · A run line's trace is stored twice (its JSON and its view) and sent whole with every line of a `/lines` page: 480 MB written for a 50,000-line Duplex run, 6 MB read for 4,000 lines
- **Source:** found while fixing G-059 (2026-12-04) · **Type:** leftover · **Severity:** low · **Depends on:** — ·
  **Effort:** L
- **Blueprint expected:** D311's ingestion target came from what one database writer can store; B-18's first row of a
  4,000-line sheet (G-055: that read is most of the first row on the runner).
- **What exists (evidence):** each Duplex line's `run_lines.line` is 4.8 KB of JSON, its `view` (TF-179, V18) 4.5 KB,
  and the trace is about 4 KB of each; the 50,000-line Duplex run writes about 480 MB (G-059, DEC-382: after G-059 the
  database's work on these bytes is the indexing's floor, about 20 s on the review machine). A `/lines` page sends the
  view, trace included: 6.3–6.4 MB for the 4,000-line sheet (G-055). The app reads a page line's `trace.elements`
  (the viewer's links, the shared filter, `large-sheet.tsx`); the steps and the elements' inputs are shown from the
  line's detail (`/lines/by-key`).
- **Missing / wrong:** the trace is written twice per line and its whole is sent with lines that show only a part of it.
- **Fix approach:** list what each `/lines` reader needs of a line's trace (the app, the share page, exports read
  `line`); if it is the elements' guids and quantities, a contract change (`packages/api/openapi.yaml`: a page line's
  trace without steps and inputs, the detail unchanged), the view stored that way, the detail and exports from `line`;
  measure the ingestion gate (G-059) and the 4,000-line first row (G-055) before and after.
- **Files:** `packages/api/openapi.yaml`, `services/api/.../boq/RunLineViews.java`, `RunReads.java`, `RunIndex.java`,
  `apps/app/src/features/boq-sheet/`, `apps/app/src/features/viewer/`.
- **Acceptance criteria:** the same sheet, viewer and exports; the ingestion of 50,000 Duplex-shaped lines and the
  4,000-line `/lines` read measurably smaller (bytes and time), recorded in `nfr.md`.
- **Tests:** the contract and sheet tests; the nightly gates (left to CI).
- **Resolution (2026-12-05, DEC-391):** each trace is now stored once, and a page sends stored text. **The premise, corrected:**
  a `/lines` page did not send the view: since B-18 it sends each trace summarised (formula, source line, each element's
  guid, quantity and model), built in SQL from the line's whole JSON on every read and parsed, converted and written
  again in Java; only `include=trace` (no reader in the app; `compare_baseline`, API clients) sent the view. So the view
  was about half of what an indexing writes for nothing the app reads, and the 6.6 MB of a 4,000-line page are the
  summaries themselves: the payload the contract promises, unchanged here. **Fix:** V61 adds `run_lines.summary` (lz4):
  the line as a page sends it, rendered when the run is indexed by `RunLineViews.summary` (the trace summarised as
  `RunReads.SUMMARY` does, then the same mapper and placeholder as TF-179's view); `RunIndex` writes `line` and `summary`,
  no view. `/lines` and `/lines/by-keys` send the stored summary (`RunReads.SUMMARY_COLUMNS`) with the line's place
  spliced in; `include=trace` writes the line read from its JSON (as it did for a line without a view); the detail,
  exports, diffs, public shares, the pricing module and the edits import read `line`, unchanged. **Old runs** (a view, no
  summary) read as before through the same columns: the page summarises them in SQL, `include=trace` sends their view; no
  rewrite on deploy (filling summaries would write every stored row again, for runs that read correctly and are written
  anew when indexed again). A new column, not the view's: a rollback image reads `view` for `include=trace`. No contract,
  app or type change: every page is byte for byte the page before (checked below). **Measured** (2026-12-05, review
  machine, the Duplex run inflated, medians): on the local stack (`npm run local:up` with V61; a sample Duplex run copied
  to 4,000 and 50,000 lines once as the previous image stored it, line and view, and once as this one does, line and
  summary; the same lines): `GET /lines?limit=20,000` of the 4,000 lines 794 / 805 / 836 / 849 ms → 158 / 167 / 176 ms
  (in turns, three rounds of 7; 729 ms on the previous image before `local:up`), the body identical both ways (6,580,820
  bytes of JSON, 611,667 gzipped); a 500-line page of the 50,000 134 → 53 ms, identical (823,204 bytes). Stored for 50,000
  lines: text 238.5 MB line + 227.4 MB view = 465.9 MB → 238.5 MB line + 81.4 MB summary = 319.8 MB (-31 %); compressed
  on disk 152.8 MB → 124.5 MB (-19 %). The ingestion gate (`apiPerformanceAgainstJava`, `BOQLET_API_PERF=1`, the perf
  run's Duplex lines repeated to 50,000, 385,186 links, in turns): text written 427.5 → 285.4 MB, median 22,745 ms
  [24,215 / 21,567 / 22,745] → 20,345 ms [20,345 / 21,095 / 19,850], `run_lines` 16.2–18.0 s → 13.3–14.2 s.
  `RunLineStorageTest#measure` (`BOQLET_RUN_LINE_MEASURE=1`, Testcontainers, the review baseline's S05 engine lines):
  the `run_lines` COPY of 50,000 lines 17.8–19.3 s → 13.7–13.9 s, of 4,000 1.4–2.6 s → 1.0–1.2 s; the 4,000-line page
  read and written (SQL and Java, no HTTP) 902 → 107 ms, 6,566,698 bytes both. The 10 s ingestion target stays out of
  reach with one writer (D311): the line's JSON is most of what is left. **Tests** (red without the fix, green with it):
  `RunLineStorageTest` (Testcontainers; a run indexed through `RunIndex` from the Duplex's engine lines): no view
  stored, a summary for every line with only what a page sends and under half the line's bytes; the page from the
  summaries byte for byte the page summarised from the lines, and still the indexed one after the line's JSON changed
  (read from the summary, not the line); `include=trace` byte for byte what the stored view sent; a run stored as an
  earlier image stored it reads the same pages. With the old `RunIndex` and page columns put back: 2 of 3 fail (a view
  stored; the page read from the line), 3 of 3 pass with the fix. `RunTablesWriteCostTest` (V61's lz4 on `summary`).
  The harness: `verifyLargeRunPages` compares pages of the 20,500-line run with and without summaries byte for byte
  (Spring's own mapper) and the ingestion gate reports the bytes written and fails if a view is written (it failed on
  the old indexing, after its timing, and passed with the fix). **Checks:** `RunLineStorageTest`,
  `RunTablesWriteCostTest`, `LineFilterTest`, `GroupSubtotalTest`, `RunLineSummaryTest`, `LineDetailReadTest`,
  `PublicShareLineTest`, `DiffLineFilterTest`, `BuiltInGroupingTest`, `PostgresCopyTest`, `CoreArchitectureTest`,
  `ApiFoundationTest` (Flyway to V61), `BackupRestoreTest`; the harness's `duplexUploadRunsWorkerAndServesModelArtifacts`
  and `apiPerformanceAgainstJava` (factor 2): 2 passed. **Slow checks the batch needs:** `mvn verify` with the CI
  variables (`services/api` changed: a migration, `RunIndex`, `RunReads`, `RunLineViews`) and the stack layer of
  `compare-baseline` after `local:up` (it reads `/lines?include=trace`, now written from each line's JSON: the same
  bytes). **Not affected:** `verify-quantities`, the engine layer of `compare-baseline`, `npm run test`, `build:app` (no
  engine input, type, contract, app or baseline change; `git diff --stat`: `services/api` main 4 files and V61, tests 5
  files, docs). **Left to CI:** the nightly API job's ingestion (median under its 30 s gate, about 2 s less than the
  night before), its summary line's bytes (`view=0`), and the UI job's 4,000-line `/lines` read in the access log
  (1.2–1.4 s on 12-04's nightly; expect a fraction of it) with the first row (G-055).

### G-061 · The browser smoke's C-30 test failed on its first navigation (`page.goto /onboarding`: `net::ERR_ABORTED`) in main's CI run 47468605346, and a rerun passed: an unexplained flake, not retried because it is not a timeout
- **Source:** main's CI run 47468605346 (2026-12-05, `f0d31a69`, Dependabot #15's nimbus-jose-jwt 9.48), after this run's
  final verification · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **Blueprint expected:** B-08: the browser smoke retries only a test that ended by its timeout, so a red smoke is a real
  failure, not noise.
- **What exists (evidence):** "Browser smoke against Java (2 of 2)": `e2e-java/orgs.spec.ts:84` (C-30) failed at its first
  step, `page.goto("/onboarding")`, with `net::ERR_ABORTED at http://localhost:3100/onboarding`, before any assertion;
  40 other tests passed. The same commit's PR run (47466932937) and the rerun of the failed job passed; the change
  (one library used only by enterprise sign-in's ID-token check) cannot reach the onboarding page. Not seen before in the
  docs or the earlier batches' runs.
- **Missing / wrong:** an aborted first navigation is either a race in the app (a client redirect or a `next dev` reload
  while the page loads) or in the test (a navigation started before the session cookie settles); which one is unknown.
- **Fix approach:** reproduce with the harness (`--repeat-each` on C-30, and on other tests whose first step is a
  `goto` right after `useSession`); find what aborts the navigation (the trace's network log); fix the cause, and only if
  it is the dev server's first compile of a route, treat that abort like a timeout in the retry rule (B-08) and say so.
- **Files:** `apps/app/e2e-java/orgs.spec.ts`, `apps/app/e2e-java/support/*`, the onboarding route.
- **Acceptance criteria:** the cause is named; C-30 passes 50 repeats in the harness; B-08's rule still fails a real error.
- **Tests:** the harness's repeat run, recorded in the Resolution.
- **Resolution (2026-12-05):** the race is in the test, not the app. C-30's second part cleared the cookies and
  set the next person's session while the first part's page (the Team org's setup wizard) was still open and live;
  any request that page made in between got a 401, and the app's 401 handler (`auth/index.tsx`) does a full
  navigation to `/sign-in`, which aborts a `page.goto` started at the same moment. A probe in the harness (not
  committed) showed it: cookies cleared under an open setup page, then a refetch, gave `GET /api/v1/me 401` and a
  document load of `/sign-in?returnTo=…`; with the fix the page stayed on `about:blank`. The app's behaviour is right
  (a lost session goes to sign-in), so nothing changed in the app or in B-08's retry rule. **Fix:**
  `switchSession(page, person?)` in `e2e-java/helpers.ts` leaves the app (`about:blank`) before it clears the cookies
  and sets the next session; C-30 uses it, and so do the two other tests that cleared cookies mid-test (P57's
  forgotten password, whose page was signed in, and E-35's forms, whose page was public). **Tests:** C-30 with
  `BOQLET_BROWSER_SMOKE_REPEAT_EACH=50` in the native harness: 50 passed (6.0 min), none retried; the three changed tests once: C-30, P57 and E-35 repeated 50 times each, 150 passed (27 min), none retried.
  **Slow checks:** none beyond the browser smoke the CI runs (`git diff --stat`: `apps/app/e2e-java` 4 files and
  docs; no app, API, engine or baseline change).

### G-062 · CI and the deploy fetch Maven dependencies from Maven Central with too little retry: three red runs on 2026-12-05 were its `429 Too Many Requests`, each green on a rerun
- **Source:** CI runs 47451542691 (batch 7, "Shared scenarios against Java (1 of 2)"), 47468605346 (Dependabot #15,
  "Core without the pricing module") and 47496655538 (G-061's docs, the deploy's "Package the verified revision"), all
  on 2026-12-05 · **Type:** leftover · **Severity:** low · **Depends on:** — · **Effort:** S
- **What exists (evidence):** each failed on `Non-resolvable parent POM … spring-boot-starter-parent:pom:3.5.16 …
  status code: 429, reason phrase: Too Many Requests`. The CI jobs cache `~/.m2` by the `pom.xml` hash (`setup-java
  cache: maven`), so a pom change misses the cache and every Java job downloads at once; the pilot's image build
  (`services/api/Dockerfile`, `maven:3.9`) downloads everything on every deploy. Maven 3.9's HTTP transport retries a
  429 only three times, 5 s apart (Maven Resolver 1.9's defaults). A rerun of the failed job was green each time and
  the pilot kept serving the previous version, but main showed red until rerun, and a deploy was delayed.
- **Fix approach:** make Maven retry 429 and 503 longer, in one place that CI, the image build and developers share.
- **Files:** `services/api/.mvn/maven.config` (new).
- **Acceptance criteria:** every Maven run of the API reads the longer retry; CI and the image build stay green.
- **Tests:** the settings read back in the Maven versions that run them; the image build; the CI run.
- **Resolution (2026-12-05):** `services/api/.mvn/maven.config` sets `aether.connector.http.retryHandler.*`: 8 retries
  of a 429 or 503, 10 s apart and growing with each attempt (a `Retry-After` header wins), at most 120 s. The `mvn`
  launcher finds the file from `-f services/api/pom.xml`, so it applies to CI's jobs, the deploy's image build (the
  `COPY services/api` carries it; `.dockerignore` keeps it) and local builds. Read back with `help:evaluate` as 8 in
  Maven 3.9.16 (the `maven:3.9` image) and 3.10.1 (local). The image build from the repo root: BUILD SUCCESS in 3 min (local Docker). A BuildKit
  cache mount for the image build's `~/.m2` was considered and left out: GitHub's runners are fresh on every run, so
  the mount would not persist between deploys. A 429 lasting past the retries still fails the job; a rerun remains
  the remedy.

## 6. Order of work

Dependencies first, then severity, then the cheaper fix first within a severity.

| # | ID | Title | Severity | Depends on | Effort |
|---|---|---|---|---|---|
| 1 | G-001 | Item-text read-back runs a backtracking regex built from user text (shared-engine ReDoS) | high | — | S |
| 2 | G-002 | Refused calls are never audited: the audit write needs a transaction the error handler doesn't have | high | — | S |
| 3 | G-003 | Large sheet (> 20,000 lines): clicking a line no longer opens its detail | high | — | S |
| 4 | G-008 | Billing page shows "No limit" for seat flags that are off (Free claims viewers and approvers use no seat) | medium | — | S |
| 5 | G-009 | BoQ and review emails don't name the project, the submitter's message or the open questions | medium | — | S |
| 6 | G-010 | The sample project's decision shows its raw question id and "reported" | medium | — | S |
| 7 | G-011 | Engine messages format numbers in the UI locale, not the firm's number format | medium | — | S |
| 8 | G-013 | S07 "Pad 2" can't be measured as terrain (D-43 acceptance), and no decision drops it | medium | — | S |
| 9 | G-004 | Large-sheet gate (E-30b): the group tick isn't immediate, the paged change report takes 3.4 s, 50,000 lines never measured | medium | G-003 | M |
| 10 | G-054 | CI takes 55–66 minutes: one job runs the shared scenarios, the browser smoke and the resilience tests one after another | medium | — | S |
| 11 | G-005 | Search typing gate (E-33) fails on GitHub's runners: 146–200 ms against 100 ms | medium | — | M |
| 12 | G-053 | G-004's large-sheet gate still red on the nightly: the change report takes 2.3 s and a ticked line's position number stays empty | medium | — | M |
| 13 | G-006 | 200k-element viewer (D-55): the pick takes 760 ms and selects nothing on the nightly | medium | — | M |
| 14 | G-007 | SSO sign-in skips the second factor, including for platform admins | medium | — | M |
| 15 | G-012 | Settings-answered questions (E-46): planned Java and scenario tests missing; no link from "How it is calculated" | medium | — | M |
| 16 | G-014 | Sign-in without the required `deviceLabel` answers 500 instead of 400 | low | — | S |
| 17 | G-015 | Project-default pickers: no app unit test; a stale known-limitations line still says they are missing | low | — | S |
| 18 | G-016 | No UI test that a viewer sees the Changes tab | low | — | S |
| 19 | G-017 | Member empty state: untested, and the Projects page points members to a button they don't have | low | — | S |
| 20 | G-019 | The project's Activity tab names only the entity type, not the subject | low | — | S |
| 21 | G-020 | Two primary buttons on the Models page | low | — | S |
| 22 | G-021 | One hard-coded colour left in the viewer | low | — | S |
| 23 | G-022 | Imperial output: no scenario test of the project unit system through the worker | low | — | S |
| 24 | G-023 | Help menu, support contact and checkout-error link: no e2e test | low | — | S |
| 25 | G-024 | Shared viewer/sheet filter bar: the planned e2e-java spec is missing | low | — | S |
| 26 | G-025 | A second debounce implementation remains | low | — | S |
| 27 | G-026 | Ten consecutive green accessibility sweeps never recorded | low | — | S |
| 28 | G-028 | TF-159 ×10 acceptance run never done | low | — | S |
| 29 | G-029 | Building measures: S07 and S09 floor areas not checked against an independent hand outline | low | — | S |
| 30 | G-030 | Walls the dictionary resolves to `wall.internal` are coded "Z.99 To be classified" in ACME | low | — | S |
| 31 | G-031 | The engine CLI prints a Python traceback for a truncated or non-IFC file | low | — | S |
| 32 | G-032 | Unit-check message reads "the quantity is a area" | low | — | S |
| 33 | G-033 | Parse CPU (B-23): vectorised hull and cached property reads neither done nor declined | low | — | S |
| 34 | G-034 | CI's compare-baseline subset doesn't run the engine invariants strictly | low | — | S |
| 35 | G-035 | The stale-edit question says "Its elements feed no line yet" | low | — | S |
| 36 | G-036 | The engine CLI writes Excel only (no CSV, PDF, dimension sheet or IFC cost schedule) | low | — | S |
| 37 | G-038 | Revit placeholder fire ratings ("FireRating") printed in client item texts | low | — | S |
| 38 | G-039 | A detached doc comment drops `plausibility`'s description from the resolution-settings schema | low | — | S |
| 39 | G-040 | An ASCII "m3" in a preset setting label shown to clients | low | — | S |
| 40 | G-041 | The one-line BoQ header truncates the run figures at 1440 px | low | — | S |
| 41 | G-042 | The Models page overflows at 390 px (423 px wide) | low | — | S |
| 42 | G-043 | Wizard step 2 may show another code's item text until the preview reruns (unconfirmed) | low | — | S |
| 43 | G-044 | Stale docs: Keycloak in pilot.md, wordmark note, roadmap "Later", known-limitations lines, PROGRESS hashes | low | — | S |
| 44 | G-045 | A `TODO(owner)` left in the marketing page | low | — | S |
| 45 | G-046 | Wall-clock assertions in the unit suites fail on a loaded machine | low | — | S |
| 46 | G-018 | Tooltips: hint-type `title=` attributes remain and no test covers the Tooltip (C-52, C-58b) | low | — | M |
| 47 | G-037 | No CI job builds the core without the pricing module or runs the module suite | low | — | M |
| 48 | G-027 | Seven nightly API-budget runs not yet observed and recorded | low | — | S |
| 49 | G-047 | Edits import reads a position Ref with a regex built from the workbook's separator (quadratic per cell) | medium | — | S |
| 50 | G-048 | An org on a private plan sees its plan id as the plan's name and no card with its own terms | medium | — | S |
| 51 | G-049 | Decisions table: the header's columns don't line up with the rows', and "Decided" overflows into "Note" | low | — | S |
| 52 | G-101 | F02's status block still says the project's unit system has no effect | low | — | S |
| 53 | G-102 | The shell's top bar is 4 px wider than a 360 px screen (the account menu) | low | — | S |
| 54 | G-103 | The dashboard's Projects heading row is 14 px wider than a 320 px screen | low | — | S |
| 55 | G-104 | Building floor areas count site pads, piles, reference levels and landscape walls (S07 677 m2 for 346, S09 226 for 86) | medium | — | M |
| 56 | G-050 | With terrain measured by area, A-07 still asks whether a Revit pad the terrain item measures is a slab | low | — | S |
| 57 | G-051 | The engine's dependencies aren't pinned: a rebuild picks up new geometry-library releases and moves results | medium | — | S |
| 58 | G-052 | Server-grouped sheet at 50,000 lines: the groups, a search and a group's lines take 2-3 s (each read decompresses every line's JSON) | medium | G-004 | L |
| 59 | G-105 | Once a project answers a question the firm's settings answered, the next run still lists it under "Answered by your firm's resolution settings" with the firm's sentence | low | — | S |
| 60 | G-106 | S06's parse bills 3.2x the CPU seconds at the default kernel threads (every CPU) for 2x the speed; no decision weighs CPU against time | low | — | S |
| 61 | G-107 | 50,000-line run ingestion stalls for about 100 s in one of several nightly runs (98,981 ms on 11-27, 111,625 ms on 12-04, all in indexing); the median gate hides it | medium | — | M |
| 62 | G-055 | The 4,000-line sheet's first row went from 2.2–2.7 s to 3.6–3.8 s on the nightly between `487a20c9` and `25840e6c`, against its 4 s gate | medium | — | M |
| 63 | G-108 | The native harness's app port is fixed at 3100: two harnesses can't run side by side | low | — | S |
| 64 | G-056 | On Windows the queue worker stalls after a job's child fails to start (WinError 5): later jobs stay queued and the local shared scenarios time out | low | — | S |
| 65 | G-120 | The D-45 cancel test never held its parse: a fork-server child doesn't see the variable the test set, and the Duplex parse beat the 3 s cancel on 4-vCPU runners | high | — | S |
| 66 | G-057 | Saving a manual line in the server-grouped sheet (above 20,000 lines) turns the page into "Not found": the sheet opens the new line's detail, which the run doesn't have yet (404) | medium | — | S |
| 67 | G-109 | 200k-element viewer without a GPU: recolouring and orbiting hold the page 1.5–3.4 s a frame (4x MSAA and the edge outlines rasterised in software) | medium | — | M |
| 68 | G-110 | Engine read-back timing gate (50 ms of `process_time`) flakes on Windows: the clock ticks 15.6 ms and a loaded machine adds ticks | low | — | S |
| 69 | G-121 | Product docs contradict the code: the pricing module "not built", S39's route, F09's Changes tab and in-review editing, F10's and F19's status, outcomes O1 and O9, S01's checksum | low | — | S |
| 70 | G-058 | Opening a line of a fresh 50,000-line run takes 43 s: two `GET /lines/by-key` reads of the nightly's 50,000-line run took 43,259 and 43,983 ms, a third 49 ms | medium | — | M |
| 71 | G-059 | Indexing a 50,000-line run of real (Duplex-shaped) lines takes 33–43 s, four to nine times the 10 s target the synthetic ingestion meets | medium | — | M |
| 72 | G-060 | A run line's trace is stored twice (its JSON and its view) and sent whole with every line of a `/lines` page: 480 MB written for a 50,000-line Duplex run, 6 MB read for 4,000 lines | low | — | L |
| 73 | G-061 | The browser smoke's C-30 test failed on its first navigation (`page.goto /onboarding`: `net::ERR_ABORTED`) in main's CI run 47468605346, and a rerun passed: an unexplained flake, not retried because it is not a timeout | low | — | S |
| 74 | G-062 | CI and the deploy fetch Maven dependencies from Maven Central with too little retry: three red runs on 2026-12-05 were its `429 Too Many Requests`, each green on a rerun | low | — | S |

G-027 is last because it waits for seven nightly runs to exist; mark it `blocked` with that reason if they have not run yet.

## 7. Final verification

Run on 2026-12-05 on the final state: origin/main `3bc4df3f` (batch 7: G-058, G-059, the dependency PRs) plus the
last batch (the unused `concurrently` removed, G-060 with V61), checked as `0c947b03`; then rebased onto
`5abe5484` (Dependabot #11, `tailwind-merge` 3.7.3, merged after green CI) and the app checks rerun. No check
economy: every check ran in full, on Windows, in the batch worktree.

| Check | Result |
|---|---|
| `npm run test` (typecheck, lint, app unit tests, engine tests incl. the Duplex acceptance) | green: app 816 passed (154 files), engine 1,006 passed, 4 skipped; again green after the rebase onto #11 |
| `npm run build:app`, `bundle:check` | green: 61 routes within budget, largest 372 KiB gzipped; again green after the rebase |
| `mvn verify` with the CI variables (queue, resilience, shared scenarios, browser smoke; harness port 3400, time factor 2) | green: 256 tests, 0 failures, 2 skipped (55 min); browser smoke 85/85 (22 min) |
| `compare-baseline`, engine layer | 0 differences (34 runs, fresh parses) |
| `compare-baseline`, stack layer (`npm run local:up` from the final code, V60 and V61 applied) | 0 differences (16 runs) |
| `verify-quantities --strict` | 36 OK, 2 KNOWN (S07's terrace slab #64549, as recorded) |
| Last CI run on `main` | green: run 47455288329 for `5abe5484` (#11), deployed to booqlet.com; batch 7's run 47451542691 green and deployed |

Batch 7's first `mvn verify` failed 78 browser tests because Playwright 1.65.2 (Dependabot #9) wanted a Chromium
build the machine did not have; `npx playwright install chromium` and a rerun of the browser smoke were green
(85/85). Its CI run's "Shared scenarios against Java (1 of 2)" failed on a Maven Central 429 for Spring Boot's
parent POM (the `pom.xml` change missed the Maven cache); a rerun of the failed job was green and deployed.

**Nightly 47415666574** (started by hand on `319cd768`, 2026-12-04): green, every job. UI job at 50,000 lines:
the change report's first lines 1,433 ms (2 s), the server-grouped first rows 1,073 ms, a group's tick 195 ms and a
search 375 ms (2 s each; G-006, G-052, G-053, G-057); the 4,000-line first row 2,809 ms (4 s; G-055), the Duplex
change report 556 ms (3 s; G-005), search typing 0 ms long tasks; the 200,000-element viewer ready in 8,237 ms
(60 s), a pick 36 ms (100 ms), recolour and orbit 0 ms long tasks (250 ms; G-109). API job: every read's p95
36–213 ms (300/500 ms); 50,000-line ingestion 4,707 ms median, 4,799 ms slowest [4707, 4799, 4603] (15 s / 30 s;
G-107 with V59). The LibreOffice workbook test (G-038) passed in CI runs 47387646859 and 47412281166. Its access
log showed the 43 s line reads that became G-058, and the Duplex-shaped ingestion behind them G-059 and G-060.

**Left to CI** (read on the next nightlies): G-058's line reads in the access log (under 1 s), G-059's and G-060's
Duplex-shaped ingestion gate (median 30 s, slowest 60 s; D311) with no view written, and G-055's first row.

**Open:** none. G-061 (low, found after this section was written: the browser smoke's C-30 aborted on its
first navigation in main's CI run 47468605346) is fixed: the test now leaves the app before it switches sessions. G-062 (low, found then: Maven Central's
`429 Too Many Requests` failed three runs on 2026-12-05, each green on a rerun) is fixed: Maven retries a 429 longer.

**Blocked:**
- **G-027:** waits for seven nightly API jobs with the ingestion median to exist (about 2026-12-07).
- **G-055:** the first row is back under its gate (2,809 ms) but its acceptance asks for ≤ 2.8 s three nights
  running: waits for the nightlies of 12-05 to 12-07.

**Added during this run:** G-055, G-056, G-057, G-058, G-059, G-060, G-107, G-108, G-109, G-110, G-120, G-121.

**Dependency PRs** (owner's request, D312): #10 and #9 merged on green CI; #2 replaced by a commit carrying its fix
(DEC-390); #12 and #13 replaced by removing the unused `concurrently` and ignoring `reportlab` majors; #11 merged; the
majors #3, #5, #6, #7 and #8 closed, ignored in `.github/dependabot.yml`, and planned as roadmap item 16. No PR is open.
