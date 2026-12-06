# Database schema (Postgres)

**The Flyway migrations are the source of truth**; this page indexes them and keeps the logical
column design. SQL migrations are in `services/api/src/main/resources/db/migration`
(`V1`–`V4`, `V6`–`V16`); `V5` is a Java migration,
`services/api/src/main/java/db/migration/V5__Seed_system_presets.java`, which seeds the system
presets from `classpath:/system-presets/` (the shipped `presets/`). Flyway runs them when the API
starts. PostgreSQL 16 everywhere (`postgres:16-alpine`).

## Tables by migration

| Migration | Tables (views in italics) |
|---|---|
| `V1__api_foundation` | `idempotency_keys`, `audit_events` |
| `V2__identity_and_membership` | `users` (incl. `notification_preferences jsonb`, `platform_role`, `auth_subject`), `orgs`, `memberships`, `org_invitations`, `sessions` |
| `V3__plans_and_invitation_outbox` | `plans` (seeded: free, professional, team, enterprise), `subscriptions`, `email_outbox`, `limit_events` |
| `V4__projects_presets_and_usage` | `projects`, `project_members`, `presets`, `preset_versions`, `usage_events` |
| `V5__Seed_system_presets` (Java) | seeds system presets into `presets` / `preset_versions` |
| `V6__jobs_and_models` | `models`, `jobs`, `model_versions` |
| `V7__boqs_and_runs` | `boqs`, `boq_revisions`, `review_comments`, `decisions`, `line_overrides`, `manual_items`, `boq_presence`, `runs`, `run_lines`, `run_line_elements`, `run_questions`, `run_warnings`, `run_log_entries`, `exports`, `run_diffs`, `diff_lines`, `diff_elements`, `edits_import_reports` |
| `V8__realtime_and_notifications` | `realtime_events` (SSE journal, filled by triggers), `notifications` |
| `V9__share_links` | `share_links` |
| `V10__sample_projects` | `sample_projects` |
| `V11__platform_admin` | `admin_notes`, *`admin_org_milestones`*, *`admin_org_rows`* |
| `V12__postgres_worker_queue` | queue columns on `jobs`; functions `queue_claim`, `queue_renew`, `queue_finish` (`SECURITY DEFINER`) |
| `V13__maintenance` | `org_milestone_history`, `limit_notifications`; *`admin_org_milestones`* replaced |
| `V14__provider_session_revocation` | `provider_session_revocations` (the removed OIDC sign-in's queue; unused since V57) |
| `V15__native_credentials` | `native_credentials`, `native_setup_links`, `native_auth_limits` |
| `V16__limit_event_actions` | *`admin_org_rows`* replaced (limit-event actions) |
| `V26__run_log_measure_by_guid` | index `run_log_measure_by_guid` on `run_log_entries (run_id, entry->>'guid')` for measure-stage entries (a line's detail lists its elements' measuring, review C-10) |
| `V23__plan_admin_and_public_sign_up` | `platform_settings` (one row: plan price `currency`, `public_sign_up`); columns `plans.description`, `position`, `price_amount`, `price_period`, `updated_at` (Free: 1 seat, `ownedOrgsPerUser` 1); `native_setup_links.nonce` (emailed links); `email_outbox.org_id` nullable (sign-up and reset mail; P57) |
| `V43__teams` | `teams` (org_id, name unique per org case-insensitively, default_role), `team_members` (team_id, user_id; cascades with the membership); column `org_invitations.projects jsonb` (`[{projectId, role}]` joined on accepting; review D-31) |
| `V44__mfa` | `user_mfa` (user_id, the TOTP secret, confirmed_at, last_step against a code's reuse, recovery_hashes: SHA-256 of the unused recovery codes; review D-47) |
| `V45__org_data_exports` | `org_data_exports` (org_id, status `queued`/`running`/`succeeded`/`failed`/`expired`, created_by, heartbeat_at, attempts, storage_key, file_name, size_bytes, files, error, expires_at; one queued or running per org; review D-48) |
| `V46__org_sso_and_scim` | `org_domains` (claimed email domains, DNS TXT token, `verified_at`; a verified domain belongs to one org), `org_sso_connections` (one OIDC connection per org; client secret sealed), `sso_sign_ins` (sign-ins in progress: state hash, browser hash, nonce, PKCE verifier, ten minutes), `sso_identities` (issuer + subject → user), `org_scim_tokens` (sha256 only; one active per org), `org_scim_users` (per org: `externalId`, deactivated, deleted); column `teams.scim_external_id` (review D-51) |
| `V47__support_inbox_and_announcements` | `support_messages` (user_id, org_id nullable, subject, body, page, handled_at, handled_by), `announcements` (text, link, level info/warning/critical, starts_at, ends_at, created_by), `announcement_dismissals` (announcement_id, user_id); columns `platform_settings.ops_links jsonb` (≤ 10), `email_outbox.bounced_at`, `bounce` (review D-57) |
| `V51__worker_storage_grants` | columns `jobs.worker_grant jsonb` (a queued job's signed storage URLs for its next attempt), `worker_grant_until`; `queue_claim` replaced (same signature and grants) to hand them over as the envelope's `storage` (review D-50) |
| `V52__project_member_via_team` | columns `project_members.via_team_id` (the team that staffed the person, `ON DELETE SET NULL`) and `via_team_name` (its name when the team is deleted, kept by the `teams_keep_via_team_name` trigger); review E-38, D177 |
| `V53__run_line_search` | column `run_lines.search` (stored, generated: the line's description, codes and code titles, lowercased) for the command palette's line search (review E-31); the migration rewrites `run_lines` once |
| `V54__name_lookups_platform_switch` | columns `platform_settings.bsdd_lookup_allowed`, `name_suggestions_allowed` (off by default): the platform admin's switch for bSDD lookup and name suggestions (review E-29, D210) |
| `V55__plan_request_close` | columns `plan_requests.closed_reason` (1–2000 characters), `closed_by` (review E-25) |
| `V56__model_version_archived` | column `model_versions.archived_at`: an archived version is in no version picker (review E-26) |
| `V57__provider_session_revocations_stopped` | trigger `sessions_revoke_provider` and function `queue_provider_session_revocation` dropped, `provider_session_revocations` emptied: the OIDC sign-in that read it is removed (D209, review E-24b). The table stays while the previous release, which a rollback starts, still prunes it; a later migration drops it |
| `V58__run_line_elements_by_run` | `run_line_elements`' foreign key is to `runs(id)` (`ON DELETE CASCADE`) instead of `run_lines(run_id, line_key)`: the per-link check on uncommitted lines took a wrong index (95 s for a 50,000-line run) and a lines delete cascaded once per line; whoever deletes a run's lines deletes its links (review G-107) |
| `V59__run_line_heads` | columns `run_lines.head` (the line without its trace, `STORAGE MAIN`: kept in the row, uncompressed) and `run_lines.find` (the lowercased text a search looks in: description, each code's code, title and item text), stored and generated: the reads over a whole run (the groups, the shared filter, a section, `/lines/keys`, the position numbers) read them instead of each line's whole JSON: the groups' read of a 50,000-line run 4.1–6.0 s → 0.22–0.55 s (review G-052); the migration rewrites `run_lines` once (8–32 s per 50,000 lines on the loaded review machine) |
| `V60__run_index_write_cost` | `run_line_elements` has no foreign key: trigger `runs_delete_line_elements` (function `delete_run_line_elements`) deletes a run's links when the run is deleted, directly or through what it belongs to, instead of a check per written link (9 of the links' 12 s of database CPU for a 50,000-line run of Duplex-shaped lines); `run_lines.line` and `view` are compressed with lz4 (new rows; rows written before keep pglz). No rewrite (review G-059, DEC-382) |
| `V61__run_line_summaries` | column `run_lines.summary` (lz4): the line as a `/lines` page sends it (`RunLine` with its trace summarised, review B-18, and a placeholder for its place in the run), written when the run is indexed; the view (V18) is no longer written, so each trace is stored once, in `line` (a 50,000-line Duplex run wrote about 480 MB of line and view). A page sends the summaries as stored; rows indexed before (a view, no summary) read as before. No rewrite (review G-060) |
| `V62__event_order_lock_at_commit` | `realtime_outbox`; `boq_event()` writes there, and the deferred constraint trigger `realtime_outbox_publish` (function `publish_boq_event`, `SECURITY DEFINER`) moves each event to `realtime_events` at commit under the ordering lock (QA BUG-001, D314) |
| `V63__version_label_case` | column `boq_revisions.label_case_duplicate`; unique index `boq_revision_label_once` on (boq_id, lower(label)) where it is false (QA BUG-077, BR-26). Versions that already differed only by case keep their label: in each group the lowest number stays in the index, the later ones are marked and left out, so the migration can't fail on existing data |

`R__Sync_system_presets` (Java, repeatable, D81) runs after them whenever a file under `presets/` changes (its checksum
covers every shipped preset file): a system preset whose file differs from its latest published version, or whose
parent (`extends`) has a newer version than the one it extends, gets the next published version, parents first; a
preset new in the files is created. Published versions are never changed, so BoQs and org presets that pinned one
keep their numbers; BoQs on the system default and new projects take the new version. On a fresh database V5 has
just seeded the same files and nothing is published.

The pricing module's tables are in the schema `pricing`, migrated from its own Flyway location
`db/migration-pricing` only while the module is on ([modules.md](modules.md)).

## Logical columns

The tables below are the design the migrations implement. Column types are Postgres types; every
table has `created_at`, and mutable tables `updated_at`; ids are `uuid` (generated in the
application). `PII` marks personal data (security.md, GDPR). Where a column holds an engine
document it is `jsonb` (or a storage key if it can be large). Fields mirror
`docs/architecture/data-model.md`. **Where a column list here differs from a migration, the
migration wins**; tables added during the build are listed above but not all are detailed here.

## Identity and tenancy

| Table | Columns | Keys and indexes |
|---|---|---|
| `users` | id, email (PII), name (PII), locale, platform_role null (`admin`), auth_subject, notification_preferences jsonb, preferences jsonb (interface preferences, `GET /me`; V22), deleted_at (set by `DELETE /me`, which renames the row `Deleted user`, gives it `deleted-<id>@deleted.invalid` and `auth_subject` `deleted:<id>`; review D-48) | unique(lower(email)), unique(auth_subject) |
| `sessions` | id, user_id, status (`active`,`ended`,`replaced`,`expired`), device_label, place (PII; never written today), last_seen_at, replaced_by_session_id, ended_at | partial unique(user_id) where status = 'active' (BR-54), idx(user_id, created_at desc) |
| `orgs` | id, name, slug, settings jsonb (incl. approvalRequired, fourEyes, formats), setup jsonb, status (`active`,`suspended`,`deleting`), tags text[], deleting_at | unique(slug) |
| `limit_events` | id, org_id, user_id, limit_name, current, max, action, at | idx(org_id, at), idx(at) |
| `admin_notes` | id, org_id, author_id, text | idx(org_id, created_at desc) |
| `memberships` | org_id, user_id, role, last_active_at | pk(org_id, user_id), idx(user_id) |
| `org_invitations` | id, org_id, email (PII), role, token_hash, status, expires_at, invited_by, projects jsonb (V43) | idx(org_id, status), unique(token_hash) |
| `teams` | id, org_id, name, default_role, created_by | unique(org_id, lower(name)) (V43) |
| `team_members` | org_id, team_id, user_id, added_at | pk(team_id, user_id), idx(org_id, user_id); fk (org_id, user_id) → memberships on delete cascade (V43) |
| `plans` | id text, name, entitlements jsonb, public bool | pk(id) |
| `subscriptions` | org_id, plan_id, status, trial_ends_at, current_period_end, provider, provider_customer_id, provider_subscription_id, overrides jsonb | pk(org_id) |
| `usage_events` | id, org_id, project_id, job_id, kind, duration_ms, model_bytes, element_count, outcome, at | idx(org_id, at) |
| `email_outbox` | queued email (invitations, notifications; sign-up and reset links, with no org, P57) sent by `mail/EmailDelivery.java` | — |
| `native_credentials`, `native_setup_links`, `native_auth_limits` | Argon2id hashes; one-hour setup and reset links (token sha256; `nonce` for an emailed link, whose token is derived from it, P57); sign-in, sign-up and reset rate-limit windows (P50) | — |
| `platform_settings` | the platform's one row: plan price currency, public sign-up on or off (P57) | — |
| `org_domains` | org_id, domain (lower case, IDNA), verification_token, verified_at, created_by | pk(org_id, domain), unique(domain) where verified (V46) |
| `org_sso_connections` | org_id, issuer, client_id, client_secret (AES-GCM sealed, `identity/sso/SecretBox`), default_role (not owner), enabled, enforced | pk(org_id) (V46) |
| `sso_sign_ins` | state_hash, org_id, browser_hash, nonce, code_verifier (cleared when the code is exchanged), return_to, user_id (set once checked), expires_at | pk(state_hash), idx(expires_at); expired rows deleted hourly (V46) |
| `sso_identities` | issuer, subject, user_id, org_id, last_sign_in_at | pk(issuer, subject), idx(user_id) (V46) |
| `org_scim_tokens` | id, org_id, token_hash, created_by, last_used_at, revoked_at | unique(token_hash), unique(org_id) where not revoked (V46) |
| `org_scim_users` | org_id, user_id, external_id, active, deleted_at | pk(org_id, user_id) (V46) |
| `user_mfa` | user_id, secret (TOTP), confirmed_at, last_step (no code used twice), recovery_hashes (sha256 of the unused recovery codes) | pk(user_id), cascades with the user (V44) |
| `org_data_exports` | id, org_id, status `queued`/`running`/`succeeded`/`failed`/`expired`, created_by, started_at, heartbeat_at, finished_at, expires_at, attempts, storage_key, file_name, size_bytes, files, error | idx(org_id, created_at desc), one queued or running per org (V45) |
| `support_messages` | id, user_id, org_id, subject, body (PII: the person's own text), page, created_at, handled_at, handled_by (V47) | idx(created_at desc, id) |
| `announcements` | id, text, link, level, starts_at, ends_at, created_by, created_at, updated_at (V47) | idx(ends_at, starts_at) |
| `announcement_dismissals` | announcement_id, user_id, dismissed_at (V47) | pk(announcement_id, user_id); cascades with both |

Not built: `billing_events` (no billing provider, D7).
## Projects and models

| Table | Columns | Keys and indexes |
|---|---|---|
| `projects` | id, org_id, name, code, client, location jsonb, currency, unit_system, locale, status, sample bool, defaults jsonb, project_dictionary_id | idx(org_id, status) |
| `project_members` | project_id, user_id, role, added_by, via_team_id, via_team_name (V52) | pk(project_id, user_id), idx(user_id) |
| `models` | id, project_id, name, discipline, scope jsonb, latest_version_id, archived | idx(project_id) |
| `model_versions` | id, model_id, org_id, number, file_name, size_bytes, sha256, source_key, status, parse_job_id, summary jsonb, artifacts jsonb (parsed/geometry/meshes/scene keys), error jsonb, note, uploaded_by, uploaded_at, deleted_at | unique(model_id, number), idx(org_id, sha256) |

## Library

| Table | Columns | Keys and indexes |
|---|---|---|
| `presets` | id, org_id null, project_id null, layer, kind, slug, name, description, based_on, starred, latest_published_version_id, draft_version_id, archived | unique(coalesce(org_id,'system'), coalesce(project_id,'none'), kind, slug) |
| `preset_versions` | id, preset_id, number null, status, doc jsonb, doc_key null (large code lists), extends_version_id, problems jsonb, change_note, etag, published_by, published_at, updated_by | unique(preset_id, number), idx(preset_id, status) |

## Decisions and adjustments

| Table | Columns | Keys and indexes |
|---|---|---|
| `decisions` | id, project_id, question_id text, kind, answer jsonb, note, decided_by, decided_at, superseded_at null, promoted_to_preset_version_id | unique(project_id, question_id) where superseded_at is null |
| `line_overrides` | id, boq_id, line_key, quantity numeric null, quantity_set bool, description, unit, codes jsonb, sort_after text null, excluded bool, reason, created_by, updated_by | unique(boq_id, line_key) |
| `share_links` | id, boq_id, org_id, mode, run_id null, include jsonb, label, token_hash, expires_at, revoked_at, revoked_by, views int, last_viewed_at, created_by | unique(token_hash), idx(boq_id), idx(org_id) |
| `manual_items` | id, boq_id, item jsonb (engine ManualItem), codes jsonb, sort_hint, created_by | idx(boq_id) |

## BoQs and runs

| Table | Columns | Keys and indexes |
|---|---|---|
| `boqs` | id, project_id, name, description, status (`working`,`confirmed`), confirmed_by, confirmed_at, current_revision_id, latest_issued_revision_id, archived | idx(project_id) |
| `boq_revisions` | id, boq_id, number, label, status, inputs jsonb, current_run_id, based_on_revision_id, reviewers uuid[], submitted_by/at, approved_by/at, issued_by/at, issue_note, open_questions_at_save int, frozen jsonb (incl. position numbers), label_case_duplicate (V63: a version from before V63 whose label repeats an earlier one's but for case) | unique(boq_id, number); partial unique(boq_id) where status <> 'issued' (BR-21); unique(boq_id, lower(label)) where not label_case_duplicate (BR-26) |
| `review_comments` | id, revision_id, by, text, line_key null, outcome null | idx(revision_id) |
| `runs` | id, revision_id, org_id, job_id, status, request jsonb (or request_key), snapshot_versions jsonb, result_key, xlsx_key, stats jsonb, models jsonb, building jsonb, engine_version, error jsonb, created_by, finished_at | idx(revision_id, created_at) |
| `run_lines` | run_id, sort_index, line_key, line jsonb (the engine's `BoqLine` with its trace), view text (the line as the API writes it, V18; written by images before V61 only, read by `include=trace` while present), summary text (V61: the line as a `/lines` page sends it, its trace summarised, G-060; `line`, its view and its summary lz4-compressed since V60/V61), search text (V53, the palette's), head jsonb and find text (V59: the line without its trace, and a search's text; generated and stored, read by every read over the whole run, G-052) | pk(run_id, line_key), unique(run_id, sort_index) |
| `run_line_elements` | run_id, line_key, guid, model_version_id, quantity numeric null | no foreign key: a run's links go with it by trigger on `runs` (V60, G-059; V58 had keyed them to runs instead of run_lines, G-107), idx(run_id, guid), idx(run_id, model_version_id, line_key), idx(run_id, line_key) |
| `run_questions` | run_id, question_id, kind, blocking, message, code, params jsonb, answer_type jsonb, guids text[], field, raw, occurrences, suggestion jsonb | pk(run_id, question_id) |
| `run_warnings` | run_id, seq, code, message, params jsonb, guids text[], rule_id | pk(run_id, seq) |
| `run_log_entries` | run_id, seq, stage, level, message, code, params jsonb, rule_id, line_key, guid, data jsonb | pk(run_id, seq), idx(run_id, stage), idx(run_id, line_key), idx(run_id, guid) where stage = measure (V26) |
| `run_diffs` | id, from_run_id, to_run_id, job_id, diff_key, summary jsonb | unique(from_run_id, to_run_id) |

Size note: a large run (50k lines, 500k line-element links, 200k log entries) is ~1 GB with
indexes. Consider partitioning `run_line_elements` and `run_log_entries` by `run_id` hash, and
a retention policy: keep rows for current, saved-version and recent runs; old superseded runs keep
only their `result_key` in storage and are rehydrated on demand.

## Platform

| Table | Columns | Keys and indexes |
|---|---|---|
| `jobs` | id, org_id, project_id, type, pool, priority, status, progress jsonb, input jsonb, output jsonb, error jsonb, attempts, max_attempts, cancel_requested, worker_id, heartbeat_at, subject_type, subject_id, created_by, started_at, finished_at, contract_version, worker_grant jsonb, worker_grant_until | idx(status, pool, priority, created_at) where status = 'queued', idx(subject_type, subject_id) |
| `exports` | id, org_id, project_id, kind, subject_type, subject_id, file_name, storage_key, size_bytes, job_id, created_by | idx(subject_type, subject_id) |
| `notifications` | id, user_id, org_id, kind, params jsonb, entity_type, entity_id, url, read_at | idx(user_id, created_at desc), idx(user_id) where read_at is null |
| (no table) | notification preferences are `users.notification_preferences` jsonb | — |
| `realtime_events` | the SSE journal (`event_type`, data, `seq`), deleted after 10 min | — |
| `realtime_outbox` | events a transaction has emitted and not yet committed (`boq_event()`); published into `realtime_events` and removed by a deferred trigger at commit (D314), so it is empty between transactions | — |
| `boq_presence` | who has a BoQ open (P31), with `expires_at` | — |
| `audit_events` | id, org_id, project_id, actor_id, actor_kind, action, entity_type, entity_id, data jsonb, ip (PII) | idx(org_id, created_at desc), idx(project_id, created_at desc); append-only (no UPDATE/DELETE grants for the app role except org deletion job) |
| `idempotency_keys` | key, user_id, endpoint, status, response jsonb | pk(key, user_id), TTL cleanup 24 h |

## Worker access

The queue worker (`boqlet-worker`) connects as a role (`boqlet_queue` on the pilot,
`ops/pilot/queue-grants.sql`) that may only `EXECUTE` the three `SECURITY DEFINER` queue
functions from `V12` (`queue_claim`, `queue_renew`, `queue_finish`); those update `jobs` and run
`pg_notify('job_finished', …)`. No table grants. The HTTP worker has no database access.
Neither has storage credentials: `queue_claim` hands a queued job's signed storage URLs over with it (V51, review D-50).

## Pricing module: schema `pricing` (removable, P36) — planned, not built (P48)

None of these tables exist. Own Flyway location (`db/migration-pricing`), applied only when the module is installed. Foreign
keys point only from `pricing.*` to core tables, `ON DELETE CASCADE`. `DROP SCHEMA pricing
CASCADE` removes the module's data and leaves the core intact. The core never joins these tables.

| Table | Columns | Keys and indexes |
|---|---|---|
| `pricing.module_settings` | org_id, settings jsonb | pk(org_id) |
| `pricing.vendor_profiles` | user_id, company (PII), trades text[], phone (PII) | pk(user_id) |
| `pricing.vendor_links` | id, org_id, vendor_user_id null, email (PII), company_name (PII), contact_name (PII), trades text[], status, shared_pricebook_id null, token_hash, invited_by, accepted_at, removed_at | partial unique(org_id, lower(email)) where status <> 'removed', idx(vendor_user_id), unique(token_hash) |
| `pricing.pricebooks` | id, owner_kind (`org`,`vendor`), owner_id, name, currency, description, created_by | idx(owner_kind, owner_id) |
| `pricing.pricebook_items` | id, pricebook_id, ref, description, unit, rate numeric(18,4), trade, tags text[], price_date, notes | idx(pricebook_id), gin(to_tsvector(description)), idx(pricebook_id, unit) |
| `pricing.pricebook_item_history` | item_id, rate, price_date, changed_by, changed_at | idx(item_id, changed_at desc) |
| `pricing.price_matches` | id, owner_kind, owner_id, for_org_id null, key jsonb, key_hash, pricebook_item_id, created_by | unique(owner_kind, owner_id, coalesce(for_org_id,'none'), key_hash) |
| `pricing.estimates` | id, boq_id, currency, tax_pct, exchange_rates jsonb | unique(boq_id) |
| `pricing.estimate_lines` | estimate_id, line_key, rate numeric(18,4) null, source jsonb, price_date, note | pk(estimate_id, line_key) |
| `pricing.estimate_snapshots` | revision_id, lines jsonb, totals jsonb, taken_at | pk(revision_id) |
| `pricing.offer_requests` | id, org_id, project_id, boq_id, revision_id, run_id, name, message, deadline, timezone, currency, text_system, allow_partial, deviation_threshold_pct, selection jsonb, current_update int, status, created_by, closed_at | idx(project_id), idx(status, deadline) |
| `pricing.offer_request_attachments` | id, request_id, file_name, storage_key, size_bytes, uploaded_by | idx(request_id) |
| `pricing.offer_request_lines` | request_id, update int, line_key, position_no, code, group_path jsonb, description, unit, quantity numeric null, source, notes text[], changed_in_update | pk(request_id, update, line_key) |
| `pricing.offer_invitations` | id, request_id, vendor_link_id, status, decline_reason, last_activity_at | unique(request_id, vendor_link_id) |
| `pricing.offers` | id, invitation_id, update int, status, total numeric(18,4), notes, qualifications, valid_until, exchange_rate numeric null, source, submitted_at, etag, last_import_report jsonb | idx(invitation_id, status) |
| `pricing.offer_lines` | offer_id, line_key, rate numeric(18,4) null, amount numeric(18,2) null, note, pricebook_item_id null | pk(offer_id, line_key) |

