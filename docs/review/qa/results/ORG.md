# QA results · ORG · Org, team, account and help

Agent: wave 1, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-028 | Onboarding: name the org, formats, sample project | pass | `scripts/QA-S-028-029-onboarding.mjs` (26/26, with 029); `screenshots/QA-S-028-onboarding-form.png`, `QA-S-028-setup.png`, `QA-S-028-sample-questions.png`; `evidence/QA-S-028-sample.json` | — | Onboarding has no number-format field (the plan's step 2 names one): currency, country, units only; number format is in Settings › General (QA-S-037). |
| QA-S-029 | Onboarding invite step follows the plan's seats | pass | `scripts/QA-S-028-029-onboarding.mjs`; `screenshots/QA-S-029-invite-step.png` | — | Team reached by the admin moving the new org to Team while the app's entitlements request waits (no global default-plan trial change). |
| QA-S-030 | Invite a new person with project roles; accept by setting a password | fail | `scripts/QA-S-030-031-invite-accept.mjs` (25/27 with 031); `screenshots/QA-S-030-*.png` | ORG-1, ORG-2 | |
| QA-S-031 | Accept an invitation as an existing account; wrong account | pass | `scripts/QA-S-030-031-invite-accept.mjs`; `screenshots/QA-S-031-mismatch.png` | — | |
| QA-S-032 | Revoke, resend, expire and duplicate invitations | fail | `scripts/QA-S-032-invitation-lifecycle.mjs` (26/27); `screenshots/QA-S-032-*.png`; `evidence/QA-S-032-throttle.json` | ORG-2 | |
| QA-S-033 | Change roles, make an owner, keep the last owner | pass | `scripts/QA-S-033-member-roles.mjs` (19/19); `screenshots/QA-S-033-admin-members.png`; `evidence/QA-S-033-owned-orgs.json` | — | Also: admin can't demote/remove an owner (403); ownedOrgsPerUser on Free answers 402 limit_reached when making an owner. |
| QA-S-034 | Teams: create, edit, delete; staffing a project | pass | `scripts/QA-S-034-teams.mjs` (23/23); `screenshots/QA-S-034-*.png` | — | Team names are unique case- and space-insensitively ("STRUKTURA " → 409). |
| QA-S-035 | Team view for owners and leads | pass | `scripts/QA-S-035-036-team-view-dashboard.mjs` (32/32 with 036); `screenshots/QA-S-035-team-owner.png`, `-filtered.png`, `-forbidden.png` | — | Owner: both active projects (sample left out), B1's review, A1's two blocking questions, A1 behind a model version, B2's confirmation; filter by project and by person; the lead sees only project A; a member who leads nothing gets `403` and the forbidden state. Reviews need `approvalRequired` on (`409 approval_off` otherwise), so the fixture switches it on. |
| QA-S-036 | Dashboard and "Needs you" | pass | same script; `screenshots/QA-S-036-dashboard-owner.png`, `-lead.png`, `-welcome.png` | — | The lead's Needs you: `needs_input`, `new_model_version`, `job_failed` (names model, version and file); the reviewer's: `review_requested`; each row title opens its subject; cards count BoQs, confirmed, open and blocking questions, in review; the project-wide opt-in adds A's run that needs answers for the owner and is saved on the person. One's own submission isn't listed as waiting on oneself (by design, `Attention.java`), so "every review waiting" under the opt-in was checked only that far. A firm with only the sample sees the welcome (Create your first project / Explore the sample). |
| QA-S-037 | Org settings, general: rename, formats, workflow switches | fail | `scripts/QA-S-037-org-settings-general.mjs` (27/28); `screenshots/QA-S-037-*.png` | ORG-7 | Rename and the format 1.234,56 / dd.MM.yyyy saved in the UI and audited with before and after; a manual line of 1234.56 m² reads "1.234,56" on the sheet and the public share page; a version date reads dd.MM.yyyy; each of the seven workflow switches flips, is saved and audited; `projectCreation` saved, an unknown value 400; partial PATCHes keep the formats; unknown fields `400 unknown_field`; 201-character and blank names 400; library editor 403 and a read-only page. Fails on the same mark for decimals and thousands (ORG-7). |
| QA-S-038 | Who may create projects (`projectCreation`) | fail | `scripts/QA-S-038-project-creation.mjs` (13/16); `screenshots/QA-S-038-*.png` | ORG-3, ORG-4 | |
| QA-S-039 | Org audit log: filter, CSV, retention | fail | `scripts/QA-S-039-audit-log.mjs` (18/19); `scripts/QA-S-039-audit-retention.mjs` (7/7); `screenshots/QA-S-039-*.png`; `evidence/QA-S-039-csv-head.json` | ORG-6 | Filters (actor, action, date), CSV = filtered list, UI CSV download; the library editor's audit (page, API and CSV) holds only Library events; members 403. Retention ran in the hourly task at 07:45Z: Free deleted the 31-day-old event and kept 29 days; Team deleted 366 days and kept 31. |
| QA-S-040 | Org data export | pass | `scripts/QA-S-040-org-data-export.mjs` (22/22); `screenshots/QA-S-040-export-ready.png`; `evidence/QA-S-040-zip.json` | — | 409 `export_running` for a second; zip of 21 files (organisation, members, people, teams, presets, projects, models with the IFC, BoQs, revisions, edits, manual lines, comments, decisions, proposals, audit, manifest); allowed and downloadable while suspended; after `expires_at` was moved back the hourly task set it `expired`, cleared the key and the old signed URL stopped serving. Member: 403. |
| QA-S-041 | Delete an org | pass | `scripts/QA-S-041-delete-org.mjs` (13/13); `screenshots/QA-S-041-*.png`; `evidence/QA-S-041-db.json` | — | DB after delete: `status = deleting`, `deleting_at` set; member gets 404 (API and UI), the "Organisation being deleted" email reaches members, the slug stays taken. The purge itself is checked in QA-S-217 (same task). |
| QA-S-042 | Account page: profile, language, preferences, leave an org | fail | `scripts/QA-S-042-account-page.mjs` (19/21 on the first run; the 409 console check was then limited to the deliberate refused leave); `screenshots/QA-S-042-*.png` | ORG-5 | Serbian applies at once, after a reload (`lang="sr-Latn"`) and in a second browser; theme persists per device; `jobs` off honoured (no email, nothing in the outbox, the bell still has it); leaving the org one solely owns is refused with a Serbian message. |
| QA-S-043 | Delete one's own account | pass | `scripts/QA-S-043-delete-account.mjs` (19/19); `screenshots/QA-S-043-*.png`; `evidence/QA-S-043.json` | — | Throwaway accounts. Member (answered a question, edited a line, frozen in saved version A): Delete disabled until the email is typed; signed out to `/sign-in?reason=account_deleted`; session and password 401; user row "Deleted user" with a `@deleted.invalid` placeholder; decision, audit (no email) and the Decisions page say Deleted user; the frozen copy no longer holds the name; the address is free again. Only owner: `409 last_owner` naming the org, and the dialog says why. Step 3: the "last platform admin" `409` can't be reached here (35 platform admins on the shared stack); a non-last admin's delete answers `204`. |
| QA-S-044 | Notifications: bell, page, read, live | pass | `scripts/QA-S-044-notifications.mjs` (16/16); `screenshots/QA-S-044-bell.png`, `QA-S-044-page.png`; `evidence/QA-S-044-mails.json` | — | The bell counted a project membership and S13's failed parse live (SSE, no reload); each notice names what, the file and the project ("Garage v2 v1 (S13.ifc) could not be processed: file cut short · Garage – Čačak"); mark one read, then all (API agrees, count gone); another person's mark answers 404; no time in the future; emails "Processing failed: Garage v2 v1 (S13.ifc) · Garage – Čačak \| boqlet" and "You were added to a project · Second project", plain text. The first run died in the 07:53–07:58Z stall (see Notes). |
| QA-S-045 | Help, support contact and support message | pass | `scripts/QA-S-045-help-support.mjs` (24/24); `screenshots/QA-S-045-*.png` | — | Support email was unset; set to a QA address during the run and put back to unset. Without a support address `/help/contact` shows its form ("Write to the people who run boqlet") rather than the "Ask the boqlet team" line. 5 messages an hour per person; refused attempts count. Admin routes answer 404 to non-admins. |
| QA-S-046 | Email domains and SSO connection settings | pass | `scripts/QA-S-046-048-sso-scim.mjs` (67/67 with 048); `screenshots/QA-S-046-*.png` | — | Public issuer `https://accounts.google.com` accepted (discovery reachable from the container). Internal issuers refused ("only https URLs are allowed" / "the host is an internal address"). Domains and SSO are not plan-gated (no doc says they are). Claiming the same domain twice answers 201 (idempotent). |
| QA-S-047 | SSO sign-in | blocked | `evidence/QA-S-047-start.json` | — | Needs an OIDC provider with a test user on a public address; none locally (the Java suite uses an in-process one). Only the connection's settings and `POST /auth/sso/start` were exercised. |
| QA-S-048 | SCIM provisioning with an org token | pass | `scripts/QA-S-046-048-sso-scim.mjs` | — | Address change `400 mutability` and a SCIM team's default role `viewer` are known limitations ("Enterprise sign-in"). |
| QA-S-049 | Announcements reach everyone and can be dismissed | pass | `scripts/QA-S-049-announcements.mjs` (29/29); `screenshots/QA-S-049-*.png` | — | Own platform-admin account; both announcements deleted at the end. |
| QA-S-217 | An org's purge leaves no run lines or line index behind | pass | `scripts/QA-S-217-org-purge-run-lines.mjs` (16/16); `evidence/QA-S-217-before.json`, `QA-S-217-after.json` | — | S05, two complete runs: 88 `run_lines`, 678 `run_line_elements`, 6 questions, 1,546 log rows before; `deleting_at` moved back 40 days; purged by the 07:45Z retention tick; 0 rows of every table after; runs, project and BoQ gone; three other orgs' runs unchanged. `run_line_heads` (named by the plan) doesn't exist: the index is `run_lines` + `run_line_elements`. |

## Bugs

### ORG-1 · Every public page logs a console error for the 401 of `GET /api/v1/sessions/current` when signed out
- **Severity:** low
- **Role:** anonymous visitor (invitee before joining)
- **Scenario:** QA-S-030 (seen on `/invite/{token}`, also `/`, `/sign-in`, `/help`)
- **Related gap:** —
- **Steps to reproduce:** 1. In a fresh browser (no cookie) open `/invite/<token>` (or `/sign-in`). 2. Read the console.
- **Script:** `docs/review/qa/scripts/QA-S-030-031-invite-accept.mjs` ("no console errors on the invite page")
- **Expected:** no console errors on a public page for a signed-out visitor.
- **Actual:** `Failed to load resource: the server responded with a status of 401 (Unauthorized)` for `GET http://localhost:3000/api/v1/sessions/current` on every public page.
- **Evidence:** the probe printed `401 GET http://localhost:3000/api/v1/sessions/current` for `/sign-in`, `/help`, `/` and `/invite/…`.
- **Suspected cause:** `apps/app/src/auth/adapters/native.tsx:62` asks `/sessions/current` to learn whether anyone is signed in; the API answers 401 for "nobody", which the browser always logs.
- **Suggested fix:** answer "no session" without an error status for that probe (e.g. `204` / `200 null`, or a cookie-presence check first), or a dedicated `HEAD`-style endpoint; keep 401 for real requests.
- **Regression test:** an e2e-java browser check that a signed-out `/sign-in` and `/invite/{token}` log no console errors.

### ORG-2 · The seat quota on Settings › Members doesn't update after an invitation is sent or withdrawn (Invite stays disabled on a full plan)
- **Severity:** medium
- **Role:** owner, admin
- **Scenario:** QA-S-030, QA-S-032
- **Related gap:** —
- **Steps to reproduce:** 1. Org with seats 4: owner, admin, member and one pending member invitation; open Settings › Members: "All 4 seats of your plan are in use…", Invite disabled. 2. Click Withdraw on the invitation. 3. Without reloading, look at the quota and the Invite button. (Also: invite someone on a 1-of-25 org: the quota still says "1 of 25" until a reload.)
- **Script:** `docs/review/qa/scripts/QA-S-032-invitation-lifecycle.mjs` ("after withdrawing, the quota frees a seat and Invite is enabled without a reload"); `QA-S-030-031-invite-accept.mjs` ("the seat quota beside the invite counts the new invitation without a reload")
- **Expected:** the quota and the Invite button follow the change at once (the invitation leaves the list, so the seat is free).
- **Actual:** the quota keeps "All 4 seats … in use" and `invite-submit` stays disabled until the page is reloaded; after an invite it keeps the old count ("1 of 25 seats in use" after inviting; "2 of 25" only after a reload).
- **Evidence:** `{"quota":"All 4 seats of your plan are in use, pending invitations included. …","submitDisabled":true}`; `screenshots/QA-S-032-quota-after-withdraw.png`.
- **Suspected cause:** `apps/app/src/features/settings/members-settings.tsx:54` `refresh()` invalidates only the members and invitations queries; the quota comes from `useQuota` → the entitlements query (`apps/app/src/api/hooks/billing.ts:79`), which isn't invalidated after invite, resend, withdraw, role change or removal.
- **Suggested fix:** invalidate the org's entitlements query in `refresh()` (and after a member is removed or changes role).
- **Regression test:** an app unit test of `members-settings` that withdrawing an invitation refetches entitlements; or an e2e-java spec on a full plan (withdraw → Invite enabled).

### ORG-3 · `projectCreation = leads_and_admins` is bypassed by making a sample project first: its creator becomes its lead and may then create real projects
- **Severity:** high
- **Role:** member, library editor (in an org restricted to leads and admins)
- **Scenario:** QA-S-038
- **Related gap:** —
- **Steps to reproduce:** 1. Owner sets `projectCreation: leads_and_admins`. 2. A member who leads nothing: `POST /orgs/{id}/projects {"name":"x"}` → `403 forbidden {"setting":"projectCreation"}` (correct). 3. The same member: `POST /orgs/{id}/projects {"name":"s","sample":"duplex"}` → `201` (the sample is always allowed), and they are its `lead`. 4. Again `POST /orgs/{id}/projects {"name":"x"}` → `201`. In the UI the projects list now shows "New project" to them.
- **Script:** `docs/review/qa/scripts/QA-S-038-project-creation.mjs` ("leading their own sample doesn't let a member create projects", same for a library editor)
- **Expected:** a sample project (training, outside the project limit) doesn't make its creator a lead for `projectCreation`; step 4 answers `403` (permissions.md "Errors", review C-32).
- **Actual:** `{"sampleRole":"lead","status":201}` for both the member and the library editor; the org's restriction is void for anyone who first clicks "Try with a sample project".
- **Evidence:** script output above; the created project ids are in the output (`01a24a3c-9803-…`, `01a24a3c-9a84-…`).
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/project/Projects.java:87-90` counts any active project the caller leads (`pm.role = 'lead' AND p.status = 'active'`), samples included; the app's `apps/app/src/features/projects/project-creation.ts:17` does the same with `p.myRole === "lead"`.
- **Suggested fix:** add `AND NOT p.sample` to the lead check in `requireProjectCreation` and `!p.sample` in `useCanCreateProjects`.
- **Regression test:** a Java test in `services/api/src/test/.../project/` (restricted org: member makes a sample, then a project → 403), and the shared scenario for `projectCreation` if one exists under `tests/scenarios/`.

### ORG-4 · `/projects/new` opened by URL shows the full form to someone who may not create projects, then a generic "You don't have permission to do this."
- **Severity:** low
- **Role:** member, library editor (restricted org)
- **Scenario:** QA-S-038
- **Related gap:** —
- **Steps to reproduce:** 1. Restricted org (`leads_and_admins`), a member who leads nothing. 2. Open `/{org}/projects/new` directly, fill the name, Create.
- **Script:** `docs/review/qa/scripts/QA-S-038-project-creation.mjs` ("/projects/new tells the member why after Create")
- **Expected:** the page says who creates projects here and whom to ask (as the projects list does), or at least the API's reason ("In this organisation, owners, admins and project leads create projects.").
- **Actual:** the whole form (name, presets, units…) is shown; Create shows "You don't have permission to do this."
- **Evidence:** `screenshots/QA-S-038-member-new.png`; alert text `You don't have permission to do this.`
- **Suspected cause:** `apps/app/app/(app)/[org]/projects/new/page.tsx` doesn't use `useCanCreateProjects`; the error mapper shows the generic `forbidden` text and ignores `details.setting = projectCreation`.
- **Suggested fix:** gate the page with `useCanCreateProjects` (show the "ask an owner or admin" state), and map `forbidden` with `details.setting: projectCreation` to its own message.
- **Regression test:** app unit test of the new-project page under a restricted org.

### ORG-5 · A name over 120 characters on /account is cut to 120 silently instead of being refused with a message
- **Severity:** low
- **Role:** any signed-in person
- **Scenario:** QA-S-042
- **Related gap:** —
- **Steps to reproduce:** 1. `/account`, paste a 121-character name. 2. Save.
- **Script:** `docs/review/qa/scripts/QA-S-042-account-page.mjs` ("121 characters are refused with an inline message")
- **Expected:** an inline message that the name is at most 120 characters (the plan, `maxLength 120`); nothing saved until fixed.
- **Actual:** the input's `maxLength` drops the 121st character without a word and the 120-character name is saved ("Saved"); the API itself refuses 121 (`400 invalid_body`).
- **Evidence:** `{"typedLength":120,"storedLength":120}`.
- **Suspected cause:** `apps/app/app/(app)/account/page.tsx:180` `maxLength={LIMITS.personName}` truncates a paste; no length message.
- **Suggested fix:** keep the limit but show a counter or an inline "at most 120 characters" when the paste was cut (or validate on submit instead of `maxLength`), as the onboarding and join forms do for their fields.
- **Regression test:** app unit test of the profile form (paste 121 → message, no save).

### ORG-6 · The org audit page shows no details for `org.updated`: which setting changed and the old and new name are only in the CSV
- **Severity:** low
- **Role:** owner, admin
- **Scenario:** QA-S-039
- **Related gap:** —
- **Steps to reproduce:** 1. Rename the org or switch a setting. 2. Settings › Audit, filter `org.updated`.
- **Script:** `docs/review/qa/scripts/QA-S-039-audit-log.mjs` ("the row says what changed in words")
- **Expected:** the row says what changed (review D-25), e.g. "Share only saved versions: off → on" or the old and new name.
- **Actual:** "Changed the organisation's settings · Organisation" with an empty Details cell; the API and CSV carry `{"before":{…},"after":{…,"settings":{"shareOnlySavedVersions":true}}}`.
- **Evidence:** row text `Dec 6, 2026, 8:38 AM qa-org-aud-admin Changed the organisation's settings Organisation`; `evidence/QA-S-039-csv-head.json`; `screenshots/QA-S-039-filtered.png`.
- **Suspected cause:** `apps/app/src/features/audit/audit-view.tsx` `details()` keeps only top-level strings and numbers of `data`, so the nested `before`/`after` objects of `org.updated` (written by `Orgs.java` `changes(...)`) are dropped.
- **Suggested fix:** render `before`/`after` as "field: old → new" for the keys that differ (name, slug, each setting, with the settings' labels).
- **Regression test:** `apps/app/src/features/audit/audit-view.test.tsx`: an `org.updated` event with before/after shows the changed field.

### ORG-7 · An org's number format may use the same character for decimals and thousands ("," and ","): saved without a word
- **Severity:** medium
- **Role:** owner, admin
- **Scenario:** QA-S-037
- **Related gap:** —
- **Steps to reproduce:** 1. `PATCH /orgs/{id}` `{"settings":{"numberFormat":{"decimal":",","thousands":","}}}` → `200`. The UI offers the same pair: Settings › General, Decimal = comma, Thousands = comma (nothing stops Save).
- **Script:** `docs/review/qa/scripts/QA-S-037-org-settings-general.mjs` ("the same decimal and thousands separator is refused")
- **Expected:** `400` (the two marks must differ) and the Thousands list doesn't offer the chosen decimal mark; otherwise 1234.56 reads "1,234,56" on the sheet, the share page and the export, and imports parse with an ambiguous format.
- **Actual:** `200`; the format is stored and then used by every view that formats with it.
- **Evidence:** `{"status":200}` in the script output.
- **Suspected cause:** only the OpenAPI enums check the marks (`packages/api/openapi.yaml:4224-4225`, each alone); nothing in `services/api/src/main/java/com/boqlet/api/org/Orgs.java` compares them; `apps/app/src/features/settings/general-settings.tsx:40` `THOUSANDS` always offers "," and ".". The same file reads the format for imports (`boq/LineImports.java:95`, `boq/ImportEdits.java:70`).
- **Suggested fix:** refuse `decimal == thousands` with `400 invalid_parameter` (field `settings.numberFormat`), and in the UI leave the decimal mark out of the Thousands list (switch Thousands when Decimal changes onto it).
- **Regression test:** a Java test of `PATCH /orgs/{id}` with equal marks → 400; an app unit test of the general settings form.

## Notes

- Platform settings: QA-S-045 set the support email (it was unset) and put it back to unset; checked after. Two own platform-admin accounts (`qa-org-supadm`, `qa-org-annadm`) were made admins for 045 and 049 and returned to no platform role. QA-S-049 deleted every announcement it made (checked: none left with its run id).
- Stored time moved (own rows only): invitation `expires_at` (032), audit events' `created_at` (039 retention), the export's `expires_at` (040), `orgs.deleting_at` (217). The retention task runs hourly (about :44–:45 past the hour on this stack); invitations expire in the 15-minute task.
- `qa-org-del-*` (QA-S-041) was left in `deleting` with its real `deleting_at`; it is purged by the hourly task 24 h later. QA-S-217 covers the purge itself.
- QA-S-217: the plan names `run_line_heads`; there is no such table (the line index is `run_lines` + `run_line_elements`, plus `run_questions`, `run_warnings`, `run_log_entries`). All counted and all 0 after the purge.
- QA-S-047 is blocked: no OIDC provider with a test user on this stack. The settings screens, discovery checks and refusals are covered by 046.
- QA-S-043 step 3: the "last platform admin" `409` can't be reached on a shared stack with several platform admins; the script checks the other side instead (a platform admin who isn't the last may delete their account: `204`).
- The engine queue was very slow during the wave (70–100+ queued parses, about 13 a minute), so scripts that parse (035, 037, 043, 044, 217) wait up to 45 min for a parse or a run. `qa.modelWith`'s 10-minute wait is too short under this load; the area's helper `QA-S-ORG-lib.mjs` has longer ones.
- Stack stall, 07:53–07:58Z (not filed in this area: the holding request is a BoQ edit, not an ORG flow): one transaction stayed open about 4 minutes (pid seen `idle in transaction` after `SELECT e.*, u.name AS author FROM manual_items e …`), eight others queued behind it on row and advisory locks (`boq_event(…)`, `UPDATE jobs SET heartbeat_at …`, an `org … FOR NO KEY UPDATE`, `audit_events` insert), and Hikari's 10 connections ran out (`waiting=46`). Every request in those minutes answered `500 internal` after 30 s (sign-in, `/sessions/current`, `/events`, create BoQ, create model); the slow requests that did finish include `POST /boqs/{id}/overrides/batch 200 238096 ms`, `POST /projects/{id}/boqs 201 236049 ms`, `PUT /boqs/{id}/presence 200 ~210 s`. It cleared by itself. ORG runs of 035, 037, 043 and 044 died on those 500s and were run again.
- All ORG scripts make their own orgs (`qa-org-*`) and people; nothing shared was used except the platform settings above.
