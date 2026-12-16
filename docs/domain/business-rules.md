# Business rules

Invariants every component (frontend, Java backend, engine worker) must keep. Each
rule has an id. Tests and code comments cite it (`// BR-07`).

## Numbers and the engine

| ID | Rule | Origin |
|---|---|---|
| BR-01 | **Only the engine computes quantities.** No measuring, rule or formula evaluation in the frontend or Java. Previews go through the engine. Plain arithmetic on results (subtotals, rate × quantity, deltas) is allowed anywhere. | D21, CLAUDE.md 4 |
| BR-02 | **Classification never changes a number.** Switching or adding a code system only regroups lines. A test asserts quantities are identical across classification choices. | D14 |
| BR-03 | **Nothing is silently dropped.** Unmeasured elements become `unmatched` questions; missing values become flagged lines or questions; overrides are visible on the line; excluded elements are counted and listed. The UI never hides flagged lines by default. | D06 |
| BR-04 | **Question ids are deterministic** and come from the engine. Backend and frontend never invent question ids. Decisions are keyed by question id per project. | D19 |
| BR-05 | **Decisions belong to the project** and are re-applied on every run of every BoQ in it. Promoting a name answer copies it into the org's company dictionary as a new published version; the project decision stays. | D18 |
| BR-06 | **Runs are immutable.** A run's request, snapshot and result never change after it finishes. | D67 |
| BR-07 | **Every run stores a snapshot** of the flattened presets it used. Publishing a new preset version never changes an existing run or revision, nor a project's defaults: they are versions too. A newer version is shown as available (on the BoQ and the project) and taken only by an explicit action ("Use version n", "Move working BoQs to version n"; review A-44, D106). | D15 |
| BR-08 | **Model versions are immutable.** A new file is always a new version. Identical content (same sha256 in the org) reuses parse artifacts. | D16, D41 |
| BR-09 | **Edits are explicit.** A line edit (quantity, text, unit, section, position, exclusion; P20) is kept per line key across runs and model versions. An edited line shows the engine's value and the edit, with the reason where one is required, in the sheet, the exports and the change report; share links show the edit and the engine's value, not the reason (BR-56). An excluded line stays listed as excluded. An edit whose line disappears becomes an `orphan_override` question, never silently dropped. A quantity edit keeps the engine's quantity of the run it was made on; when a later run's engine quantity moves from it by more than 0.5 %, the line is marked in the sheet and a non-blocking `stale_override` question asks whether the edit still holds ("keep" holds until the value moves again; restoring the line takes the new value; review D-36). | BR-03 |
| BR-10 | Only `blocking` questions keep a run in `needs_input`. Informative questions are listed but don't block submission. | D20 |
| BR-11 | **Item texts never change a number.** An item text belongs to a code in a classification (P14). Its blanks are filled by the engine only (BR-01), from the line's values. A blank the line has no value for stays visible and raises a run warning, never an empty or guessed text. An `{expr: ...}` blank written to say nothing when a value is absent (`IF(fire_rating, ", fire resistance " + fire_rating, "")`) returns "" on purpose and adds nothing, without a warning (review E-16). `fire_rating` is the element's `*.FireRating`; a value that only repeats the property's name ("FireRating", "Fire Rating": an authoring tool's unfilled placeholder) counts as absent (review G-038). | P14 |
| BR-12 | **The app says what it cannot see.** Quantities come only from what the models contain; work not modelled as objects is the user's to add (manual lines) unless the rule set derives it. The sheet, the save-version dialog and the exports say so (F06 §12, F09 §2, F12). The app never claims a BoQ is complete. | P15 |
| BR-13 | **A possible double count is never silent.** An element measured by two item rules in the same family (count, length, area, volume, mass) raises a `double_count` warning unless both rules declare `claims` (what each measures: wall body and its paint); rules sharing a claim raise a `double_claim` question. Derived rules (formwork, finishes from other lines) are not item rules. | D88, review A-20 |
| BR-63 | **A group subtotal is defined once.** A group's subtotal is the count of its lines in the totals, their unit when they all share one, and the sum of their quantities when they share a unit and at least one has a quantity; otherwise there is no sum (never `0`, which would read as a quantity). Excluded lines stay listed but are out of the count, the unit and the sum. The sheet, the grouped `/lines` view and the Excel apply it; the shared test vectors are `fixtures/subtotals.json`. | Review B-12 |

## Revisions and workflow

| ID | Rule |
|---|---|
| BR-20 | **Saved means locked**, for every role including owner. Changes continue in the working version (P29). |
| BR-21 | A BoQ has at most one working (non-saved) version; saving a version opens the next one in the same transaction, unless the BoQ is being confirmed. |
| BR-22 | Saving a version (or submitting it, with approval on) needs a finished run that reflects current inputs, decisions and line edits. Open blocking questions are allowed and recorded on the version. |
| BR-23 | Any change that would alter the current run's result (inputs, decisions used by it, adjustments) moves an `in_review` or `approved` revision back to `draft`. The user is warned, with the affected revisions listed, before the change is saved. Generate and the Excel edits import are refused instead (`409 revision_in_review`; [state machine](state-machines.md#boqrevision-working-and-saved-versions-p29)). |
| BR-24 | With approval and four-eyes on, the submitter cannot approve or save the same version. |
| BR-25 | Saving writes an Excel export and the position numbers frozen with the version. Later exports of a saved version return that same file. |
| BR-26 | Version labels are sequential per BoQ (A, B, C... then AA, AB). They are never reused: a label that differs from a used one only by letter case ("c" beside "C") is the same label (`409 label_taken`). |
| BR-27 | **A confirmed BoQ is read-only** (`409 boq_confirmed`) until a lead reopens it with a reason. Confirming and reopening are audited. The lead may still archive and restore it (P54 Q54); archived, it answers `409 boq_archived`. |
| BR-28 | **Position numbers are unique within a BoQ version**: section code + running number in line order (P30). They renumber in the working version as lines are added, moved, reordered or excluded, and never change in a saved version. |
| BR-29 | **Concurrent edits are per line** (P31): the later edit of the same line wins, the earlier editor is told, and nothing is merged silently across fields of different lines. In the sheet, the earlier editor's notice offers **Keep mine**, which saves their value again as the later edit. Undo is per person and per browser tab: when someone else changes a line, my undo entries for that line are dropped, so Ctrl+Z only undoes my own edits (`apps/app/src/features/boq-sheet/sheet.tsx`, `takeLinesFromUndo` in `edits.ts`). |

## Federation

| ID | Rule |
|---|---|
| BR-30 | One model is a federation of one. All BoQ code handles 1..n models the same way. |
| BR-31 | Discipline ownership and scope rules come from the revision inputs (copied from the models, editable per revision). Overlaps between models become `overlap` / `double_claim` questions; copies of one GlobalId that disagree become `duplicate_conflict` questions, never a silent pick (D86). An unanswered overlap blocks by default (`overlapBlocking`, D87), so "complete" cannot hide a double count; non-blocking ones are listed in the BoQ header to check. |
| BR-32 | Models of a federation are compared where they are modelled unless the user aligns them. When two models disagree on coordinates (the elements both contain under one GlobalId, or their map conversions), the engine measures the shift (and a turn about the vertical) and asks an `alignment` question; answered "align", the comparisons between them (overlaps, ownership, openings, rooms, embedded) use the transform, never the model or its quantities (D18, D194). When models still don't overlap in space, the run carries a warning and the UI shows it at the top of the sheet. |

## Pricing module (P32–P36)

Rules of the optional module, enforced by the module's own code. The core rules above never
refer to them.

| ID | Rule |
|---|---|
| BR-40 | An offer request's lines are **frozen copies** of one run of the BoQ, taken when sent and again at each update. Any BoQ state may be sent unless `offersFromSavedVersionsOnly` is on. |
| BR-41 | **The core never depends on the module** (P36): no core table, API shape, screen or test refers to pricing; the module reads the core through its public interfaces and events. A build without the module passes every core test. |
| BR-42 | **Pricing never changes the BoQ.** Estimates, matches and offers change no quantity, line, code or text of the BoQ (extends BR-02). |
| BR-43 | An update supersedes the request's current offers. Rates carry over by line key and unit; vendors must submit again. |
| BR-44 | **Matching is manual** (P33): a price is filled automatically only from a match a person made earlier (a remembered match); nothing is guessed. |
| BR-45 | After the deadline no offer changes. Extending the deadline reopens the request for every invited vendor. |
| BR-46 | **Vendors see only what was sent or is theirs**: the lines of requests sent to them, their own pricebooks, matches and offers. A firm sees of a vendor only the one price list the vendor shares with it. |
| BR-47 | `amount = round(quantity × rate)` to the currency's minor units, computed by the backend. Totals are sums of rounded amounts. Decimal arithmetic, never binary floating point. |
| BR-48 | Every price shows its source (own pricebook item, vendor list, offer, manual) and its price date. |

## Data and tenancy

| ID | Rule |
|---|---|
| BR-50 | Every read and write is scoped to the caller's org and project role, or (pricing module) to the vendor's own data and invitations. Cross-tenant access returns `404`. |
| BR-51 | Everything a user does that changes data writes an audit event. Audit events are never edited or deleted, except when the whole org is deleted and when they are older than the plan's `auditLogRetentionDays` (the daily retention task deletes them; P54 Q45, TF-035). |
| BR-52 | Deleting an org removes all its data, files included, within 30 days. (Pricing module) vendors keep a read-only copy of the offers they submitted to it. |
| BR-53 | No licensed standard content is shipped. System presets are illustrative placeholders. UI copy never claims compliance with a standard. | D30–D32 |
| BR-54 | **One active session per account** (P22). A second sign-in must end the first (takeover, audited) or give up. Every authenticated request checks that its session is the active one. | P22 |
| BR-55 | (Pricing module) **A vendor link belongs to one org**; one org never sees another org's links, shared lists, requests or offers, even for the same vendor. |
| BR-56 | **Share links are read-only, revocable and minimal.** They show only what the creator included, never member names, decisions, questions, vendors or prices; an edited quantity shows as edited with the engine's value but without its reason, and an excluded line as excluded (P54 Q52, TF-086, TF-033); unknown, expired or revoked tokens and orgs with `publicLinksAllowed` off return `404`. Tokens are stored hashed. | P26 |
| BR-57 | **Platform admins see metadata, not content.** The admin console never returns project content (models, file and project names, lines, texts, decisions, offers, prices). Every admin action and org detail view is audited; actions also appear in the org's audit log. | P27 |

### Audit action names

BR-51's events, as the core's code writes them (D-25). Each has a label in
`apps/app/messages/*/projects.json` `activity.actions` (the dots written as `_`), and
`apps/app/src/features/audit/audit-actions.test.ts` fails on one without, except `job.*`, which that
test does not scan.

- **org and people:** `org.created`, `org.updated`, `org.setup_done`, `org.deleted`,
  `org.data_export_started`, `org.data_export_downloaded`, `org.domain_added`, `org.domain_verified`,
  `org.domain_removed`, `member.invited`, `member.invitation_resent`, `member.invitation_revoked`,
  `member.invitation_expired` (the system), `member.joined`, `member.role_changed`, `member.removed`,
  `team.created`, `team.updated`, `team.deleted`; enterprise sign-in `sso.connection_saved`,
  `sso.connection_deleted`, `scim.token_created`, `scim.token_revoked`, `scim.user_created`,
  `scim.user_updated`, `scim.user_activated`, `scim.user_deactivated`, `scim.user_deleted`,
  `scim.group_created`, `scim.group_updated`, `scim.group_deleted`;
- **platform:** the platform admin's `org.suspended`, `org.reactivated`, `org.plan_changed`,
  `org.plan_version_changed`, `org.trial_changed`, `org.pass_changed`, `org.plan_ended`,
  `org.plan_request_closed`, `org.entitlements_overridden`, `org.billing_discount_set` (DEC-437), `plan.created`, `plan.updated`,
  `plan.deleted`, `platform.settings_changed`, `platform.legal_published` and the `admin.*` views and
  actions; `billing.webhook_applied`, `billing.webhook_rejected`;
- **account:** `user.created`, `user.password_set`, `user.password_reset_requested`,
  `user.password_reset`, `user.terms_accepted`, `user.deleted`, `user.mfa_enabled`,
  `user.mfa_recovery_codes_regenerated`, `user.mfa_disabled`, `session.opened`, `session.ended`,
  `session.expired` (the system; `data.userId`), `session.replaced`, `auth.sign_in_failed`,
  `auth.sso_sign_in`, `auth.sso_sign_in_failed`;
- **projects and models:** `project.created`, `project.updated`, `project.archived`,
  `project.restored`, `project.locked`, `project.unlocked`, `project.member_added`,
  `project.member_role_changed`, `project.member_removed`, `model.created`, `model.updated`,
  `model.archived`, `model_version.created`, `model_version.updated`, `model_version.queued`,
  `model_version.ready`, `model_version.failed`, `model_version.archived`, `model_version.unarchived`,
  `model_version.deleted`, `job.cancelled`;
- **BoQs:** `boq.created`, `boq.updated`, `boq.archived`, `boq.restored`, `boq.confirmed`,
  `boq.reopened`, `revision.inputs_updated`, `revision.submitted`, `revision.commented`,
  `revision.changes_requested`, `revision.approved`, `revision.review_withdrawn`, `version.saved`,
  `run.created`, `run.completed`, `run.failed`, `run.cancelled`, `export.created`,
  `export.downloaded`, `share_link.created`, `share_link.updated`, `share_link.revoked`;
- **answers and edits:** `decision.set`, `decision.cleared`, `decision.promoted`,
  `decision.proposed`, `decision.proposal_accepted`, `decision.proposal_declined`, `line.edited`,
  `line.restored`, `edits.imported` (the edits applied from an Excel import, with the job),
  `manual_line.added`, `manual_line.updated`, `manual_line.removed`;
- **Library:** `preset.created`, `preset.updated`, `preset.id_renamed`, `preset.submitted`,
  `preset.submission_withdrawn`, `preset.changes_requested`, `preset.approved`, `preset.published`,
  `preset.archived`, `preset.unarchived`, `preset.draft_discarded`, `preset.draft_rebased`,
  `preset.rebased`, `preset.rebased_on_original`, `preset.default_set`, `preset.default_cleared`.

What changed is in the event (D-25): `decision.set` has `before` (absent when there was no answer)
and who gave it (`beforeBy`), `after` and the note; `decision.cleared` the answer cleared;
`line.edited`, `line.restored` and `edits.imported` each line's edit `before` and `after` (absent:
none, the line as computed) and the `computed` quantity of the current run (at most 100 lines, `more`
counts the rest); `manual_line.*` the item before and after; `preset.published` the version and its
change note; `decision.promoted` the answer and the dictionary version. A question's answers,
replaced and cleared ones too, are on the Decisions page ("History") and in its CSV. The pricing
module's events (`pricing.*`, listed in `PricingModule.auditActions`) are the module's own.

## Limits

| ID | Rule |
|---|---|
| BR-60 | Limits are checked before the action and reported as `402 limit_reached` with the limit name, current value and maximum. |
| BR-61 | Limits never block reading, exporting, answering questions, or (pricing module) acting on an open offer request. |
| BR-62 | A usage event is written for every parse, run and preview job that ends, whatever the plan. The sample's own work writes one with zero minutes (shown, not billed; P54): the parse of the model a sample project is made with, and a run or preview on that project that reads only that model, whoever asks for it. A model the firm uploads to a sample project is metered like any other, and so is a run or preview that reads it (D320). |
