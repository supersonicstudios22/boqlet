# QA results · ADM · Platform admin console

Agent: wave 2, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-168 | Overview, measures, funnel | fail | `scripts/QA-S-168-overview-funnel.mjs` (38/39); `evidence/QA-S-168-overview.json`; `screenshots/QA-S-168-overview.png`, `QA-S-168-funnel.png` | ADM-1 | Own admin; qa-adm-1 (S01 run) and qa-adm-2; one open plan request (stub checkout → `requested`). Overview: default period 30 days, all 17 tiles, numbers only, currency EUR; revenue €10.00 = the DB sum of active subscriptions on a priced plan version per month (D-21), `pricedOrgs` 1 = DB; note "shown, not charged". Measures: the five measures, metadata only. Plan requests: org, `free → Professional`, owner, message, open only; closed from the console with a reason → the owner's billing shows it, `org.plan_request_closed` in the org's log. Funnel: seven steps in order, `medianMinutesFromPrevious`, durations "0 min"; "Stuck here" → `/admin/orgs?stuckAt=first_boq`. Custom period honoured; malformed date and from > to → `400 invalid_parameter`. `admin.overview_viewed`, `measures_viewed`, `plan_requests_listed`, `funnel_viewed` audited as `platform_admin`. No project, model, file or line text in any answer or page; no console errors |
| QA-S-169 | Orgs list and an org's page: metadata only, notes, tags | fail | `scripts/QA-S-169-orgs-org-page.mjs` (45/45); `evidence/QA-S-169-org-detail.json`, `QA-S-169-org-audit.json`; `screenshots/QA-S-169-orgs-hit-limit.png`, `QA-S-169-org-page.png` | ADM-2 | qa-adm-1 hit `activeProjects` (second project → `402`). "Hit a limit" lists it; every row there has a hit; sort `-limitHits30d` descending; seats 1/1, projects 1/1, owner email, plan. API CSV (`adminExportOrgs`) = all pages of the filtered list, same order and values; the UI download `organisations.csv` = the filtered, sorted table. Search by owner email, tag filter work; unknown signal → `400`; unknown sort → no 500. Org page/JSON: counts equal the DB (incl. the sample project), one member, the `activeProjects` limit event, usage by month (parse, run); no project/model/file/BoQ/line text and no content keys (BR-57). Note (Unicode) and three tags (incl. `Ćirilica`) added in the UI; empty/4,001-char note, 65-char tag, 51 tags, no reason → `400`; unknown org → `404`. Audited: `orgs_listed`, `orgs_exported`, `org_viewed`, `notes_viewed`, `note_added`, `org_tagged`, all `platform_admin`. The org's own log holds none of them: see Notes (plan vs F19). Only finding: ADM-2 (cosmetic) |
| QA-S-170 | Suspend and restore an org | fail | `scripts/QA-S-170-suspend-restore.mjs` (48/49); `evidence/QA-S-170-controls.json`; `screenshots/QA-S-170-admin-suspended.png`, `QA-S-170-owner-boq-suspended.png`, `QA-S-170-owner-members-suspended.png` | ADM-7 | qa-adm-2 (Team) with owner and estimator, a run. Suspended in the console (submit disabled until a reason is typed); the console shows it suspended; the orgs filter "suspended" lists it. 14 writes by owner and estimator (rename org, invite, create/rename team, create/edit project, add model, upload a version, create BoQ, edit a line, manual line, comment, generate, share link) → all `409 org_suspended`; reads (project, BoQ, lines, members, billing, usage, audit) `200`; the owner starts a data export (`202`, D-48) and may ask for a plan on billing (`200`); an Excel export is accepted (`202`, a read). Banner on all 12 org pages for both people. **Plan disagreement 7: write actions are hidden** (C-46): New project, upload, Add model, Generate again, Save version, Share, Add line, Import lines, Invite, member roles/Remove, New team, Save changes, Archive, Delete organisation and the library's New/Make a copy all disappear; no write-looking control stays. What stays: Excel, Export all data, Download, "Request this plan" (all allowed), "Explore the sample" (opens it), and the settings forms' inputs (editable, but with no Save button: harmless). Reactivate (reason) → every write `2xx` again (the comment passes the suspension check, `409 invalid_transition` outside review), Generate accepted. `org.suspended` (with the reason) and `org.reactivated` in the org's own log. Finding: the banner's words (ADM-7) |
| QA-S-171 | Entitlement overrides and plan changes with a reason | fail | `scripts/QA-S-171-overrides-plan.mjs` (33/35); `evidence/QA-S-171-audit.json`, `QA-S-171-huge-override.json`; `screenshots/QA-S-171-overrides.png`, `QA-S-171-plan-changed.png`, `QA-S-171-huge-override-billing.png` | ADM-3, ADM-4 | Overrides set in the console's dialog (reason required): `activeProjects` 3 and `maxModelVersionMb` 100 take effect at once (`/entitlements`; projects 2 and 3 `201`, the 4th `402`; a 90 MB version registers, 101 MB refused); the row shows the "Override" mark. The console refuses -1 and 2.5 (dialog stays open); the API refuses an unknown key, negative, decimal, string, boolean-for-number, number-for-feature and no reason (`400`), nothing changes. **But 1,000,000,000,000 is accepted and breaks the org (ADM-3).** Plan → Team with a pass until +30 days, fallback Free, reason required: subscription `team` / `ends_at` / `free`, the page shows the end and the history, the owner's entitlements are Team's at once (seats 25) with the override still on top, billing shows Team; `org.entitlements_overridden` ×2, `org.plan_changed`, `org.pass_changed` in the org's log; unknown plan and no reason refused. A pass ending in the past is accepted silently (ADM-4) |
| QA-S-172 | Users and ending a session | fail | `scripts/QA-S-172-users-end-session.mjs` (15/16); `evidence/QA-S-172-audit.json`; `screenshots/QA-S-172-users.png`, `QA-S-172-owner-signed-out.png` | ADM-5 | Search by email (exactly one row) and by a non-ASCII name; the row shows the device of the active session and `QA ADM 172 (owner)`; no project names. End session → confirm → the row no longer offers it; `sessions.status = ended`; the owner's next request `401`; the owner's open project tab, on its next click, goes to `/sign-in` with no project data left. Again → `404`; unknown user → `404`. `admin.session_ended` audited as `platform_admin`, but not in the org's log (ADM-5) |
| QA-S-173 | Plans: list, new, edit, delete | fail | `scripts/QA-S-173-plans.mjs` (32/33); `evidence/QA-S-173-plans.json`; `screenshots/QA-S-173-plans.png`, `QA-S-173-plan-created.png` | ADM-3 | List with "Prices in EUR"; `/admin/plans/new`: price field "Price (EUR)", the editor offers exactly the catalogue's keys, the watermark switch reads "Watermark on exports: On" (A-42). Created hidden plan `qa-adm-basic-…` "QA Basic" 12.50/month (a decimal comma `12,50` reads as 12.5), position 950, seats 3, activeProjects 2, watermark on; edit (seats 4, new name) shows "No organisation is on this plan" first and saves version 2; delete with a reason. API: `409 plan_exists`; id `new`, capitals, unknown key, negative/decimal limit, number for a feature, negative price, period `week`, no reason, unknown trial plan → `400`; `409 plan_in_use` while an org is on it, `409 default_plan_required` for the default; deletes once no org is on it. `plan.created`, `plan.updated` (with `version` 2 and `apply: now`), `plan.deleted` audited. The seeded plans unchanged. A limit of 1,000,000,000,000 → `500` (ADM-3). The plan was kept hidden (see Notes) |
| QA-S-174 | Platform settings | fail | `scripts/QA-S-174-platform-settings.mjs` (32/33); `evidence/QA-S-174-settings.json`; `screenshots/QA-S-174-open-sign-up-dialog.png`, `QA-S-174-saved.png` | ADM-6 | Currency field, the placeholder warning on the page (terms and privacy at version 0). Form refuses idle 0.2 h and 169 h, currency "EU", a malformed email. Saved in one go: sign-up open (the dialog says anyone can create an account and warns about the placeholder terms), idle `12,5` h = 750 min, support email (`GET /support` answers it), bSDD and name-suggester switches; restored in the console (closing sign-up says new people can no longer create accounts; an empty support email removes it). API: idle 14 and 10081, a 255-char email, a malformed email, `eur`, `EURO`, an empty reason, `publicSignUp: "yes"` → `400`; a 254-char email and 10080 min accepted; a fractional idle is accepted and truncated (ADM-6). Legal publish: empty text, no reason, unknown kind, 200,001 chars refused; no legal text published (see Notes). `platform.settings_changed` per save with reason and changes; `admin.settings_viewed`. Every setting put back (`EUR, closed, 720, no support email, both switches off`) |
| QA-S-175 | Health page, ops links, bounces | pass | `scripts/QA-S-175-health.mjs` (18/18); `evidence/QA-S-175-health.json`; `screenshots/QA-S-175-health.png` | — | Two refused webhooks (`invalid_signature`, `unsupported_provider`) → the counter +2 on API and page; failed jobs per day add up to the DB's count; durations per job type, refused calls (24 h), bounces shown. Ops links: a `javascript:` link refused in the form, two saved (one with `Đ`), shown on the health page as links; the API refuses `javascript:`, an empty label, 11 links, a 61-char label, a relative address. Restored to the original (none). Bounces could not be produced locally: the API refuses every impossible address tried (`qa,…`, `qa..…`, quoted local part, `exa_mple..test` → `400 invalid_body`) and MailHog accepts everything, so the count stayed 0 (see Notes) |
| QA-S-176 | Support inbox and announcements pages | pass | `scripts/QA-S-176-support-announcements.mjs` (34/34); `screenshots/QA-S-176-support.png`, `QA-S-176-announcement-shown.png`, `QA-S-176-announcements.png` | — | A support message from qa-adm-1's owner: listed open by default with sender, org, plan and page; unknown status filter `400`; text shown as plain text (a `<script>` tag not run), Cyrillic intact; "Answer by email" is a `mailto:` to the sender; Mark handled / handled filter / Open again (DB `handled_at` set and cleared); unknown id `404`. Announcement (level warning, link `/help`, ending tomorrow; a `javascript:` link refused in the form): the owner sees it in the app, dismisses it, it stays away; the console counts 1 dismissal; edit saved; delete → gone from `/announcements`. API refuses 501 chars, empty text, end before start, level `urgent`, `javascript:` and `help` links. All seven support/announcement audit actions present, none with the texts. It ran for under a minute |
| QA-S-177 | Module sections of the console | pass | `scripts/QA-S-177-module-sections.mjs` (8/8); `screenshots/QA-S-177-vendors-not-found.png` | — | Without the pricing module (this build): `/admin/vendors`, `/admin/unknown`, `/admin/pricing`, `/admin/pricebooks` show the not-found page; the nav has no module or pricing entries; no pricing tiles; `GET /pricing/admin/vendors` → `404`. The with-module half (`/admin/vendors` with vendor counts) not run: the pricing module is not tested in this run (owner's decision, as PRC) |
| (all) | Non-admin on every `/admin` operation and route | pass | `scripts/QA-S-168-177-non-admin-sweep.mjs` (22/22); `evidence/QA-S-168-177-non-admin-sweep.json`; `screenshots/QA-S-168-177-owner-admin-route.png` | — | All 30 `/admin` operations of openapi.yaml, as an org owner and as a member, with the owner's own org id and bodies that would succeed for an admin (suspend, self-upgrade to Enterprise, overrides, notes, plans, settings, legal, announcements): 60 calls, all `404 not_found`; the org, its plan and overrides, the settings and the Team plan unchanged; no plan, note or announcement made; odd spellings (`/ADMIN/orgs`, `//`) `404`. The 13 `/admin` routes show the not-found page with no console data; every `/admin` call the pages made answered `404` |

QA-S-178 (second factor for platform admins) is not in this file: it runs in wave 3 with the API restarted.

## Bugs

### ADM-1 · The plan requests table on the overview cuts off its "Close request" button at 1440 px
- **Severity:** low
- **Role:** platform admin
- **Scenario:** QA-S-168
- **Related gap:** —
- **Steps to reproduce:** 1. Have one open plan request (an owner on Free chooses Professional on billing). 2. As a platform admin open `/admin` at 1440 × 900.
- **Script:** `docs/review/qa/scripts/QA-S-168-overview-funnel.mjs` (the check that fails: "the plan request's Close button is visible without scrolling at 1440 px")
- **Expected:** every column of the table, the action included, visible in the content area.
- **Actual:** the table overflows its scroll container: the button's right edge is at 1463 px, the container ends at 1408 px; the button reads "Close r", the action is reachable only by scrolling the table sideways.
- **Evidence:** `{"right":1463,"clipRight":1408,"vw":1440}`; `screenshots/QA-S-168-overview.png` (bottom right).
- **Suspected cause:** `apps/app/src/features/admin/plan-requests.tsx:41-65`: the "Asked by" cell holds name and email unwrapped and the message cell is `max-w-md`, so the table is wider than the content column beside the nav.
- **Suggested fix:** let the "Asked by" cell wrap (email on its own line) and narrow the message cell, keeping `whitespace-nowrap` only on the date and plan.
- **Regression test:** an e2e-java browser check that `/admin` with an open plan request has no horizontal overflow at 1440 px.

### ADM-2 · The org page shows entitlements and settings as raw keys and JSON
- **Severity:** low
- **Role:** platform admin
- **Scenario:** QA-S-169
- **Related gap:** —
- **Steps to reproduce:** 1. Open `/admin/orgs/{id}` of any org. 2. Look at Entitlements and Settings.
- **Script:** `docs/review/qa/scripts/QA-S-169-orgs-org-page.mjs` (screenshot only; no failing check)
- **Expected:** the names the rest of the console uses ("Seats", "Active projects", "Watermark on exports", as in the override picker and the plan editor) and values in words (On / Off, "No limit").
- **Actual:** `seats`, `activeProjects`, `exportWatermark … true`, `approvalWorkflow … false`; Settings lists `fourEyes false`, `numberFormat {"decimal":".","thousands":" "}`; an unlimited entitlement is not listed at all.
- **Evidence:** `screenshots/QA-S-169-org-page.png`.
- **Suspected cause:** `apps/app/src/features/admin/org-detail.tsx:131-140` renders `{k}` and `String(v)`; `:256-263` renders settings keys and `JSON.stringify(v)`. The override dialog in the same file uses `useLimitName()`.
- **Suggested fix:** use `useLimitName()` and the plan editor's On/Off and "No limit" wording; list every catalogue key (unlimited ones as "No limit"); give settings their settings-page labels.
- **Regression test:** an app unit test of the org detail's entitlements table (names and On/Off).

### ADM-3 · An entitlement of more than 2,147,483,647 is accepted, then the org's entitlements answer 500 (and a plan with it 500s on save)
- **Severity:** medium
- **Role:** platform admin (sets it); org owner and members (affected)
- **Scenario:** QA-S-171, QA-S-173
- **Related gap:** —
- **Steps to reproduce:** 1. As a platform admin, `PUT /admin/orgs/{orgId}/entitlement-overrides` `{"overrides":{"seats":1000000000000},"reason":"x"}` (the console's override dialog accepts the same: any whole number). 2. As the org's owner, `GET /orgs/{orgId}/entitlements`, or open Settings › Billing. 3. Separately: `POST /admin/plans` with `entitlements: {"seats": 1000000000000}` (the plan editor allows up to 15 digits).
- **Script:** `docs/review/qa/scripts/QA-S-171-overrides-plan.mjs` ("an override of 1,000,000,000,000 seats is refused, or the org's entitlements still read"); `QA-S-173-plans.mjs` ("a plan limit of 1,000,000,000,000 is refused, or the plans still read")
- **Expected:** `400` for a value the backend can't hold (or the backend holds it), never a stored value that breaks reads.
- **Actual:** the override answers `200` and is stored (`{"seats": 1000000000000, …}`); from then on `GET /orgs/{id}/entitlements` answers `500 internal` and the billing page stays on its loading skeleton (six `500`s, retried); general and members settings and the plan banner use the same call. Removing the override recovers. A plan with such a limit: `POST /admin/plans` → `500` (nothing stored).
- **Evidence:** `evidence/QA-S-171-huge-override.json`, `screenshots/QA-S-171-huge-override-billing.png`; API log: `InputCoercionException: Numeric value (1000000000000) out of range of int` from `StoredJson.read` reading `Entitlements`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/billing/EntitlementCatalogue.java:55` accepts whole numbers up to 1e15 ("keeps every limit inside a long"), but the contract's `Entitlements` (`packages/api/openapi.yaml:5152-`, `type: integer` without `format: int64`) generates `Integer` fields, so `EntitlementService.java:131` (and `PlanAdministration.java:344/357`) can't read them back.
- **Suggested fix:** either cap the catalogue at `Integer.MAX_VALUE` (and the plan editor's `\d{1,15}` and the override dialog to 9 digits), or make the contract's number entitlements `format: int64` (and the app's types) so 1e15 reads back.
- **Regression test:** a shared scenario in `tests/scenarios/plans.test.ts`: an override and a plan limit of 1e12 are refused with `400` (or read back as set), and `/orgs/{id}/entitlements` stays `200`.

### ADM-4 · A plan "until" date in the past is accepted silently and leaves the plan with no end
- **Severity:** low
- **Role:** platform admin
- **Scenario:** QA-S-171
- **Related gap:** —
- **Steps to reproduce:** 1. `PUT /admin/orgs/{orgId}/subscription` `{"planId":"team","endsAt":"2020-01-01T00:00:00Z","reason":"x"}` (the console's "Until (optional)" date field has no minimum either).
- **Script:** `docs/review/qa/scripts/QA-S-171-overrides-plan.mjs` ("a pass ending in the past → 400")
- **Expected:** `400` (an end must be in the future), so a mistyped year doesn't turn a pass into a permanent plan.
- **Actual:** `200`; the org is on Team with `ends_at` and `fallback_plan_id` NULL (no end), audited as a pass change.
- **Evidence:** script output `a pass ending in the past → 400 · 200`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/admin/AdminOrganisations.java:174-191`: `CASE WHEN CAST(? AS timestamptz) > now() THEN … END` turns a past date into "no end" instead of refusing it (the same for `trialEndsAt`).
- **Suggested fix:** refuse a past `endsAt`/`trialEndsAt` with `400 invalid_body` (null keeps meaning "no end"); give the date input `min` = tomorrow.
- **Regression test:** a Java test of `adminSetSubscription` with a past `endsAt` → `400`.

### ADM-5 · Ending a person's session from the console is not in their org's audit log
- **Severity:** low
- **Role:** platform admin; org owners reading their audit log
- **Scenario:** QA-S-172
- **Related gap:** —
- **Steps to reproduce:** 1. `/admin/users`, search an org owner, End session. 2. As that owner (signed in again) open Settings › Audit.
- **Script:** `docs/review/qa/scripts/QA-S-172-users-end-session.mjs` ("the ended session shows in the org's audit log (plan)")
- **Expected:** (QA-S-172) "audited in the org's log": an action of the platform admin on one of the org's people shows in the org's log (F19: "Actions (not reads) also appear in that org's own audit log").
- **Actual:** only one row, `admin.session_ended` with `org_id` NULL; the org's log shows nothing, so the owner can't see why they were signed out.
- **Evidence:** `evidence/QA-S-172-audit.json` (`orgLogSessionRows: []`).
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/admin/AdminUsers.java:46` records with `org = null`.
- **Suggested fix:** also record it (without the device) in each org the person belongs to, or decide it is a user-level event and correct the plan and F19 to say so.
- **Regression test:** a Java test of `adminEndUserSession`: the person's org log has the entry.

### ADM-6 · A fractional session idle time is accepted and silently truncated
- **Severity:** low
- **Role:** platform admin
- **Scenario:** QA-S-174
- **Related gap:** —
- **Steps to reproduce:** 1. `PUT /admin/settings` `{"sessionIdleMinutes":720.9,"reason":"x"}`.
- **Script:** `docs/review/qa/scripts/QA-S-174-platform-settings.mjs` ("idle 720.5 min (a fraction) → 400")
- **Expected:** `400` (openapi: `type: integer`), as for 14 or 10081.
- **Actual:** `200`, stored as 720 (and 30.5 was stored as 30 in the first run, then put back).
- **Evidence:** probe: `200 720 720`.
- **Suspected cause:** Jackson coerces a float to `Integer` (`ACCEPT_FLOAT_AS_INT` on by default) for the generated request models; `PlanAdministration.java:226` takes it as is. Likely every integer field of every request body (plan `position`, `trialDays`, …).
- **Suggested fix:** turn off `DeserializationFeature.ACCEPT_FLOAT_AS_INT` in the API's `ObjectMapper` so a fraction is `400 invalid_body` everywhere.
- **Regression test:** a Java test: `PUT /admin/settings` with 720.5 → `400`.

### ADM-7 · The suspended banner and the console say "no jobs start", yet Excel and data exports start jobs
- **Severity:** low
- **Role:** members of a suspended org; platform admin
- **Scenario:** QA-S-170
- **Related gap:** —
- **Steps to reproduce:** 1. Suspend an org in the console. 2. As its estimator, open a BoQ and export Excel (or `POST /runs/{runId}/exports`); as the owner start a data export.
- **Script:** `docs/review/qa/scripts/QA-S-170-suspend-restore.mjs` ("the banner's words match what happens …")
- **Expected:** the words match the behaviour: exports (reads, D-48) keep working, so the banner should say changes and new runs are refused, not that no job starts.
- **Actual:** the org banner reads "…nothing can be changed and no jobs start."; the console's org page "it is read-only and starts no jobs" and the suspend dialog "every change and every new job is refused"; yet the Excel export answers `202` and the data export `202` (both background jobs), and their buttons stay.
- **Evidence:** script output; `evidence/QA-S-170-controls.json` (`during.boq` keeps "Excel", `during.org general` keeps "Export all data").
- **Suspected cause:** copy in `apps/app/messages/en/orgs.json:2` (`suspended`) and `apps/app/messages/en/admin.json` (`org.suspendedBanner`, `org.suspendBody`), written before exports were kept for suspended orgs (C-46, D-48). Behaviour is right.
- **Suggested fix:** reword to "nothing can be changed and no BoQ is generated; you can still look at and export everything" (and the console's two texts the same way), in every locale.
- **Regression test:** an app unit test of the banner text, or extend the shared suspension scenario to export while suspended and assert the message key.

## Notes

- **Own platform admin per script** (`qa+adm-<n>-…`, `platform_role` set in SQL, removed at the end of each script); the shared `qa-platform-admin` session was never used. Every org made had its sample parse cancelled (some had already started and finished in seconds).
- **Platform settings changed and restored:** QA-S-174 changed public sign-up, idle expiry (750 min, then 10080; and, by ADM-6, 30 for a few seconds in its first run), support email, bSDD and name-suggester switches; all put back (`EUR, closed, 720, no support email, both off`, checked in the database after the run). QA-S-175 set two ops links and put back the original (none). No legal text was published: a new terms version would hold every account of every agent at the re-acceptance dialog; only the refusals were checked (publishing is covered by AUTH's QA-S-012).
- **Plans:** only own hidden plans `qa-adm-basic-…` (created, edited, deleted); the plan was kept hidden (not "public" as the plan's step says) so no other area's billing page showed an extra card; the public switch's storage is covered by the API create. Seeded plans checked unchanged.
- **Announcement** of QA-S-176 ran for under a minute and was deleted; every other agent's app may have shown it in that window.
- **Plan request** closes: the open requests left by QA-S-168's runs and by QA-S-170's billing check (the suspended owner asking for Enterprise) were closed (reason "QA ADM cleanup" or "QA ADM 168: not now"). No ADM account keeps `platform_role = 'admin'`; no ADM org is left suspended; no `qa-adm-…` plan or ADM announcement remains.
- **Timing:** QA-S-170 opens 12 org pages per person three times; pages with live events never go network-idle, so the ADM helper `open()` waits at most 8 s for it. The script takes about 9 minutes.
- **Audit placement vs the plan (QA-S-169):** the plan expects the org view and the note "also in the org's own audit log". The code records reads and notes with no org (`AdminOrganisations.java:103,243`), as F19 says ("Actions (not reads) also appear in that org's own audit log"; notes are "never shown to the organisation"). Recorded as passing to F19; the plan's line is the one to correct. Tags (`admin.org_tagged`) are also not in the org's log, consistent with notes being internal.
- **Email bounces (QA-S-175):** the count could not be raised locally: the API refuses the impossible addresses tried and MailHog accepts everything, so no SMTP refusal happens. Bounces counted only at send time is a known limitation (F19 status, known-limitations "Admin").
- **Timings:** API answers of the console under 1 s; the S01 parses and runs of the fixtures finished in under 10 s each on the shared engine.
- QA-S-178 is not part of this area's wave (needs `BOQLET_PLATFORM_ADMIN_MFA=true`).
