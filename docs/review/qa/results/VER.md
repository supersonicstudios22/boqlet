# QA results · VER · Versions, review, approval and the change report

Agent: wave 1, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-120 | Save version with approval off | pass | `scripts/QA-S-120-121-save-version.mjs` (82/82); `evidence/QA-S-120-locked-matrix.json`; `screenshots/QA-S-120-save-dialog.png`, `screenshots/QA-S-120-versions-tab.png` | — | UI save as estimator (note in Czech/Serbian, tick required); A `issued`, `openQuestionsAtSave` 2, frozen run + one Excel; B draft, `basedOnRevisionId` = A, same inputs; frozen Excel byte-identical across two API downloads and the Versions tab's; writes to A as owner/lead/estimator `409 revision_locked`, as approver/viewer `403` or `409 revision_locked` (state checked first for some), none succeeds; `version.saved` audited |
| QA-S-121 | Save refused while changes are pending | pass | same script (15/15); `screenshots/QA-S-121-pending.png` | — | edit → `409 not_ready` `{reason: pending, pendingChanges: [adjustments]}`; an answer adds `decisions` and `inputs.dictionaries` (the answer is published to the project dictionary); UI: Save disabled, the header says "Generate again…" in visible text (the button's tooltip never shows on the disabled button: note); Generate then save → B; two saves at once: one `200`, one `409 revision_locked`; C next |
| QA-S-122 | Version labels never reused (A … Z, AA) | fail | `scripts/QA-S-122-version-labels.mjs` (10/11); `evidence/QA-S-122-labels.json` | VER-1 | 27 saves A…Z, AA; AB next; forced A and " Z " refused `409 label_taken`; a lowercase "c" beside "C" is accepted |
| QA-S-123 | Open a saved version read-only | fail | `scripts/QA-S-123-open-saved-version.mjs` (30/32); `screenshots/QA-S-123-viewer-version-A.png`, `screenshots/QA-S-123-est-version-A.png` | VER-2 | viewer and estimator: `?version=` opens A, only Sheet/Viewer/Log, no cell editor, no Add line, A's frozen lines (no edits, no exclusion) and positions, Back to working restores every tab; the header keeps the working version's actions (VER-2) |
| QA-S-124 | Submit for review with chosen reviewers | fail | `scripts/QA-S-124-125-submit-and-request-changes.mjs` (37/39); `screenshots/QA-S-124-submit-dialog.png`, `screenshots/QA-S-124-review-tab-approver.png` | VER-3 | candidates from the API = owner, both leads, both approvers (not estimator, viewer); the dialog lists exactly them; viewer/estimator/stranger as reviewer `400 invalid_reviewer`; none `400`; no tick `400`; approver/viewer submit `403`; estimator save `403`, approver save of a draft `409 not_approved`; UI submit (Unicode message) → `in_review`, reviewers set, message stored as first comment, `revision.submitted` audited; both reviewers told in app (project, message, `openQuestions` 2) and by email (subject "A BoQ is ready for your review: Ver A A · P-ver …", "2 questions open", "Message: …"; G-009 holds) but the email does not say who asked (VER-3); submitter and unchosen lead not asked; resubmit `409 invalid_transition`; Review tab only while in review; viewer: no Approve, no comment box |
| QA-S-125 | Request changes needs a comment | fail | same script (21/22); `screenshots/QA-S-125-after-request.png` | VER-3 | UI comment on a line by the approver: author, time, line kept; `revision.commented` audited without the text (TF-091); estimator may comment, viewer `403`, blank `400`; request changes by estimator/viewer `403`; empty, blank and missing comment `400` (UI Send disabled while empty); with a comment → `draft`, outcome `changes_requested`, audited, submitter told in app and by email (the email lacks the comment, VER-3), the other chosen reviewer told; again on a draft `409 invalid_transition`; Review tab gone |
| QA-S-126 | While in review: edits withdraw it; Generate and import are refused | pass | `scripts/QA-S-126-edit-while-in-review.mjs` (27/27); `screenshots/QA-S-126-in-review-readonly.png` | — | Generate and the edits import `409 revision_in_review`; by API a line edit, an input change and a manual line each withdraw the review (`revision.review_withdrawn` reason `edited`, both reviewers told), a no-op input PATCH keeps it; viewer/approver line edits `403`. The UI makes the version read-only in review (no cell editor, no Generate, no Add line) and offers "Withdraw review" with a confirm dialog, so the "warn before an edit" path of the plan does not exist in the UI: this is the code's documented behaviour (`state-machines.md` as fixed by G-121, plan disagreement 4). Withdraw: estimator and approver `200`, viewer `403`, on a draft `409 invalid_transition` |
| QA-S-127 | Approve, edit after approval, save the approved version | pass | `scripts/QA-S-127-approve-and-save.mjs` (32/32); `screenshots/QA-S-127-reopen-warning.png` | — | estimator/viewer approve `403`; UI approve by appr → `approved`, audited, submitter told in app and by email, other chosen reviewer told; approve again `409 invalid_transition`; request changes on approved `409`; Generate on approved `409 revision_in_review`; estimator/viewer save approved `403`. An answer given in a second BoQ "Ver B" of the same project: dry run lists Ver A's approved version; the UI warns ("This version goes back to draft…: Ver A, version A (approved)") before saving and nothing changes until confirmed; then Ver A is `draft` (`revision.review_withdrawn`, `decision_changed`), reviewers told. Generate, resubmit to the lead, lead approves and saves in the UI (`saveApproved` dialog, no second tick) → A `issued`, B opens; withdraw on saved A `409 revision_locked` |
| QA-S-128 | Four-eyes, chosen reviewers, strict four-eyes | fail | `scripts/QA-S-128-four-eyes.mjs` (31/32); `evidence/QA-S-128-codes.json`; `screenshots/QA-S-128-not-chosen-owner.png`, `screenshots/QA-S-128-approver-not-saver.png` | VER-4 | a lead cannot change org settings (`403`); fourEyes: the submitting lead's `approve`/`saveApproved` false, approve and save `403 four_eyes`, the owner saves; onlyChosenReviewers: owner, appr2 and lead (not chosen) `approve` false, approve and request changes `403 not_chosen_reviewer`, no Approve button for the owner; but appr2 (not chosen) has `withdraw: true` and ends the review with `POST /revisions/{r}/reopen` `200` (VER-4); appr approves, lead2 (chosen) told "by Ver appr"; approverNotSaver: appr `saveApproved` false, no Save button and the "someone else saves" hint, save `403 approver_not_saver`, appr2 saves; with all three on, a submitter who chose themself gets `403 four_eyes`; options off restore the default. Note: the submitting lead may request changes on their own submission under four-eyes (`200`) |
| QA-S-129 | Approval needs the plan feature | pass | `scripts/QA-S-129-approval-needs-plan.mjs` (8/8); `screenshots/QA-S-129-free-approval-switch.png` | — | Free: `402 limit_reached` `{limit: approvalWorkflow}` (also for `fourEyes` alone); switch disabled with "Not part of your plan…". Neighbour: a Team org with a version in review dropped to Free: approve/submit permissions go false, `withdraw` stays, the estimator withdraws and saves directly |
| QA-S-130 | Confirm and reopen a BoQ | pass | `scripts/QA-S-130-confirm-reopen.mjs` (160/160: 155 approval off, 5 approval on); `evidence/QA-S-130-sweep.json`; `screenshots/QA-S-130-confirmed.png` | — | confirm needs the tick for a changed version (`400` without), saves the working version as B first, opens no new working version (BR-21), `boq.confirmed` audited, members told. Sweep of every write operation of `openapi.yaml` on the confirmed BoQ/its versions: none succeeds (`409 boq_confirmed`/`revision_locked` or `403`); share links and exports keep working. Reopen lead-only, reason required (`400` blank), `boq.reopened` audited with the reason, new working version C from B; archive/restore keeps it confirmed. The approval-on part (QA-S-130b in the same script) passed too |
| QA-S-131 | Change report: runs, versions, BoQs | pass | `scripts/QA-S-131-132-model-version-and-changes.mjs` (33/37; the 4 failures were the script's, see notes); `screenshots/QA-S-131-est-changes.png`, `screenshots/QA-S-131-viewer-changes.png` | — | three reports (v2 run vs saved A, vs the earlier run on v1, vs another BoQ "Ver C"): added/removed counts and every listed line's before, after, delta and Δ % match the two runs' lines, each line counted once, none listed without a change, no changed quantity missing, added/removed lines carry causes; the edited wall shows `engineQuantity` 18.69 under the edit 20.56 (`override_changed`); the door is an added element and lists its lines; `minDeltaPct` leaves out exactly the lines under it. UI (estimator and viewer): the summary shows the API's counts, elements listed, Excel `…_changes_run<from>-<to>.xlsx`; the viewer may compare and export; another project's run refused. The 4 failed checks ("hidden" count 3, Show) came from the script counting the starting rows at the tab's 1 % default threshold instead of 0 %: 1 line under 1 % + 2 under 50 % = 3 is right, and Show sets 0 % (more rows than the start). Script corrected; not re-run |
| QA-S-132 | New model version under a working BoQ | pass | same script (17/17); `screenshots/QA-S-132-new-version-notice.png`, `screenshots/QA-S-132-changes-vs-A.png` | — | S18 → S19 (realistic ArchiCAD revision pair, not the S03 → S09 stand-in): v2 uploaded with a Unicode note, ready as number 2; the BoQ is marked, the working version keeps v1 (BR-07), no pending change and the run unchanged (BR-08), the lead is told in the app (no email, as built), saved A keeps v1; "Use v2" in the header switches the working version and is a pending change until Generate; after Generate only new questions are open (the v1 answers carry over) and the door adds lines; the Changes tab compares with saved A by default; B saved, the mark goes |

## Bugs

### VER-1 · A version label that differs only by case ("c" beside "C") is accepted as a new label
- **Severity:** low
- **Role:** estimator (anyone who saves a version)
- **Scenario:** QA-S-122
- **Related gap:** —
- **Steps to reproduce:** 1. Save versions A, B, C. 2. Save the working version with `label: "c"` (`POST /revisions/{r}/issue`).
- **Script:** `docs/review/qa/scripts/QA-S-122-version-labels.mjs` (the check that fails: "forcing 'c' while 'C' exists is the same label: 409 label_taken")
- **Expected:** BR-26: labels are never reused; "c" and "C" read as the same version on paper and in Excel, so `409 label_taken` (as " Z " with spaces already is: the label is stripped before the check).
- **Actual:** `200`, the version is saved as "c" next to "C".
- **Evidence:** `INFO`/check line `200 label=c`; `evidence/QA-S-122-labels.json` (`all`: …,"c",…,"C",…).
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/boq/Boqs.java:341` compares `label = ?` case-sensitively (and `insertRevision`, `:367`).
- **Suggested fix:** compare `lower(label) = lower(?)` in both places (and a unique index on `(boq_id, lower(label))`).
- **Regression test:** a Java test in `services/api/src/test/java/com/boqlet/api/boq/` saving "c" after "C" expects `409 label_taken`.

### VER-2 · A saved version opened read-only keeps the working version's actions and notices in the header
- **Severity:** low
- **Role:** lead, estimator (anyone with `editBoqs`/`saveVersion`)
- **Scenario:** QA-S-123
- **Related gap:** —
- **Steps to reproduce:** 1. Save A; in the working version make an edit (not generated). 2. As the estimator open Versions → A ("Open", `?version=`).
- **Script:** `docs/review/qa/scripts/QA-S-123-open-saved-version.mjs` (the checks that fail: "est: no 'generate' on a saved version", "est: no 'save-version' on a saved version")
- **Expected:** the saved version is shown read-only (F09 §3, `page.tsx:44`): no edit controls; actions that change the BoQ belong to the working version and are not offered over a saved one (or are clearly labelled as the working version's).
- **Actual:** the grid is read-only (no cell editor, no Add line) and only Sheet/Viewer/Log show, but the header above the "You are looking at saved version A (read-only)" banner keeps "C · Working · last saved B", "Generate again", "Save version", "Share" and the notice "1 edit not applied yet. Apply now (generate again)". They act on the working version C, not on A, while the page shows A. At 1440 px the header's "5 lines" also overlaps "2 questions need an answer…" and "3 lines to confirm" is cut off.
- **Evidence:** `screenshots/QA-S-123-est-version-A.png`; script output `FAIL … est: no 'generate' on a saved version · 1`, `… 'save-version' … · 1` (the viewer has neither: pass).
- **Suspected cause:** `apps/app/app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx:108` renders `<BoqHeader boq={boq.data} …>` the same way whether `viewing`/`pastRun` is set; `readOnlyView` only filters the tabs.
- **Suggested fix:** pass `readOnlyView` to `BoqHeader` and, while it is set, show the viewed version's label and status and hide Generate/Save/Apply-now (keep a "Back to the working version" action); fix the header's overflow at 1440 px.
- **Regression test:** an e2e-java (or app unit) spec opening `?version=` as an estimator: no `generate`, `save-version` or pending-edit notice.

### VER-3 · Review emails leave out who asked and what the reviewer asked for
- **Severity:** low
- **Role:** approver (review request), estimator (changes requested)
- **Scenario:** QA-S-124, QA-S-125
- **Related gap:** G-009 (fixed: project, message and open questions are now in the request; this is what is still missing)
- **Steps to reproduce:** 1. Estimator "Ver est" submits for review to appr and appr2 with a message. 2. appr requests changes with the comment "Please re-check the opening deduction." 3. Read MailHog.
- **Script:** `docs/review/qa/scripts/QA-S-124-125-submit-and-request-changes.mjs` (the checks that fail: "appr's email names who asked for the review", "the email carries the reviewer's comment")
- **Expected:** the request names the submitter (the bell says "{by} asks you to review {boq}, version {revision}"); a "Changes were requested" email says what to change (the comment is required precisely so the submitter knows), and who asked.
- **Actual:** request body: "A BoQ is ready for your review: Ver A A · P-ver …. 2 questions open. Message: Please check the walls — díky, Đorđe" + link, no submitter. Changes-requested body: "Changes were requested on a BoQ: Ver A A · P-ver …." + link, no comment, no reviewer. (Subject, project, message and open-question count are right: G-009 holds.)
- **Evidence:** MailHog bodies quoted in the script output (`s124` log): `FAIL … appr's email names who asked for the review · A BoQ is ready for your review: Ver A A · P-ver mxbi78xo806b. 2 questions open. Message: …`; `FAIL … the email carries the reviewer's comment · Changes were requested on a BoQ: Ver A A · P-ver mxbi78xo806b. Open in boqlet: …`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/mail/EmailDelivery.java:404` (`default -> fullSubject + "."`) never uses `params.by`; `services/api/src/main/java/com/boqlet/api/boq/Boqs.java:205` notifies the submitter with `Map.of()`, so the comment is not in the notice.
- **Suggested fix:** in `wording`, add "{by} asks you to review" / "{by} requested changes" / "{by} approved" lines from `params.by`; pass the comment as `message` in `Boqs.review`'s notices.
- **Regression test:** a Java unit test of `EmailDelivery.wording` for `revision.review_requested` and `revision.changes_requested` with `by` and `message`.

### VER-4 · With "only the chosen reviewers", an approver who was not chosen can still end the review by Withdraw
- **Severity:** high
- **Role:** approver (and lead) not chosen as reviewer
- **Scenario:** QA-S-128
- **Related gap:** —
- **Steps to reproduce:** 1. Org on Team with `approvalRequired` and `onlyChosenReviewers` on. 2. The estimator submits Ver A to appr and lead2. 3. appr2 (an approver of the project, not chosen) calls `POST /revisions/{r}/request-changes` → `403 not_chosen_reviewer`, then `POST /revisions/{r}/reopen` (Withdraw).
- **Script:** `docs/review/qa/scripts/QA-S-128-four-eyes.mjs` (the check that fails: "appr2 (not chosen) cannot end the review by Withdraw either")
- **Expected:** review D-28 / DEC-61: with the option on, approving and requesting changes are left to the reviewers the version was sent to; someone who was not asked cannot decide the review, so Withdraw (which ends the review just like Request changes, without even a comment) is refused for them (`403 not_chosen_reviewer`) and their `withdraw` permission is false. Withdraw stays with the submitter's side (submitter, estimators, leads).
- **Actual:** `200`, the version goes back to `draft` (`revision.review_withdrawn`, reason `withdrawn`); appr2's revision permissions say `withdraw: true`, so the strip shows "Withdraw review" to them. The same path lets any approver end a review without the comment Request changes requires.
- **Evidence:** `FAIL QA-S-128 · appr2 (not chosen) cannot end the review by Withdraw either · 200 undefined withdraw=true`; the same run: `appr2 requesting changes: 403 not_chosen_reviewer` (pass).
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/boq/BoqAccess.java:456` grants `withdraw` to `estimator || approver || submitter` without the `notChosen` check that `approve` has (`:454`); `Boqs.withdraw` (`Boqs.java:215`) relies on that permission only.
- **Suggested fix:** for a reviewer-side actor (approver without `saveVersion`), apply `notChosen` to `withdraw` as to `approve` (or limit Withdraw to the submitter and those with `saveVersion`, and leave reviewers Request changes with its comment); answer `403 not_chosen_reviewer`.
- **Regression test:** a Java test in `services/api/src/test/java/com/boqlet/api/boq/` (onlyChosenReviewers on, an unchosen approver's reopen → `403`, permission `withdraw` false), and a line in the shared scenario for review permissions.

### VER-5 · Downloading a just-saved version's Excel before its export job has run says "Not found, or you don't have access"
- **Severity:** medium
- **Role:** estimator (anyone who can see the BoQ)
- **Scenario:** QA-S-120 (neighbour)
- **Related gap:** —
- **Steps to reproduce:** 1. Save a version (A) while the engine queue is busy. 2. At once open Versions and click A's "Download" (or `GET /exports/{frozen.exportIds[0]}/download`) while the export job is still `queued`.
- **Script:** `docs/review/qa/scripts/QA-S-120-frozen-excel-before-ready.mjs` (only reproducible while the queue is busy; the checks that fail: "the API does not answer 404 for an export that exists but is not written yet", "UI: Download says the Excel is still being written", "UI: no failed request in the console")
- **Expected:** the export exists and the user may see it, so the API says it is not ready yet (`409 export_not_ready` with the job status, as the org data export already does in `OrgDataExports.download`) and the Versions tab says "The Excel is still being written, try again in a moment" (or shows the row as preparing with the button disabled until the job succeeds).
- **Actual:** `404 not_found`; the tab shows "Not found, or you don't have access." under the row and the console logs a failed request (404). Once the job runs (minutes later, under load) the same button works. A user who saves and downloads at once is told the version they just saved does not exist or is not theirs.
- **Evidence:** script output `INFO API download while the job is queued: 404 not_found`, `FAIL … UI: Download says the Excel is still being written · Not found, or you don't have access.`; `screenshots/QA-S-120b-download-before-ready.png`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/boq/BoqExports.java:288`: `if (row.key() == null) throw BoqAccess.missing("export");`; `apps/app/src/features/versions/versions-tab.tsx:85` offers Download as soon as an export id exists, whatever its job status.
- **Suggested fix:** in `BoqExports.download`, answer `409 export_not_ready` (details: job status) when the export exists but has no key; in the Versions tab, show the frozen Excel as preparing (poll the export's job) and map `export_not_ready` to a "still being written" message.
- **Regression test:** a Java test in `services/api/src/test/java/com/boqlet/api/boq/` downloading an export whose job has not run expects `409 export_not_ready`; an app unit test of the versions tab's message for that code.

## Notes

- **Samples.** The plan names S07 (13.6 MB) for "Ver A"; every VER script uses S01 (tiny, 2 open blocking questions, 5
  lines) instead, and QA-S-131/132 use the new public revision pair S18 → S19 (ArchiCAD rev 1/rev 2 of one model,
  GlobalIds kept, a door added) from `fetch-samples.sh` rather than the S03 → S09 stand-in. The engine queue was
  shared by every wave-1 agent (70–100 parses queued for most of the run, parses waiting 10–25 minutes), so a small
  sample kept the VER runs from adding load; the state machine does not depend on the model.
- **Load.** Each new org gets the sample Duplex project and its parse (`OrgController.java:56`); the VER setup cancels
  that queued parse (`POST /jobs/{id}/cancel`) since no VER scenario uses it. Several first runs timed out in
  `qa.waitVersion` (600 s) behind the queue; the area helper waits up to an hour, and those scripts were re-run.
- **Doc vs code (plan disagreement 4).** Tested the code: by API, line edits, manual lines, input changes and
  answers withdraw a review; Generate and the edits import answer `409 revision_in_review`; the UI keeps the version
  read-only in review and offers Withdraw (no "warn, then edit" path). `state-machines.md` now says exactly this
  (G-121); F09's status matches. No disagreement left.
- **Decisions on a confirmed BoQ.** Answers are project decisions: answering a question a confirmed BoQ's run used is
  accepted (`200`) and leaves the confirmed BoQ (its run, lines, edits) unchanged; it becomes a pending change of the
  next working version after Reopen. Not a bug (BR-27 is about the BoQ; decisions are the project's).
- **Answers publish to the project dictionary.** An answer adds `inputs.dictionaries` to a BoQ's pending changes (the
  answer is published to the project dictionary, `addToProjectDictionary` default); clearing the answer later does not
  remove the dictionary entry, so the pending change stays until Generate. Observed in QA-S-121 and QA-S-130.
- **Save button tooltip.** The disabled "Save version" carries its reason in a tooltip that never appears (a disabled
  button gets no hover or focus; `components/ui/tooltip.tsx` itself says a disabled action's reason must be visible
  text). The reason is visible anyway in the header ("Inputs changed since this run … Generate again"), so not filed.
- **Four-eyes and request changes.** Under `fourEyes` the submitter may still request changes on their own submission
  (`200`): four-eyes covers approve and save only (permissions.md), so not filed.
- **Emails.** Review requested, approved and changes requested go to MailHog with project, BoQ and version in the
  subject (G-009 holds); withdrawn reviews and new model versions are in-app only (category null), as built.
- **QA-S-131/132** passed on the third run (the first two ended in setup during the pool exhaustion below and behind
  the queue).
- **API connection pool.** From 07:54 to 07:57 UTC the API logged ~150 `HikariPool-1 - Connection is not available
  (total=10, active=10, waiting=10)` errors; requests answered `500 internal` (e.g. `GET /boqs/{id}`) and scheduled
  tasks failed. It recovered by itself. Load from all wave-1 agents at once; not filed in VER, but the orchestrator
  may want a load scenario on the 10-connection pool.
- **Platform settings:** none changed. Org settings changed only on the area's own orgs.

## Rerun

- **QA-S-131/132, 2026-12-06 ~12:30 UTC (PRJ rerun agent):** `node docs/review/qa/scripts/QA-S-131-132-model-version-and-changes.mjs` with the VER agent's last fixes, queue nearly idle: **QA-S-132 PASS (17/17), QA-S-131 PASS (37/37)** in 82 s. The edited wall line reports `changed`, 18.69 → 20.56 m² (`engineQuantity` 18.69, delta 1.87, +10.0 %, cause `override_changed`); the uploader got one `boq.new_version_available` notice; no email to the lead (in-app only, as built). No app failure: VER's table is unchanged, no VER-6.
