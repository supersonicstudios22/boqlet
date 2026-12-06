# QA results · PRJ · Projects, models and IFC inputs

Agent: wave 1, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.
Rerun: wave 2 rerun agent, 2026-12-06 08:30–12:30 UTC (queue empty or nearly so): QA-S-056 (S06–S08), 058, 061–068.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-050 | Create a project with prefilled presets; list, filter, search | pass | `scripts/QA-S-050-create-project.mjs` (23/23); `screenshots/QA-S-050-new-project.png`, `QA-S-050-overview.png`, `QA-S-050-search.png`; `evidence/QA-S-050-create-project.json` | — | The project level has no breadcrumb trail; the name is in the header, the tab title and the list |
| QA-S-051 | The sample project | pass | `scripts/QA-S-051-sample-project.mjs` (15/15); `screenshots/QA-S-051-dashboard.png`, `QA-S-051-decisions.png`; `evidence/QA-S-051-sample.json` | — | |
| QA-S-052 | Project settings: edit, default presets, newer-version badge | pass | `scripts/QA-S-052-project-settings.mjs` (21/21); `screenshots/QA-S-052-badge.png`, `QA-S-052-estimator.png`; `evidence/QA-S-052-settings.json` | — | The general form has no description field (ProjectUpdate has none); name, code, client, units tested instead |
| QA-S-053 | Project members: one, bulk, copy, remove several, keep a lead | pass | `scripts/QA-S-053-project-members.mjs` (29/29); `screenshots/QA-S-053-members.png`, `QA-S-053-last-lead.png`; `evidence/QA-S-053-members.json` | — | bulk with `userIds` needs `role` (400 "Choose the role…"); copying from a project the lead can't see is 404; an unknown user id answers 409 `not_org_member` |
| QA-S-054 | Project overview and activity | pass | `scripts/QA-S-054-overview-activity.mjs` (24/24); `screenshots/QA-S-054-overview.png`, `QA-S-054-activity-lead.png`, `QA-S-054-activity-approver.png`, `QA-S-054-activity-estimator.png` | — | CSV rows equal the filtered rows (by action) for lead and approver; the estimator has no Activity tab, the page by URL says "Only leads and approvers…", API 403 |
| QA-S-055 | Upload S05 through the drop zone: version lifecycle to ready | fail | `scripts/QA-S-055-drop-zone-upload.mjs` (17/18); `screenshots/QA-S-055-empty.png`, `QA-S-055-models-ready.png`, `QA-S-055-check-viewer.png`, `QA-S-055-version.png`; `evidence/QA-S-055-drop-zone.json` | PRJ-2 | A real drop event with a File. Statuses seen: awaiting_upload → queued → processing → ready; the page showed Uploading 0–100 %, "Uploaded; processing starts", "Queued · Waiting to start…"; 873 s to ready under load (6.4 s of processing); notification `model_version.ready`; one `parse` usage event; discipline detected architecture; plain class names; 7 checks, "Show in 3D" opens the viewer. The names preview reads "79 names, 79 not resolved" (PRJ-2) |
| QA-S-056 | Every public sample through the stack (IFC2x3, IFC4, IFC4.3) | fail | `scripts/QA-S-056-public-samples.mjs` S01,S02,S03,S04,S05,S09,S11,S12 (59/62 before the S04 check was relaxed); `screenshots/QA-S-056-S0x-version.png`; `evidence/QA-S-056-samples-S01-S02-S03-S04-S05-S09-S11-S12.json` | PRJ-1 | All eight parse, run status as baseline, **0 line differences** against `baseline/stack/*-default`. S04 reports `IFC4X3` for its `IFC4X3_ADD2` header (schema family, accepted). Parse wait under load: S01 110 s, S02 106 s, S11 206 s, S12 435 s (engine time 0.2–9 s). **Rerun S06, S07, S08:** 15/15 (`evidence/QA-S-056-samples-S06-S07-S08.json`): all ready (parse 90 s, 71 s, 42 s with other agents' jobs alongside), schemas IFC2X3 / IFC4 / IFC4, authoring tools Revit MEP 2011 / Revit 2021 (ENU) ×2, run status as baseline (complete, needs_input, needs_input), **0 line differences** against `stack/S06-default` (19 lines), `S07-default` (48), `S08-default` (40). S10 is covered by QA-S-066 (0 differences) |
| QA-S-057 | Duplicate upload: same file again reuses the parse | pass | `scripts/QA-S-057-duplicate-upload.mjs` (17/17); `screenshots/QA-S-057-identical.png`; `evidence/QA-S-057-duplicate.json` | — | S03 used for a clean first parse (every org's sample is the Duplex S05, so S05 is ready at once in any org: checked too). v2 ready 0.6 s after complete, no job, artifacts shared, "identical to v1"; a copy in another project is v1 there; one parse usage event only; v1 in use can't be deleted (409), next upload is v3 |
| QA-S-058 | Malformed and wrong inputs: S13, S14, E01–E05, E08, E09 | fail | `scripts/QA-S-058-malformed-inputs.mjs` (rerun 56/60); `screenshots/QA-S-058-S13-failed.png`, `QA-S-058-E09-failed.png`, `QA-S-058-S14-failed.png`, `QA-S-058-E05-failed.png`, `QA-S-058-models.png`; `evidence/QA-S-058-malformed.json` | PRJ-7, PRJ-8, PRJ-9 | Rerun (queue empty). Pass: E01 (.ifczip) ready like S01 (IFC4, 2 elements); S13 `truncated_file` "The file stops at line 16,216 (byte 1,000,000) …" over the API; S14, E04, E08 `failed not_ifc` at `complete` (header sniff, no job); E02 `400 invalid_body` "Model file must not be empty."; E03 `400 not_ifc` "Choose an IFC or IFCZIP file."; E05 `failed not_ifc` "Expected one IFC file in the archive"; E09 `failed parse_error`; no 5xx; every failure keeps v1, audited `model_version.failed` (6/6), its page offers "Upload a different file" / "Remove this version"; dismiss 204 and leaves Needs you, another user 404. **Confirmed A-32 finding:** the page shows the generic "The file is cut short: it stops before its end." (PRJ-7). Script fixes (script's own fault): the "someone else dismisses" check used S14, which has no job (`/jobs/null` → 400); the Needs-you check is split into job-backed and sniff failures; E05 and E09 page checks added |
| QA-S-059 | Retry a failed version | pass | `scripts/QA-S-059-retry.mjs` (12/12); `screenshots/QA-S-059-s13-no-retry.png`, `QA-S-059-cancelled.png`; `evidence/QA-S-059-retry.json` | — | The code retries only a failure marked retryable (TF-020): S13 (`truncated_file`, `retryable: false`) gets no Retry button and `409 invalid_transition` ("Only a failed version with a retryable error can be retried.", `details.state: failed`) instead of the plan's "failed → queued → failed again" (state-machines.md line 17 still says "failed → queued: retry (same file)" without the condition: a doc to align). A retryable failure (a cancelled parse) retries from its page: failed → queued → ready, same number. Retry of a ready version: 409 naming `ready` |
| QA-S-060 | Cancel a parse while queued and while processing | fail | `scripts/QA-S-060-cancel-parse.mjs` (13/14); `screenshots/QA-S-060-queued.png`, `QA-S-060-cancelled-queued.png`; `evidence/QA-S-060-cancel.json` | PRJ-3 | S06 stood in for S10 (as the area notes allow): it reached processing after 603 s in the shared queue and stopped 1.1 s after the cancel. API side all as expected |
| QA-S-061 | Upload that is never completed (24 h) | pass | `scripts/QA-S-061-upload-expiry.mjs` (rerun 11/11); `evidence/QA-S-061-expiry.json`, `QA-S-061-sweep.json` | — | renew → fresh URLs for the same upload; after `created_at` 25 h back renew `409 upload_expired`; `complete` answers 200 with the failed version (`upload_expired`, nothing queued, audited once; `Models.java:238`, deliberate; the plan said 409); retry `409 invalid_transition`; renew on ready `409 upload_not_awaited`. **Maintenance sweep:** an abandoned upload moved 25 h back was failed `upload_expired` by the maintenance task on its own after 442 s (15-min tick, `BOQLET_MAINTENANCE_POLL_MS` default 900000) |
| QA-S-062 | Version notes, archive, delete; version in use | pass | `scripts/QA-S-062-version-notes-archive-delete.mjs` (rerun 26/26); `screenshots/QA-S-062-note.png`, `QA-S-062-model-page.png`, `QA-S-062-picker.png`, `QA-S-062-v1-archived.png`, `QA-S-062-v2-deleted-while-open.png`; `evidence/QA-S-062-versions.json` | — | Note saved from the version page (4,000 max; 4,001 → 400; viewer 403); v2 deleted (soft, next upload is v4); v1 in use → `409 version_in_use` with `details.usedBy`; archived v1 kept by its BoQ, not taken by a new BoQ, its page says "Archived: no version picker offers this version…"; latest → `409 version_latest`; archive and delete audited. **Both wave-1 suspicions refuted:** (1) the model's version picker on BoQ Setup (`model-version-Wall`) offers only "v4 · v4.ifc", "v3 · v3.ifc"; the "v4 (latest), v3, v2, v1" list was the rule set's own version select (`rule-set-version`, the As modelled preset's versions). (2) archived v1's page has no console error; the "Failed to load resource" (404 + `ApiError`) came from **v2's** page, still open in the browser while the script deleted v2 over the API: the page's refetch gets 404 and the page shows "404 Not found … Go to the start page" (fine; console noise only, not filed). Script fixes: picker read by its testid; v1's console problems counted on its page only |
| QA-S-063 | Model settings, discipline, scope rules and scope preview | fail | `scripts/QA-S-063-model-settings-scope.mjs` (rerun 20/22); `screenshots/QA-S-063-scope-dialog.png`, `QA-S-063-viewer.png`; `evidence/QA-S-063-scope.json` | PRJ-10, PRJ-2 | S05 stood in for S07. Pass: rename (Serbian Đ) and discipline from the model page; `400 invalid_discipline` with `details.allowed` (architecture, mep, structure); 201-character name 400; the dialog counts "Selects 61 elements: IfcFurnishingElement 61"; scope saved, "1 rule" on the page; preview: 0 for IfcPile, 0 for an unknown property path, a `problem` for the expression `length >`; a schema-breaking scope `400 invalid_scope`; viewer: no settings/scope/upload/remove controls, PATCH 403, preview 200. **Fail:** the expression cut short that the preview flags is saved on the model (200), and a BoQ run on it then fails `invalid_input` "Unexpected None at 8 in 'length >'" without naming the model or its scope (PRJ-10). Script: the run-on-the-broken-scope step was added on this rerun |
| QA-S-064 | Remove (archive) a model | fail | `scripts/QA-S-064-remove-model.mjs` (rerun 13/13); `screenshots/QA-S-064-confirm.png`, `QA-S-064-boq-after.png`; `evidence/QA-S-064-remove-model.json` | PRJ-13 | All 13 checks pass; the only finding is PRJ-13 (BoQ header overlap, seen on `QA-S-064-boq-after.png`). The lead (project creator) removes "Column" from its model page: the confirmation says "BoQs and saved versions that use its versions keep them"; it leaves the models list and the Models page (Wall stays); its version stays readable (200 ready); the saved version "Issue 1" keeps its 6 lines and the BoQ sheet opens; upload `409 model_archived`, rename `409 model_archived`; audited `model.archived`; no console problems. Script fix (script's own fault): the confirmation is an `alertdialog` (`ConfirmDialog`), its button `remove-model-confirm` |
| QA-S-065 | Names preview on the version page | fail | `scripts/QA-S-065-066-s10-large-file.mjs` (18/19 with QA-S-066); `screenshots/QA-S-065-names-global.png`, `QA-S-065-names-nl.png`; `evidence/QA-S-065-066-s10.json` | PRJ-2 | Never "0 names" for S10 (A-33 holds: 126 names). The page reads "126 names, 126 not resolved" both before and after the Dutch seed is added to the project's defaults, because the page sends `{}` and the API then applies no dictionary (PRJ-2). Over the API with the dictionaries named: the same 126 names, 111 unresolved with the global seed, 14 with global + Dutch (D-06 holds in the engine) |
| QA-S-066 | Large file S10 (65.1 MB) | pass | `scripts/QA-S-065-066-s10-large-file.mjs` (18/19; the one failure is QA-S-065's PRJ-2); `screenshots/QA-S-066-uploaded.png`, `QA-S-066-version.png`; `evidence/QA-S-065-066-s10.json` | — | Free org: `402 limit_reached` (50 MB). Team: the Models page's file chooser uploads 65,078,748 bytes in 4.1 s with progress in % (0 → 55 → … "Uploaded; processing starts"), size stored exactly, the version page says "65.1 MB" and IFC2X3. **Timings** (run at ~12:20 UTC; the shared queue was nearly idle, other agents' jobs running alongside but none ahead of it): queued 1 s, **processing 55 s** (within the NFR ≤ 5 min), upload-to-ready 60 s, version page 1.9 s, default run 8 s, Dutch run 6 s. Default run `needs_input` as baseline, **0 line differences** against `stack/S10-default` (14 lines); with the Dutch seed **0 differences** against `engine/S10-nl` (16 lines); questions 114 → 18 (baseline 18); `implausible` and `unhosted_opening` warnings (N-104, known limitation) |
| QA-S-067 | File and data names: long, Unicode, Serbian | fail | `scripts/QA-S-067-names-unicode.mjs` (rerun 40/43); `screenshots/QA-S-067-long-names.png`, `QA-S-067-models-list.png`, `QA-S-067-e06-version.png`, `QA-S-067-e10-sheet.png`, `QA-S-067-S11-names.png`, `QA-S-067-S15-names.png`; `evidence/QA-S-067-names.json` | PRJ-4, PRJ-5, PRJ-1 | The 3 failures are PRJ-4 (255-character name not truncated, no `title`) and PRJ-5 (activity CSV `Projekat-a-ak-_audit.csv`). Pass: Serbian project name exact in the "added to a project" email (RFC 2047 UTF-8); 200/255-character names (ASCII and Cyrillic, 510 bytes) accepted and kept; 256, empty and `../../etc/passwd.ifc` → 400 `invalid_body`, no 5xx. E06 dropped → model, models list, version page and Excel file name exact (`Projekat_Čačak_Ђурђевдан_šđžćč_Predmer_Ђурђевдан_RevA_….xlsx`). **E10:** quantities equal S01's baseline; no `\X2\` left; "Приземље (ground floor) šđžćč ŠĐŽĆČ" and "Зид са отвором и прозором" exact in lines, line detail, sheet and workbook. **S11** (German): names preview, lines and workbook without mojibake ("AR \| DÄM \| EPS", "1-Flügelfenster 24"). **S15** (Renga, Russian): ready; its 4 walls have no material and no type, so "0 names, 0 not resolved" is right; the storey "Базовый уровень" on the version page and "Стена: 200,00 мм" in the workbook are exact. S15's page shows no authoring tool although its header names "Renga 4.5.33507.0" (same cause as PRJ-1). Script fix: the S15 Cyrillic check moved from the (empty) names preview to the version page |
| QA-S-068 | Missing quantity sets, elements without materials, odd units | fail | `scripts/QA-S-068-units-quantity-sets.mjs` (rerun 19/21); `screenshots/QA-S-068-S03-detail.png`, `QA-S-068-S04-detail.png`, `QA-S-068-S02-detail.png`, `QA-S-068-imperial-sheet.png`, `QA-S-068-imperial-detail.png`, `QA-S-068-imperial-questions.png`, `QA-S-068-S16-sheet.png`; `evidence/QA-S-068-units.json` | PRJ-11, PRJ-12 | **1.** S03 and S04 carry `Qto_WallBaseQuantities` (NetVolume, Width), so they are not files without quantity sets; their wall areas come from the geometry and the line detail says so per input ("Net area 21.154 m² · mean of its two measured faces", vs "Net volume … · from Qto_WallBaseQuantities.NetVolume"): pass. **2.** S02's column without a material is `linear-other` by length (3.05 m). **3.** Imperial S05: **0 differences** against `engine/S05-imperial` (28 lines); sheet in ft², yd³, tn; the brick wall's 267.16 m² is 2 875.686307 ft² (exact 0.3048²) in run, line detail ("2 875.686307 ft² (267.16 m² as measured)", "Edits are in m², the unit the rule measures in") and workbook (BoQ sheet `ft2`/`yd3`; the Lines sheet carries both; the Calculation sheet is the SI measurement). Fail: six decimals shown (PRJ-11); the questions quote m³ (PRJ-12). C-45's "output is metric for now" is superseded by D-09/D156 (imperial output is built): check dropped. Not checked: Changes tab and viewer panel units. **4. S16** (Allplan, unit mm; its only mis-scaled value is the spaces' `ElevationWithFlooring` 83400 tagged metre; every other quantity tagged metre is right): ready; no line 1000x (walls 355.05 m², slabs 148.39 m², beam 9.74 m, all from the geometry); storey "40KG" at 83.4 m, not 83,400 m; the mis-scaled value reaches no line, so nothing silently wrong, but nothing flags it either (it is unused). The run asks a blocking wall-thickness contradiction (the file's element surfaces have no thickness) and warns `implausible` on the slab area: both genuine. Script fixes: S03/S04 line choice and wording, the sheet's thin-space number format, the workbook's registry unit codes, S16's flag check made specific |

## Bugs

### PRJ-1 · The version page names no authoring tool for a file whose header names it but has no IfcApplication (S02)
- **Severity:** low
- **Role:** estimator (any role that opens a version page)
- **Scenario:** QA-S-056, QA-S-067 (S15: header `'IfcPlusPlus','Renga 4.5.33507.0'`, no IfcApplication, same gap)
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

### PRJ-7 · The failed version page replaces the API's reason with a generic text per code: S13 loses its line and byte (A-32), a two-IFC .ifczip reads "not an IFC file"
- **Severity:** medium
- **Role:** estimator, lead (anyone who opens a failed version)
- **Scenario:** QA-S-058
- **Related gap:** —
- **Steps to reproduce:** 1. Upload S13 (the Duplex cut at 1,000,000 bytes) as a model's version. 2. Open its version page. 3. Upload E05 (a .ifczip holding two IFC files) and open its page.
- **Script:** `docs/review/qa/scripts/QA-S-058-malformed-inputs.mjs` (checks "S13 page: names the line and byte where the file stops (A-32)", "E05 page: says the archive must hold one IFC file")
- **Expected:** S13's page says where the file stops (A-32: "The file stops at line 16,216 (byte 1,000,000) …", as the API already answers); E05's says the archive must hold one IFC file (plan: "E05 refused, one model per .ifczip").
- **Actual:** S13: "The file is cut short: it stops before its end. Export or upload it again." (no line, no byte). E05: "This file is not an IFC file." plus the not_ifc hint "An IFC file is text that starts with ISO-10303-21 …", although the file is a valid zip of two valid IFCs; the API's message "Expected one IFC file in the archive" is not shown.
- **Evidence:** `screenshots/QA-S-058-S13-failed.png`, `QA-S-058-E05-failed.png`; `model_versions.error` of S13 `{"code":"truncated_file","message":"The file stops at line 16,216 (byte 1,000,000) without its closing END-ISO-10303-21;: it was cut short. …"}`, of E05 `{"code":"not_ifc","message":"Expected one IFC file in the archive"}`.
- **Suspected cause:** `apps/app/src/features/models/version-status.tsx:60` shows `t("errors.<code>")` whenever the code has a message and only falls back to `version.error.message` otherwise, so the API's specific text never shows for a known code; `engine/ifc_boq/worker.py:119` reports a multi-file archive under `not_ifc`.
- **Suggested fix:** for `truncated_file` interpolate line and byte (have the engine add `details: {line, byte}` to the error, or show the API's message under the localised one); give the multi-entry archive its own code (e.g. `archive_entries`) with its own message and hint ("A .ifczip must hold exactly one IFC file").
- **Regression test:** a component test in `apps/app/src/features/models/version-status.test.tsx` that a `truncated_file` error with line/byte details shows them; an engine test in `engine/tests/` that a two-entry .ifczip fails with its own code.

### PRJ-8 · A corrupted entity line (E09) fails with a generic "Could not parse IFC model", naming no line
- **Severity:** low
- **Role:** estimator, lead
- **Scenario:** QA-S-058
- **Related gap:** —
- **Steps to reproduce:** 1. Upload E09 (S01 with 64 bytes of 0xFF over the wall's entity line, header intact). 2. Open its version page.
- **Script:** `docs/review/qa/scripts/QA-S-058-malformed-inputs.mjs` (check "E09 page: the reason names the damaged line")
- **Expected:** the plan: "E09 fails with a reason naming the line, or parses with the wall flagged, never a 500".
- **Actual:** failed `parse_error` "Could not parse IFC model"; the page reads "The model could not be processed." with "Export the model again … If it fails again, tell us about it". No 500, the number is kept and the actions are offered, but nothing says where the file is damaged.
- **Evidence:** `screenshots/QA-S-058-E09-failed.png`; job and version error `{"code":"parse_error","message":"Could not parse IFC model","retryable":false}`.
- **Suspected cause:** `engine/ifc_boq/worker.py:146`: any non-`IfcFileError` exception from `parse_file` becomes the fixed `parse_error` text; IfcOpenShell's own message (which names the instance/line) is dropped.
- **Suggested fix:** map IfcOpenShell's read error to `corrupt_file` with the line (or entity id) parsed from its message; keep `parse_error` for the unknown rest.
- **Regression test:** an engine test in `engine/tests/` that E09 (from `make-edge-cases.py`) fails `corrupt_file` with a line in the message.

### PRJ-9 · A version refused by the header check at `complete` (not an IFC: S14, E04, E08) never shows in "Needs you"
- **Severity:** low
- **Role:** estimator (the uploader)
- **Scenario:** QA-S-058
- **Related gap:** —
- **Steps to reproduce:** 1. Upload S14 (text named .ifc), E04 or E08. 2. `GET /orgs/{orgId}/attention` as the uploader (or the Needs-you list on the dashboard).
- **Script:** `docs/review/qa/scripts/QA-S-058-malformed-inputs.mjs` (check "a version that failed at complete (no parse job) shows in Needs you too")
- **Expected:** the plan: every failure "shows in Needs you; dismissing it removes it there" (review C-39).
- **Actual:** these three versions are `failed not_ifc` and audited, but have no parse job, so Needs you lists only the three job-backed failures (S13, E05, E09). The uploader sees the refusal in the upload flow and on the models list, so it is not lost.
- **Evidence:** script output `{"failed":["S14","E04","E08"],"shown":[]}`; `parseJobId: null` on all three.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/org/Attention.java:83-95` builds `job_failed` items from `jobs` only; `Models.java:249-255` fails the version at `complete` without a job.
- **Suggested fix:** add a `model_version_failed` attention item for failed versions without a parse job (uploaded by the user, last 7 days), dismissable like a job (or record a failed `parse` job row for the refusal).
- **Regression test:** a Java test in `services/api/src/test/java/.../org/` that a not_ifc version refused at complete appears in the uploader's attention list.

### PRJ-10 · A model scope whose expression doesn't parse is saved; every BoQ run on the model then fails with "Unexpected None at 8 in 'length >'"
- **Severity:** medium
- **Role:** estimator, lead (`editModels`); everyone who generates a BoQ on the model
- **Scenario:** QA-S-063
- **Related gap:** —
- **Steps to reproduce:** 1. `PATCH /models/{id}` with `{"scope":{"exclude":[{"expr":"length >"}]}}` (or type the expression in the scope dialog, whose preview already flags it). 2. Create a BoQ on the project and Generate.
- **Script:** `docs/review/qa/scripts/QA-S-063-model-settings-scope.mjs` (checks "invalid scope: 400 invalid_scope", "a run on the saved broken scope fails naming the scope, or warns about it")
- **Expected:** the plan and F03: "the engine checks it on save, `400 invalid_scope`" (TF-074); the preview's `problem` and the save agree.
- **Actual:** `200`, the scope is stored. `POST /model-versions/{id}/scope-preview` for the same selector answers `{"problem":"Unexpected None at 8 in 'length >'"}`. A new BoQ takes the scope, and its run fails `invalid_input` "Unexpected None at 8 in 'length >'" (`details: {}`), naming neither the model nor its scope, so the person generating the BoQ can't tell what to fix. A schema-breaking scope (`{"bogus":1}`) is refused correctly.
- **Evidence:** script output; `evidence/QA-S-063-scope.json` (`invalid`, `invRun`).
- **Suspected cause:** `engine/ifc_boq/presets.py:336` `scope_problems` validates only the JSON schema; the expression is compiled only when selecting (`scope_preview.py:76` catches it, the run doesn't), so `check` (`kind: model-scope`, called by `Models.java:598` and `BoqInputs.java:260`) passes it.
- **Suggested fix:** in `scope_problems`, compile each selector's `expr` with `expr.compile_expr` and report its `ExprError` as a problem; in the run, report a scope error as "Model <name>: scope rule <n>: …".
- **Regression test:** an engine test in `engine/tests/` that `presets.check("model-scope", {"exclude":[{"expr":"length >"}]})` returns a problem; a Java test that `PATCH /models/{id}` with it answers `400 invalid_scope`.

### PRJ-11 · An imperial project shows its quantities to six decimals ("2 875.686307 ft²") where the metric line is rounded (267.16 m²)
- **Severity:** low
- **Role:** everyone who reads an imperial BoQ (sheet, line detail, workbook, share)
- **Scenario:** QA-S-068
- **Related gap:** —
- **Steps to reproduce:** 1. A project with unit system imperial; S05; generate a BoQ. 2. Read the sheet, a line's detail and the Excel export.
- **Script:** `docs/review/qa/scripts/QA-S-068-units-quantity-sets.mjs` (check "the imperial quantity is rounded like its metric line (not six decimals)")
- **Expected:** the converted quantity at a precision a QS uses (the rule rounds the metric line to 0.01 m²; the imperial one to e.g. 0.01 ft² or 1 ft²), as the metric sheet shows "21.15", "3.05".
- **Actual:** "693.411109 ft²", "1 655.489422 ft²", "21.620424 yd³", "0.981057 tn" in the sheet; `2875.686307` in the workbook's Quantity cells (so totals and rates multiply a six-decimal quantity).
- **Evidence:** `screenshots/QA-S-068-imperial-sheet.png`, `QA-S-068-imperial-detail.png`; `docs/review/_scratch/qa-prj/QA-S-068-imperial.xlsx` (BoQ row 7: `ft2, 2875.686307`).
- **Suspected cause:** `engine/ifc_boq/units.py:51` rounds the display value to 6 decimals "against float noise" (DEC-191), and the app prints `display.quantity` with all its decimals.
- **Suggested fix:** round the display quantity to the line's rounding step converted to the display unit (or a per-unit display precision: 0.01 ft², 0.01 yd³, 0.001 tn), keeping the 6-decimal value only internally; the app formats with the same precision as metric.
- **Regression test:** an engine test in `engine/tests/` (`units.display` of 267.16 m2 → 2875.69 ft2 at the rule's step); the imperial baseline `engine/S05-imperial` updated.

### PRJ-12 · In an imperial project the questions quote metric quantities ("the file gives the volume as 2.011 m³")
- **Severity:** low
- **Role:** estimator, lead (who answer questions)
- **Scenario:** QA-S-068
- **Related gap:** —
- **Steps to reproduce:** 1. An imperial project on S05; generate. 2. Open the Questions tab and read a contradiction question.
- **Script:** `docs/review/qa/scripts/QA-S-068-units-quantity-sets.mjs` (check "the questions tab shows no metric quantities")
- **Expected:** the plan: units read in sheet, detail, Changes, **questions** and viewer are the project's (ft, ft², yd³, lb).
- **Actual:** "… the file gives the volume as 2.011 m³; the geometry measures …" while the sheet beside it is in yd³.
- **Evidence:** `screenshots/QA-S-068-imperial-questions.png`; script output `["s the volume as 2.011 m³; the geom"]`.
- **Suspected cause:** the question message is rendered from `messages/en/engine.json` `contradiction` with the engine's SI `params` (`reported`, `geometry`, `unit: "m3"`) by `apps/app/src/i18n/engine-message.ts:247`, which relabels units but doesn't convert values for an imperial project.
- **Suggested fix:** convert numeric params that carry a `unit` with the display factors (`packages/types/src/units.ts` `IMPERIAL_DISPLAY`) when the project is imperial, or have the engine add display params as it does for lines.
- **Regression test:** an app unit test of `renderEngineMessage` with an imperial unit system (2.011 m³ → 2.63 yd³).

### PRJ-13 · The BoQ header overlaps its own text at 1440 px when the run needs answers and a saved version exists
- **Severity:** low
- **Role:** everyone who opens such a BoQ
- **Scenario:** seen in QA-S-064 (BoQ "B · WORKING · LAST SAVED ISSUE 1", 2 questions to answer)
- **Related gap:** —
- **Steps to reproduce:** 1. A BoQ with a saved version and a working version whose run needs answers (QA-S-064's script makes one). 2. Open its sheet at 1440 × 900.
- **Script:** `docs/review/qa/scripts/QA-S-064-remove-model.mjs` (screenshot `QA-S-064-boq-after.png`; no check asserts layout)
- **Expected:** the run summary truncates or wraps; the buttons stay readable.
- **Actual:** "6 lines · … questions need an answer" runs under "Answer 2 questions", and "Generate again" is drawn over "Save version" (both labels overlap).
- **Evidence:** `screenshots/QA-S-064-boq-after.png`.
- **Suspected cause:** `apps/app/src/features/boqs/boq-header.tsx:249-259` (`xl:flex-nowrap` on the header row and the run state, whose texts don't shrink) against the actions block at `:215` (`xl:shrink-0 xl:flex-nowrap`).
- **Suggested fix:** let the run state truncate (`min-w-0 truncate` on its long children) or wrap the actions below xl-wide content; check with the longest state (needs input + last saved + questions).
- **Regression test:** an e2e-java visual check of the BoQ header in the needs-input state with a saved version at 1440 px (no overlapping bounding boxes).

## Notes

- **Queue load.** Every new org enqueues its sample Duplex parse at the same priority as uploads; with all wave-1 agents making orgs the shared engine queue stayed at 90–120 queued parses (07:15–09:00 UTC), so a 5 KB file waited 2–15 min. All parse times above are "under load"; the engine's own processing time is on each version page (0.2–9 s for S01–S12). Scenarios marked blocked were still waiting at hand-back; their scripts are complete and runnable (`node docs/review/qa/scripts/QA-S-0xx-….mjs`), and the helpers wait up to 45 min (`QA-S-PRJ-lib.mjs`, `LONG`). Observation for ROB: sample-project parses could run at a lower priority than customer uploads.
- **Plan vs code (not bugs):** `complete` after 24 h answers 200 with the failed version (QA-S-061); retry only for retryable failures (QA-S-059, state-machines.md line 17 to align); a bulk add with `userIds` needs `role` (QA-S-053); S04's schema shows as `IFC4X3`.
- **Helpers:** `docs/review/qa/scripts/QA-S-PRJ-lib.mjs` (Team org, invite-and-accept, baseline line diffs as `compare_baseline.py`, run export with openpyxl). Downloads go to `docs/review/_scratch/qa-prj/` (git-ignored).
- **Rerun (wave 2).** The queue was empty at 08:30 UTC, so the rerun's parses waited 0–2 s; QA-S-066's S10 processing took 55 s with other agents' jobs running alongside. `QA-S-PRJ-lib.mjs` `teamOrg` now cancels the new org's sample-project parse (`qa.cancelSampleParse`) unless asked to keep it (QA-S-051 keeps it). Script fixes on this rerun are named in each row's Notes; all were the scripts' own faults (a dismiss on a version without a job, a picker read across every select, an `alertdialog` read as `dialog`, S15 has no material or type names, S03/S04 do carry quantity sets, the sheet's thin-space number format, the workbook's registry unit codes, the superseded C-45 note).
- **Refuted in the rerun:** QA-S-062's "deleted v2 and archived v1 in the version picker" (it was the rule set's version select) and "console error on v1's page" (v2's page, open while v2 was deleted).
- **Not filed:** an imperial workbook's Calculation sheet stays in SI (the measurement; output is converted after measuring by design, D-09) and its Lines sheet carries both units; S16's mis-scaled `ElevationWithFlooring` (83,400 "m") is not flagged but is used by nothing.
- No platform settings changed.
