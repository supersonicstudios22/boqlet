# Plans and limits

What an org may do is set by its plan. The backend owns the chain **plan → subscription → entitlements → checks** and
records a **usage event** for every processing job. Plans are data the platform admin configures in the admin console
(P57, [F19 §9](features-accounts-and-admin.md#f19-platform-admin-console)): this page gives the shape and the seeded starting
values, not the live ones. Code reads every value from the plan, never a hard-coded number. Billing is
provider-agnostic (P08) and manual today: a payment provider would only tell the backend which plan an org is on.

## Commercial model and principles

A new org starts on the **default plan** (`default_plan`; "Free" in the seed). What the paid plans are priced on is not
decided (P17; Q18, Q26): active projects, seats, or both. The entitlements support any of these without code: every
limit is a value on the plan, a missing limit means unlimited.

- **Never charge per BoQ generated** (D50): trying presets and comparing runs is a core strength.
- Charge for what tracks value and cost: **seats**, **active projects**, **processing** (big files cost compute).
- Vendors (pricing module) and public-link visitors are free and never use a seat.
- Every parse, run and preview records a usage event from day one, on every plan; the sample project's jobs record one
  with zero minutes (P54).

## Entitlement keys and the seeded plans

`EntitlementCatalogue` (Java) holds the only keys a plan or an org override may set: 8 numbers and 5 features (13 core
keys). A number is a whole number from 0 to 2,147,483,647 (larger is `400 invalid_body`), left out for unlimited; a
feature is true or false. A new kind of limit needs code. Modules add their own keys: the pricing module registers
`pricingModule` while it is on for the platform ([pricing module](pricing-module.md)).

Seeded values (V3, V23; tune them in the admin console):

| Key | Kind | Free (default) | Professional | Team | Enterprise |
|---|---|---|---|---|---|
| `seats` | number | 1 (one person, P57) | 5 | 25 | unlimited |
| `ownedOrgsPerUser` (orgs on this plan one person may own, P57) | number | 1 | unlimited | unlimited | unlimited |
| `activeProjects` | number | 1 | 10 | 50 | unlimited |
| `maxModelVersionMb` (decimal MB per uploaded file) | number | 50 | 300 | 300 | unlimited |
| `maxModelsPerBoq` | number | 2 | 6 | 12 | unlimited |
| `processingMinutesPerMonth` | number | 60 | 1,000 | 5,000 | unlimited |
| `libraryOrgPresets` (company presets per kind) | number | 1 | unlimited | unlimited | unlimited |
| `auditLogRetentionDays` | number | 30 | 365 | 365 | unlimited |
| `shareLinks` | feature | on, with the "Made with" note | on | on | on |
| `approvalWorkflow` (review, approval, four-eyes) | feature | off | on | on | on |
| `exportWatermark` ("Watermark on exports") | feature | on | off | off | off |
| `viewerSeatsFree` (viewers use no seat, D-20) | feature | off | off | off | off |
| `approverSeatsFree` (approvers use no seat, D-20) | feature | off | off | off | off |
| `pricingModule` (module key, P32) | feature | off | off | off | off |

Definitions:

- **Seat** (D-20): every org membership and every pending, unexpired invitation, unless the plan switches on
  `viewerSeatsFree` or `approverSeatsFree`. With either on, owners, admins and library editors use a seat, and an org
  `member` uses one only while holding a project role that isn't free (a role on the sample project doesn't count); a
  pending invitation uses one unless it is to join as a member. One SQL function, `org_seats` (V37), counts them for
  the API, the billing and members pages and the admin console. Every grant that can add a seat checks it: inviting
  and accepting, changing an org role, creating a project (its creator becomes lead), adding a project member and
  changing a project role. A grant is refused only when it adds a seat past the plan's, so an org over its seats after
  a downgrade can still make changes that add none.
- **Owned orgs per person** (`ownedOrgsPerUser`): orgs on this plan where the person is an owner (an org being deleted
  doesn't count; an org on a trial or pass counts as one of its fallback plan). Checked when someone creates an org
  and when someone becomes an owner (made owner, or accepting an owner invitation; D-14). An org override doesn't lift
  it; moving the org to another plan does.
- **Active project:** status `active`, sample projects excluded. Archived projects stay readable and don't count.
- **Processing minute:** the engine's processing time of parse, run and preview jobs (the job's `durationMs`, with a
  retried job's earlier attempts), summed per calendar month (UTC); queue waiting, exports and diffs are not counted
  (DEC-66, B-17). Over the limit, new parse, run and preview jobs are refused; reading, exporting and answering
  questions never are.
- **Watermark** (C-21): "Made with boqlet (Free plan)" in the header of every sheet of an exported workbook (so on
  every printed page, never a cell) and a small "Made with boqlet" note on the org's share pages.

## Trials and passes

A **trial** is set on the default plan (`trialPlanId`, `trialDays` 1 to 365, in the admin plan editor; none is seeded,
D-16): a new org then starts on the trial plan, `trialing`, ending after `trialDays`, with the default plan as its
fallback. A **pass** is the same without the trial label: the platform admin gives an org a plan until a future date
(a past end is `400 invalid_body`) and the plan it then drops to (default: the default plan). An hourly job
(`SubscriptionTerms`, `BOQLET_BILLING_POLL_MS`; columns from V36) ends a trial or pass once its end has passed: the
org drops to the fallback plan, `org.plan_ended` is audited, and the owners and admins get `plan.ending` 7 days and 1
day before and `plan.ended` after (in the app and by email). A plan set by the billing webhook during a trial or pass
replaces it: the end and the fallback are cleared.

## Downgrades

Downgrading never deletes data (D-17). After every plan change (a trial or pass ending, the platform admin's plan or
override change, a plan version applied to the org, a billing webhook) the org's active projects follow
`activeProjects`: the least recently active ones beyond the limit (the sample never counts) are **archived by the
plan**, status `archived` with `lockedByPlan` (`plan_locked_at`, V38). They are read-only through the archived checks
(`409 project_archived`), don't count as active, and are audited `project.locked`; the owners and admins get
`plan.projects_locked`. A lead chooses which stay writable by archiving one and unarchiving another (which needs
room). When there is room again, the projects the plan archived become writable, most recently active first
(`project.unlocked`); a person's own archive stays. Over its seats, an org keeps its members; only grants that add a
seat are refused (TF-076). Every page of the org shows a banner while projects are read-only or seats are over the
plan. No grace period.

## F14 Entitlements, usage and billing

Public sign-up with a limited default plan, paid plans through a payment provider the code doesn't depend on (P08),
and usage measured from day one. Built with manual billing.

```text
Plan (admin console) ──► Subscription (org) ──► Entitlements (effective limits) ──► checks in the API
                              ▲                                                         │
     PaymentProvider ─────────┘  (webhook: plan set or cancelled)                        ▼
     (stub only today)                                                      UsageEvent, limit_events rows
```

1. **Plans.** Configured by the platform admin (P57): `GET/POST /admin/plans`, `PUT/DELETE /admin/plans/{planId}`,
   `POST /admin/plans/{planId}/impact`. A plan holds a name, description, price (amount per month or year in the one
   platform currency, `platform_settings.currency`; shown, never charged, D7), order (`position`), whether customers
   see it (`public`), whether new orgs start on it (`default_plan`, exactly one), the trial, and its entitlements. A
   change of the terms (entitlements or price) is a new **version** (D-18, V39): new orgs get it; orgs already on the
   plan get it **now** (default), **at renewal** (at their `currentPeriodEnd`; an org billed by hand has none and waits)
   or **never** (grandfathered). An org keeps its version's limits and price until moved. The impact preview counts
   the orgs that would be over a lowered metered limit or lose a feature. Changes are audited (`plan.updated`,
   `org.plan_version_changed`). `GET /plans` lists the public plans.
2. **Subscription.** One per org: plan and version, status, trial or pass end and fallback plan, period end, provider
   (`manual`, `stub`), overrides.
3. **Effective entitlements** = the plan version's entitlements + the org's overrides. `GET /orgs/{orgId}/entitlements`
   returns the limits and the usage (seats, active projects, plan-locked projects, processing minutes this month).
4. **Enforcement.** One backend service, `EntitlementService` (`services/api/.../billing`), checks before the action:
   `checkCapacity` (a count that is full at the maximum: seats, active projects, models per BoQ, company presets),
   `checkSize` (a file over `maxModelVersionMb`), `checkConsumption` (processing minutes at job enqueue),
   `requireFeature` (`shareLinks`, `approvalWorkflow`), `checkOwnedOrgs` and `checkSeatsAdded`. Where: org create and
   becoming owner (`ownedOrgsPerUser`); invite, acceptance and every role grant that adds a seat (`seats`); project
   create and unarchive (`activeProjects`); upload (`maxModelVersionMb`; the refusal states the file's size rounded up
   to one decimal, C-40); a new BoQ, an inputs change that adds a model, and Generate (`maxModelsPerBoq`; a BoQ over it
   after a downgrade can still lose or swap a model); preset create and a company preset's unarchive
   (`libraryOrgPresets`); parse, run and preview enqueue (`processingMinutesPerMonth`). `exportWatermark` and
   `auditLogRetentionDays` are applied (exports and share pages; the maintenance purge). A failure answers
   `402 Payment Required` (BR-60) with `{"code":"limit_reached","limit":"activeProjects","current":1,"max":1}`
   (`ownedOrgsPerUser` adds the `userId` counted). Modules register their own checks.
5. **Overrides and the platform admin.** The platform admin sets an org's plan (`PUT /admin/orgs/{orgId}/subscription`,
   provider `manual`), gives a pass, moves the org to its plan's current version and sets per-org overrides (same keys
   and values as a plan). A plan that isn't public is a custom deal: only the platform admin assigns it, and only the
   org on it sees its card with its terms on the billing page (G-048).
6. **Limit events and notices.** Every `402` for an org writes a `limit_events` row (limit, current, max, the refused
   operation as its action) and counts `boqlet.limits.hits`; the admin console shows them per org (hits in the last
   30 days, F19). A refusal also sends `limit.reached` to the org's owners and admins; an hourly check
   (`BOQLET_LIMIT_ALERT_POLL_MS`) sends `limit.near` at 80 % and `limit.reached` at 100 % of seats (not on a one-seat
   plan), active projects and processing minutes. Each notice goes once per org, limit, kind and calendar month (UTC).
7. **Usage events.** Every parse, run and preview job writes one `UsageEvent` when it ends (BR-62):
   `{orgId, projectId, jobId, kind, startedAt, durationMs, modelBytes, elementCount, outcome}`. Monthly processing
   minutes are summed from them.
8. **Billing adapter** (D-15). `PaymentProvider`, chosen by `BOQLET_BILLING_PROVIDER`: `checkoutUrl` (empty when the
   provider has no hosted checkout), `portalUrl`/`hasPortal`, `hasCheckout`, `parseWebhook` (signature over the raw
   body; `subscription.activated`, `.changed`, `.past_due`, `.cancelled`) and `cancel`. `StubPaymentProvider` is the only
   implementation (DEC-04); `syncSubscription` is not built. With the stub, `POST /orgs/{orgId}/billing/checkout` of a
   public plan (owner only; a hidden plan `404`, the current one `409 plan_current`) answers `requested` and records a
   **plan request** with an optional message: the operator is emailed (the platform's support address, else every
   platform admin), the request is listed on the admin overview and the org's admin page, and the billing page says
   "You asked for … on …" until the plan changes. An org has one open request; asking for another plan replaces it. A
   platform admin can close it with a reason (`POST /admin/plan-requests/{requestId}/close`, E-25), which the owner
   sees for 30 days or until asking again. `POST /orgs/{orgId}/billing/portal` answers `409 portal_unavailable`, and
   "Manage billing" is hidden while billing is manual (C-43). `POST /webhooks/billing/{provider}` answers
   `400 unsupported_provider` for a provider that is not in use; the stub accepts webhooks signed with
   `BOQLET_BILLING_STUB_SECRET` (`Boqlet-Signature`, at most five minutes old) and refuses every webhook without a
   secret. Refused webhooks are audited and counted on the admin health page (`billingWebhookFailures`). The frontend
   only calls checkout and portal and goes to the returned URL.
9. **Screens.** `/{org}/settings/billing` (owner): current plan and status, every enforced limit with its usage and
   unit, each plan's card with price and description (the default plan without a price reads "Free"), "Change plan",
   who uses no seat. `/{org}/settings/usage` (owner, admin): any month's processing minutes by project, kind and member
   (runs, line edits, saved versions), the last 12 months as bars, seats, active projects, and the month per member as
   CSV (`/orgs/{orgId}/usage.csv`, D-22). The seat and project quotas show beside the invite and the new-project form,
   disabled with the reason when full (C-44). **Limit prompt** (any screen): on `402`, a dialog says which limit,
   current/max, and offers "Upgrade" (owner) or "Ask your owner" (others); for the project limit also "Archive a
   project". A banner while exports carry a watermark.

API: `GET /plans`, `GET /orgs/{orgId}/entitlements`, `GET /orgs/{orgId}/usage`, `GET /orgs/{orgId}/usage.csv`,
`GET /orgs/{orgId}/billing`, `POST /orgs/{orgId}/billing/checkout`, `POST /orgs/{orgId}/billing/portal`,
`POST /webhooks/billing/{provider}`. Not built: see [known limitations](known-limitations.md#product-app-java-backend-worker)
("Accounts and billing").

**Acceptance** (cited as F14-AC1…):
- AC1 Every limit in the plans table is enforced at the listed actions and answers `402` with the limit's name
  (`tests/scenarios/limits.test.ts`, one case per limit).
- AC2 Switching the provider from manual to a real adapter needs no frontend change (open: no real adapter exists).
- AC3 A webhook with an invalid signature is rejected and audited (`tests/scenarios/billing.test.ts`).
- AC4 Usage minutes on the usage page equal the sum of the month's job durations.
