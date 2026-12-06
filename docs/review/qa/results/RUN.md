# QA results · RUN · BoQs, runs, questions and decisions

Agent: wave 1, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-069 | Create a BoQ; list, rename, archive and restore | fail | `scripts/QA-S-069-boq-lifecycle.mjs` (32/36); `evidence/QA-S-069.json`; `screenshots/QA-S-069-create-dialog.png`, `-workspace.png`, `-archived.png`, `-list-after-archive.png` | RUN-1, RUN-2, RUN-3 | create prefilled from the project defaults, version A `draft`, BoQ `working`; archived: rename, inputs and Generate answer `409 boq_archived`; restore by the lead; estimator 403 on archive and restore; 200 chars (with `ĐšČć✓`) accepted, 201 refused 400 (API and the field's maxLength); archive/restore audited |
| QA-S-070 | BoQ inputs on the Setup tab | pass | `scripts/QA-S-070-setup-inputs.mjs` (23/23); `evidence/QA-S-070.json`; `screenshots/QA-S-070-setup.png`, `-approver.png`, `-policy.png` | — | "Tender A" (S01): adding S07, another rule set version, Uniclass and the Dutch seed each saved on the same working revision (`PATCH /revisions/{r}`); the project dictionary stays last, fixed; "differs from the project default" on the added classification and dictionary (D-29); `pendingChanges` models, rule set, classifications, dictionaries and the header "models, rule set, classifications, and dictionaries not applied yet"; approver read-only (no enabled control, PATCH 403); policy "classifications: firm only": a system one marked `allowed: false`, refused `409 preset_not_allowed` naming it, not offered in Setup, the one in use kept and marked "not allowed for new choices"; policy removed; Generate clears the pending list (5 → 50 lines) |
| QA-S-071 | Generate: queued → running → complete | fail | `scripts/QA-S-071-generate.mjs` (26/27); `evidence/QA-S-071.json`; `screenshots/QA-S-071-while-running.png`, `-complete.png`, `-log.png` | RUN-4 | S05 + as modelled + ACME: 44 lines equal the engine baseline `S05-default` (key, quantity, unit, element count) and all 25 HAND_BOQ rows and 11 counts match: no quantity difference. States queued → running → complete; skeleton while running; "Complete · 5 lines to confirm · 3 optional questions"; Log filters by level (UI and API); usage event `run:succeeded`; SSE `job.progress`, `job.finished` |
| QA-S-071 (failed) | A run that fails; Retry; recovery | fail | `scripts/QA-S-071-failed-retry.mjs` (12/13); `evidence/QA-S-071-failed.json`; `screenshots/QA-S-071-failed.png` | RUN-7 | the `failed` state through a manual line with formula "1 +* 2" (accepted by the API, see SHEET): run `failed` with `invalid_input`, job failed once (`attempts` 1), `run.failed` audited, "The last complete run is still shown.", `currentRunId` unchanged, Retry replaces Generate and starts a new run (fails the same way), removing the line recovers |
| QA-S-072 | Needs input: answer in the tab, regenerate | fail | `scripts/QA-S-072-needs-input.mjs` (21/22); `evidence/QA-S-072.json`; `screenshots/QA-S-072-needs-input.png`, `-questions.png`, `-answered.png`, `-complete.png` | RUN-8 | S01: `needs_input`, "2 questions need an answer before this BoQ is complete"; plain-word questions naming the affected line (C-15); one candidate click and the term picker answer both; stored as project decisions; banner "2 answers and dictionaries not applied yet" (see Notes); "Regenerate (2 new answers)"; the new run complete with 2 decisions applied; the first run unchanged (BR-06) |
| QA-S-073 | Cancel a run while queued and while running | pass | `scripts/QA-S-073-cancel.mjs` (19/19); `evidence/QA-S-073.json`; `screenshots/QA-S-073-queued.png`, `-after-queued-cancel.png`, `-history.png` | — | S07+S08 federated; a fresh S07 parse keeps the worker busy: the run waits `queued`, Cancel in the UI → run and job `cancelled`, `run.cancelled` + `job.cancelled` audited, header back on the last finished run, `currentRunId` unchanged, cancelling again `409 invalid_transition`; a second run caught `running`, cancelled through the API (200) → `cancelled`, job agrees; history lists both cancelled runs; outsider 404 |
| QA-S-074 | Two Generates: same inputs and changed inputs | pass | `scripts/QA-S-074-two-generates.mjs` (15/15); `evidence/QA-S-074.json`; `screenshots/QA-S-074-current.png` | — | estimator and lead Generate at once: one run; changed inputs: a second run beside the first. Step 3 emulated: the earlier run's own job held back 20 s (`jobs.available_at`), as the one FIFO worker never lets an earlier run finish later; the newer run stayed current |
| QA-S-075 | Re-running unchanged inputs is deterministic | pass | `scripts/QA-S-075-determinism.mjs` (13/13); `evidence/QA-S-075.json` | — | S07, 17 answers: 48 lines, 59 question ids, 17 decisions applied, identical over three runs; compareRuns all zero |
| QA-S-076 | Questions tab: filters, bulk answer, dismiss, suggestions, 3D | pass | `scripts/QA-S-076-questions-tab.mjs` (25/25); `evidence/QA-S-076.json`; `screenshots/QA-S-076-tab.png`, `-bulk.png`, `-3d.png`, `-viewer.png` | — | S07: 59 questions; kind filters exact (8 contradictions, 29 unmatched, 22 names); names by occurrences, blocking first; contradiction "the file gives the area as 320.539 m²; the geometry measures 149.422 m² (-53%…)"; bulk "In-situ concrete" → one decision per question and project-dictionary entries; info question dismissed (null answer), none on blocking ones; preselected suggestion saved in one click (TF-173); "Show in 3D" opens the viewer on the question's elements; viewer read-only, answer 403. The header overlap of RUN-8 shows in its screenshots |
| QA-S-077 | Replace a colleague's answer | pass | `scripts/QA-S-077-replace-answer.mjs` (10/10); `evidence/QA-S-077.json`; `screenshots/QA-S-077-dialog.png`, `-lead-live.png` | — | dialog: "Replace a colleague’s answer? Run lead answered “Concrete” on Dec 6. This answer applies to 2 BoQs in this project: Cost check and Tender A."; the lead's open page updates live; history keeps both answers, newest first, with who replaced; one `decision.replaced` notification to the lead |
| QA-S-078 | Decisions page: read, edit, clear, history, export | fail | `scripts/QA-S-078-decisions-page.mjs` (16/18); `evidence/QA-S-078.json`; `screenshots/QA-S-078-page.png`, `-history.png`, `-approver.png` | RUN-5 | 5 decisions as sentences, columns aligned with the header (G-049); Edit saves answer and note ("Checked on site — 1,5 m² ✓"); Clear removes the decision but not its project-dictionary entry, and the next run applies it (RUN-5); history current + earlier (D-25); CSV `decisions-P-run.csv` with status/replaced_at/replaced_by, current, replaced and cleared rows, Unicode and decimal comma intact; approver: read and history and CSV, no Edit/Clear, 403 on both |
| QA-S-079 | Decisions across BoQs and model versions | pass | `scripts/QA-S-079-decisions-across.mjs` (12/12); `evidence/QA-S-079.json` | — | S07, 14 answers: a second BoQ's first run is complete with all 14 applied and the same 59 question ids; v2 (identical bytes, parse reused) and v3 (other bytes, parsed afresh): "newer model version" shown, the same 59 question ids, no new question, 14 decisions applied, and v3 gives the same lines and quantities (question ids deterministic, rule 9) |
| QA-S-080 | Answers from other projects and the firm's answer | pass | `scripts/QA-S-080-082-firm-answers.mjs` (QA-S-080 11/11); `evidence/QA-S-080-082.json`; `screenshots/QA-S-080-other-answers.png`, `-firm-answer.png` | — | Team plan; a question answered on P-run shows on P-run2 as another project's answer: anonymised ("another project") for an estimator who isn't on P-run, named with project and person for the lead on both; the archived P-run3's answer left out; the firm's answer (the accepted proposal; not the declined one) offered, and "Use the firm's answer" stores it |
| QA-S-081 | Promote a name answer to the company dictionary | pass | `scripts/QA-S-081-promote.mjs` (16/16); `evidence/QA-S-081.json` | — | library editor, Library → answers across projects (opens on conflicts only; unticked lists 3 answers) while the project itself is 404 to them (D-26); promote into "Firm terms": new published version with the entry, the decision stays and is marked promoted (BR-05), `decision.promoted` audited; contradiction answer `409 not_promotable` and no Promote shown; estimator 403 and no Promote; a system dictionary target `400 invalid_preset` |
| QA-S-082 | Propose an answer for the firm; accept and decline | fail | `scripts/QA-S-080-082-firm-answers.mjs` (QA-S-082 17/18); `evidence/QA-S-080-082.json`; `screenshots/QA-S-082-proposals.png`, `-promote-with-approval.png` | RUN-6 | proposals 201, second `409 already_proposed`, outsider 404, newest first, estimator can't list (403); accept and decline in the UI with a reason ("…note 1,5" kept), `409 proposal_closed`, both told to the proposer, audited; with `libraryApproval` on: own acceptance `403 four_eyes`, the owner accepts; promote refused `409 library_approval_required`, nothing published; setting put back off |
| QA-S-083 | Questions answered by the firm's resolution settings | pass | `scripts/QA-S-083-resolution-answers.mjs` (13/13); `evidence/QA-S-083.json`; `screenshots/QA-S-083-settings-group.png`, `-how-calculated.png` | — | S05's thickness contradiction (stand-in for the plan's example) answered by a company resolution preset (`contradictionPreferences` → reported): grouped "Answered by your firm's resolution settings", "How it is calculated" names the settings and links the question; the project's own answer (geometry) then wins (`question.settings_for_project`, G-105) |
| QA-S-084 | Name proposals from bSDD and the name suggester | pass | `scripts/QA-S-084-name-proposals.mjs` (13/14: the one failure was the script reading the "nothing found" text too early, fixed since; the text is in the screenshot); `evidence/QA-S-084.json`; `screenshots/QA-S-084-suggest.png` | — | platform off: no "Suggest terms", `sources.bsdd not_allowed`; org opt-in refused `409 not_allowed_by_platform` (bSDD and the suggester); platform on + org on: the lookup ran (`bsdd: used`), no class for S01's material names, the tab says "bSDD found nothing that matches. The suggester isn't allowed on this platform yet."; asking applies nothing; empty name 400; `bsddLookupAllowed` put back to false. The suggester part is blocked (none configured locally, known limitation) |
| QA-S-085 | Line and element reads; earlier runs read-only | pass | `scripts/QA-S-085-reads.mjs` (30/30); `evidence/QA-S-085.json`; `screenshots/QA-S-085-line-detail.png`, `-element.png`, `-earlier-run.png` | — | `/runs/{id}/result` 302 to the stored result, `/revisions/{id}`, element lines and lines by keys for lead, estimator, approver and viewer; outsider 404; the detail names "Per Run est’s decision of Dec 6, 2026: concrete"; 3D pick lists the element's lines; `?run=` opens Sheet, Viewer and Log only, read-only for the estimator too; the earlier run unchanged (BR-06) |

## Bugs

### RUN-1 · An archived BoQ vanishes from the BoQ list: "Show archived" never appears, so it can't be found or restored in the app
- **Severity:** high
- **Role:** lead (restore), everyone on the project
- **Scenario:** QA-S-069
- **Related gap:** —
- **Steps to reproduce:** 1. Lead opens a BoQ, menu → Archive BoQ. 2. Open the project's BoQs list.
- **Script:** `docs/review/qa/scripts/QA-S-069-boq-lifecycle.mjs` (the checks that fail: "listBoqs still returns the archived BoQ (flagged), so the list can offer it", "the list offers \"Show archived\"")
- **Expected:** the list hides it by default and offers "Show archived" (F04 §6; the page has the toggle), from where the lead opens and restores it.
- **Actual:** `GET /projects/{p}/boqs` answers `[]`; the toggle is rendered only when a listed BoQ is archived, so it never shows. The archived BoQ is reachable only by its URL (restore then works from the BoQ's menu).
- **Evidence:** `listBoqs` after the archive: `[]`; `screenshots/QA-S-069-list-after-archive.png` (empty list, no toggle).
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/boq/BoqAccess.java:165` (`... WHERE project_id = ? AND NOT archived ...`) while `apps/app/app/(app)/[org]/projects/[projectId]/boqs/page.tsx:37` expects archived BoQs in the list (`all.some((b) => b.archived)`).
- **Suggested fix:** list archived BoQs too (they carry `archived: true`), or add `includeArchived` to `listBoqs` (contract first) and let the toggle ask for them.
- **Regression test:** a Java test in `services/api/src/test/...` (archive a BoQ, `listBoqs` returns it flagged) and an e2e step: archive, "Show archived", restore.

### RUN-2 · The app has no way to rename a BoQ or change its description
- **Severity:** medium
- **Role:** estimator, lead
- **Scenario:** QA-S-069
- **Related gap:** —
- **Steps to reproduce:** 1. Create a BoQ. 2. Look for a rename or description control in the workspace header, its menu, the Setup tab and the BoQ list.
- **Script:** `docs/review/qa/scripts/QA-S-069-boq-lifecycle.mjs` ("the workspace offers a way to rename the BoQ or edit its description")
- **Expected:** rename and set a description (QA-S-069 step 2; F04 §1 "name (required), description"; `updateBoq` exists).
- **Actual:** nothing in the app calls `PATCH /boqs/{id}` with a name or description; the description can only be typed in the create dialog and is never shown again. Through the API the rename works (200, Unicode kept; blank 400; viewer 403).
- **Evidence:** renameControls 0, Setup fields 0, menu items `[]` (estimator); `apps/app/src/features/boqs/boq-header.tsx` only PATCHes `{archived: false}`.
- **Suspected cause:** no UI built for `updateBoq`'s name/description.
- **Suggested fix:** an editable title (or "Rename…" in the BoQ menu) and the description on the Setup tab, for `editBoqs`.
- **Regression test:** e2e: rename from the workspace, the list shows the new name.

### RUN-3 · A double click on "Create BoQ" creates two BoQs
- **Severity:** low
- **Role:** estimator
- **Scenario:** QA-S-069
- **Related gap:** —
- **Steps to reproduce:** 1. BoQs → New BoQ, name "Double". 2. Double-click "Create BoQ".
- **Script:** `docs/review/qa/scripts/QA-S-069-boq-lifecycle.mjs` ("a double click on Create makes one BoQ")
- **Expected:** one BoQ.
- **Actual:** two BoQs named "Double" (`{"before":2,"doubles":2}`).
- **Evidence:** script output; `listBoqs` has two "Double" rows.
- **Suspected cause:** `apps/app/src/features/boqs/create-boq-dialog.tsx` (submit disabled only by `create.isPending`, which isn't set before the second click) and `createBoq` takes no `Idempotency-Key`.
- **Suggested fix:** guard the submit with a ref (or send an idempotency key per dialog opening, as `generateRun` does).
- **Regression test:** an app unit test of the dialog (two submits → one POST).

### RUN-4 · Right after Generate the workspace still says "Not generated yet" and the sheet offers "Generate the BoQ" while the run is already queued
- **Severity:** low
- **Role:** estimator
- **Scenario:** QA-S-071
- **Related gap:** —
- **Steps to reproduce:** 1. A BoQ never generated. 2. Click Generate and watch the sheet for the first two seconds.
- **Script:** `docs/review/qa/scripts/QA-S-071-generate.mjs` ("while the run is in progress the sheet never offers \"Generate the BoQ\"")
- **Expected:** from the click on, the header shows the run waiting and the sheet its skeleton (review C-05).
- **Actual:** 1.4 s after the click the API had the run `queued` while the header was still in state `none` and the sheet showed `sheet-empty` ("Generate the BoQ"); the skeleton followed once the POST answered and the runs refetched.
- **Evidence:** `[{"ms":1382,"header":"none","api":"queued"}]` (`evidence/QA-S-071.json`, under a loaded queue).
- **Suspected cause:** `apps/app/app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx:170` decides the placeholder from `headerState(boq, runs)` only, which changes after `useGenerate`'s request returns and the runs query refetches; `generate.isPending` isn't considered.
- **Suggested fix:** treat a pending Generate as active (skeleton, "Waiting to start") or set the runs cache from the 202 answer at once.
- **Regression test:** an app unit test of the placeholder with a pending Generate.

### RUN-5 · Clearing a name answer doesn't clear it: its project-dictionary entry stays, so the next run still applies the old answer and doesn't ask again
- **Severity:** high
- **Role:** estimator, lead
- **Scenario:** QA-S-078
- **Related gap:** —
- **Steps to reproduce:** 1. S01 + S05, Generate (needs input: material name questions). 2. Answer "Name of the material used for the wall" (material), "Also add name answers to the project dictionary" on (the default). 3. Decisions page → Clear that decision. 4. Generate again.
- **Script:** `docs/review/qa/scripts/QA-S-078-decisions-page.mjs` ("clearing also removes the answer's project-dictionary entry", "the cleared question returns unanswered on the next run")
- **Expected:** a cleared answer no longer applies: the next run asks the question again (F05: "change or clear any of them"; BR-05/BR-11, decisions are the project's answers and nothing is silently applied).
- **Actual:** the decision row is superseded (`cleared = true`, `decision.cleared` audited), but the project dictionary's version keeps the entry `answer:material:<raw>` = `non_physical` that the answer wrote. The next run resolves the name from the project dictionary: complete, 0 questions; the Decisions page shows nothing for it and the line's "How calculated" names the dictionary, not a decision. The user believes the answer is gone while it still shapes the BoQ.
- **Evidence:** after the clear the project dictionary still lists `answer:material:Name of the material used for the wall` (with `answer:layer_material:…` and `answer:space_name:Room`), and the next run is `complete` instead of `needs_input` (script output, 16/18); an earlier probe showed the same: the entry kept, the run complete, 0 questions.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/boq/Decisions.java:209` (`clear`) only supersedes the decision row; the entry the answer added to the project dictionary (`addToProjectDictionary`, written by `upsert`) is left in place. Replacing an answer rewrites the entry, so only clearing is affected.
- **Suggested fix:** when clearing a name decision whose answer wrote an `answer:<field>:<raw>` entry, publish a project-dictionary version without that entry (in the same transaction), and say so in the clear's confirmation.
- **Regression test:** a Java test in `services/api/src/test/...` (answer with `addToProjectDictionary`, clear, the project dictionary has no `answer:` entry for it) and an engine-backed e2e step: clear, Generate, the question is back.

### RUN-6 · With library approval on, owners and library editors see "Promote" on a name answer, which is refused, and are never offered "Propose"
- **Severity:** medium
- **Role:** owner, library editor
- **Scenario:** QA-S-082
- **Related gap:** —
- **Steps to reproduce:** 1. Org settings: library changes need approval (`libraryApproval` on). 2. As the owner, open the project's Decisions page with a name answer. 3. Click "Promote" and pick the company dictionary.
- **Script:** `docs/review/qa/scripts/QA-S-080-082-firm-answers.mjs` ("with approval on, the owner's Decisions page offers Propose, not a Promote that is refused")
- **Expected:** with approval on, a governance role proposes the answer like anyone else (F10 "library approval": a change needs a second person), so the row offers "Propose".
- **Actual:** the row offers "Promote" only; the API answers `409 library_approval_required` ("propose the answer, and another person accepts it"), but "Propose" is hidden for exactly these rows, so the owner and library editors have no way to put a name answer to the library from the Decisions page.
- **Evidence:** the owner's name-answer row: `{"promote":1,"propose":0}` while the contradiction rows show "Propose for the firm"; Promote's dialog then says "Your organisation asks for a second person on Library changes: submit the draft for approval, or propose the answer." with no way to propose (`screenshots/QA-S-082-promote-with-approval.png`); API `409 library_approval_required`, dictionary version unchanged (`evidence/QA-S-080-082.json`, `promoteWithApproval`).
- **Suspected cause:** `apps/app/src/features/decisions/decisions-table.tsx:142-144`: `promotable` depends on the role only (`orgCan("promoteDecisions")`, `apps/app/src/lib/permissions.ts:32`), and `proposable` requires `!promotable`; neither looks at the org's `libraryApproval` that `Decisions.promote` checks (`Decisions.java:230`).
- **Suggested fix:** when the org's library approval is on, treat the row as not promotable (show "Propose" for everyone who may answer or promote).
- **Regression test:** an app unit test of the decisions table with `libraryApproval` on (owner sees Propose, not Promote).

### RUN-7 · A failed run shows the engine's parser text ("Generating failed: Unexpected '*' at 3 in '1 +* 2'") and nothing says which line or what to do
- **Severity:** medium
- **Role:** estimator
- **Scenario:** QA-S-071 (state `failed`)
- **Related gap:** the SHEET area's finding that the API accepts a manual line with an unreadable formula
- **Steps to reproduce:** 1. A generated BoQ. 2. `POST /boqs/{id}/manual-items` with `formula: "1 +* 2"` (accepted, 201). 3. Generate.
- **Script:** `docs/review/qa/scripts/QA-S-071-failed-retry.mjs` ("the message is in plain words, not the engine's parser text")
- **Expected:** the header names the problem in the user's words and the line it comes from ("The formula of manual line 'Bad formula' can't be read"), with a way to it; Retry with the same inputs isn't the only action offered.
- **Actual:** the run fails (`invalid_input`), the header shows the raw engine message, the run's `errors` hold nothing more, and Retry runs the same inputs into the same failure. The rest is right: the last complete run stays shown, `currentRunId` doesn't move, `run.failed` audited, removing the line and generating again recovers.
- **Evidence:** `evidence/QA-S-071-failed.json` (`failed.error`: `{"code":"invalid_input","message":"Unexpected '*' at 3 in '1 +* 2'"}`); `screenshots/QA-S-071-failed.png`.
- **Suspected cause:** the worker passes the evaluator's `ExprError` text through as the run's error (`engine/ifc_boq/worker.py`), and the header prints `run.error.message` as is; the manual item isn't validated through the engine when saved.
- **Suggested fix:** validate manual-line formulas when saved (preview through the engine, rule 4) and, for a run that still fails on input, carry the line or element in `error.details` and word the header from `error.code`.
- **Regression test:** an engine test that a bad manual formula fails with details naming the item; an app unit test of the header for `invalid_input`.

### RUN-8 · In "needs input" the BoQ header prints "N questions need an answer" over the line count at 1440 px
- **Severity:** medium
- **Role:** everyone on the project
- **Scenario:** QA-S-072 (also seen in QA-S-076)
- **Related gap:** G-041 (the header's one line)
- **Steps to reproduce:** 1. A BoQ whose run needs input, a 1440 × 900 window. 2. Look at the header line after the BoQ's name.
- **Script:** `docs/review/qa/scripts/QA-S-072-needs-input.mjs` ("the header's line count and \"questions need an answer\" don't overlap (1440 px)")
- **Expected:** "5 lines · generated … · 2 questions need an answer · 3 lines to confirm" readable on one line, "generated …" giving way first.
- **Actual:** "5 lines" and "2 questions need an answer" are drawn on top of each other ("5 Lineestions need…"); with S07 also "54 optional questions" runs under "Generate again".
- **Evidence:** bounding boxes at 1440 × 900: line count x 467.1–521.7, "2 questions need an answer" from x 490.6, same y (31 px overprinted); `screenshots/QA-S-072-needs-input.png`, `QA-S-072-answered.png`, `QA-S-076-tab.png`, `QA-S-076-3d.png`, `QA-S-084-suggest.png` (there "3 lines to confirm" also runs under "Answer 2 questions"); the 071 "complete" header (shorter) is fine (`QA-S-071-complete.png`).
- **Suspected cause:** `apps/app/src/features/boqs/boq-header.tsx` `CurrentRunSummary`: `run-summary` is `min-w-0` inside an `xl:flex-nowrap` row, so it shrinks below its `shrink-0 whitespace-nowrap` line count, which then overflows into the next item; the other items are `shrink-0` too.
- **Suggested fix:** keep the summary at least as wide as the line count (`min-w-fit` on the line count's box, `overflow-hidden` on the "generated" part), or let the row wrap when the items don't fit.
- **Regression test:** a Playwright layout check at 1440 px for a needs-input BoQ (bounding boxes don't intersect).

### RUN-9 · One firm's long line import holds a platform-wide lock for minutes: every org's Generate, uploads, new BoQs and sign-ins answer 500
- **Severity:** critical
- **Role:** everyone, every org
- **Scenario:** QA-S-073, QA-S-079 (seen in all of this area's scripts running at the time)
- **Related gap:** —
- **Steps to reproduce:** 1. In org A, apply line edits with many manual lines in one request (`POST /boqs/{id}/overrides/batch` (`applyLineEdits`), as an Excel import does; the SHEET area's script did it on "QA Sheet Firm" at 07:53Z). 2. Meanwhile, in org B, Generate, upload a model, create a BoQ or sign in.
- **Script:** `docs/review/qa/scripts/QA-S-073-cancel.mjs` ("script error": `POST /revisions/{id}/runs answered 500`), `QA-S-079-decisions-across.mjs` (`PATCH /revisions/{id} answered 500`)
- **Expected:** one org's large edit is slow for that org only; other orgs are unaffected (NFR, tenant isolation of load).
- **Actual:** for about five minutes (07:53–07:58Z) the API's 10 database connections were all taken by transactions waiting on one open transaction (4 minutes old, in "QA Sheet Firm"): the worker's job progress and heartbeats, audit inserts, realtime events and a sign-in's session update queued behind it; every other request waited 30 s for a connection and answered `500 internal` (`CannotGetJdbcConnectionException`, 151 in four minutes). Generate (`POST /revisions/{id}/runs`), `PATCH /revisions/{id}`, `POST /projects/{id}/models` and `POST /projects/{id}/boqs` failed in other orgs; nine of this area's scripts died.
- **Evidence:** `evidence/QA-S-RUN-platform-stall.json` (pg_stat_activity with `pg_blocking_pids`, the pool timeouts per minute, the locked rows).
- **Suspected cause:** two things together. (1) `boq_event()` takes one global `pg_advisory_xact_lock(384214905)` (`V8__realtime_and_notifications.sql:18`) and keeps it to the end of the caller's transaction, so any long transaction that emits an event (audit, job progress, entity change) serialises every org's writes behind it. (2) `Adjustments.applyLineEdits` builds its answer after `change(...)` with `findManual(boq, id)` for each added line, and each `findManual` reads all of the BoQ's manual items (`Adjustments.java:120`, `:375`): N added lines are N full reads inside the transaction, so the lock is held for minutes. The pool of 10 then drains.
- **Suggested fix:** take the event ordering lock only around the insert (a sequence assigned at commit, or a separate short transaction / outbox for events), and build `applyLineEdits`' answer from one read of the BoQ's items (a map by id); add a statement timeout for request transactions.
- **Regression test:** a Java test: `applyLineEdits` with 2,000 manual lines makes one manual-items read; a load test where one org imports while another generates (the second never waits on the first).

## Notes

- The shared engine queue was very long during this run (60–100 parses queued from all agents); scripts wait up to 40 minutes for a parse (`run.modelWith` in `scripts/QA-S-069-085-run-lib.mjs`). Each org's onboarding adds its sample project's parse.
- An identical file uploaded again in the same org reuses the parse (BR-08, no job), so a "busy worker" needs other bytes: `run.freshCopy` adds a STEP comment after the header line.
- To shorten the queue, `run.runOrg` cancels its own org's queued sample-project parse ("Duplex (sample)", `POST /jobs/{id}/cancel` as the owner) right after onboarding; scripts that crashed had their orphaned parse jobs cancelled the same way, by their creators. Only this area's own jobs were touched.
- A `sed` meant for this area's scripts also switched five other areas' scripts (QA-S-035-036, 037, 040, 043, 097) from `qa.modelWith` to `run.modelWith`; they were put back to `qa.modelWith` within minutes, with no other change.
- A failed run has no ordinary product path: answers are validated (`400 invalid_answer`, an unknown term `409 draft_has_problems`), a version in use can't be deleted, and the other presets tried (Uniclass among them) ran. The path used is a manual line with an unreadable formula, which the API accepts (SHEET area's finding) and the engine refuses (`invalid_input`): QA-S-071-failed covers the `failed` state, the header, Retry (a new run, failing the same way, the job not retried: `attempts` 1) and recovery.
- QA-S-074 step 3 ("the earlier run finishes later") can't happen with one FIFO worker; it was emulated by holding the earlier run's own job back 20 s (`jobs.available_at`, own row): the newer run stayed current.
- QA-S-076: the model filter exists only for a BoQ with several models (S07 alone has none); sorting names by occurrences is the tab's fixed order, not a control. `?question=` is used only above 300 GlobalIds (`viewer-tab.tsx`); below, "Show in 3D" carries `guids=` (checked against the question's elements); the viewer draws them strongly and frames them, with no DOM marker (screenshot).
- QA-S-072: answering a name question with "Also add name answers to the project dictionary" makes the banner read "2 answers and dictionaries not applied yet" (the answers' dictionary entries count as a changed input); right after load it reads "dictionaries not applied yet" until the questions load. Not recorded as a bug.
- QA-S-083 used S05's thickness contradiction, as the plan's example needs a contradiction the firm's resolution settings can answer.
- QA-S-084: the platform's `bsddLookupAllowed` was false before and is false after (the script restores it in `finally`); the name suggester is unconfigured locally (known limitation "AI name suggestions"), so its part is only checked as `unconfigured`.
