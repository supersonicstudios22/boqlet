# QA results · PRJ · Projects, models and IFC inputs

Agent: wave 1, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-050 | Create a project with prefilled presets; list, filter, search | pass | `scripts/QA-S-050-create-project.mjs` (23/23); `screenshots/QA-S-050-new-project.png`, `QA-S-050-overview.png`, `QA-S-050-search.png`; `evidence/QA-S-050-create-project.json` | — | The project level has no breadcrumb trail; the name is in the header, the tab title and the list |
| QA-S-051 | The sample project | pass | `scripts/QA-S-051-sample-project.mjs` (15/15); `screenshots/QA-S-051-dashboard.png`, `QA-S-051-decisions.png`; `evidence/QA-S-051-sample.json` | — | |
| QA-S-052 | Project settings: edit, default presets, newer-version badge | pass | `scripts/QA-S-052-project-settings.mjs` (21/21); `screenshots/QA-S-052-badge.png`, `QA-S-052-estimator.png`; `evidence/QA-S-052-settings.json` | — | The general form has no description field (ProjectUpdate has none); name, code, client, units tested instead |
| QA-S-053 | Project members: one, bulk, copy, remove several, keep a lead | pass | `scripts/QA-S-053-project-members.mjs` (29/29); `screenshots/QA-S-053-members.png`, `QA-S-053-last-lead.png`; `evidence/QA-S-053-members.json` | — | bulk with `userIds` needs `role` (400 "Choose the role…"); copying from a project the lead can't see is 404; an unknown user id answers 409 `not_org_member` |
| QA-S-054 | Project overview and activity | pass | `scripts/QA-S-054-overview-activity.mjs` (24/24); `screenshots/QA-S-054-overview.png`, `QA-S-054-activity-lead.png`, `QA-S-054-activity-approver.png`, `QA-S-054-activity-estimator.png` | — | CSV rows equal the filtered rows (by action) for lead and approver; the estimator has no Activity tab, the page by URL says "Only leads and approvers…", API 403 |
| QA-S-055 | Upload S05 through the drop zone: version lifecycle to ready | fail | `scripts/QA-S-055-drop-zone-upload.mjs` (17/18); `screenshots/QA-S-055-empty.png`, `QA-S-055-models-ready.png`, `QA-S-055-check-viewer.png`, `QA-S-055-version.png`; `evidence/QA-S-055-drop-zone.json` | PRJ-2 | A real drop event with a File. Statuses seen: awaiting_upload → queued → processing → ready; the page showed Uploading 0–100 %, "Uploaded; processing starts", "Queued · Waiting to start…"; 873 s to ready under load (6.4 s of processing); notification `model_version.ready`; one `parse` usage event; discipline detected architecture; plain class names; 7 checks, "Show in 3D" opens the viewer. The names preview reads "79 names, 79 not resolved" (PRJ-2) |
| QA-S-056 | Every public sample through the stack (IFC2x3, IFC4, IFC4.3) | fail | `scripts/QA-S-056-public-samples.mjs` S01,S02,S03,S04,S05,S09,S11,S12 (59/62 before the S04 check was relaxed); `screenshots/QA-S-056-S0x-version.png`; `evidence/QA-S-056-samples-S01-S02-S03-S04-S05-S09-S11-S12.json` | PRJ-1 | All eight parse, run status as baseline, **0 line differences** against `baseline/stack/*-default`. S04 reports `IFC4X3` for its `IFC4X3_ADD2` header (schema family, accepted). Parse wait under load: S01 110 s, S02 106 s, S11 206 s, S12 435 s (engine time 0.2–9 s). **Not run (queue): S06, S07, S08, S10** — run `node docs/review/qa/scripts/QA-S-056-public-samples.mjs S06,S07,S08` one at a time when the queue is quiet; S10 is covered by QA-S-066's script |
| QA-S-057 | Duplicate upload: same file again reuses the parse | pass | `scripts/QA-S-057-duplicate-upload.mjs` (17/17); `screenshots/QA-S-057-identical.png`; `evidence/QA-S-057-duplicate.json` | — | S03 used for a clean first parse (every org's sample is the Duplex S05, so S05 is ready at once in any org: checked too). v2 ready 0.6 s after complete, no job, artifacts shared, "identical to v1"; a copy in another project is v1 there; one parse usage event only; v1 in use can't be deleted (409), next upload is v3 |
| QA-S-058 | Malformed and wrong inputs: S13, S14, E01–E05, E08, E09 | blocked | `scripts/QA-S-058-malformed-inputs.mjs` (20/20 before the stall) | PRJ-6 | The run died on a `500` from `POST /projects/{id}/models` during the API stall (PRJ-6). Rerun. Expected finding to confirm: the version page shows the generic "The file is cut short…" instead of the API's line/byte message (A-32, `version-status.tsx:60`) |
| QA-S-059 | Retry a failed version | pass | `scripts/QA-S-059-retry.mjs` (12/12); `screenshots/QA-S-059-s13-no-retry.png`, `QA-S-059-cancelled.png`; `evidence/QA-S-059-retry.json` | — | The code retries only a failure marked retryable (TF-020): S13 (`truncated_file`, `retryable: false`) gets no Retry button and `409 invalid_transition` ("Only a failed version with a retryable error can be retried.", `details.state: failed`) instead of the plan's "failed → queued → failed again" (state-machines.md line 17 still says "failed → queued: retry (same file)" without the condition: a doc to align). A retryable failure (a cancelled parse) retries from its page: failed → queued → ready, same number. Retry of a ready version: 409 naming `ready` |
| QA-S-060 | Cancel a parse while queued and while processing | fail | `scripts/QA-S-060-cancel-parse.mjs` (13/14); `screenshots/QA-S-060-queued.png`, `QA-S-060-cancelled-queued.png`; `evidence/QA-S-060-cancel.json` | PRJ-3 | S06 stood in for S10 (as the area notes allow): it reached processing after 603 s in the shared queue and stopped 1.1 s after the cancel. API side all as expected |
| QA-S-061 | Upload that is never completed (24 h) | blocked | `scripts/QA-S-061-upload-expiry.mjs` (10/10, then the sweep wait died on a 500 during PRJ-6) | PRJ-6 | renew → fresh URLs; after `created_at` 25 h back renew `409 upload_expired`; `complete` answers 200 with the failed version (`upload_expired`, nothing queued, audited; `Models.java:238`, deliberate; the plan said 409); retry 409; renew on ready `409 upload_not_awaited`. After 8 min the abandoned upload was still `awaiting_upload` (15-min maintenance tick); rerun for the sweep |
| QA-S-062 | Version notes, archive, delete; version in use | fail | `scripts/QA-S-062-version-notes-archive-delete.mjs` (18/21, a run started before the script's field-name fix); `screenshots/QA-S-062-note.png`, `QA-S-062-model-page.png`, `QA-S-062-picker.png` | — (to confirm) | Pass: note saved from the version page (4,000 max; 4,001 → 400; viewer 403), v2 deleted (soft, number not reused: next is v4), v1 in use → `409 version_in_use` with `details.usedBy`, archived v1 says so on its page, archiving the latest → `409 version_latest`, audited. Fail 1 ("BoQ keeps v1") was my script's old field name (`versionId` vs `modelVersionId`, fixed). **To confirm on a rerun:** the BoQ Setup page's version select listed "v4 (latest), v3, v2, v1" after v2 was deleted and v1 archived (`screenshots/QA-S-062-picker.png`): either the picker offers a deleted and an archived version (a bug, E-26) or the check read another select; and a console "Failed to load resource" on v1's version page |
| QA-S-063 | Model settings, discipline, scope rules and scope preview | blocked | `scripts/QA-S-063-model-settings-scope.mjs` (first run 18/20; fixed rerun still waiting at hand-back); `screenshots/QA-S-063-scope-dialog.png`, `QA-S-063-viewer.png` | — | First run: rename, federation discipline, `400 invalid_discipline` with `details.allowed`, the dialog counts "Selects 61 elements: IfcFurnishingElement 61", scope saved, schema-breaking scope `400 invalid_scope`, viewer has no controls / 403. Its 2 failures were my test (a property path like `nonsense.field` is a valid selector); the rerun uses an expression cut short. S05 stood in for S07 |
| QA-S-064 | Remove (archive) a model | blocked | `scripts/QA-S-064-remove-model.mjs` (ended without a result during the API stall) | PRJ-6 | queue; rerun the script |
| QA-S-065 | Names preview on the version page | blocked | `scripts/QA-S-065-066-s10-large-file.mjs` (written, not run) | PRJ-2 | Not run: S10 needs the queue quiet. PRJ-2 (names preview ignores the project's dictionaries) will make its "Dutch seed resolves more names" check fail |
| QA-S-066 | Large file S10 (65.1 MB) | blocked | `scripts/QA-S-065-066-s10-large-file.mjs` (written, not run) | — | Not run: the shared engine queue held 90–120 jobs all session; run it alone at the end (Free 402 check, Team upload via the file chooser, timings, `stack/S10-default` and `engine/S10-nl` line diffs) |
| QA-S-067 | File and data names: long, Unicode, Serbian | fail | `scripts/QA-S-067-names-unicode.mjs` (16 pass, 4 fail; then died on a `500` during the API stall PRJ-6; rerun for E10/S11/S15); `screenshots/QA-S-067-long-names.png`, `QA-S-067-models-list.png`, `QA-S-067-e06-version.png` | PRJ-6, PRJ-4, PRJ-5 | Pass: Serbian project name exact in the "added to a project" email (RFC 2047 UTF-8); 200/255-character names (ASCII and Cyrillic, 510 bytes) accepted and kept; 256, empty and `../../etc/passwd.ifc` → 400 `invalid_body` (generic "Invalid request body.", no 5xx). E06 dropped → model and file name exact. The "BoQ on E06" failure was my script (wrong field name, fixed); the E10/S11/S15 part was still running |
| QA-S-068 | Missing quantity sets, elements without materials, odd units | blocked | `scripts/QA-S-068-units-quantity-sets.mjs` (died on a `500` during the API stall; rerun, incl. S16) | PRJ-6 | First result: S03's wall line mixes `geometry` and `reported` inputs (S03 has some quantities), so the "no quantity set" check needs S04 or a line with geometry-only inputs; not a product bug yet. Imperial S05 and S16 (unit-scale error, public sample added by the orchestrator) parts still waiting on the queue |

## Bugs

### PRJ-1 · The version page names no authoring tool for a file whose header names it but has no IfcApplication (S02)
- **Severity:** low
- **Role:** estimator (any role that opens a version page)
- **Scenario:** QA-S-056
- **Related gap:** —
- **Steps to reproduce:** 1. Upload S02 (`S02-column-straight-rectangle-tessellation.ifc`, header `FILE_NAME(…,'Constructivity 0.9.8.1','Constructivity - Constructivity - 0.9.8.1','')`, no IfcApplication). 2. Open its version page.
- **Script:** `docs/review/qa/scripts/QA-S-056-public-samples.mjs` (checks "S02 names its authoring tool", "S02 version page shows the authoring tool")
- **Expected:** each version page shows its schema and authoring tool (the plan); the header's originating system is a tool name.
- **Actual:** `summary.authoringApp` is absent, so the page has no "Authoring tool" field (S01, S03–S05, S09, S11, S12 show theirs; S12's reads "Not Defined"). The review baseline has the same gap (`model-summary-S02.json.gz`: no `authoringApp`).
- **Evidence:** `evidence/QA-S-056-samples-S01-S02-S03-S04-S05-S09-S11-S12.json` (`S02.authoringApp: null`); `screenshots/QA-S-056-S02-version.png` (File, Discipline, Size, Schema, Uploaded, Processing time; no tool).
- **Suspected cause:** `engine/ifc_boq/service.py:56` takes `authoringApp` only from `header.authoringApp.fullName` (IfcApplication); the parser also stores `header.originatingSystem` (`engine/ifc_boq/parse.py:753`) and `engine/ifc_boq/corpus.py:81` already falls back to it.
- **Suggested fix:** `"authoringApp": (h.get("authoringApp") or {}).get("fullName") or h.get("originatingSystem")` in `model_summary`.
- **Regression test:** an engine test in `engine/tests/` that the model summary of S02 (or a header-only fixture) carries the originating system as `authoringApp`.

### PRJ-2 · The names preview ignores the project's dictionaries: every name reads "not resolved"
- **Severity:** medium
- **Role:** everyone who opens a version page (estimator, lead, viewer)
- **Scenario:** QA-S-055, QA-S-065 (also QA-S-063's scope preview by name)
- **Related gap:** —
- **Steps to reproduce:** 1. In an English org, a project whose default dictionaries are the global seed; upload S05 (the Duplex). 2. Version page → "Names in the model" → Show names. 3. Or `POST /model-versions/{id}/names` with `{}`.
- **Script:** `docs/review/qa/scripts/QA-S-055-drop-zone-upload.mjs` (check "the names preview resolves names with the project's dictionaries"); `QA-S-065-066-s10-large-file.mjs` ("adding the Dutch seed resolves more names")
- **Expected:** "left out: the project's defaults and its project dictionary" (openapi `namesInModel`, `previewModelScope`): the Duplex's names resolve as the global seed resolves them (47 of 78), so the preview shows which names a run will ask about.
- **Actual:** with `{}` the answer resolves none: "79 names, 79 not resolved"; with `{"dictionaryVersionIds": [<global seed>]}` 78 names, 32 not resolved. The page sends `{}`, so it tells the user every name will be a question.
- **Evidence:** API on the QA-S-055 version: `default 79 names / 79 unresolved; global 78 / 32` (each name `"method":"none","term":null` without dictionaries); `screenshots/QA-S-055-version.png`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/model/Models.java:410` falls back to the project's dictionaries only when `requested == null`, but the generated `NamesInModelRequest` (and `ScopePreviewRequest`) initialise `dictionaryVersionIds = new ArrayList<>()` (`target/generated-sources/.../NamesInModelRequest.java:28`), so an omitted field arrives as an empty list and no dictionary is applied.
- **Suggested fix:** treat an empty list as "left out" (`if (ids == null || ids.isEmpty())`), or mark the field nullable / `containerDefaultToNull` in the generator config.
- **Regression test:** a Java test in `services/api/src/test/java/.../model/` that `POST /model-versions/{id}/names` with `{}` resolves with the project's default dictionaries (same answer as naming them), and the same for `scope-preview`.


### PRJ-3 · A queued or processing parse can't be cancelled in the app (API only)
- **Severity:** medium
- **Role:** estimator, lead (`editModels`)
- **Scenario:** QA-S-060
- **Related gap:** —
- **Steps to reproduce:** 1. Upload a file while the engine queue is busy (or a large one, S06/S10). 2. Open the version page (or the Models page) while it is queued or processing.
- **Script:** `docs/review/qa/scripts/QA-S-060-cancel-parse.mjs` (check "the version page offers Cancel while queued")
- **Expected:** the person who uploaded the wrong (or a 65 MB) file can stop it: `POST /jobs/{id}/cancel` exists for parses (F03 "API": `POST /jobs/{jobId}/cancel`; D-45 terminates the parse process), and the plan's QA-S-060 cancels from the UI.
- **Actual:** the version page shows only the progress rule ("Waiting to start…", stages) while queued or processing: no Cancel button; the Models page neither; a queued or processing version can't be deleted either (`409 invalid_transition`). The only cancel in the app is a BoQ run's (`apps/app/src/features/boqs/boq-header.tsx:67`). Over the API the cancel works well: queued → failed `cancelled` with no minutes; processing (S06) → failed `cancelled` 1.1 s after the request; both jobs `cancelled` and audited `job.cancelled`; Retry is then offered (cancelled is retryable).
- **Evidence:** `screenshots/QA-S-060-queued.png`; `evidence/QA-S-060-cancel.json`; script output 13/14.
- **Suspected cause:** `apps/app/src/features/models/version-status.tsx:50` renders only the `DimensionRule` for `queued`/`processing`; no mutation calls `/jobs/{jobId}/cancel` for `version.parseJobId`. screens.md S10 lists "retry, show in 3D" only.
- **Suggested fix:** a "Cancel processing" button beside the progress rule for `editModels` (the version's `parseJobId`), with the same confirm as a run's cancel; also on the Models page row's attempt.
- **Regression test:** an e2e-java spec (or a component test of `version-status.tsx`) that a queued version shows Cancel and that it ends `failed` / `cancelled`.

### PRJ-4 · A long file name isn't truncated in the model's versions table: the other columns go off screen
- **Severity:** low
- **Role:** everyone who opens a model page
- **Scenario:** QA-S-067
- **Related gap:** —
- **Steps to reproduce:** 1. Upload a version with a 200–255-character file name (E07, or `fileName` of 255 characters over the API). 2. Open the model page.
- **Script:** `docs/review/qa/scripts/QA-S-067-names-unicode.mjs` (checks "the model page shows the 255-character name with the full name on hover (title)", "the 255-character name is truncated on screen")
- **Expected:** the name truncated with the full name on hover (the plan; the version page already does this: "S11-ios-1948-wall-wrong-ge…").
- **Actual:** the whole name is printed on one line; at 1440 px the File column fills the table and Uploaded, By, Status, Used by and Elements are pushed out of view; no `title`.
- **Evidence:** `screenshots/QA-S-067-long-names.png`.
- **Suspected cause:** `apps/app/app/(app)/[org]/projects/[projectId]/models/[modelId]/page.tsx:122` renders `<span>{v.fileName}</span>` without `truncate`/`max-w`/`title` (the note under it has them).
- **Suggested fix:** `<span className="block max-w-md truncate" title={v.fileName}>`; the same for the Models list's attempt line if it shows the name.
- **Regression test:** a component test of the versions table (a 255-character name renders truncated with a `title`), or an e2e-java visual check.

### PRJ-5 · The project activity CSV's file name drops every non-ASCII letter of the project name
- **Severity:** low
- **Role:** lead, approver (who see Activity), org owner/admin
- **Scenario:** QA-S-067 (export names)
- **Related gap:** —
- **Steps to reproduce:** 1. A project named "Projekat Čačak — Ђурђевдан šđžćč" (no code). 2. Activity → Download CSV.
- **Script:** `docs/review/qa/scripts/QA-S-067-names-unicode.mjs` (check "the activity CSV's file name keeps the Serbian project name")
- **Expected:** the name kept in export file names (the plan; the Excel export keeps it: the server's `BoqExports.safe` keeps `\p{L}`).
- **Actual:** `Projekat-a-ak-_audit.csv`: Č, Ђурђевдан and šđžćč are each replaced by `-`; a project named only in Cyrillic gets `-_audit.csv`.
- **Evidence:** script output; the Excel export of the same project is `Projekat_Čačak_Ђурђевдан_šđžćč_…xlsx` (see QA-S-067's evidence).
- **Suspected cause:** `apps/app/app/(app)/[org]/projects/[projectId]/activity/page.tsx:12` sanitises with `/[^\w.-]+/g`; JavaScript's `\w` is ASCII-only.
- **Suggested fix:** `/[^\p{L}\p{N}_.-]+/gu`, as the server does; check the org audit page's file name too.
- **Regression test:** a unit test of the file-name helper with a Serbian Cyrillic and Latin name (app unit tests).

### PRJ-6 · Under the QA run's load the API stalled for ~3 minutes: every request waited 30 s and answered 500 (connection pool exhausted behind an advisory lock)
- **Severity:** high
- **Role:** everyone (sign-in, upload, run, sheet)
- **Scenario:** seen during QA-S-058, QA-S-061, QA-S-067, QA-S-068 (07:52–07:56 UTC); belongs with ROB
- **Related gap:** —
- **Steps to reproduce:** not deterministic: eight QA agents at once against the local stack (≈100 queued parses, BoQ runs, presence and sheet calls). Watch `pg_stat_activity` and the API log.
- **Script:** none of mine reproduces it on demand; the four scripts above died on `500 internal` from `GET /model-versions/{id}`, `POST /projects/{id}/models`, `POST /projects/{id}/boqs`.
- **Expected:** a slow request slows itself, not the whole API; no 500 on main flows.
- **Actual:** 60 `500`s in 07:54–07:55, each after 30,001 ms (`GET /plans` also 500 in 30.2 s); `CannotGetJdbcConnectionException … HikariPool-1 - Connection is not available, request timed out after 30000ms (total=10, active=10, idle=0, waiting=24)`. In PostgreSQL one API session sat **idle in transaction for 2.5 min holding an advisory lock** (its last statement `SELECT e.*, u.name AS author FROM manual_items e … WHERE e.boq_id = $1`), while nine others waited on advisory/transaction locks (`boq_event(…)`, `INSERT INTO audit_events`, `UPDATE jobs SET progress/heartbeat_at`, `UPDATE sessions SET status = 'replaced'`, `SELECT … FROM orgs … FOR NO KEY UPDATE`). It cleared by itself around 07:57 (`/plans` 200 in 0.3 s).
- **Evidence:** API log excerpt above (`docker compose logs api --since` 07:50); `pg_stat_activity` / `pg_locks` rows quoted.
- **Suspected cause:** a transaction that takes an advisory lock (BoQ events, `pg_advisory_xact_lock`) and then needs a second pooled connection (or waits on something outside the database) while all ten connections belong to threads waiting for that lock: a pool deadlock that only the 30 s timeout breaks. Candidates: the BoQ-inputs read path around `services/api/src/main/java/com/boqlet/api/boq/BoqInputs.java` (manual items) inside a transaction that also writes `boq_event`.
- **Suggested fix:** find the code path that holds a transaction (and its advisory lock) across a second connection or a remote call; keep advisory-locked sections short and single-connection; consider a larger pool than 10 and `idle_in_transaction_session_timeout`.
- **Regression test:** a Java concurrency test (`services/api/src/test/...`) that runs N> pool-size concurrent BoQ edits / presence / runs on one BoQ and asserts no request exceeds a few seconds; ROB's load scenario.

## Notes

- **Queue load.** Every new org enqueues its sample Duplex parse at the same priority as uploads; with all wave-1 agents making orgs the shared engine queue stayed at 90–120 queued parses (07:15–09:00 UTC), so a 5 KB file waited 2–15 min. All parse times above are "under load"; the engine's own processing time is on each version page (0.2–9 s for S01–S12). Scenarios marked blocked were still waiting at hand-back; their scripts are complete and runnable (`node docs/review/qa/scripts/QA-S-0xx-….mjs`), and the helpers wait up to 45 min (`QA-S-PRJ-lib.mjs`, `LONG`). Observation for ROB: sample-project parses could run at a lower priority than customer uploads.
- **Plan vs code (not bugs):** `complete` after 24 h answers 200 with the failed version (QA-S-061); retry only for retryable failures (QA-S-059, state-machines.md line 17 to align); a bulk add with `userIds` needs `role` (QA-S-053); S04's schema shows as `IFC4X3`.
- **Helpers:** `docs/review/qa/scripts/QA-S-PRJ-lib.mjs` (Team org, invite-and-accept, baseline line diffs as `compare_baseline.py`, run export with openpyxl). Downloads go to `docs/review/_scratch/qa-prj/` (git-ignored).
- No platform settings changed.
