# F14 Entitlements, usage and billing

> **Status (2026-11-30):** Partly built (manual billing). The billing page lists every enforced limit (the 13 core keys of `EntitlementCatalogue`, with units), the default plan without a price reads "Free", and "Manage billing" is hidden while billing is manual (review C-43, C-44); the seat and project quotas show beside the invite and the new-project form, disabled with the reason when full, and the limit dialog offers "Archive a project" for the project limit (C-44). Plans are configured by the platform admin (P57, F19 §9): name, description, price (shown, in the one platform currency), order, visibility, the default plan, and every key of `EntitlementCatalogue`; a change of the terms is a new version applied to the orgs on the plan now, at renewal or never (review D-18). The billing page shows each plan's price and description, and an org on a hidden plan (a custom deal the platform admin assigned) sees that plan's card with its terms, which no other org sees and nobody can choose (gap G-048). Plans, entitlements, limit checks with `402 limit_reached` (every limit covered by `tests/scenarios/limits.test.ts`), usage events (sample-project jobs with zero minutes, P54 Q62) and the usage page (12 months, per member, CSV; review D-22) are built (`services/api/src/main/java/com/boqlet/api/billing`).
> **Not built / differs** (also in [known limitations](../known-limitations.md)):
> - No real billing provider: checkout, portal and webhooks go through `PaymentProvider` (review D-15), whose only implementation is the stub. "Request this plan" (with an optional message) records a plan request for the boqlet team (`outcome: requested`), emails the operator and lists it in the admin console; the billing page shows it until the plan changes (review D-19) or a platform admin closes it, then the reason for 30 days or until the owner asks again (review E-25), there is no portal (`409 portal_unavailable`, "Manage billing" hidden), and signed stub webhooks change a subscription; refused webhooks are audited and counted on the admin health page (`billingWebhookFailures`).
> - Trials and passes are built (review D-16): the default plan's `trialPlanId`/`trialDays` start new orgs on a trial, the admin can give a plan until a date, and an hourly job drops the org to its fallback plan with notices 7 days and 1 day before ([plans and limits](../plans-and-limits.md#trial)). Trials set before V36 keep their date as a label until set again.
> - Downgrades are built (review D-17): after a plan change the projects beyond `activeProjects` are archived by the plan (`lockedByPlan`, read-only through the archived checks, nothing deleted), the least recently active first; the owner swaps which stay writable, a larger plan restores them, and a banner on every page says what to do; invitations over the seats are refused (TF-076). No grace period.
> - Seats by role are built (review D-20): a plan may let viewers and/or approvers use no seat (`viewerSeatsFree`, `approverSeatsFree`); the billing page says who uses no seat. The plans don't show a separate count of free seats, and an org admin or library editor always uses a seat.
> - Admin revenue is the configured prices per month of the orgs on a priced plan (review D-21), not money received.
> - Prices are shown only: nothing charges them (D7). Plan versions are built (review D-18): a change of a plan's terms is a new version that reaches the orgs on it now, at their renewal (a billing period end, which manual billing doesn't have) or never; an org keeps its version's limits and price until moved.

## Purpose

Public sign-up with a limited free plan. Paid plans through a payment provider the code doesn't
depend on (P08). Usage measured from day one.

## Design

```text
Plan (config) ──► Subscription (org) ──► Entitlements (effective limits) ──► checks in API
                         ▲                                                    │
   Billing adapter ──────┘  (webhook: plan changed, payment failed)           ▼
   (Paddle / Stripe / manual)                                          UsageEvent rows
```

- **Plans** are configuration (seeded table or config file): id, name, entitlements, public,
  default (the tier a new org starts on). The commercial model is undecided (P17), so a plan
  may limit seats, active projects, both, or neither; missing limits are unlimited.
  Placeholder values are in `docs/product/plans-and-limits.md`.
- **Subscription** per org: planId, status, trial, period end, provider refs, overrides.
- **Effective entitlements** = plan entitlements + overrides. `GET /orgs/{orgId}/entitlements`
  returns `{limits: {...}, usage: {...}, features: {...}}` for the UI.
- **Enforcement** happens in one backend service (`EntitlementService.check(org, limit, delta)`),
  called before: invite member, create project / unarchive, upload version, create run /
  preview, create preset, create a share link; modules register their own checks (pricing:
  send an offer request, invite vendors to a request). Failure → `402 limit_reached` (BR-60), and a `LimitEvent` row for the admin
  console (F19).
- **Usage events** are written by job completion (BR-62). Monthly processing minutes are
  aggregated from them.

## Billing adapter (provider-agnostic)

Interface the backend implements per provider:

| Operation | Purpose |
|---|---|
| `createCheckout(org, planId, returnUrl) → url` | Hosted checkout page of the provider |
| `createPortal(org, returnUrl) → url` | Hosted customer portal (cards, invoices, cancel) |
| `parseWebhook(request) → BillingEvent` | Verify signature; map to `subscription.activated`, `.changed`, `.past_due`, `.cancelled` |
| `syncSubscription(org)` | Pull current state (repair job) |

Also a `manual` provider for enterprise and pilots: an admin endpoint/CLI to set the plan.

**As built (review D-15):** `services/api/.../billing/PaymentProvider.java` with `checkoutUrl` (empty when the
provider has no hosted checkout: the choice becomes a plan request), `portalUrl`/`hasPortal`, `parseWebhook`
(over the raw body) and `cancel`; `StubPaymentProvider` is the only implementation (DEC-04). `syncSubscription`
is not built (no provider to pull from).

The frontend only calls `POST /orgs/{orgId}/billing/checkout` and `/portal`, and redirects to
the returned URL. It never loads provider SDKs except where the provider requires an overlay
checkout. In that case it sits behind a `BillingClient` adapter in the frontend too.

## Screens

- `/{org}/settings/billing` (owner): current plan, status, renewal date, limits with usage
  bars, "Change plan" (plan cards → checkout), "Manage billing" (portal).
- `/{org}/settings/usage` (owner, admin): a month's processing minutes (any month, the current
  one first) by project, by kind and by member (runs, line edits, saved versions), the last 12
  months as bars, seats, active projects, and the month per member as CSV (review D-22).
- **Limit prompt** (any screen): on `402`, a dialog says which limit, current/max, and offers
  "Upgrade" (owner) or "Ask your owner" (others).
- Free-plan banner when exports carry a watermark.

## API

`GET /plans`, `GET /orgs/{orgId}/entitlements`, `GET /orgs/{orgId}/usage`,
`GET /orgs/{orgId}/billing`, `POST /orgs/{orgId}/billing/checkout`,
`POST /orgs/{orgId}/billing/portal`, `POST /webhooks/billing/{provider}` (provider → backend).

## Acceptance criteria

- [ ] Every limit in the plans table is enforced at the listed actions, and returns `402` with the limit name (automated per limit).
- [ ] Switching the provider from `manual` to a real adapter needs no frontend change.
- [x] A webhook with an invalid signature is rejected and audited (review D-15, `billing.test.ts`).
- [ ] Usage minutes on the usage page equal the sum of job durations for the month (automated).
