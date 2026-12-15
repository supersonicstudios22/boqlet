# Backend architecture (Java)

Location: `services/api`. Implements `packages/api/openapi.yaml` (every one of its 265
operations) and passes the shared contract and scenario suites (`tests/`, run by
`NativeWorkerTest`; [docs/testing/README.md](../testing/README.md)). Java 21, Spring Boot 4.2 (web MVC,
validation, security, actuator, mail), **Spring JDBC (`JdbcTemplate`) only** (no jOOQ,
no Spring Data), Flyway, PostgreSQL 16, AWS SDK v2 for S3, BouncyCastle (Argon2), Nimbus JOSE + JWT (enterprise
sign-in), Micrometer (Prometheus, OpenTelemetry bridge), virtual threads. The backend decisions behind this are the
BE-D and BE-B series in [decisions.md](../decisions.md). Build, run and configuration:
[services/api/README.md](../../services/api/README.md). Tables and migrations: [data-model.md](data-model.md).

## Shape: a modular monolith

One deployable. Packages under `com.boqlet.api` own their tables and talk through Java classes;
the ArchUnit test `CoreArchitectureTest` keeps the core free of module dependencies.

| Package | Owns (tables) | Main responsibilities (main classes) |
|---|---|---|
| `identity` | users, sessions, native_credentials, native_setup_links, native_auth_limits; in `identity.sso`: org_domains, org_sso_connections, sso_sign_ins, sso_identities | Native sign-in and setup links (`NativeAuthController`, `NativeCredentials`, `NativeIdentityFilter`), the one active session and takeover (`SessionController`, `Sessions`, `SessionConflict`), `GET /me` (`MeController`, `IdentityService`); SSO per org (review D-51: `SsoAuthController`, and in `identity.sso` `SsoSignIn`, `OidcClient`, `OutboundHttp`, `SsoConnections`, `OrgDomains`, `DomainVerifier`, `SecretBox`, `SsoSettingsController`) |
| `org` | orgs, memberships, org_invitations, teams, team_members, org_data_exports | Orgs, members, invitations, teams (review D-31), settings, setup progress, the "Needs you" attention list (`OrgController`, `Orgs`, `Invitations`, `Teams`, `Attention`, `OrgAccess`); the org's data export, a zip written by the API itself (`OrgDataExports`, `OrgDataExportWriter`, review D-48) |
| `scim` | org_scim_tokens, org_scim_users | SCIM 2.0 for an org's identity provider at `/api/v1/scim/v2` (review D-51): token (`ScimTokens`), Users (`ScimUsers`), Groups as teams (`ScimGroups`), `ScimController` |
| `billing` | plans, subscriptions, limit_events, limit_notifications, plan_requests, billing_webhook_events, billing_accounts | Plans, effective entitlements and limit checks (`EntitlementService`, `LimitReached` → `402`), limit alerts (`LimitAlerts`, [below](#limit-alerts)), billing endpoints through the payment provider (`BillingController`, `PaymentProvider`, "Payment provider" below) |
| `project` | projects, project_members, sample_projects | Projects, membership, defaults, archive, sample projects from the catalogue and their fetch (`SampleCatalogue`, `SampleFetcher`; `ProjectController`, `Projects`, `ProjectAccess`, `ProjectPresets`, `SampleProjects`) |
| `model` | models, model_versions | Upload instructions, complete, dedupe by sha256, version lifecycle, scene and geometry URLs, names rpc (`ModelController`, `Models`, `ParseJob`) |
| `library` | presets, preset_versions | CRUD, drafts with ETag, publish, check (rpc), preview job, templates, code-list import (`LibraryController`, `Library`, `LibraryPreview`, `PreviewJob`, `LibraryFiles`, `PresetCatalog`) |
| `boq` | boqs, boq_revisions, review_comments, decisions, line_overrides, manual_items, boq_presence, runs, run_lines, run_line_elements, run_questions, run_warnings, run_log_entries, run_diffs, diff_lines, diff_elements, exports, edits_import_reports, share_links | BoQ and version state machines, inputs, save version, review/approval, confirm/reopen (`BoqController`, `Boqs`, `BoqInputs`, `BoqAccess`); runs and their index (`RunController`, `Runs`, `RunJob`, `RunIndex`, `RunReads`); decisions and line edits (`DecisionController`, `Decisions`, `AdjustmentController`, `Adjustments`); diffs (`DiffController`, `DiffJob`, `Diffs`); exports and edits import (`ExportController`, `BoqExports`, `ExportJob`, `ImportEdits`, `ImportEditsJob`); share links and public shares (`ShareController`, `ShareLinks`, `PublicShares`); read interfaces for modules (`BoqReadService`, `ExportDataService`); list views load in bulk (`BoqAccess.Loads`: a fixed number of queries per list, review B-20) |
| `worker` | jobs | Enqueue, dispatch over HTTP or ingest from the queue, retries, cancel, lost-job re-queue, rpc client, the signed storage URLs each job and storage rpc carries (review D-50), metrics (`Jobs`, `JobDispatcher`, `WorkerClient`, `StorageGrants`, `QueueWakeup`, `JobController`, `JobMetrics`) |
| `realtime` | realtime_events, notifications | SSE (`EventController`, `Realtime`, `EventWakeup`), in-app notifications (`NotificationController`, `Notifications`) |
| `mail` | email_outbox | SMTP outbox sender with retries, English, Serbian, German and Croatian texts (`EmailDelivery`, `MailTexts`); an email the SMTP server refuses for good (a 5xx reply, an invalid address) is not retried and counts as a bounce (`bounced_at`, review D-57) |
| `support` | support_messages, announcements, announcement_dismissals | The in-app support form and the platform's announcements (`SupportController`, `SupportMessages`, `Announcements`; review D-57); the admin console handles both through `admin/AdminSupport` |
| `audit` | audit_events | Append-only writer used by all packages, queries and CSV (`AuditWriter`, `AuditReader`) |
| `admin` | admin_notes (views admin_org_rows, admin_org_milestones) | Platform admin console API: overview, orgs, users, reports, CSV, the ops links of the platform settings, the support inbox and announcements (`AdminController`, `AdminReports`, `OpsLinks`, `AdminSupport`) |
| `maintenance` | org_milestone_history | Scheduled expiry, retention, purge (`Maintenance`), alerts as log lines (`AlertMonitor`) |
| `storage` | — | S3 client, signed URLs, multipart, key layout (`ObjectStorage`) |
| `extension` | — | Core extension SPI for modules: `CoreModule`, `CoreModules`, `CoreEvents`, `ModuleTasks`, `ModuleMail` ([modules.md](modules.md)); the pricing module registers through it |
| `http` | idempotency_keys | Errors, idempotency, request context and id, `SecurityConfiguration`, the one CSV writer (`Csv`: BOM, RFC 4180, formulas defused; review B-15) |
| `db` | — | Ids, Postgres COPY, stored JSON helpers; `Lenient`: the JSON tree read as Jackson 2 read it, and the mapper for code that needs its own (Jackson 3, D325) |
| **`pricing`** (module, removable; `com.boqlet.pricing`) | schema `pricing` | Built (WP-D15, WP-D16), on only with `BOQLET_MODULES_PRICING_ENABLED`: the rate list, pricebooks, estimates, vendors, offer requests, vendor endpoints; depends on the core only through `extension` and the read services (P36, [modules.md](modules.md)) |

## Cross-cutting

- **Request context:** `(userId, sessionId, orgId?, projectRole?)` (the pricing module adds its own vendor context), resolved once per
  request. Repository methods take the context. A query helper adds `org_id = :orgId` (BR-50).
  Endpoints for another org's resource return `404`.
- **Permission checks:** `OrgAccess` (org roles) and `ProjectAccess` (project roles and the
  `permissions` keys returned with projects and BoQs) implement [permissions.md](../domain/permissions.md), so
  the UI and enforcement never drift. Archived projects keep only read keys; writes answer
  `409 project_archived`.
- **State machines:** explicit transition tables per entity ([state-machines.md](../domain/state-machines.md)). Invalid
  transitions → `409 invalid_transition`.
- **Transactions:** one per request. Jobs are enqueued in the same transaction as the subject
  change (outbox-style), so a failed request never leaves an orphan job.
- **One connection per request:** a read outside a transaction takes a pooled connection per query, so a row mapper,
  `RowCallbackHandler` or `ResultSetExtractor` only reads its row: never a query (or a call that makes one) from inside
  it, which would take a second connection while the first is held; enough such requests at once empty the pool (10)
  for everyone (QA BUG-004). Read the rows, then enrich them. `ConnectionPoolTest` reads the share endpoints and the
  subscription with one free connection, and has refused calls audited (`access.denied`, written in its own
  transaction by the error handler, after the request's has ended) with one free connection (QA BUG-112).
- **Audit:** `AuditWriter.record(ctx, action, entity, data)` inside the same transaction.
- **Idempotency:** `idempotency_keys(key, user_id, endpoint, response, created_at)` for
  POSTs that start jobs or send emails.
- **Errors:** an exception hierarchy mapped to `{code, message, details}` ([api.md](api.md)).
- **Generated contract:** openapi-generator 7.28 (`spring`, `interfaceOnly=true`) in the Maven
  build generates the interfaces and DTOs from `openapi.yaml`; controllers implement the
  generated `*Api` interfaces (diffs, events and native auth use explicit mappings). Engine
  documents (preset docs, traces, results) are kept as `JsonNode`: the backend never interprets
  rules (BR-01).

## Key flows inside the backend

### Generate a run (`POST /revisions/{id}/runs`)
1. Policy: estimator or lead, and the revision is `draft`. Revisions in review or approved
   are not regenerated; reviewers look at the existing run.
2. Entitlements: `processingMinutesPerMonth` not exceeded.
3. Resolve inputs: model versions must be `ready` (else `409 model_not_ready`); load preset
   version docs; for rule-set patches, load the parent chain (exact versions); order
   dictionaries (global → company → project, with the project dictionary's latest published
   version last); load decisions (project), overrides and manual items (BoQ).
4. Build `RunJobInput` ([jobs-and-worker.md](jobs-and-worker.md)), insert `runs` (queued, `request` JSON,
   `snapshot_versions`) and `jobs` in one transaction. Audit `run.created`.
5. On `job_finished`: stream `result.json.gz` from storage, validate the top-level shape, bulk
   insert rows (COPY), compute `status`, set `revision.current_run_id` if newer than the
   current one, usage event, notifications, SSE `entity.changed`.

### Pending changes (`BoqRevision.pendingChanges`)
Computed on read by comparing the current run's `request` fingerprint parts (inputs,
decisions hash over the questions the run asked + any new decisions for those ids,
overrides hash, manual-items hash) with current state. Cache per revision, invalidated by
writes to those tables.

### Save version
Transaction: check policy (and, with approval on, state `approved` and four-eyes), no pending
changes → set `issued`, freeze (`frozen_run_id`, copy of line edits and manual lines as JSON,
position numbers), create the next `draft` revision (unless confirming), enqueue `export_xlsx`
with the version's meta → on finish, attach the export id to `frozen.exportIds`. Audit, notify,
publish the core event `version.saved` after commit.

### Live co-editing
Line edits are single-row upserts on `line_overrides` (one row per line key) with
`updated_at`; last write wins per line (BR-29). After commit the backend publishes
`boq.line_edited {boqId, lineKeys, by}` on the BoQ's SSE channel. Presence is stored in the
`boq_presence` table with an expiry (the app renews it while the BoQ is open; expired rows are
deleted by `Maintenance`) and fanned out as `boq.presence` events, so it works across
instances.

### Organisation data export (review D-48)

`POST /orgs/{o}/data-exports` (owner, admin; also while the org is suspended) inserts an `org_data_exports` row
(`queued`; one queued or running per org, else `409 export_running`) and audits `org.data_export_started`. The row
is the job: not an engine job, since the `jobs` queue is the worker's (claimed by transport and pool, metered,
retried through its heartbeats) and the zip needs no engine. After commit, and every 15 s
(`BOQLET_ORG_EXPORT_POLL_MS`), an instance claims a queued row (`FOR UPDATE SKIP LOCKED`, one at a time per
instance), writes the zip to a temporary file with a heartbeat every 20 s, stores it under
`orgs/<org>/data-exports/<id>/boqlet-<slug>-<date>.zip` (`ObjectStorage.putFile`: one PUT, multipart above
100 MiB) and marks the row `succeeded` (or `failed`, `export_failed`). A row whose heartbeat is 2 minutes old is
queued again, failing as `export_interrupted` after three attempts. `OrgDataExportWriter` reads the tables in one
read-only repeatable-read snapshot with a cursor (`row_to_json`, one JSON object per line): org, members, people,
teams, presets and preset versions (documents), projects and project members, models and model versions, BoQs,
revisions, line edits, manual lines, review comments, decisions, proposals and the org's audit events (without
the request's address); then, outside the snapshot, each model version's original file
(`models/<modelId>/v<n>/<file>`) and each saved version's workbook (`boqs/<boqId>/versions/<n>/<file>`).
`manifest.json` lists the row counts, the files, and the stored files it could not read. The app polls
`GET /orgs/{o}/data-exports`; `…/download` answers a 5-minute signed URL as JSON (audited
`org.data_export_downloaded`). `Maintenance` removes the file after 7 days (`expired`).

### Account deletion (review D-48)

`DELETE /me` (`AccountDeletion`) anonymises the person instead of erasing the row that audit events, decisions,
line edits, comments and uploads point at: name `Deleted user`, email `deleted-<id>@deleted.invalid` (the address
is free again), `auth_subject` `deleted:<id>`, `deleted_at`, no platform role or preferences; the password, setup
links, sessions (the active one ended first), memberships (and with
them project and team places), notifications, presence and unsent mail go. It is refused while they are the only
owner of an org that isn't being deleted (`409 last_owner`, `details.orgs`) or the platform's only admin. Every
view that names a person resolves the name from `users` without filtering deleted accounts and leaves their email
out (`CASE WHEN deleted_at IS NULL THEN email END`), so it shows `Deleted user`; lists of people who can act
(members, recipients) keep leaving them out. Stored documents that copy a name next to the id (a saved version's
line edits and manual lines in `boq_revisions.frozen`, the setup wizard's `orgs.setup.startedBy`) are rewritten.

### Limit alerts

`billing/LimitAlerts`. Every refused action (`LimitReached` → `402`) writes a `limit_events` row (limit, current,
max, the refused operation, the user) and counts the metric `boqlet.limits.hits`. An hourly check
(`BOQLET_LIMIT_ALERT_POLL_MS`, default 3600000) sends `limit.near` at 80 % and `limit.reached` at 100 % of seats,
active projects and processing minutes per month; a one-seat plan never warns about seats. A refusal also sends
`limit.reached`. The notices go to the org's owners and admins, at most once per org, limit, kind and UTC calendar
month (`limit_notifications`). The admin console's limit hits read `limit_events`.

### Payment provider (review D-15)

Checkout, the customer portal and webhooks go through `billing/PaymentProvider`; `BOQLET_BILLING_PROVIDER`
picks the implementation (`PaymentProviders`): `StubPaymentProvider` (default; manual billing) or
`PaddlePaymentProvider` (Paddle Billing v2, merchant of record; [plans-and-limits.md](../product/plans-and-limits.md#paddle-payments)
has its flows, settings and the operator's setup). Everything else about subscriptions (trials, passes, downgrades,
plan requests) is core code that no provider changes. A provider reports its references with an event
(`PaymentProvider.Account`: customer, subscription, status, period, the provider's event time); `BillingWebhooks` keeps
them in `billing_accounts` (V65) and the Paddle adapter reads them for checkout, portal and cancel.

- **Checkout** (`POST /orgs/{o}/billing/checkout`, owner): a public plan other than the current one, and `interval`
  (default `year`). A provider with a hosted page answers `outcome: redirect` and its URL (Paddle: the app's
  `/checkout?_ptxn=…`, or the billing page after changing a running subscription in place); the stub has none, nor
  has Paddle for a plan without a Paddle price (a `contact` plan), so the core records a
  `plan_requests` row and answers `outcome: requested` with its time (`PlanRequests`, review D-19): one open
  request per org (the same plan again changes nothing, another plan replaces it), an `email_outbox` row of
  kind `plan_request` per operator address (the support address, else every platform admin), handled when
  the org's plan changes (the admin's `adminSetSubscription`, a webhook). `GET /admin/plan-requests` lists them;
  `Subscription.request` and `Subscription.checkout` tell the billing page.
- **Portal**: `Subscription.portal` says whether the provider has one for the org (`hasPortal(org)`): the stub has
  none (`409 portal_unavailable`); Paddle once the org has a Paddle customer. Paddle errors are
  `502 billing_provider_error`.
- **Cancel**: the platform admin changing the plan of an org whose plan the provider set calls `cancel(org)` first
  (`AdminOrganisations`): Paddle ends the subscription at once and marks the account cancelled.
- **Webhooks** (`POST /webhooks/billing/{provider}`, no session, no Origin): `WebhookBodyFilter` keeps the raw
  body, the provider verifies its signature and maps it to `subscription.activated | changed | past_due |
  cancelled`, `pass.purchased` (the pass plan for its `pass_days`, falling back to the org's plan), or `ignored`
  (answered 200, audited `billing.webhook_ignored`, so the provider doesn't retry); `BillingWebhooks` applies an
  event id once (`billing_webhook_events`) and audits it (`billing.webhook_applied`, actor `system`). With provider
  references, an event older than the last one applied for the subscription, and a lapse (past due, cancelled) of a
  subscription that isn't the org's or after the org left the provider's billing, are recorded and change nothing.
  `BillingSync` reads each Paddle subscription back every 6 hours (`PaymentProvider.syncSubscription`) and applies
  what a missed webhook would have changed through the same path (`BillingWebhooks.sync`), only a strictly newer state.
  Paddle's signature: `Paddle-Signature: ts=…;h1=…`, hex HMAC-SHA256 of `ts:body` with
  `BOQLET_PADDLE_WEBHOOK_SECRET`, at most five minutes old. A refusal (`unsupported_provider`, `invalid_signature`,
  `invalid_event`, including an unknown org or plan) is audited as `billing.webhook_rejected` in its own
  transaction and counted on the admin health page (30 days). The stub's signature: header
  `Boqlet-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">` with `BOQLET_BILLING_STUB_SECRET`,
  at most five minutes old; without a secret every webhook is refused. The local stack sets a secret; the
  harness signs through `/_test/billing/sign`.
- **Trials and passes** (review D-16): `subscriptions.ends_at` and `fallback_plan_id`; `SubscriptionTerms`
  starts the default plan's trial on org create and, hourly, sends the 7- and 1-day notices (once per end
  date, `subscription_notices`) and ends what has passed (drop to the fallback, audit `org.plan_ended`,
  `plan.ended` notice, `PlanChangeListener`s). Times are the database's, so the harness's test clock moves
  them; `/_test/billing/terms` runs the job at once.
- **Downgrades** (review D-17): every plan change calls the `PlanChangeListener`s in its transaction (the
  job's end, the admin's plan and override changes, a plan edit for each org on the plan, a billing
  webhook). `project/ProjectPlanLocks` archives the active projects beyond `activeProjects` by the plan
  (`projects.plan_locked_at`, V38; least recently active first) or, with room, restores them; they are
  ordinary archived projects for every write check, so no other code tells them apart.
- **Plan versions** (review D-18, V39): `plan_versions` holds every version of a plan's terms
  (entitlements, price); `plans.version` is the current one, whose terms `plans` keeps too (the customer
  catalogue, and an older image on rollback) and a trigger mirrors into its version row; a subscription
  points at `plan_version` (a trigger sets the plan's current version on insert and plan change) and may
  carry `next_plan_version` (at renewal). Every reader of an org's limits joins the subscription's version:
  `EntitlementService.effective`, `org_seats`, `admin_org_rows`, the impact preview, the audit retention
  purge, the admin revenue. `SubscriptionTerms` moves an org to `next_plan_version` once its
  `current_period_end` (after the version was published) has passed; a billing webhook with a later period
  of the same plan does so at once.

## Testing (backend)

As built (details and commands in [docs/testing/README.md](../testing/README.md)):
- `services/api/src/test`: among others `ApiFoundationTest`, `NativeAuthTest`, `BackupRestoreTest`,
  `ConnectionPoolTest`, `AlertMonitorTest`, the ArchUnit `CoreArchitectureTest` and `CoreTestsArchitectureTest`,
  focused regression tests per fixed bug, and `NativeWorkerTest`.
- `NativeWorkerTest` runs Testcontainers (PostgreSQL 16, SeaweedFS, MailHog) with the **real
  Python worker** (no fake worker, no recorded outputs) on every CI run: the Duplex end to end,
  then the shared contract and scenario suites and the Java browser smoke against this service,
  using the test-only routes in `com.boqlet.suite.SuiteSupport`.
- **Gaps:** no unit tests per policy or state machine (the plan's role × state × action tables);
  most packages are covered only through the integration flows. The core without the pricing module is built and
  tested by CI's `core-only` job (P36, G-037).

## Known quirks (left from the Spring Boot 4 upgrade, D325)

- Hibernate Validator 9 logs `HV000271` and `HV000272` warnings at start, for the generated `@Valid` on optional
  (`JsonNullable`) fields and on `Object` bodies. Harmless; they go when the generator stops writing the annotation
  there.
- `server.forward-headers-strategy` (set from `BOQLET_FORWARD_HEADERS_STRATEGY`, `none` by default, `native` on the
  pilot) is deprecated: rename the property, keeping that variable's mapping, when Boot removes it.
- In Jackson 3 two decimal nodes of different scale are not equal (`1.0` ≠ `1.00`). No code compares them; compare
  `decimalValue()` with `compareTo` if one ever must.
- `db/Lenient` reads every JSON value as Jackson 2 did. It can be thinned call by call where a caller is known to
  hold the right node type.
