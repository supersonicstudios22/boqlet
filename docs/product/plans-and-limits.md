# Plans and limits

Plans are data the platform admin configures in the admin console (P57, F19 §9): this page
gives the shape and the seeded starting values, not the live ones. Billing is provider-agnostic (P08). The backend owns **plans → entitlements → enforcement**
and records **usage events**. A payment provider (Paddle likely) only tells the backend which
plan an org is on, through an adapter (F14). All numbers below are **placeholders to tune**.
Code must read them from the plan table, never hard-code them.

## Commercial model (undecided, P17)

A new org starts on the **default tier** (`Plan.default = true`; "Free" in the placeholders).
The paid tiers and what they are priced on are not decided: levels by number of **active
projects**, by **seats**, or both. The entitlement engine (F14) must support any of these
without code changes: every limit is a row in the plan table, a missing limit means
unlimited, and a tier may limit only seats, only active projects, or both. Q18 and Q26 track
the decision.

## Principles (from docs/archive/platform-design-2026-10.md, D50)

- **Never charge per BoQ generated.** Trying presets and comparing runs is a core strength.
- Charge for what tracks value and cost: **seats**, **active projects**, **processing** (big
  files cost real compute).
- Vendors and public-link visitors are always free and never count as seats.
- Record a usage event for every parse, run and preview from day one, even on the free plan. The sample
  project's jobs record one with zero minutes (P54).
- Regional price levels later. Prices are not in the product spec, only limits.

## Plans (placeholder limits)

| Entitlement | Free | Professional | Team | Enterprise |
|---|---|---|---|---|
| `seats` | 1 (P57: one person) | 5 | 25 | custom |
| `ownedOrgsPerUser` (orgs on the plan one person may own, P57) | 1 | unlimited | unlimited | unlimited |
| `activeProjects` | 1 | 10 | 50 | custom |
| `maxModelVersionMb` | 50 | 300 | 300 | custom |
| `maxModelsPerBoq` | 2 | 6 | 12 | custom |
| `processingMinutesPerMonth` | 60 | 1,000 | 5,000 | custom |
| `libraryOrgPresets` (per kind) | 1 | unlimited | unlimited | unlimited |
| `pricingModule` (feature, P32) | off | on | on | on |
| `vendorsPerRequest` (pricing module) | — | unlimited | unlimited | unlimited |
| `openOfferRequests` (pricing module) | — | 20 | unlimited | unlimited |
| `shareLinks` (feature) | yes, with "Made with" badge | yes | yes | yes |
| `approvalWorkflow` (feature: review, approval, four-eyes) | no | yes | yes | yes |
| `exportWatermark` (setting: yes = exports and share pages carry the watermark) | yes | no | no | no |
| `auditLogRetentionDays` | 30 | 365 | 365 | custom |
| `viewerSeatsFree` (setting: viewers use no seat, review D-20) | off | off | off | off |
| `approverSeatsFree` (setting: approvers use no seat, review D-20) | off | off | off | off |

Definitions:

- **Owned orgs per person** (`ownedOrgsPerUser`): orgs on this plan where the person is an owner
  (an org being deleted doesn't count). Checked when someone creates an org, which starts on the
  default plan, and when someone becomes an owner of an existing org (made owner, or accepting an
  owner invitation; the org's plan is counted, review D-14). Being a member of others' orgs doesn't
  count. An org override doesn't lift it (the limit is the plan's); moving an org to another plan does.

- **Seat** (review D-20, D161): every org membership and every pending, unexpired invitation, unless
  the plan switches on `viewerSeatsFree` or `approverSeatsFree` (seat roles as plan data, LEAD-011).
  With either on, owners, admins and library editors use a seat, and an org `member` uses one only
  while holding a project role that isn't free (a member who is only a viewer, or only a viewer or
  approver with both on, uses none; a role on the sample project doesn't count); a pending invitation
  uses one unless it is to join as a member, who holds no project role yet. One SQL function,
  `org_seats` (V37), counts them for the API, the billing and members pages and the admin console.
  Every grant that can add a seat checks it: inviting and accepting (not as a member on such a
  plan), changing an org role, creating a project (its creator becomes lead), adding a project member
  and changing a project role. A grant is refused only when it adds a seat past the plan's, so an
  org already over its seats after a downgrade can still make changes that add none.
- **Active project**: status `active`. Archived projects stay readable and don't count.
- **Processing minute**: the engine's processing time of parse, run and preview jobs (the job's
  `durationMs`, with a retried job's earlier attempts), summed per calendar month (UTC); time a job
  waits in the queue is not counted
  (DEC-66, review B-17, FM-57). Export and diff jobs are not counted.
- A **limit check** happens before the action. Over a limit the API answers
  `402 Payment Required` with `{"code":"limit_reached","limit":"activeProjects","current":1,"max":1}`.
- Exceeding `processingMinutesPerMonth` blocks new parse/run/preview jobs, never reading,
  exporting, answering questions or acting on open offer requests.
- Downgrading never deletes data: excess projects become read-only until archived or upgraded;
  excess members keep access but no new invites can be sent.

**As built (review D-17, D165):** after every plan change (a trial or pass ending, the platform admin's
plan or override change, a plan edit applied to the org, a billing webhook) the org's active projects
follow its `activeProjects`. Over it, the least recently active projects beyond the limit (activity as
the project list orders it; the sample never counts) are **archived by the plan**: status `archived`
with `lockedByPlan`, so every write check that keeps an archived project read-only keeps them read-only
(`409 project_archived`), they don't count as active, and nothing is deleted; each is audited
`project.locked` and the owners and admins get `plan.projects_locked`. The owner chooses which stay
writable: a lead archives a project and makes a read-only one writable (`unarchive`, which needs room,
like a restore); archiving a read-only one turns it into a person's archive. When the limit has room
again (a larger plan, a raised limit or override), the projects the plan archived are made writable,
most recently active first (`project.unlocked`); a person's archive stays. Every page of the org shows a
banner while projects are read-only or the org uses more seats than its plan has, with what to do.
Over the seats, an invitation that needs a seat is refused (TF-076; on a plan with free viewer or
approver seats a member invitation needs none, D-20).

## Trial

A new org starts on **Free**. A 14-day **trial of Team** may be switched on by plan
configuration (`trialPlanId`, `trialDays`). When it ends, the org drops to Free with the rules
above.

**As built (review D-16, D160):** the trial is set on the plan new orgs start on (the default
plan's `trialPlanId` and `trialDays`, 1 to 365, in the admin plan editor); none is set by the
seed, so the platform admin switches it on. A new org then starts on the trial plan, `trialing`,
with `endsAt` = creation + `trialDays` and `fallbackPlanId` = the default plan. A **pass** is the
same without the trial label: the platform admin gives an org a plan until a date and the plan it
then drops to (default: the default plan); the date is in the future (an end already past is
`400 invalid_body`, for a pass and a trial: it used to leave the plan with no end, QA BUG-043). The hourly job (`SubscriptionTerms`,
`BOQLET_BILLING_POLL_MS`) ends a trial or pass once its end has passed (UTC, the database's clock):
the org drops to the fallback plan, `org.plan_ended` is audited, and the owners and admins get
`plan.ending` notices 7 days and 1 day before (one if the trial is shorter) and `plan.ended` after
(F13, in the app and by email). A plan paid through the provider during a trial or pass replaces it: the billing
webhook that sets the plan (or cancels it) clears the end and the fallback plan, so nothing ends later (QA BUG-011). An org on a trial or pass counts against `ownedOrgsPerUser` as an
org of its fallback plan, so a trial of Team is still the person's one Free org.

## Usage events

Every parse, run and preview job writes one `UsageEvent` when it ends:
`{orgId, projectId, jobId, kind, startedAt, durationMs, modelBytes, elementCount, outcome}`.
The org settings show usage for the current month against limits (F14). The usage page (owners
and admins) picks any month, shows the last 12 months' processing, and a row per member: the
processing minutes of the jobs they started, the runs they started, their line edits (edited,
restored, manual lines) and saved versions; the month per member downloads as CSV (review D-22).

## As built (2026-11-21)

- **Plans are configured by the platform admin** (P57): `GET/POST /admin/plans`,
  `PUT/DELETE /admin/plans/{planId}`, `POST /admin/plans/{planId}/impact` and the console's Plans
  page. A plan holds a name, description, price (amount and month or year, in the one platform
  currency, `platform_settings.currency`; shown on the billing page, not charged), order
  (`position`), whether customers see it (`public`), whether new orgs start on it (`default_plan`,
  exactly one), and entitlements: only the keys of `EntitlementCatalogue` (Java), a number a
  whole number from 0 to 2,147,483,647 (what the contract's integer holds; a larger one is
  `400 invalid_body`, for a plan and for an org's override, QA BUG-045), left out for unlimited, a
  feature true or false. A change of the
  terms (entitlements or price) is a new **version** of the plan (review D-18, D166): new orgs get
  it, and the orgs already on the plan get it as the platform admin chooses, **now** (the default,
  as P57), **at renewal** (each org at the end of its current billing period, `currentPeriodEnd`,
  once that end is after the version was published; an org without one, billed by hand, keeps its
  version until it has one) or **never** (they keep their version: grandfathering). Name,
  description, order, visibility, the default and the trial are not versioned. An org keeps its
  version's limits and price (the billing page shows them for its plan) until the admin moves it
  to the current version on its page, a version is published "now", or it changes plan (a new plan
  is always its current version). Nothing is deleted; the impact preview counts the orgs over a
  lowered metered limit (seats, active projects, processing minutes) or losing a feature, were the
  change applied now. Org overrides accept the same keys and values. Changes are audited
  (`plan.updated` with the version and how it applies; `org.plan_version_changed` when an org moves
  at renewal or by the admin).
- **Plans** were seeded by `services/api/src/main/resources/db/migration/V3__plans_and_invitation_outbox.sql`
  (and V23: Free has 1 seat and `ownedOrgsPerUser` 1, P57) with the placeholder limits above: `free` (default), `professional`, `team`, `enterprise` (no
  limits, so unlimited). No seeded plan has `pricingModule`, so the pricing module is off for every org until the
  platform admin sets it on a plan or an org override (the module registers the key while it is on for the platform,
  [modules](../architecture/modules.md)); `vendorsPerRequest` and `openOfferRequests` are not registered (F11's
  status). Professional and Team have no `libraryOrgPresets`
  row, so unlimited.
- **Billing is manual** (D7) behind a payment-provider seam (review D-15, D158): `PaymentProvider`
  with one implementation, the stub (`BOQLET_BILLING_PROVIDER=stub`). Checkout of a public plan answers
  `requested` and records a `plan_requests` row for the platform admin (the stub has no checkout page):
  "Request this plan" with an optional message; the operator is emailed (the platform's support address,
  else every platform admin), the request is listed on the admin overview and the org's admin page, and the
  owner's billing page says "You asked for … on …" until the plan changes (review D-19, D159),
  the portal `409 portal_unavailable`; a signed stub webhook sets an org's plan (`subscriptions.provider`
  `stub`), refused webhooks are audited and counted on the admin health page. A platform admin sets an
  org's plan (`PUT /admin/orgs/{id}/subscription`, F19); `subscriptions.provider` is then `manual`.
- **Enforced** (`402 limit_reached`, `services/api/src/main/java/com/boqlet/api/billing/EntitlementService.java`
  and callers): `ownedOrgsPerUser` at org create (P57) and when someone becomes owner (role change, owner invitation; D-14); `seats` at invite and acceptance, and, on a plan with free viewer or approver seats, at every org or project role that adds a seat (D-20); `activeProjects` at create and unarchive (sample projects
  excluded); `maxModelVersionMb` at upload (decimal MB, as in the table: 50 MB = 50,000,000 bytes; a refusal states the file's size rounded up to one decimal, "This file is 65.1 MB; your plan allows files up to 50 MB", review C-40); `maxModelsPerBoq` at a new BoQ, at a change of a BoQ's inputs that adds a model, and at Generate (a BoQ over it after a downgrade can still lose or swap a model or change a preset, QA BUG-039); `libraryOrgPresets`
  at preset create and at a company preset's unarchive (QA BUG-044); `processingMinutesPerMonth` at job enqueue (`worker/Jobs.java`); the features
  `shareLinks` and `approvalWorkflow`. `exportWatermark` and `auditLogRetentionDays` are applied
  (exports and share pages; maintenance purge). The watermark (review C-21): "Made with boqlet (Free
  plan)" in the header of every sheet of an exported workbook, so on every printed page, and a small
  "Made with boqlet" note on the org's share pages; never a cell of the workbook. `exportWatermark` is named by its effect everywhere
  ("Watermark on exports"; the admin plan editor's switch reads "On", not "Included", review A-42).
- **Downgrades** are built (review D-17, the rules above): excess projects read-only and reversible,
  invitations that need a seat refused while over the seats, a banner. Trials and passes are built
  (Trial above, review D-16).
