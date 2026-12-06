# QA results · LIB · Rules, libraries and the setup wizard

Agent: wave 1, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-086 | Setup wizard: the suggested setup in one click | pass | `scripts/QA-S-086-setup-suggested.mjs` (13/13); `screenshots/QA-S-086-start.png`, `QA-S-086-dashboard.png`, `QA-S-086-library.png`; `evidence/QA-S-086-project-defaults.json` | — | one click, 1.2 s to the dashboard; no company preset made, new projects start on As modelled + global seed |
| QA-S-087 | Setup wizard: "Make it ours" | PENDING | | | |
| QA-S-088 | Setup wizard: start from your last BoQ; start separately on Free | fail | `scripts/QA-S-088-setup-from-boq.mjs` (21/22); `screenshots/QA-S-088-from-boq.png`, `QA-S-088-start-separately-free.png` | LIB-6 | From a BoQ: the rule set is an unpublished patch of the BoQ's rule set version (`acme-house-rules`), the classification a copy of the BoQ's (47 codes), the dictionary draft holds the project's 2 name answers as entries; nothing published; a second start continues the drafts (`created: []`); member 403; another org's BoQ 404. Free (an org moved from Team to Free with two people, Free has 1 seat): a second rule set answers 402; "Start separately" is refused but with an inline line, not the limit dialog (LIB-6) |
| QA-S-089 | Library page: kinds, system presets, examples, advanced | pass | `scripts/QA-S-089-090-library-create.mjs` (089 checks 23/23); `screenshots/QA-S-089-member-rule-sets.png`, `QA-S-089-member-system-preset.png`, `QA-S-089-libed-examples.png`, `QA-S-089-libed-advanced.png` | — | 8 shipped examples flagged and only under "Examples"; member: no New, read-only editor, 403 on create/save |
| QA-S-090 | Create presets: empty, copy, "Based on it" | pass | `scripts/QA-S-089-090-library-create.mjs` (090 checks 20/20); `screenshots/QA-S-090-patch-editor.png`; `evidence/QA-S-090-created.json` | — | 200-char Unicode name ok, 201 and blank `400 invalid_body`; same name twice gets slug `-2`; double click makes one preset |
| QA-S-091 | Rule set editor: autosave, check, publish with a note, versions | PENDING | | | |
| QA-S-092 | Preview a draft on a project model | PENDING | | | |
| QA-S-093 | Slot rename, item texts, rename an id everywhere | PENDING | | | |
| QA-S-094 | Stale draft, draft conflict and rebase | pass | `scripts/QA-S-094-095-rebase.mjs` (094 checks 27/27); `screenshots/QA-S-094-B-draft-conflict.png`, `QA-S-094-draft-behind.png`, `QA-S-094-rebase-dialog.png`; `evidence/QA-S-094-draft-rebase.json`, `QA-S-094-promotion-into-draft.json` | — | Two browser contexts: B gets the draft-conflict dialog, "Load theirs" shows A's save; parallel API saves with one ETag: one 200, one 409 `draft_conflict`. A promotion publishes v2 and writes its entry into the open draft too (ETag moves), so the promoted answer is never dropped; an entry conflict (draft opened before a version that changed the same entry: simulated by moving the draft's stored base, since one draft per preset and promotions writing into it make it otherwise unreachable) answers 409 `draft_stale` and the dialog rebases entry by entry. Rule set: behind draft 409 `draft_stale`, "take theirs" takes v2 |
| QA-S-095 | Rebase a "Based on it" clone on its original's latest version | pass | `scripts/QA-S-094-095-rebase.mjs` (095 checks 16/16); `screenshots/QA-S-095-parent-rebase-dialog.png`; `evidence/QA-S-095-parent-rebase.json` | — | Publishing the original gives the clone an automatic draft on v2 at once (Q58), keeping the clone's own value without listing the conflict (known limitation TF-140); after discarding that draft the clone reads "Based on QA 095 original version 1; version 2 is out", the dialog lists both slot conflicts, keep one / take the other works, `409 not_behind` after |
| QA-S-096 | Classification: import a code list, order, units, item texts | PENDING | | | |
| QA-S-097 | Dictionary: entries, Unicode and Serbian terms, regex safety | fail | `scripts/QA-S-097-dictionary-regex.mjs` (24/26); `screenshots/QA-S-097-entries.png`; `evidence/QA-S-097-e10-names.json`, `QA-S-097-promotion-shadowed.json` | LIB-7 | Run on E10 (S01 with Serbian Latin and Cyrillic names) instead of S10 (65 MB) to spare the shared engine queue; E10 carries the non-Latin names. Cyrillic exact entry resolves; an entry written without accents matches the accented name (folding); `^\w` doesn't match a Cyrillic first letter, `^\pL` does (known limitation, RE2). Response times: check with `(a+)+$` 154 ms, names preview with it 58 ms (no hang); a 10,000-character pattern refused by the check (limit 500) in 54 ms and by the names preview `400 engine_input` in 60 ms (no 500); look-behind refused with the RE2 reason; `` next to Cyrillic refused with the `\PL` advice; a ~4,000-character Cyrillic term checked in 54 ms; 3,000 long Cyrillic entries saved (200); publish with a problem 409 `draft_has_problems`; a viewer can't preview an unsaved dictionary (403). The names tab's 400 for the refused pattern is the only console line (expected) |
| QA-S-098 | Federation and resolution presets | pass | `scripts/QA-S-098-federation-resolution.mjs` (19/19); `screenshots/QA-S-098-federation-json.png`, `QA-S-098-model-form.png`, `QA-S-098-resolution-bad-json.png`; `evidence/QA-S-098-thresholds.json` | — | Invalid federation (overlap 2, tolerance −1): both problems named, shown, publish blocked in the dialog and 409 `draft_has_problems`; two new discipline keys + `overlapBlocking: false` publish; a model with `landscape` accepted, `astrology` 400 `invalid_discipline` with the allowed keys; the model form offers the new keys once the federation presets load. Resolution: thresholds saved from the form; warn above block, a negative value and a bad `contradictionPreferences` entry each a problem naming the field; broken JSON not saved ("Not valid JSON …"); stricter thresholds asked 4 contradiction questions on S05, lax 0 (D73) |
| QA-S-099 | Excel template round trip for a preset | fail | `scripts/QA-S-099-template-round-trip.mjs` (20/21); `screenshots/QA-S-099-template-review.png`; `evidence/QA-S-099-import-good.json`, `QA-S-099-import-bad.json` | LIB-4 | Import lists item text, code and mapping changes and saves nothing; units and existing map rules survive; duplicate and unknown codes listed; non-workbook and a workbook with a VBA project refused 400; applying in the UI saves the draft |
| QA-S-100 | Archive, restore, default, starred | pass | `scripts/QA-S-100-101-archive-usage.mjs` (100 checks 22/22); `screenshots/QA-S-100-archived.png`, `QA-S-100-project-archived-default.png` | — | Archiving clears default and star; archived: save/rename/default 409 `preset_archived`, gone from pickers, listed with `includeArchived`; projects keep it with the A-44 warning "…is archived. It keeps working; choose another one."; a BoQ keeps it marked archived; choosing it for a new BoQ is still accepted (201: an explicit version id); restore brings it back neither default nor starred (D-35); one rule-set default per org (A-45); an unpublished preset can't be default (400), a system preset can't be marked by an org (403) |
| QA-S-101 | Where a preset is used; move BoQs to its latest version | pass | `scripts/QA-S-100-101-archive-usage.mjs` (101 checks 20/20); `screenshots/QA-S-101-usage.png`, `QA-S-101-move-result.png`; `evidence/QA-S-101-usage.json`, `QA-S-101-move-owner.json` | — | B1–B3 keep v1 after v2 is published, flagged "newer version" (BR-07); Usage lists all three with project names, the one in a project the library editor isn't on without a link (D-26); a member not on the projects sees none; move: B2 moved, B3 (in review) skipped and named, B1 (project the editor can't see) not moved by the editor but by the owner, with project defaults; B2's earlier run keeps v1 in its snapshot, the next run uses v2; `409 no_published_version`; a member's move moves nothing (200, `moved: 0`) |
| QA-S-102 | Library approval: submit, approve, return | pass | `scripts/QA-S-102-library-approval.mjs` (34/34); `screenshots/QA-S-102-submitted-editor.png`, `QA-S-102-approver.png` | — | Publish 409 `library_approval_required`; submit without a note 400 (`invalid_body` when absent, `change_note_required` when blank); dialog says "Submit … for approval" and needs a note; submitted: save/submit/rebase 409 `draft_submitted`; own approve 403 `four_eyes`, member 403; admin told; return with comment (audit `preset.changes_requested`, submitter told), editable again; resubmit, approve publishes v1 with the submitter's note, `published_by` the approver, `submitted_by` kept on the version and named in the `preset.approved` audit; a second library editor approves v2; the submitter withdraws their own; `409 not_submitted` (approve, return); approval off: submit 409 `library_approval_off`, publish direct |
| QA-S-103 | Project library: project dictionary and patches | PENDING | | | |
| QA-S-104 | Term pickers and the org's preset policy | PENDING | | | |

## Bugs

### LIB-1 · A library editor gets no preview in "Make it ours": the org's sample project is invisible to them
- **Severity:** medium
- **Role:** library_editor
- **Scenario:** QA-S-087
- **Related gap:** —
- **Steps to reproduce:** 1. New Team org (owner); wait for the sample Duplex to parse. 2. Invite someone as library editor. 3. As them open `/{org}/setup`, "Make it ours". 4. `GET /orgs/{id}/projects` and `GET /projects/{sampleId}` as them.
- **Script:** `docs/review/qa/scripts/QA-S-087-setup-make-it-ours.mjs` ("A: a library editor's \"Make it ours\" previews on the sample Duplex (F16, review C-34)", "A: the library editor can see the org's sample project")
- **Expected:** the setup wizard (which library editors may run: `putOrgSetup` allows owner, admin, library editor) previews on the sample Duplex, as it does for the owner (F16, C-34, DEC-39).
- **Actual:** the preview model picker says "Pick a project…" and offers nothing; `GET /orgs/{id}/projects` answers `[]` and the sample project 404 for the library editor. Only after the owner gives them a project role on the sample is it offered (the script does that as the workaround to go on).
- **Evidence:** `screenshots/QA-S-087-A-start-libed.png`; script output `no sample: the picker says 'Pick a project…'`, projects `[]`.
- **Suspected cause:** the sample project's only member is its creator (owners/admins act as lead everywhere, library editors don't); `apps/app/src/features/projects/sample.tsx:16-29` (`useSampleProject`/`useSampleModel`) finds the sample only among the projects the caller can see.
- **Suggested fix:** give the org's library editors read access to the sample project (e.g. treat the sample as visible to owner/admin/library_editor), or let the setup and Library previews use the sample's model version for those roles without a project role.
- **Regression test:** a Java test in `services/api/src/test/.../library` that a library editor can preview a preset on the org's sample model version; an e2e browser check that the wizard as a library editor shows the sample.

### LIB-2 · Library and setup-wizard previews on the sample project are billed processing minutes
- **Severity:** medium
- **Role:** owner, admin, library_editor (whoever previews)
- **Scenario:** QA-S-087 (also every Library preview on the sample, QA-S-092)
- **Related gap:** —
- **Steps to reproduce:** 1. New Team org, sample parsed. 2. In the setup wizard ("Make it ours") or a preset's preview panel, preview on the sample Duplex a few times. 3. `GET /orgs/{id}/usage`; `SELECT kind, duration_ms FROM usage_events WHERE org_id = …`.
- **Script:** `docs/review/qa/scripts/QA-S-087-setup-make-it-ours.mjs` ("A: previews on the sample count no processing minutes (BR-62)")
- **Expected:** jobs on the sample project write usage with zero billed minutes (BR-62, P54 Q62): the parse and the sample BoQ's run do (`duration_ms` 0).
- **Actual:** every preview on the sample writes a `preview` usage event with its real duration (1104, 1973, 533, 396, 681, 2129 ms …); `processingMinutes` 0.12 for the month, all on "Duplex (sample)", attributed to the library editor. With a monthly processing quota the setup wizard can therefore be refused 402 on the sample.
- **Evidence:** `evidence/QA-S-087-A-usage.json` (events `parse 0`, `run 0`, `preview 1104`, …; byMember libed 0.12 min).
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/library/LibraryPreview.java:102` enqueues the preview with `jobs.enqueue(..., payload, 1)`, the overload that is always metered (`Jobs.java:97-100` → `metered = true`); the parse and run paths pass `metered = false` for the sample (`Models.java:433-436`, `Runs.java:122-123`).
- **Suggested fix:** pass `metered = !project.sample()` (as the run path does) when the preview's model belongs to the sample project.
- **Regression test:** a Java test in `services/api/src/test/.../library` (LibraryPreview) that a preview on the sample project records zero billed minutes and is not refused when the processing quota is used up.

### LIB-3 · "Publish all" in the setup wizard stalls silently when the publisher can't edit the preview project
- **Severity:** medium
- **Role:** library_editor (anyone without lead rights on the preview model's project)
- **Scenario:** QA-S-087
- **Related gap:** —
- **Steps to reproduce:** 1. A library editor with a viewer role on the sample project runs "Make it ours" to the last step. 2. Leave "Apply to <sample project>" ticked (the default). 3. Click "Publish all".
- **Script:** `docs/review/qa/scripts/QA-S-087-setup-make-it-ours.mjs` ("A: Publish all ends on the dashboard")
- **Expected:** the presets are published and set as defaults, the setup is marked done and the dashboard opens; a project the person can't edit is left out (or its tick not offered), or a message says why.
- **Actual:** the three presets are published, starred and made defaults, then `PATCH /projects/{sample}` answers 403 and nothing catches it: a page error "ApiError: Your project role does not allow this.", the button stays busy, no message, the page stays on `/setup` and the org's setup stays `in_progress` (the wizard offers "Make it ours" again over already-published presets).
- **Evidence:** `screenshots/QA-S-087-A-publish-all-stuck.png`; output `{"url":".../setup","message":"(no message shown)","buttonStillBusy":true}`; `GET /orgs/{id}/setup` → `status: in_progress`.
- **Suspected cause:** `apps/app/src/features/setup/review-step.tsx:96-108`: the project-defaults `PATCH` runs outside the `try/catch` of the publish loop, and `apply` defaults to `true` (`:44`) without checking `project.data.permissions.edit`.
- **Suggested fix:** offer "Apply to …" only when `project.permissions.edit`, and wrap the PATCH (and `save.mutateAsync`) in the same error handling, showing the error and still finishing the setup.
- **Regression test:** a Vitest for `review-step.tsx` (project without edit permission: no tick, Publish all finishes) and an e2e step in the setup-wizard browser test as a library editor.

### LIB-4 · A code without a title passes the template import and the preset check
- **Severity:** low
- **Role:** library_editor
- **Scenario:** QA-S-099
- **Related gap:** —
- **Steps to reproduce:** 1. Download a classification's `template.xlsx`. 2. In "Codes" add a row with a code (`QA.8`) and an empty "Short name". 3. Import it (`POST /presets/{id}/template-import`), apply, publish.
- **Script:** `docs/review/qa/scripts/QA-S-099-template-round-trip.mjs` ("099: a code without a short name is listed as a problem (a code needs a title)")
- **Expected:** a code needs a title (`Code.title` is required in `packages/types/src/classification.ts:26`); the import lists the row as a problem, as it does a missing code ("A code is missing.").
- **Actual:** no problem; the proposed draft holds `{ "code": "QA.8", "title": "" }`, the draft checks clean and publishes; the code shows with no name in pickers and the BoQ.
- **Evidence:** `evidence/QA-S-099-import-bad.json` (problems name only `QA.1` twice and `ZZ.99`).
- **Suspected cause:** `engine/ifc_boq/sheets/templates.py:280` takes `title = str(row[1] or "").strip()` without a check; the classification schema allows an empty string.
- **Suggested fix:** add "Code X has no short name." to the import problems, and `minLength: 1` (or a check problem) for `Code.title`.
- **Regression test:** an engine test in `engine/tests/` (templates import with an empty short name → a problem) and a schema check test.

### LIB-5 · The code-list import doesn't recognise an "Item text" column (the product's own name for it)
- **Severity:** low
- **Role:** library_editor
- **Scenario:** QA-S-096
- **Related gap:** —
- **Steps to reproduce:** 1. A classification with no codes, "Import a list". 2. Choose an `.xlsx` whose header row is `Code | Title | Item text | Unit` (also the header the preset template uses).
- **Script:** `docs/review/qa/scripts/QA-S-096-classification-import.mjs` ("096: the columns are guessed (code, title, item text, unit)")
- **Expected:** code, title, item text and unit columns all guessed.
- **Actual:** code, title and unit guessed; the item-text column is left empty (`{"code":"0","title":"1","description":"","unit":"3"}`), so the item texts are dropped unless the person notices and picks the column.
- **Evidence:** script output above; `screenshots/QA-S-096-import-mapping.png`.
- **Suspected cause:** `engine/ifc_boq/codelist_import.py:33`: the `description` guess matches `description|desc|opis|beschreibung|langtext|notes?|descr` only, not "item text" (nor "text", "Leistungsbeschreibung"-free generic words like "specification").
- **Suggested fix:** add `item text`, `text`, `specification` (and the app's translated "Item text" labels) to the guess.
- **Regression test:** an engine test in `engine/tests/` for `guess_columns` with an "Item text" header.

### LIB-6 · "Start separately" on Free shows a bare inline "Your plan's limit is reached." instead of the limit dialog
- **Severity:** low
- **Role:** admin (second person while another's setup is in progress), Free plan
- **Scenario:** QA-S-088
- **Related gap:** —
- **Steps to reproduce:** 1. Free org with two people (moved from Team). 2. The owner starts the setup (three drafts). 3. The admin opens `/{org}/setup` and clicks "Start separately".
- **Script:** `docs/review/qa/scripts/QA-S-088-setup-from-boq.mjs` ("088: \"Start separately\" on Free is refused with the limit dialog")
- **Expected:** refused with the limit dialog (known-limitations "Setup wizard": "on a plan with one company preset per kind (Free) it is refused with the limit dialog"), which names the limit and offers Upgrade / Ask your owner.
- **Actual:** an inline red line "Your plan's limit is reached." under the heading; no dialog, no limit named, no way on. Nothing is copied (correct).
- **Evidence:** `screenshots/QA-S-088-start-separately-free.png`; the 402 `limit_reached` for `POST /orgs/{id}/presets`.
- **Suspected cause:** `apps/app/src/features/setup/setup-wizard.tsx:135-153` (`separate`) calls `api.POST` directly and shows the error locally; the limit dialog opens only for 402s of react-query queries and mutations (`apps/app/src/api/query-client.ts:25,37`).
- **Suggested fix:** call the global limit handler for a 402 there (or run the copies through a mutation).
- **Regression test:** a Vitest for the in-progress screen: a 402 from the copy opens `limit-dialog`.

### LIB-7 · A promoted name answer has no effect when the company dictionary already has an entry for that name
- **Severity:** medium
- **Role:** library_editor, owner, admin (promote); every project using the dictionary
- **Scenario:** QA-S-097 (found while checking QA-S-094's promotion path)
- **Related gap:** —
- **Steps to reproduce:** 1. A company dictionary v1 with an exact entry `type_name` "Window for Test Example" → `masonry.brick`. 2. In a project answer the name question `name:type_name:Window for Test Example` with `concrete`. 3. Promote that decision into the company dictionary (`POST /decisions/{id}/promote`): v2 is published. 4. Resolve the model's names with v2 (`POST /model-versions/{id}/names`), or run a BoQ on it.
- **Script:** `docs/review/qa/scripts/QA-S-097-dictionary-regex.mjs` ("097: after the promotion the firm dictionary resolves the name to the promoted answer", "097: two entries for one name with different terms are flagged by the check (else the second is dead)")
- **Expected:** after a successful promotion the firm dictionary gives the promoted answer for that name (it replaces the older entry, or the conflict is shown before promoting); at least the check flags two exact entries for one name with different terms.
- **Actual:** v2 holds both entries, the old one first; the name still resolves to `masonry.brick` through `firm-entry`, so the promoted `concrete` is dead. The promotion answers 200, the check reports no problem, nothing tells the person.
- **Evidence:** `evidence/QA-S-097-promotion-shadowed.json` (`entries`: `firm-entry` brick, then `answer:type_name:Window for Test Example` concrete; `resolved`: `masonry.brick`, `entryId: firm-entry`).
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/library/Library.java:799-839` (`publishDictionaryEntries`) merges promoted entries by id (`answer:<field>:<raw>`) and appends them; `engine/ifc_boq/names.py:121-131` takes the first matching entry of a method within a layer, so the earlier entry for the same name wins.
- **Suggested fix:** on promotion, replace (or drop) the dictionary's other exact entries for the same field and raw text, or refuse with the conflict shown; make the dictionary check warn about two exact entries for one name with different terms.
- **Regression test:** a Java test in `services/api/src/test/.../boq` (promote over an existing exact entry → the promoted term resolves) and an engine test of the check's duplicate-name warning.

## Notes

- Shared helpers of this area: `docs/review/qa/scripts/QA-S-LIB-common.mjs` (org with people by invitation, presets, drafts, BoQ runs, made-up code list rows, polling that retries a 5xx).
- Code lists are made by the script from plain made-up rows ("QA.1 Walls", "QA.2.9 Slab edges" …) in `QA-S-LIB-common.mjs` (`makeCodeListFiles`, `madeUpCodes`); no licensed content.
- Only this area's own orgs were changed (`libraryApproval`, `approvalRequired`, `presetPolicy`, plans); no platform setting was changed.
