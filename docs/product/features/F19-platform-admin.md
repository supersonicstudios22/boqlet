# F19 Platform admin console

> **Status (2026-12-01):** Built (gaps). A suspended org shows its banner and the app hides every write action: the org actions keep reads and billing, the permissions of its projects, BoQs and presets keep their reads (review C-46). Overview, orgs, org detail, users, plans (list and editor with the effect on the orgs on a plan before saving; the watermark switch is "Watermark on exports: On", review A-42), platform settings (currency, public sign-up, session idle expiry, support email, terms and privacy texts, whether orgs may switch on the bSDD lookup and the name suggester; P57, D-10, D-11, D-13, review E-29, D210), funnel and health pages (refused billing webhooks and email bounces counted, links to the ops dashboards; review D-57), a support inbox and announcements (review D-57), plan requests from owners on the overview and the org page, a trial on the plan editor and a plan until a date (a pass) on the org page (review D-16) (review D-19; the operator is emailed, and setting the org's plan handles them; one the operator won't act on is closed with a reason the owner sees on the billing page, review E-25) (`apps/app/app/(admin)/admin`, `services/api/src/main/java/com/boqlet/api/admin`), metadata only; every admin read and action is audited (P54 Q59, TF-156); a trial ends on a day in UTC (TF-153).
> **Not built / differs** (also in [known limitations](../known-limitations.md)):
> - The Vendors section (counts only) comes with the pricing module (review D-62); platform admins need a second factor for the console (review D-47).
> - Email bounces are the emails the SMTP server refused for good while boqlet sent them (a 5xx reply, an address that can't be one); a bounce the receiving server reports later, by email to the sender address, is not read (review D-57). Support messages are answered by email, not threaded in the console; announcements go to everyone, in one language, not to the orgs on a plan.
> - Revenue is the configured prices of the orgs on a priced plan, per month (review D-21): what the plans would bring, not money received (nothing is charged, P57, D7); there is no "comped" flag, so an org given a priced plan for free counts like one billed by hand.

## Purpose

One place for the people running the product (founders, sales) to see every org, user, seat
and how the product is used: who signed up, who got stuck, who hits limits and is ready to
upgrade. Later it also holds support messages (P27).

## Who

**Platform admins**: users with `User.platformRole = "admin"`. Set from the command line or a
database seed, never from the UI. v1 expects a single account; the model allows several.
The single-session rule applies (BR-54). MFA is required when the auth provider offers it.

## What it shows and what it doesn't

The console shows **account metadata, counts and usage**: orgs, plans, seats, members, project
and BoQ counts, jobs, limits hit, activation steps, vendors and share-link counts. It never
shows **project content**: models, BoQ lines, item texts, decisions, offers or prices, file
names or project names. Content access for support needs an explicit grant by the org's owner
(later, Q28). This keeps customer data private and makes the console safe to open in front of
a customer.

## Behaviour (`/admin`, its own layout, outside any org)

1. **Overview:** period selector (7 / 30 / 90 days, custom). Tiles with trend lines: sign-ups,
   new orgs, active orgs (any run in the period), orgs by plan, orgs on a priced plan (an active
   subscription on a plan whose price is above 0), orgs on a trial, priced plans set by hand,
   revenue per month at the configured prices (review D-21; from the billing provider's events once
   one charges), seats used / available, active projects, models
   parsed, runs, processing minutes, Excel exports, share-link views, BoQs confirmed;
   modules add their tiles through `admin.metrics` (pricing: vendors, pricebooks, offer requests).
2. **Activation funnel:** sign-up → org created → setup wizard finished → first model ready →
   first BoQ generated → first saved version → first export or share link. Conversion per step
   and median time between steps (minutes under an hour, review D-23), by sign-up week (cohorts).
   Click a step to list the orgs stuck at it. Below it, the **pilot measures** of the product
   overview for the same period (review D-23, `GET /admin/measures`): upload to first saved version,
   new model version to the next saved version, the share of lines not flagged, questions on a
   model version's first run by version, confirmed BoQs per active project, and the setup-wizard
   measure marked a person check.
3. **Orgs:** table with name, country, plan, subscription status, trial end, seats used /
   limit, active projects / limit, processing minutes this month / limit, limit hits in the last
   30 days, last activity, created, owner email, tags. Sort, filter (plan, status, country, tag,
   "hit a limit", "inactive 30 days", "trial ends in 7 days"), search, CSV export.
4. **Org detail:** profile and settings; subscription (provider, status, period end, history of
   plan changes); effective entitlements with overrides; members (name, email, org role, last
   active, active session yes/no); counts (projects active / archived, models, versions, BoQs,
   runs, exports, share links, confirmed BoQs; module counters); usage per month and kind; limit
   events with time and limit; setup wizard progress; internal **notes** (timestamped, by whom)
   and **tags** for sales.
   Actions, each with a required reason and audited: change plan through the `manual` billing
   provider (F14), extend a trial, override an entitlement, suspend or reactivate the org.
5. **Users:** name, email, orgs and roles, vendor (yes/no, linked orgs), last sign-in, created.
   Action: end a user's active session (support case "I'm locked out on another device").
6. **Vendors:** vendor accounts, orgs linked, requests received, offers submitted.
7. **Health:** failed jobs per day, job duration percentiles, billing webhook failures (webhooks the
   payment provider seam refused in the last 30 days, review D-15), email bounces (emails the SMTP server
   refused for good in the last 30 days: a 5xx reply or an invalid address at send time, not retried; review
   D-57). Links to the ops dashboards: named links (logs, metrics, status page; at most ten, http or https)
   kept in the platform settings (`opsLinks`, review D-57).
8. **Support inbox and announcements (review D-57):** Help → Contact support is a form in the app
   (`/help/contact`: subject, message, one of the person's orgs, the page they came from; five an hour). Each
   message lands in the console's support inbox (`/admin/support`: open, handled or all; the sender's name and
   email, the org and its plan, the page, the text) and is emailed to the support address (or each platform
   admin while none is set) with the sender as Reply-To; the admin answers by email and marks it handled (or
   open again). **Announcements** (`/admin/announcements`): a text (500 characters), an optional link (an app
   path or an http(s) address), a level (information, warning, critical) and a start and end time; every
   signed-in person sees the running ones at the top of every app page until they dismiss one (per account, on
   every device). The list shows each one's state and how many people dismissed it; end now, edit or delete.
   Later: threaded replies in the console, announcements to the orgs on a plan.
9. **Plans and platform settings (P57):** the plans table (name, id, default, public or hidden,
   price, orgs on it, the main limits) and a plan editor: name, description, price and period in
   the platform currency (empty: no price), order, "customers see it", "new orgs start on it" (one
   default plan; it can only be replaced, never unset), and every limit and feature the backend
   enforces (`EntitlementCatalogue`; a number or no limit, a feature on or off). Before saving,
   the editor shows what the change does to the orgs on the plan (over a lowered limit, losing a
   feature; overrides counted). A save of new terms (limits or price) publishes a new version of
   the plan, which the orgs already on it get now, at their renewal or never (review D-18); the
   editor lists the versions with the orgs on each, and an org's page shows its version and moves
   it to the current one. Nothing is deleted; a plan no org is on can be deleted. Settings: the platform currency (ISO 4217),
   whether anyone may sign up, and after how many idle hours a session expires (15 minutes to
   7 days, 12 h by default; orgs may shorten it, review D-13). Terms and privacy: the owner's texts
   in Markdown, each publish a new version (`PUT /admin/legal/{kind}`, audited
   `platform.legal_published`); a new terms version asks every account to accept it; while either
   text is unpublished the sign-up switch warns (review D-10). The support email: shown in the Help
   menu, under the sign-in and legal pages and with errors that say to contact support (`GET /support`,
   empty while none is set; review D-11). Every change needs a reason and is audited (`plan.created`,
   `plan.updated`, `plan.deleted`, `platform.settings_changed`). The org detail's plan picker lists
   hidden plans too, and its override picker every catalogue key.

## Data

Read from the existing tables (orgs, memberships, subscriptions, usage events, jobs, audit
events, share links) plus whatever modules report through `admin.metrics`. New: `LimitEvent` (every `402`, for the "hit a
limit" signal), `AdminNote`, org `tags`, and `User.platformRole`; review D-57: `support_messages`, `announcements`,
`announcement_dismissals`, `platform_settings.ops_links` and `email_outbox.bounced_at`/`bounce` (V47). The funnel steps come from
audit events (`org.created`, `setup.completed`, `model_version.ready`, `run.completed`,
`version.saved`, `export.created`, `share_link.created`), first occurrence per org; modules add their own steps.
Aggregates may be computed nightly into a small reporting table; the overview tolerates a day
of delay, the org detail is live.

## Security (BR-57)

- `/admin/*` endpoints check `platformRole` on every request and return `404` to anyone else,
  so the console's existence isn't revealed.
- Every admin action and every admin read (overview, funnel, health, orgs list and CSV, an org's
  detail and notes, users list; P54 Q59, TF-156) writes an audit event with
  `actorKind: "platform_admin"` (`admin.overview_viewed`, `admin.funnel_viewed`, `admin.health_viewed`,
  `admin.orgs_listed`, `admin.orgs_exported`, `admin.org_viewed`, `admin.notes_viewed`,
  `admin.users_listed`, `admin.support_listed`, `admin.announcements_listed`). Support and announcement changes are audited without their
  text (`admin.support_handled`, `admin.support_reopened`, `admin.announcement_created`,
  `admin.announcement_updated`, `admin.announcement_deleted`; review D-57). Actions (not reads) also appear in
  that org's own audit log; ending a person's session (`admin.session_ended`) is in the log of each org they
  belong to (an account event for a person in no org; QA BUG-086).
- The admin role grants no access to org endpoints: an admin who wants to use the product
  signs up an org like anyone else.

## API

`GET /admin/overview`, `GET /admin/funnel`, `GET /admin/orgs`, `GET /admin/orgs/{orgId}`,
`PATCH /admin/orgs/{orgId}` (tags, suspend), `PUT /admin/orgs/{orgId}/subscription`,
`PUT /admin/orgs/{orgId}/entitlement-overrides`, `GET /admin/orgs/{orgId}/notes`,
`POST /admin/orgs/{orgId}/notes`, `GET /admin/users`, `DELETE /admin/users/{userId}/session`,
`GET /admin/health` (vendor statistics come from the pricing module: `GET /pricing/admin/vendors`), `GET /admin/orgs.csv`,
`GET`/`POST /admin/plans`, `PUT`/`DELETE /admin/plans/{planId}`, `POST /admin/plans/{planId}/impact`,
`GET`/`PUT /admin/settings` (P57; `opsLinks`, review D-57), `GET /admin/support-messages`,
`PATCH /admin/support-messages/{messageId}`, `GET`/`POST /admin/announcements`,
`PUT`/`DELETE /admin/announcements/{announcementId}` (review D-57). For everyone signed in:
`POST /support/messages`, `GET /announcements`, `POST /announcements/{announcementId}/dismiss`.

## Acceptance criteria

- [ ] A non-admin user calling any `/admin/*` endpoint gets `404` (isolation suite).
- [ ] The org table's seats, active projects and processing minutes equal the org's own usage page (automated on seed data).
- [ ] An org that hit `activeProjects` appears under "hit a limit" with the time of the hit.
- [ ] Changing an org's plan from the console needs a reason, takes effect at once, and shows in the org's audit log.
- [ ] A plan change applies at once to every org on it, or, for new terms, at their renewal or never (review D-18: a new version); the editor shows the orgs over a lowered limit before saving; the default plan can't be unset or deleted (`tests/scenarios/plans.test.ts`).
- [ ] A plan or an override accepts only the keys the backend enforces (`tests/scenarios/plans.test.ts`).
- [ ] No `/admin/*` response contains project names, file names, line descriptions or prices (automated check on seed data).
