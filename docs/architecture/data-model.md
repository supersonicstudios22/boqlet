# Data model

The platform's entities, how they relate, the rules each one keeps, and the database tables that hold them.
Field-level detail lives in two places, and this page does not repeat it:

- **Resource shapes** (what the API sends and accepts): `packages/api/openapi.yaml`.
- **Columns, keys and indexes**: the Flyway migrations in `services/api/src/main/resources/db/migration`.
  **Where anything here differs from a migration, the migration wins.**

Engine shapes (`BoqLine`, `Question`, `RuleSet`, `Dictionary`, `CodeList`, `ClassificationMap`, `ModelScope`,
`Decision`, `BoqResult` ...) are not redefined here either: they come from `packages/types/src` and its JSON
Schemas in `packages/types/schema`. The database stores them as `jsonb` (or as a storage key when they can be large).

## Conventions

- **Ids are UUIDs made by the application**, not the database: `com.boqlet.api.db.Ids.newId()` writes a
  version 7 UUID, so ids sort by creation time. No migration has a `DEFAULT` id.
- **Times:** every table has `created_at`; mutable tables also `updated_at` (`timestamptz`, UTC). The API writes
  them as `createdAt` / `updatedAt` in ISO 8601. `created_by` / `updated_by` are user ids where a person acted.
- **Tenancy:** everything below `Org` carries `org_id`, directly or through its parent, and every query filters by
  it (BR-50). Another org's resource answers `404` ([security.md](security.md)).
- **Personal data (PII)** is held in `users.email` and `name`, `org_invitations.email`, `audit_events.ip`,
  `support_messages.body` (the person's own text), `contact_messages` (a site visitor's name, email, company and
  text; kept 12 months, no IP address), and in the pricing module the vendor's company and phone and a
  vendor link's email and names. How it is handled (export, deletion, retention): [security.md](security.md).
  A deleted account is anonymised, not erased (see User below).
- **State machines** for model versions, BoQs, revisions, runs, jobs and share links:
  [state-machines.md](../domain/state-machines.md). Who may do what: [permissions.md](../domain/permissions.md).

## Overview

```mermaid
erDiagram
  User ||--o{ Membership : has
  Org ||--o{ Membership : has
  Org ||--o{ OrgInvitation : sends
  Org ||--o{ Team : has
  Org ||--o{ Project : owns
  Org ||--o{ Preset : owns
  Org ||--|| Subscription : has
  Project ||--o{ ProjectMember : has
  User ||--o{ ProjectMember : is
  Project ||--o{ Model : has
  Model ||--o{ ModelVersion : has
  Project ||--o{ Decision : has
  Project ||--o{ Boq : has
  Boq ||--o{ BoqRevision : versions
  Boq ||--o{ LineOverride : has
  Boq ||--o{ ManualItem : has
  Boq ||--o{ ShareLink : shared_by
  BoqRevision ||--o{ Run : has
  Run ||--o{ RunLine : has
  Run ||--o{ RunQuestion : has
  RunLine ||--o{ RunLineElement : has
  Preset ||--o{ PresetVersion : has
  Org ||--o{ Job : runs
  Org ||--o{ UsageEvent : records
  Org ||--o{ AuditEvent : records
  Org ||--o{ LimitEvent : hits
  Org ||--o{ AdminNote : has
  User ||--o{ Session : signs_in
  User ||--o{ Notification : receives
```

The pricing module's entities (rates, pricebooks, estimates, vendors, offer requests) are not part of the core
model: they live in the schema `pricing`, described in [modules.md](modules.md#database).

## Identity and tenancy

**User.** `email` is unique (lower-cased). `authSubject` is the stable identity key, unique: native sign-in
(P50) writes `native:<id>`, enterprise sign-in and SCIM `sso:…` and `scim:…` (D-51); an account made by the removed
OIDC sign-in (D209) keeps the provider's `sub`; the sample project's system actor is `system:sample` (V28). A user can
belong to several orgs and, with the pricing module, be a vendor linked to any number of orgs, all with one sign-in
and one active session (BR-54). There are no signed-in guests (P28): outsiders get share links (F18).
`platformRole = admin` (the operator, F19) is set in the database only (`npm run local:admin`,
[local-setup.md](../development/local-setup.md)). `DELETE /me` anonymises the row (name `Deleted user`, email
`deleted-<id>@deleted.invalid`, subject `deleted:<id>`, `deleted_at`), so audit rows and decisions keep pointing
at it ([backend.md](backend.md#account-deletion-review-d-48)).

**Session.** Every request carries its id. At most one `active` session per user (partial unique index, BR-54);
the others are `ended`, `replaced` (with `replaced_by_session_id`) or `expired`. `browser` and `os` come from the
User-Agent at sign-in, for the takeover question (D-13); `place` is never written (no IP geolocation).
`last_seen_at` is updated at most once a minute; a session idle longer than `session_idle(user)` (platform setting,
12 h by default; an org may set a shorter one) expires.

**Org.** `slug` is unique and URL-safe; it is the first segment of the org's routes. An org slug may not take a
name the app uses as a first URL segment (`Orgs.RESERVED`: admin, account, api, app, invite, notifications,
onboarding, s, session-conflict, sign-in, sign-up, settings, help, support, docs, status, www, static, public, areas,
terms, privacy, legal) nor any module area's segment (`CoreModule.reservedSlugs`, e.g. the pricing module's
`/vendor`); such a slug is answered as taken. `settings` (jsonb) holds `fourEyes`, `approvalRequired` (F09, P29),
`publicLinksAllowed`, the default locale, language, currency and unit system, and `numberFormat`: the two marks must
differ (`400 invalid_body`, QA BUG-017); a new org's thousands mark is the narrow no-break space (P35, P43).
`status` is `active`, `suspended` (by a platform admin, F19: read-only, no new jobs) or `deleting`. `tags` are the
platform admin's and never shown to the org. `setup` is the setup wizard's progress (F16).

**Membership** is unique per (org, user) with an org role (`owner`, `admin`, `library_editor`, `member`).
**OrgInvitation**: only the token's hash is stored; single use; 14 days; may carry project places to join on
accepting (V43). **Team** names are unique per org ignoring case; a team member row goes with the membership.
**Subscription**: one per org, pointing at a plan version (V39). **Plan** is configuration, not user data; its
entitlements are listed in [plans-and-limits.md](../product/plans-and-limits.md).

## Projects and models

**Project** carries the firm's job number, client, location, currency, unit system and locale, and `defaults`
(the presets new BoQs start from). Each project gets its own project-layer dictionary preset when it is created.
`sample` marks a sample project, which counts towards no limit; `sample_projects` (V10, V64) says which catalogue
entry it is (`samples/catalogue.json`), whether its files are fetched, and the last fetch error (P70). A project archived by a downgrade has
`plan_locked_at` set (V38) and is otherwise an ordinary archived project.

**ProjectMember** is unique per (project, user) with a project role (`lead`, `estimator`, `approver`, `viewer`);
org members only (P28). Org owners and admins have `lead` rights on every project without a row. A member staffed
through a team keeps `via_team_id` (V52).

**Model** is one discipline file in a project (`architecture`, `structure`, `mep`, or another federation key), with
its engine `ModelScope`. **ModelVersion** is numbered per model; `sha256` is the content hash, and identical uploads
reuse the parse (BR-08). Its status runs `awaiting_upload` → `queued` → `processing` → `ready` | `failed`. The parse
job writes the summary and the storage keys of the parsed, geometry, mesh and scene artifacts.

## Library

**Preset** is a rule set, classification, dictionary, federation or resolution document at one of three layers:
`system` (no org), `org`, or `project`. Its `slug` is the engine document's `id`, unique per org, project and kind.
`org_default` marks what new projects start from (one rule set per org; V25); `example` hides the shipped
demonstration presets unless asked (V27); `starred` is only a favourite. An archived preset can't be picked for a
new BoQ; old runs keep their snapshots.

**PresetVersion** is `draft` (at most one per preset, numberless) or `published` (numbered, immutable). A draft
records the version it started from (`base_version_id`, V24) so a publish past it merges or is refused as
`draft_stale`. A rule-set patch names the exact parent version it extends. A classification version's document is
`{codeList, map}`; a code's `description` is its item text, a template the engine fills per line (P14). Large code
lists may be kept in storage (`doc_key`). With "Library changes need approval" on, a draft is submitted and
approved by someone else (V42).

## Decisions and line edits

**Decision** is one project's answer to one engine question. `questionId` is deterministic (D19, CLAUDE.md rule 9);
only one current row per (project, question): a changed answer keeps the old row with `superseded_at` and who
replaced it (V41), and the API returns current rows only. `answer = null` means dismissed ("leave it"). It is sent to
the engine as an engine `Decision`. A decision may be proposed for the firm (`decision_proposals`, V40) or promoted
into a company dictionary.

**LineOverride** holds all edits of one line of one BoQ (unique per BoQ and line key) and is carried to later
revisions: quantity (absent = not edited, `null` = force flagged; 0 to below 10^12), description, unit (only with a
quantity, and from the unit registry `packages/types/src/units.ts`), codes (moves the line to another section),
`sortAfter` (presentation only, applied by the backend), `excluded` (out of the totals, still listed, BR-03) and the
reason, required for a quantity or an exclusion. It reaches the engine as a decision with
`questionId = "override:{lineKey}"`; the engine applies it, logs it, marks the line, and raises `orphan_override` if
the line is gone. The backend keeps the engine's quantity and the line's description at the time of the edit (for
`stale_override` and the orphan question's text). Last write wins per line (BR-29).

**ManualItem** is a line added in the sheet: an engine `ManualItem` (description, unit, quantity or a formula over
`building.*`, codes), appended to the rule set as a project-level patch at run time.

## BoQs, revisions and runs

**Boq** is `working` or `confirmed` (P29: done, read-only until reopened). `current_revision_id` is the working
version (or the last saved one when confirmed); `latest_issued_revision_id` the last saved version.

**BoqRevision** is numbered per BoQ with a label ("A", "B" ...) unique per BoQ ignoring case (V63, BR-26). Status
`draft` → (`in_review` → `approved`, only when `approvalRequired`) → `issued`, shown as Working / In review /
Approved / Saved; at most one non-issued revision per BoQ (BR-21). Its inputs (model versions with discipline and
scope, the rule-set, classification, dictionary, federation and resolution versions) are editable only in `draft`;
the project dictionary is always added as the most specific layer. Saving freezes the run, the line edits, manual
lines, position numbers and export ids into `frozen`, which never changes after. `pendingChanges` is computed on
read ([backend.md](backend.md#pending-changes-boqrevisionpendingchanges)).

**Run** is immutable: the resolved request sent to the engine, the snapshot of preset versions, the result and
workbook storage keys, stats, building measures and model reports. Several runs of a revision may be active at once;
the newest finished one becomes current (V20).

**The run index** (`run_lines`, `run_line_elements`, `run_questions`, `run_warnings`, `run_log_entries`) is written
from the `BoqResult` when a run job succeeds, so lines can be paged, filtered and grouped without loading the whole
result. A run line adds the sort index and position number (P30: section code + running number, frozen in saved
versions) to the engine's `BoqLine`. `run_line_elements` is the element-to-line index for the viewer and diffs.
Whether a question is answered is a join with `decisions`. The index of a run that is no longer current, saved or
shared is pruned after `BOQLET_RUN_INDEX_DAYS` (30) and rebuilt from the stored result when read again.

**RunDiff** (`run_diffs`, `diff_lines`, `diff_elements`) is computed by a `diff` job and cached per pair of runs:
line changes (added, removed, changed, with their causes) and element changes.

## Sharing, exports, jobs and records

- **ShareLink** (F18): `pinned` to a run or following the `latest_issued` version, with what it includes; only the
  token's hash is stored; may expire or be revoked; counts views.
- **Export**: a file in storage with its kind (`boq_xlsx`, `issued_boq_xlsx`, `boq_csv`, `boq_pdf`, `boq_dimsheet`,
  `boq_ifc`, `changes_xlsx`). A saved version's exports are referenced from its `frozen` and never deleted while the
  version exists.
- **Job**: core types `parse`, `run`, `preview`, `diff`, `export_xlsx`, `import_boq_edits` (the worker's
  `JOB_TYPES` in `engine/ifc_boq/worker.py`; `names` and the other worker calls are rpc, not jobs). The pricing module
  adds no job types. Status `queued` → `running` → `succeeded` | `failed` | `cancelled`; inputs and outputs per type
  are in [jobs-and-worker.md](jobs-and-worker.md).
- **Notification**: per user, with its kind (F13, [features-accounts-and-admin.md](../product/features-accounts-and-admin.md))
  and a link; preferences are `users.notification_preferences`.
- **LimitEvent**: one per refused action (`402`), feeding the admin console and limit alerts
  ([backend.md](backend.md#limit-alerts)); **AdminNote**: platform admins only, never shown to the org.
- **UsageEvent**: one per ended metered job (kind, duration, model size, element count, outcome).
- **AuditEvent**: append-only; `actorKind` is `user`, `system`, `vendor` or `platform_admin`; actions are dotted verbs,
  listed under BR-51 in [business-rules.md](../domain/business-rules.md). Modules register their own (`pricing.*`).

## Tables by migration

Flyway runs the migrations when the API starts; PostgreSQL 16 everywhere. All are SQL in
`services/api/src/main/resources/db/migration` except the Java ones in `services/api/src/main/java/db/migration`.
V48, V49 and V50 were never used (numbers skipped). Views are in italics.

| Migration | What it adds or changes |
|---|---|
| V1 api_foundation | `idempotency_keys` (24 h), `audit_events` |
| V2 identity_and_membership | `users`, `orgs`, `memberships`, `org_invitations`, `sessions` |
| V3 plans_and_invitation_outbox | `plans` (seeded), `subscriptions`, `email_outbox`, `limit_events` |
| V4 projects_presets_and_usage | `projects`, `project_members`, `presets`, `preset_versions`, `usage_events` |
| V5 Seed_system_presets (Java) | the system presets from `classpath:/system-presets/` (the shipped `presets/`) |
| V6 jobs_and_models | `models`, `jobs`, `model_versions` |
| V7 boqs_and_runs | `boqs`, `boq_revisions`, `review_comments`, `decisions`, `line_overrides`, `manual_items`, `boq_presence`, `runs`, the run index tables, `exports`, `run_diffs`, `diff_lines`, `diff_elements`, `edits_import_reports` |
| V8 realtime_and_notifications | `realtime_events` (the SSE journal, filled by triggers, kept 10 minutes), `notifications` |
| V9 share_links | `share_links` |
| V10 sample_projects | `sample_projects`; `jobs.metered` |
| V11 platform_admin | `admin_notes`; *`admin_org_milestones`*, *`admin_org_rows`* |
| V12 postgres_worker_queue | queue columns on `jobs`; `queue_claim`, `queue_renew`, `queue_finish` (`SECURITY DEFINER`) |
| V13 maintenance | `org_milestone_history`, `limit_notifications`; `runs.indexed_at` |
| V14 provider_session_revocation | `provider_session_revocations` (unused since V57) |
| V15 native_credentials | `native_credentials` (Argon2id), `native_setup_links`, `native_auth_limits` (P50) |
| V16 limit_event_actions | *`admin_org_rows`* (a limit event's action is the refused operation) |
| V17 bounded_names | a length cap on `users.name` |
| V18 run_line_views | `run_lines.view` (no longer written since V61) |
| V19 job_processing_time | `jobs.processing_ms` (BR-62) |
| V20 parallel_runs | several active runs per revision |
| V21 run_answered_questions | `runs.answered_questions` |
| V22 user_preferences | `users.preferences` |
| V23 plan_admin_and_public_sign_up | `platform_settings` (one row); plan description, order and price; `native_setup_links.nonce`; `email_outbox.org_id` nullable (P57) |
| V24 preset_draft_base | `preset_versions.base_version_id` |
| V25 preset_org_default | `presets.org_default` |
| V26 run_log_measure_by_guid | index on `run_log_entries` for measure-stage entries by GUID |
| V27 example_presets | `presets.example` |
| V28 sample_actor | the system user `system:sample` |
| V29 job_dismissed | `jobs.dismissed_at` |
| V30 session_place_and_idle_expiry | `sessions.browser`, `os`; `platform_settings.session_idle_minutes`; `session_idle()` |
| V31 legal_documents_and_terms_acceptance | `legal_documents`; `users.terms_version`, `terms_accepted_at` |
| V32 support_email | `platform_settings.support_email` |
| V33 name_lookups | `name_lookups` (outside services' answers for a name; names only) |
| V34 payment_provider | `plan_requests`, `billing_webhook_events` |
| V35 plan_request_message | `plan_requests.message`, `handled_at` |
| V36 trials_and_passes | plan trials, `subscriptions.ends_at`, `fallback_plan_id`; `subscription_notices` |
| V37 seats_by_role | `org_seats()`; *`admin_org_rows`* |
| V38 plan_locked_projects | `projects.plan_locked_at` |
| V39 plan_versions | `plan_versions`, `plans.version`, `subscriptions.plan_version` and their triggers |
| V40 decision_proposals | `decision_proposals` |
| V41 decision_superseded_by | `decisions.superseded_by`, `cleared` |
| V42 preset_submissions | `preset_versions.submitted_at`, `submitted_by` |
| V43 teams | `teams`, `team_members`; `org_invitations.projects` |
| V44 mfa | `user_mfa` (TOTP secret, recovery code hashes) |
| V45 org_data_exports | `org_data_exports` |
| V46 org_sso_and_scim | `org_domains`, `org_sso_connections`, `sso_sign_ins`, `sso_identities`, `org_scim_tokens`, `org_scim_users`; `teams.scim_external_id` |
| V47 support_inbox_and_announcements | `support_messages`, `announcements`, `announcement_dismissals`; `platform_settings.ops_links`; email bounces |
| V51 worker_storage_grants | `jobs.worker_grant`, `worker_grant_until`; `queue_claim` hands the grant over |
| V52 project_member_via_team | `project_members.via_team_id`, `via_team_name` |
| V53 run_line_search | `run_lines.search` (generated) |
| V54 name_lookups_platform_switch | `platform_settings.bsdd_lookup_allowed`, `name_suggestions_allowed` |
| V55 plan_request_close | `plan_requests.closed_reason`, `closed_by` |
| V56 model_version_archived | `model_versions.archived_at` |
| V57 provider_session_revocations_stopped | the OIDC revocation trigger and function dropped (D209) |
| V58 run_line_elements_by_run | `run_line_elements` keyed to `runs` instead of `run_lines` |
| V59 run_line_heads | `run_lines.head`, `find` (generated): whole-run reads skip the trace |
| V60 run_index_write_cost | `run_line_elements` without a foreign key (a trigger on `runs` deletes them); lz4 on `run_lines` |
| V61 run_line_summaries | `run_lines.summary`: a line as a `/lines` page sends it |
| V62 event_order_lock_at_commit | `realtime_outbox`, moved to `realtime_events` at commit (D314) |
| V63 version_label_case | `boq_revisions.label_case_duplicate`; label unique ignoring case (BR-26) |
| V65 plan_tiers_and_paddle | plans `annual_price_amount` (also on `plan_versions`, mirrored), `recommended`, `kind`, `pass_days`, a pass's price stored with period `month` (the API shows `once` from its kind, so the previous release still reads the plans); the tiers upserted, Professional hidden (its orgs on Studio), Free's 30-day Studio trial; `billing_accounts` (provider references per org) |
| V66 contact_messages | `contact_messages` (the public contact form; deleted after 12 months); `users.signup_attribution`, `native_setup_links.attribution` (sign-up utm_* and ref) |
| V67 onboarding_emails | `onboarding_orgs` (the orgs in the getting-started series) and `onboarding_emails` (one row per org and step: 0, 1, 3, 5, 8, 12, 16 days); the opt-out is the `onboarding` email category in `users.notification_preferences` |
| V68 readiness_checks | `readiness_checks` (the public IFC check: token, status, report; deleted an hour after it ends); `jobs.org_id` and `created_by` nullable for `readiness` jobs only (`jobs_owner` check) |
| V69 billing_discounts | `subscriptions.discount`: the org's regional discount name (e.g. `western-balkans`), set by a platform admin; the payment provider maps it to its own discount (DEC-437) |

`R__Sync_system_presets` (Java, repeatable, D81) runs after them whenever a file under `presets/` changes: a system
preset whose file differs from its latest published version, or whose parent has a newer version, gets the next
published version, parents first; a new file creates a preset. Published versions never change, so BoQs and org
presets pinned to one keep their numbers.

The pricing module's tables are in the schema `pricing`, migrated from `db/migration-pricing` by the module itself
only while it is on: [modules.md](modules.md#database).

## Worker access

The queue worker connects as a role (`boqlet_queue` on the pilot, `ops/pilot/queue-grants.sql`) that may only
`EXECUTE` the three `SECURITY DEFINER` queue functions (`queue_claim`, `queue_renew`, `queue_finish`); those update
`jobs` and send `pg_notify('job_finished', …)`. It has no table grants. The HTTP worker has no database access.
Neither has storage credentials: `queue_claim` hands a job its signed storage URLs (V51, D-50).
How jobs flow: [jobs-and-worker.md](jobs-and-worker.md).
