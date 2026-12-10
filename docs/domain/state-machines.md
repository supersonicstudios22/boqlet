# State machines

Every lifecycle in the product. Transitions not drawn here are not allowed. The backend
rejects them with `409 invalid_transition` and names the current state.

## ModelVersion

```mermaid
stateDiagram-v2
  [*] --> awaiting_upload: POST versions (presigned URL issued)
  awaiting_upload --> queued: POST complete (file present, size and header ok)
  awaiting_upload --> failed: upload not completed within 24 h (error.code upload_expired)
  queued --> processing: worker claims parse job
  queued --> failed: parse cancelled (error.code cancelled)
  processing --> ready: parse succeeded
  processing --> failed: parse failed (corrupt file, unsupported schema, timeout) or cancelled
  failed --> queued: retry (same file)
  ready --> [*]
```

- A `ready` version is immutable. Deleting is allowed only when no BoQ uses it, in its inputs or a
  run (then it is soft-deleted); else `409 version_in_use` with `details.usedBy` (TF-032).
- An upload not completed within 24 h fails with `upload_expired`, by the hourly sweep or by a late
  `complete`, which then queues nothing (TF-031). Every `failed` is audited as `model_version.failed`.
  A file refused by the header check at `complete` (`not_ifc`) is never queued either. Both failures, the
  expired upload and the refused file, are recorded as a failed parse job of the uploader that never ran (no
  attempt, not metered), so "Needs you" lists them and takes their dismissal like any failed parse (QA BUG-063).
- **Same content hash:** if a `ready` version with the same sha256 exists anywhere in the
  same org, the parse artifacts are reused and the version goes straight to `ready` (event
  still recorded).
- `failed.error.code`: `not_ifc`, `archive_entries` (a .ifczip that holds IFC files but not exactly one file, BUG-020),
  `unsupported_schema`, `corrupt_file` (an archive that cannot be read, or a
  file that cannot be parsed and holds bytes that are not text: the line and byte of the first in the message, BUG-062;
  or a file that parses but lost an entity to such bytes, on a line nothing references: BUG-121, D317;
  or a file whose text holds lines the model read from it does not, for any other reason (a class the schema does not
  have on a line nothing references, a line the reader stopped at, a name two lines share): the first lines named in
  the message with their count, BUG-131, D323),
  `truncated_file` (the file stops before `END-ISO-10303-21;`, its line and byte in the message), `no_project` (no `IfcProject`), `too_large`,
  `too_complex` (building its geometry needed more memory than the worker's `BOQLET_PARSE_MEMORY_MB`, review B-22),
  `parse_timeout`, `parse_error`, `cancelled`, `upload_expired`. A job failure with another code (the worker's or the
  backend's: `engine_timeout`, `worker_lost`, `engine_unavailable`, `ingestion_failed`, `result_invalid` (a result the database
  refuses for its content, not retried, review A-25)…) is stored as
  `parse_timeout` (timeouts) or `parse_error`, its own code kept in `error.details.cause` (`ParseJob`, TF-037).
  `error.details` also carries the values the message holds, for the app's own sentence: `line` and `byte`
  (`truncated_file`, `corrupt_file`), `files` and `ifcFiles` (`archive_entries`); for lines left out (BUG-131)
  also `leftOut` (how many), and the first one's `entity` (its `#` name) and `entityType` (its class as written).

## Job

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: worker claims
  queued --> cancelled: user cancels
  running --> succeeded
  running --> failed
  running --> cancelled: user cancels (worker checks between stages)
  running --> queued: the worker couldn't be reached (no attempt used; the job's first 30 min)
  failed --> queued: automatic retry if error.retryable and attempts < 3
```

A job never "needs input" (P13). It always ends. A worker that refuses the connection (HTTP
transport) leaves the job waiting with `progress.stage = waiting_for_worker` instead of using up
its attempts (TF-184). A cancel is audited as `job.cancelled` (TF-034).

## Run

```mermaid
stateDiagram-v2
  [*] --> queued: POST runs
  queued --> running: job running
  running --> complete: job succeeded, no blocking questions
  running --> needs_input: job succeeded, blocking questions remain
  running --> failed: job failed
  queued --> cancelled
  running --> cancelled
```

Runs are immutable once finished. Answering a question doesn't change a run. The UI offers
"Re-generate", which creates a new run with the current decisions and adjustments. The
revision's `currentRunId` moves to the newest **finished** run (complete or needs_input): a run
started earlier that finishes later doesn't replace it. Generate while a run is active answers
that run when the inputs are the same, else starts a new one beside it (TF-094). A failed or
cancelled run is audited as `run.failed` / `run.cancelled`.

A failed run's `error.code` is the job's. `invalid_formula`: the run met a formula or a scope expression the
engine can't read (one stored before saving checked it); the message names the rule set's item or slot, or the
model and its scope rule, and what to do, and `error.details` carries them as values (`Run.error` in the
contract, QA BUG-024). A manual line's unreadable formula never fails a run: its line is flagged (BUG-030).

## BoqRevision (working and saved versions, P29)

```mermaid
stateDiagram-v2
  [*] --> draft: BoQ created, a version saved (the next working version), or BoQ reopened
  draft --> issued: save version (approvalRequired off)
  draft --> in_review: submit (approvalRequired on)
  in_review --> draft: request changes (comment required), withdraw, or an edit or answer (review withdrawn)
  in_review --> approved: approve (four-eyes: approver != submitter)
  approved --> draft: withdraw, or an edit to inputs, decisions or line edits (review withdrawn)
  approved --> issued: save the approved version
  issued --> [*]
```

Rules:
- `draft` is the **working version**, shown as "Working"; `issued` is a **saved version**,
  shown as "Saved". Review states exist only when the org has `approvalRequired` on.
- **Edits happen in `draft`.** Changing inputs, line edits, manual lines or project
  decisions that the current run uses, while `in_review` or `approved`, sends it back to `draft`
  and tells the reviewers (`revision.review_withdrawn`, BR-23). Decisions are project-wide, so one
  answer can reopen several revisions; the UI warns first and lists which. The app shows the
  version itself read-only while in review or approved (Withdraw returns it to `draft`). **Generate**
  and the **Excel edits import** don't withdraw: they are refused with `409 revision_in_review`
  until the revision is `draft` again.
- **Save / submit preconditions:** `currentRunId` set, that run finished, and it uses the
  current inputs, decisions and line edits (no pending changes). Blocking questions don't
  prevent saving; their count is stored on the version (P29).
- **Saving** freezes: the run id, a copy of the line edits and manual lines, the position
  numbers, an Excel export, and a `frozen` record. Nothing about a saved version can change
  afterwards (`409 revision_locked`), not even by an org owner. In the same transaction the next
  `draft` revision is created with the same inputs (`basedOnRevisionId` = the saved one), unless
  the save was part of confirming the BoQ.
- A BoQ has at most one non-saved revision at a time.

## Boq

```mermaid
stateDiagram-v2
  [*] --> working
  working --> confirmed: confirm (saves a final version first if the working one changed)
  confirmed --> working: reopen (lead, reason; a new working version from the last saved one)
```

- `confirmed`: every write to the BoQ returns `409 boq_confirmed`; its saved versions,
  exports and share links keep working. Archiving the project makes all its BoQs read-only
  whatever their state.

## Session (BR-54)

```mermaid
stateDiagram-v2
  [*] --> active: sign-in (no other active session, or takeover confirmed)
  active --> ended: sign out
  active --> replaced: same account signs in elsewhere and takes over
  active --> expired: no request for 12 h (configurable)
  active --> ended: platform admin ends it (F19)
```

- A sign-in while another session is `active` returns `409 session_active` until the user
  confirms the takeover (a `200` with the active session for a sign-in sent with `askTakeover`, as the app
  sends it: the same question, nothing opened). A replaced session's next request returns `401 session_replaced`;
  `GET /auth/session` says `signedIn: false` for it.

## ShareLink

```mermaid
stateDiagram-v2
  [*] --> active
  active --> revoked: revoke
  active --> expired: expiresAt passes
  active --> suspended: org turns publicLinksAllowed off
  suspended --> active: turned on again (if not expired)
  expired --> active: expiry edited to a later date (P54 Q46)
  expired --> revoked: revoke
```

An expiry is always in the future when it is set: creating or editing a link with a past
`expiresAt` answers `400 invalid_body` (TF-038).

## Pricing module (P36)

The pricing module is built and optional ([modules](../architecture/modules.md)). These lifecycles
belong to it and live with its own code (`services/api/src/main/java/com/boqlet/pricing/`); the core has none of them.

### VendorLink

```mermaid
stateDiagram-v2
  [*] --> invited: org invites a vendor
  invited --> active: vendor accepts (signs in or up)
  invited --> removed: org revokes, or 30 days pass
  active --> removed: org removes, or vendor leaves
  removed --> invited: org invites again
```

### OfferRequest

```mermaid
stateDiagram-v2
  [*] --> open: send (lines frozen, update 0)
  open --> open: send update (lines frozen again, update n+1)
  open --> closed: close, or deadline passes (automatic)
  closed --> open: extend the deadline
  open --> cancelled
  closed --> cancelled
```

### OfferInvitation

```mermaid
stateDiagram-v2
  [*] --> invited
  invited --> viewed: vendor opens it
  viewed --> declined
  invited --> declined
  viewed --> submitted: offer submitted
  submitted --> viewed: offer withdrawn, or superseded by an update
  declined --> viewed: vendor reconsiders while open
```

### Offer

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> submitted: submit (while the request is open)
  submitted --> draft: edit while open (the submitted one stays until re-submitted)
  submitted --> withdrawn: withdraw while open
  submitted --> superseded: update sent
  draft --> superseded: update sent
```

- Submitting needs a rate on every line with a quantity unless the request allows partial
  offers (default on). After an update, a new draft is created with rates carried over by line
  key and unit; the vendor submits again. After close nothing changes (`409 deadline_passed`).

