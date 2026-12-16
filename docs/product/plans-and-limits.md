# Plans and limits

What an org may do is set by its plan. The backend owns the chain **plan → subscription → entitlements → checks** and
records a **usage event** for every processing job. Plans are data the platform admin configures in the admin console
(P57, [F19 §9](features-accounts-and-admin.md#f19-platform-admin-console)): this page gives the shape and the seeded starting
values, not the live ones. Code reads every value from the plan, never a hard-coded number. Billing is
provider-agnostic (P08): manual (the stub provider, plan requests) by default, or **Paddle Billing** as merchant of record
when the operator sets its environment variables ([Paddle](#paddle-payments)); a provider only tells the backend which
plan an org is on.

## Commercial model and principles

A new org starts on the **default plan** (`default_plan`; "Free" in the seed) with a 30-day trial of Studio, then drops to
Free (a reverse trial, [below](#trials-and-passes)). Paid plans are priced per editor seat tier and active projects, per
month or per year (a year costs ten months), plus a one-off Project Pass; Enterprise is agreed per firm. The entitlements
support other models without code: every limit is a value on the plan, a missing limit means unlimited.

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

Seeded values (V65, which replaced the V3 seed; tune them in the admin console). Prices are in the platform currency
(EUR in the seed); "unlimited" is a key left out. Viewers use no seat on every paid plan, approvers from Studio up.

| | Free (default) | Solo | Studio (recommended) | Team | Project Pass | Enterprise |
|---|---|---|---|---|---|---|
| Kind (`kind`) | subscription | subscription | subscription | subscription | pass, 60 days | contact |
| Price per month / per year | none | 79 / 790 | 199 / 1,990 | 499 / 4,990 | 249 once | none (from 12,000 a year, agreed) |
| `seats` (editors) | 1 | 1 | 3 | 10 | 2 | unlimited |
| `ownedOrgsPerUser` | 1 | 1 | 1 | 2 | 1 | unlimited |
| `activeProjects` | 1 | 5 | 10 | 40 | 1 | unlimited |
| `maxModelVersionMb` (decimal MB per uploaded file) | 50 | 200 | 300 | 500 | 300 | unlimited |
| `maxModelsPerBoq` | 2 | 3 | 6 | 12 | 6 | unlimited |
| `processingMinutesPerMonth` | 60 | 500 | 2,000 | 8,000 | 1,000 | unlimited |
| `libraryOrgPresets` (company presets per kind) | 1 | 3 | unlimited | unlimited | 1 | unlimited |
| `auditLogRetentionDays` | 30 | 90 | 365 | 730 | 90 | unlimited |
| `shareLinks` | on, with the "Made with" note | on | on | on | on | on |
| `approvalWorkflow` (review, approval, four-eyes) | off | off | on | on | on | on |
| `exportWatermark` ("Watermark on exports") | on | off | off | off | off | off |
| `viewerSeatsFree` (viewers use no seat, D-20) | off | on | on | on | on | on |
| `approverSeatsFree` (approvers use no seat, D-20) | off | off | on | on | off | on |
| `pricingModule` (module key, P32) | off | off | off | off | off | off |

The retired **Professional** plan (V3) stays as a hidden plan for history; V65 moved its orgs to Studio, and trials or
passes that would drop to it drop to Studio. A plan whose terms V65 changed (Team, Enterprise, or any seeded plan the
platform admin had edited) got a new version that the orgs already on it get at their renewal (D-18), so the deploy
changed no org's limits except Professional's. V65 is an upsert by plan id: it is safe on a database where plans were
edited, and it sets the catalogue above again.

Plan fields beside the entitlements (V65): `annual_price_amount` (the price per year, versioned with the monthly price),
`recommended` (highlighted on the pricing and billing pages), `kind` (`subscription`, paid per month or year; `pass`, paid
once, `pass_days` long, its price shown with period `once` (stored as `month`, which earlier releases can read); `contact`, no self-serve price: choosing it records a plan request, whatever
the provider). `GET /plans` sends them as `annualPrice`, `recommended`, `kind`, `passDays`; the platform admin edits them
in Admin › Plans.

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

A **trial** is set on the default plan (`trialPlanId`, `trialDays` 1 to 365, in the admin plan editor; V65 seeds Free with
a 30-day Studio trial, D-16): a new org then starts on the trial plan, `trialing`, ending after `trialDays`, with the
default plan as its fallback, and has the trial plan's limits until then (Free's after). The Java tests and the shared
suites run without it (a test-only Flyway callback, [testing](../testing/README.md)); `PlanTiersTest` checks the seeded
trial end to end. A **pass** is the same without the trial label: the platform admin gives an org a plan until a future date
(a past end is `400 invalid_body`) and the plan it then drops to (default: the default plan). An hourly job
(`SubscriptionTerms`, `BOQLET_BILLING_POLL_MS`; columns from V36) ends a trial or pass once its end has passed: the
org drops to the fallback plan, `org.plan_ended` is audited, and the owners and admins get `plan.ending` 7 days and 1
day before and `plan.ended` after (in the app and by email). A plan set by the billing webhook during a trial or pass
replaces it: the end and the fallback are cleared. A **Project Pass** bought through Paddle is a pass the webhook grants
(`pass.purchased`): the pass plan for its `passDays` from the payment, falling back to the plan the org was on (a trial's
or an earlier pass's fallback when it was on one; the trial ends); a second pass while one runs adds its days. An org
with a running Paddle subscription can't buy a pass (`409 subscription_active`).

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
and usage measured from day one. Built with manual billing (the stub) and Paddle.

```text
Plan (admin console) ──► Subscription (org) ──► Entitlements (effective limits) ──► checks in the API
                              ▲                                                         │
     PaymentProvider ─────────┘  (webhook: plan set or cancelled, pass bought)            ▼
     (stub, or Paddle)                                                      UsageEvent, limit_events rows
```

1. **Plans.** Configured by the platform admin (P57): `GET/POST /admin/plans`, `PUT/DELETE /admin/plans/{planId}`,
   `POST /admin/plans/{planId}/impact`. A plan holds a name, description, price (amount per month or year, or once for a
   pass, in the one platform currency, `platform_settings.currency`; shown to customers, while what is charged is the
   payment provider's price), a price per year, its kind and pass days, whether it is recommended, order (`position`),
   whether customers see it (`public`), whether new orgs start on it (`default_plan`, exactly one), the trial, and its
   entitlements. A change of the terms (entitlements, price or price per year) is a new **version** (D-18, V39): new orgs get it; orgs already on the
   plan get it **now** (default), **at renewal** (at their `currentPeriodEnd`; an org billed by hand has none and waits)
   or **never** (grandfathered). An org keeps its version's limits and price until moved. The impact preview counts
   the orgs that would be over a lowered metered limit or lose a feature. Changes are audited (`plan.updated`,
   `org.plan_version_changed`). `GET /plans` lists the public plans.
2. **Subscription.** One per org: plan and version, status, trial or pass end and fallback plan, period end, provider
   (`manual`, `stub`, `paddle`), overrides; with Paddle also the billing period (`Subscription.interval`) from the org's
   provider references (`billing_accounts`, V65: customer, subscription, its status and period).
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
8. **Billing adapter** (D-15). `PaymentProvider`, chosen by `BOQLET_BILLING_PROVIDER` (`stub` by default, or `paddle`):
   `checkoutUrl` (empty when the provider has no hosted checkout, or no price for the plan), `portalUrl`/`hasPortal`
   (per org), `hasCheckout`, `parseWebhook` (signature over the raw body; `subscription.activated`, `.changed`,
   `.past_due`, `.cancelled`, `pass.purchased`, or `ignored`), `cancel`, and `syncs`/`syncSubscription` (the provider's
   current state of the org's subscription as the event its webhook would have brought, for the reconciliation; the
   stub has none).
   `POST /orgs/{orgId}/billing/checkout` (owner) takes a public plan (a hidden plan `404`, the current one
   `409 plan_current`) and `interval` (`month` or `year`, default `year`; ignored for a pass). With the stub, and with
   Paddle for a plan Paddle has no price for (a `contact` plan such as Enterprise), it answers `requested` and records a
   **plan request** with an optional message: the operator is emailed (the platform's support address, else every
   platform admin), the request is listed on the admin overview and the org's admin page, and the billing page says
   "You asked for … on …" until the plan changes. An org has one open request; asking for another plan replaces it. A
   platform admin can close it with a reason (`POST /admin/plan-requests/{requestId}/close`, E-25), which the owner
   sees for 30 days or until asking again. With the stub `POST /orgs/{orgId}/billing/portal` answers
   `409 portal_unavailable` and "Manage billing" is hidden (C-43). `POST /webhooks/billing/{provider}` answers
   `400 unsupported_provider` for a provider that is not in use; the stub accepts webhooks signed with
   `BOQLET_BILLING_STUB_SECRET` (`Boqlet-Signature`, at most five minutes old) and refuses every webhook without a
   secret. Refused webhooks are audited and counted on the admin health page (`billingWebhookFailures`); events a
   provider sends that boqlet doesn't act on are answered 200 and audited `billing.webhook_ignored`. The platform admin
   changing the plan of an org that pays through the provider cancels its provider subscription at once (the org moves
   to manual billing). The frontend only calls checkout and portal and goes to the returned URL.
9. **Screens.** `/{org}/settings/billing` (owner): current plan and status (and the billing period with Paddle), every
   enforced limit with its usage and unit, a Yearly/Monthly switch (Yearly first), each plan's card with the chosen
   period's price and the other beside it, a pass's days, description and the "Recommended" mark (its Choose is the
   page's one primary button), "Change plan" (Choose, Buy pass, or Contact us for a `contact` plan), "Manage billing"
   when the provider has a portal for the org, a notice when back from a payment (`?checkout=success`) or a plan
   changed in place (`?checkout=changed`; the page reads the plan again for a minute), who uses no seat.
   `/checkout` (Paddle's default payment link, [below](#paddle-payments)). `/{org}/settings/usage` (owner, admin): any month's processing minutes by project, kind and member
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
- AC2 Switching the provider from manual to a real adapter needs no frontend change: `BOQLET_BILLING_PROVIDER=paddle`
  and its variables; the billing page follows `Subscription.checkout` and `.portal`.
- AC3 A webhook with an invalid signature is rejected and audited (`tests/scenarios/billing.test.ts`).
- AC4 Usage minutes on the usage page equal the sum of the month's job durations.

## Paddle payments

`PaddlePaymentProvider` (`services/api/.../billing`) connects Paddle Billing (API v2) as **merchant of record**: Paddle
sells to the customer, charges VAT and sales tax, sends invoices and receipts, and hosts the checkout and the customer
portal. boqlet keeps the plan, its limits, trials and passes; Paddle only tells it what the customer paid for.

- **Checkout.** `POST /orgs/{orgId}/billing/checkout` makes a Paddle transaction for the plan's price
  (`BOQLET_PADDLE_PRICES`) with `custom_data` `{orgId, planId, interval, userId}` for the org's Paddle customer (found by
  the owner's email, else created, then kept in `billing_accounts`), and answers `redirect` to
  `{BOQLET_APP_URL}/checkout?_ptxn=<transaction>&return=<billing page>`. That page (`apps/app/app/(public)/checkout`)
  loads Paddle.js v2 from `cdn.paddle.com` with the page's CSP nonce, sets the sandbox when configured, initialises it
  with the client-side token, and Paddle.js opens the checkout for `_ptxn`; a completed checkout goes back to the
  billing page with `?checkout=success`, a closed one without. An org with a running Paddle subscription changes it in
  place instead (`PATCH /subscriptions/{id}`, the new price, `prorated_immediately`) and goes back with
  `?checkout=changed`. Paddle refusing or unreachable is `502 billing_provider_error` (logged with Paddle's error code,
  never the key or a body).
- **Webhooks** at `https://<host>/api/v1/webhooks/billing/paddle`. `Paddle-Signature: ts=…;h1=…` is checked as the HMAC-SHA256
  of `ts:raw body` with `BOQLET_PADDLE_WEBHOOK_SECRET` (constant time, any `h1`, at most five minutes old). Subscription
  events map by the subscription's status: `active`/`trialing` → `subscription.activated` (created, activated,
  resumed) or `.changed` (updated, with the plan from the price and the period end), `past_due` → `.past_due`,
  `paused`/`canceled` → `.cancelled` (the default plan). `transaction.completed` for a pass's price → `pass.purchased`
  (once per transaction). The org comes from `custom_data.orgId` (else the subscription's stored org); an unknown org or
  a price not in `BOQLET_PADDLE_PRICES` is refused (`400 invalid_event`, audited) so Paddle retries while the operator
  fixes it. Other events, and a subscription's own payments, are answered 200 and audited `billing.webhook_ignored`.
  An event older than the last one applied for the subscription, or a lapse of a subscription the org no longer pays
  with (or after the platform admin moved it to manual billing), is recorded and changes nothing.
- **Portal.** "Manage billing" opens a Paddle customer-portal session (`POST /customers/{id}/portal-sessions`, the
  general overview) once the org has a Paddle customer: cards, invoices, cancelling.
- **Cancel.** When the platform admin sets the plan of an org that pays through Paddle, its subscription is cancelled
  at once (`effective_from: immediately`).
- **Reconciliation.** A webhook Paddle never delivered (or gave up retrying) is repaired by `BillingSync`, every
  `BOQLET_PADDLE_SYNC_POLL_MS` (6 h; first run 10 minutes after start), once across instances (an advisory lock), only
  with Paddle. It asks about each org whose `billing_accounts` row has a subscription not `canceled`, or a customer or
  subscription that changed in the last 30 days (a checkout touches it): `GET /subscriptions/{id}`, and when there is no
  subscription or it is canceled, the org's newest running one under its customer (`GET /subscriptions?customer_id=…`,
  only one whose `custom_data.orgId` is the org). The answer is mapped as the webhook is (status, price → plan and
  period, `current_billing_period.ends_at`; a `scheduled_change` waits until Paddle carries it out) with `updated_at` as
  the event's time and id `sync:<subscription>@<updated_at>`, and applied through the webhook's path only when
  `updated_at` is after the last event applied for the org; the same or an older state changes and records nothing.
  One org per half second (Paddle allows about 240 requests a minute), each in its own transaction: an org Paddle
  refuses or whose answer isn't understood (an unknown price) is logged (never the key) and the next goes on. Outcomes
  count in `boqlet.billing.sync` by `outcome` (`applied`, `unchanged`, `none`, `refused`, `failed`).

**Settings.** Read at start (API) or per request (app). With `BOQLET_BILLING_PROVIDER=paddle` and a required one missing
or malformed, the API refuses to start and names it (never its value).

| Variable | Where | Default | Purpose |
|---|---|---|---|
| `BOQLET_BILLING_PROVIDER` | api | `stub` | `paddle` turns Paddle on |
| `BOQLET_PADDLE_API_KEY` | api | none (required with paddle) | Paddle API key (Developer tools › Authentication), sent only as the bearer token |
| `BOQLET_PADDLE_WEBHOOK_SECRET` | api | none (required with paddle) | the notification destination's secret key, for `Paddle-Signature` |
| `BOQLET_PADDLE_ENVIRONMENT` | api, app | none (required with paddle) | `sandbox` (`sandbox-api.paddle.com`) or `production` (`api.paddle.com`); the app also takes it from the token's prefix |
| `BOQLET_PADDLE_PRICES` | api | none (required with paddle) | `planId:interval=pri_…` per subscription plan and period, `planId=pri_…` for a pass, comma-separated, e.g. `solo:month=pri_01…,solo:year=pri_01…,studio:month=…,studio:year=…,team:month=…,team:year=…,project-pass=pri_01…` |
| `BOQLET_PADDLE_DISCOUNTS` | api | none (no discounts) | DEC-437: the discounts a platform admin may give an org, `name=dsc_…`, comma-separated, e.g. `western-balkans=dsc_01…`; a malformed list stops the start |
| `BOQLET_PADDLE_CLIENT_TOKEN` | app | none (checkout page off) | client-side token for Paddle.js (`test_…` / `live_…`); unset, `/checkout` says payment isn't set up and the CSP allows no Paddle origin |
| `BOQLET_APP_URL` | api | (already set) | the origin `/checkout` is on |
| `BOQLET_PADDLE_SYNC_POLL_MS` | api | `21600000` (6 h) | how often the reconciliation reads subscriptions back from Paddle |

On the pilot these come from `pilot.env` as `BILLING_PROVIDER`, `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`,
`PADDLE_ENVIRONMENT`, `PADDLE_PRICES`, `PADDLE_DISCOUNTS` and `PADDLE_CLIENT_TOKEN` (`ops/pilot/compose.yaml`).

**Regional discounts** (DEC-437). Everyone sees and is charged the one price list; there are no per-country prices. A
regional level (the Western Balkans, −50 %) is a **discount a platform admin gives an org** after checking its
eligibility (company ID and invoice address): Admin console › Organisations › the org › ⋯ › Set billing discount, with a
reason (audited, `org.billing_discount_set`). The name must be one `BOQLET_PADDLE_DISCOUNTS` offers; with manual billing
(the stub) there are none and the org is invoiced at the agreed amount. With Paddle, every new transaction of the org
carries the discount (`discount_id`), and setting or removing it on an org with a running subscription changes that
subscription from its next billing period (`PATCH /subscriptions/{id}` with `discount`; Paddle refusing is `502` and
nothing changes). A plan change keeps the subscription's discount. There is no code to type or pass on. The site's
pricing page says "Firms in the Western Balkans: ask us about regional pricing" with a link to the contact form.

**CSP.** On `/checkout` only, and only with a client-side token, the policy adds `https://cdn.paddle.com` to `script-src`
and `style-src`, `frame-src https://buy.paddle.com https://sandbox-buy.paddle.com`, and `https://*.paddle.com` to
`connect-src` and `img-src` (`PADDLE_ORIGINS`, `apps/app/src/lib/paddle.ts`). Paddle publishes no CSP list; this is the
commonly documented set: check the browser's CSP reports (`/csp-report`) in the sandbox before enforcing.

**Operator setup** (sandbox first at sandbox-vendors.paddle.com, then the same in the live account):

1. **Products and prices.** One product per paid plan (Solo, Studio, Team, Project Pass). Solo, Studio and Team each get a
   monthly and a yearly recurring price (billing cycle 1 month / 1 year) at the amounts in the plan table; Project Pass a
   one-time price, each with the tax category Paddle offers for software (SaaS). No per-country price overrides (DEC-437).
   **Regional discount**: Catalog › Discounts, one per level, e.g. "Western Balkans": percentage 50 %, **recurring with no
   end** (renewals keep it), **not restricted** to prices (an upgrade keeps it), no code needed; its id (`dsc_…`) goes into
   `BOQLET_PADDLE_DISCOUNTS` as `western-balkans=dsc_…`.
2. **`BOQLET_PADDLE_PRICES`**: the price ids (`pri_…`) by plan and period, as above.
3. **Default payment link** (Checkout › Checkout settings): `https://<host>/checkout`, and the domain approved
   (production only; the sandbox needs no approval).
4. **Notification destination** (Developer tools › Notifications): URL `https://<host>/api/v1/webhooks/billing/paddle`,
   with the events `subscription.created`, `subscription.activated`, `subscription.updated`, `subscription.past_due`,
   `subscription.paused`, `subscription.resumed`, `subscription.canceled` and `transaction.completed`; its secret key is
   `BOQLET_PADDLE_WEBHOOK_SECRET`.
5. **API key** with write access to customers, transactions, subscriptions and customer portal sessions:
   `BOQLET_PADDLE_API_KEY`. **Client-side token**: `BOQLET_PADDLE_CLIENT_TOKEN`.
6. Set `BOQLET_PADDLE_ENVIRONMENT` and `BOQLET_BILLING_PROVIDER=paddle`, deploy, and check the API started.
7. **Sandbox test.** As a new org's owner choose Studio yearly: `/checkout` opens Paddle's checkout; pay with a test card
   from Paddle's sandbox documentation; the billing page says thanks and shows Studio, Billed yearly,
   and "Manage billing". Then switch to Solo monthly (prorated in place), buy a pass on another org, cancel in the
   portal (the org drops to Free at the period end Paddle sets), and replay an event from Paddle's notification log
   (no change). Paddle's webhook simulator also sends single events. Refused webhooks show on the admin health page.

