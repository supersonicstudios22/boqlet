# F09 Versions, confirmation, optional approval, audit

> **Status (2026-11-22):** Built. Working version, Save version, Confirm/Reopen, optional review and approval with four-eyes, project and org audit are built (`services/api/src/main/java/com/boqlet/api/boq/Boqs.java`, `apps/app/src/features/versions`). A confirmed BoQ may be archived and restored (P54 Q54, TF-096). Cancelled jobs, failed parses, failed or cancelled runs and review comments are audited (TF-034, TF-091); every `403` names the required role (TF-013); events past the plan's `auditLogRetentionDays` are deleted (BR-51, Q45). The review screen names who made each line edit and when (review WP-C3, C-13). A firm may leave the approval to the chosen reviewers and ask for strict four-eyes (approver ≠ saver); the other chosen reviewers are told who approved (review D-28, D171). Audit events say what changed (before and after of answers, line edits, manual lines; a published version and its note), §6 lists the names the code writes, an Excel import is `edits.imported`, and a question's earlier answers are on the Decisions page and in its CSV (review D-25, D168).
> **Not built / differs** (also in [known limitations](../known-limitations.md)):
> - With approval on, the app shows a version in review or approved read-only (its edit permissions are off; Withdraw is the way back to `draft`); the API still takes edits and answers then, and withdraws the review, while Generate and the edits import answer `409 revision_in_review` ([state machine](../../domain/state-machines.md#boqrevision-working-and-saved-versions-p29)).

## Purpose

A BoQ is a living document while the design develops, until the firm says it is done (P29).
Along the way people need fixed points they can send, compare and go back to, and firms that
want a formal check before something leaves the office can switch one on. Nothing is rigid by
default.

## The model in one paragraph

Every BoQ always has a **working version**: editable, regenerated as models change (internally
a `BoqRevision` in `draft`). **Save version** locks a snapshot with a label (A, B, C…) and a
note, and work continues at once in a new working version carried over from it. **Confirm**
marks the whole BoQ as done: it saves a final version if anything changed and makes the BoQ
read-only; **Reopen** makes it workable again. Firms that want review and approval before a
version is saved switch on `approvalRequired`; everyone else never sees those steps. Archiving
a **project** (F02) is separate: it makes the whole project read-only and stops it counting as
active.

## Behaviour

1. **Working version.** Always editable by leads and estimators (F06). Shown as "Working" in
   the header, with the last saved version's label beside it ("Working · last saved B").
2. **Save version** (lead, estimator; when approval is on, see §4). Dialog: label (next
   letter, editable), note, the **not in the models** reminder (P15, BR-12) with the manual-line
   count and the tick "I have added the work the models don't contain". Needs a finished run
   that reflects the current inputs, decisions and edits (`409 not_ready` otherwise, with the
   reason). Blocking questions don't prevent saving, but the dialog lists them and the saved
   version carries a "3 questions open" badge (flexible by design, P29).
   On save, the backend freezes the run id, a copy of the line edits and manual lines, the
   position numbers (P30), the estimate if there is one (F20), and starts the Excel export with
   the label and note in the header. The revision becomes `issued` (shown as "Saved"), and a new
   `draft` revision is created at once with the same inputs (`basedOnRevisionId` = the saved
   one). Line edits live on the BoQ and simply continue.
3. **Saved versions** (Versions tab): label, note, who, when, line count, badge for open
   questions; open read-only (sheet, viewer, explanation, estimate), frozen Excel download
   (the row reads "Writing the Excel…" until the export's job has written the file, QA BUG-118),
   compare with any other version or the working one (F08), share (F18), request offers on it
   (F11).
4. **Approval (optional)**, org setting `approvalRequired` (owner, admin; default off; plan
   feature `approvalWorkflow`):
   - "Save version" becomes **Submit for review**: pick reviewers (leads and approvers by effective
     role, so org owners and admins too, project members or not; the picker lists exactly whom the API
     accepts, `GET /revisions/{id}/reviewer-candidates`, review B-14), message.
     Revision → `in_review`; reviewers notified.
   - **Review screen:** the sheet read-only, the change report against the last saved version
     first, the questions summary, every line edit with its reason, manual lines, warnings.
     Comments per line or overall.
   - **Request changes** (comment required) → back to `draft`. **Approve** → `approved`.
     **Save** (approver or lead) → `issued` as in §2. With `fourEyes` on, the submitter cannot
     approve or save their own submission.
   - **Approval policy** (review D-28, DEC-61, LEAD-009), two more org options under the approval, both off by
     default: **Only the chosen reviewers may approve** (`onlyChosenReviewers`): Approve and Request changes are left
     to the reviewers the version was sent to (`403 not_chosen_reviewer` for an owner, admin, lead or approver who
     wasn't asked; they see "Waiting for the reviewers"; an approver who wasn't asked can't withdraw the review
     either, QA BUG-009); **strict four-eyes** (`approverNotSaver`): the approved
     version is saved by another approver or lead, not by its approver (`403 approver_not_saver`). Whoever approves
     or requests changes, the submitter and the other chosen reviewers are told (`revision.approved`,
     `revision.changes_requested`); `revision.submitted` names the reviewers (`reviewerIds`, `reviewerNames`) and
     `revision.approved` / `revision.changes_requested` say whether the reviewer was one of them (`chosenReviewer`).
   - Any edit while `in_review` or `approved` warns, then returns the revision to `draft` and
     tells the reviewers the review was withdrawn (BR-23); Generate and the edits import are refused
     until then (`409 revision_in_review`).
   - **Share links follow the check** (review A-46, DEC-42, D105): while approval is on, a link to
     a version that is not saved is made only by the project's lead or an approver; others share
     a saved version or "always the latest saved version" (`403 approval_required_for_share`).
     The org setting **Share only saved versions** (`shareOnlySavedVersions`) applies that to
     everyone, with approval on or off (`403 saved_versions_only`). Links made before stay.
5. **Confirm BoQ** (lead; with approval on, an approver or lead): "Mark this BoQ as done".
   Saves a final version first if the working version differs from the last saved one (same
   dialog as §2; with approval on, the last saved version must already be approved and saved).
   The BoQ becomes `confirmed`: read-only for everyone, the working version is closed, the
   project overview shows it as done, open offer requests can still be answered and compared.
   A confirmed BoQ may still be archived and restored by the lead (P54 Q54, TF-096); while it is
   archived, reopening it and every write answer `409 boq_archived`.
6. **Reopen BoQ** (lead): reason required, audited; a new working version is created from the
   last saved one. Confirmation is never a contract lock; it is the firm's own "done".
7. **Archive project** (F02 §7): every BoQ in it becomes read-only, confirmed or not.

## Audit log

Append-only `AuditEvent` for every change of data (BR-51). Visible:
- **project audit** (`/{org}/projects/{p}/activity`, leads and approvers): filter by actor,
  action, entity, date;
- **org audit** (`/{org}/settings/audit`, owner and admin), retention by plan.

Action names, as the code writes them (review D-25; each has a label in `apps/app/messages/*/projects.json`
`activity.actions`, and `apps/app/src/features/audit/audit-actions.test.ts` fails on one without):
- **org and people:** `org.created`, `org.updated`, `org.setup_done`, `org.deleted`, `member.invited`,
  `member.invitation_resent`, `member.invitation_revoked`, `member.invitation_expired` (the system), `member.joined`, `member.role_changed`, `member.removed`;
  the platform admin's `org.suspended`, `org.reactivated`, `org.plan_changed`, `org.plan_version_changed`,
  `org.trial_changed`, `org.pass_changed`, `org.plan_ended`, `org.entitlements_overridden`, `plan.created`,
  `plan.updated` and the `admin.*` views; `billing.webhook_applied`, `billing.webhook_rejected`;
- **account:** `user.password_set`, `user.password_reset_requested`, `user.password_reset`, `user.terms_accepted`,
  `user.deleted`, `user.mfa_enabled`, `user.mfa_recovery_codes_regenerated`, `user.mfa_disabled`, `session.opened`,
  `session.ended`, `session.expired` (the system; `data.userId`), `session.replaced`, `auth.sign_in_failed`;
- **projects and models:** `project.created`, `project.updated`, `project.archived`, `project.restored`,
  `project.locked`, `project.unlocked`, `project.member_added`, `project.member_role_changed`,
  `project.member_removed`, `model.created`, `model.updated`, `model.archived`, `model_version.created`,
  `model_version.queued`, `model_version.ready`, `model_version.failed`, `model_version.deleted`, `job.cancelled`;
- **BoQs:** `boq.created`, `boq.updated`, `boq.archived`, `boq.restored`, `boq.confirmed`, `boq.reopened`,
  `revision.inputs_updated`, `revision.submitted`, `revision.commented`, `revision.changes_requested`,
  `revision.approved`, `revision.review_withdrawn`, `version.saved`, `run.created`, `run.completed`, `run.failed`,
  `run.cancelled`, `export.created`, `export.downloaded`, `share_link.created`, `share_link.updated`,
  `share_link.revoked`;
- **answers and edits:** `decision.set`, `decision.cleared`, `decision.promoted`, `decision.proposed`,
  `decision.proposal_accepted`, `decision.proposal_declined`, `line.edited`, `line.restored`, `edits.imported`
  (the edits applied from an Excel import, with the job), `manual_line.added`, `manual_line.updated`,
  `manual_line.removed`;
- **Library:** `preset.created`, `preset.updated`, `preset.published`, `preset.archived`, `preset.draft_discarded`,
  `preset.draft_rebased`, `preset.rebased`, `preset.default_set`, `preset.default_cleared`.

What changed is in the event (review D-25, LEAD-006): `decision.set` has `before` (absent when there was no answer)
and who gave it (`beforeBy`), `after` and the note; `decision.cleared` the answer cleared; `line.edited`,
`line.restored` and `edits.imported` each line's edit `before` and `after` (absent: none, the line as computed) and
the `computed` quantity of the current run (at most 100 lines, `more` counts the rest); `manual_line.*` the item
before and after; `preset.published` the version and its change note; `decision.promoted` the answer and the
dictionary version. A question's answers, replaced and cleared ones too, are on the Decisions page ("History") and in
its CSV. The pricing module's events (`vendor.*`, `offer_*`, `pricebook.changed`, `estimate.changed`) are its own
and not built (P48).

## API

`POST /revisions/{revisionId}/issue` (save version), `POST /revisions/{revisionId}/submit`,
`POST /revisions/{revisionId}/request-changes`, `POST /revisions/{revisionId}/approve`,
`POST /revisions/{revisionId}/reopen` (withdraw a review), `POST /revisions/{revisionId}/comments`,
`POST /boqs/{boqId}/confirm`, `POST /boqs/{boqId}/reopen`, `GET /boqs/{boqId}/revisions`,
`GET /projects/{projectId}/audit`, `GET /orgs/{orgId}/audit`.

## Acceptance criteria

- [ ] With approval off, "Save version" from the working version locks a labelled snapshot and work continues in a new working version without any other step.
- [ ] A saved version stays byte-identical (sheet, position numbers, Excel) while the working version changes.
- [ ] With approval on, Save is replaced by Submit → Approve → Save, and with four-eyes on the submitter cannot approve (`403` with `code: four_eyes`).
- [ ] With "Only the chosen reviewers may approve", an org admin who wasn't chosen gets `403 not_chosen_reviewer`; with strict four-eyes the approver gets `403 approver_not_saver` on Save; the other chosen reviewers are told who approved (review D-28, `versions-roles.test.ts`).
- [ ] Confirming a BoQ makes every write to it return `409 boq_confirmed`, including for an owner; Reopen (with a reason) restores a working version and is audited.
- [ ] Every transition writes an audit event with actor and time, visible in the project activity.
