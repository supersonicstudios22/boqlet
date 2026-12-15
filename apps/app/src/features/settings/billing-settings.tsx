"use client";

import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Field } from "@/components/field";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { HelpLink, SupportLine } from "@/features/help/support";
import { freeSeatRoles, useBilling, useCheckout, useEntitlements, usePortal, type Plan } from "@/api/hooks/billing";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { StatusTag } from "@/components/ui/status-tag";
import { Panel } from "@/components/ui/panel";
import { PageActions } from "@/components/shell/page-chrome";
import { useOrg } from "@/features/orgs/org-context";
import { cn } from "@/lib/utils";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";

/** The limits shown with usage bars, in this order (05-plans-and-limits.md). */
const METERED = ["seats", "activeProjects", "processingMinutesPerMonth"] as const;
const USAGE_OF: Record<(typeof METERED)[number], "seats" | "activeProjects" | "processingMinutesThisMonth"> = {
  seats: "seats",
  activeProjects: "activeProjects",
  processingMinutesPerMonth: "processingMinutesThisMonth",
};
/**
 * Every limit the API enforces, as the plan cards list them (review C-43): the core keys of
 * `EntitlementCatalogue.java`, in its order (`billing-settings.test.ts` checks the two agree).
 */
const NUMBERS = [
  "seats", "activeProjects", "ownedOrgsPerUser", "maxModelVersionMb", "maxModelsPerBoq", "processingMinutesPerMonth",
  "libraryOrgPresets", "auditLogRetentionDays",
] as const;
/** The catalogue's boolean keys (features and the D-20 seat switches). */
const SWITCHES = ["shareLinks", "approvalWorkflow", "exportWatermark", "viewerSeatsFree", "approverSeatsFree"] as const;
export const LISTED = [...NUMBERS, ...SWITCHES] as const;
const IS_SWITCH: ReadonlySet<string> = new Set(SWITCHES);

/**
 * A plan's value for a listed key as the API enforces it (review G-008): an unset switch is off
 * (`EntitlementService` reads it with `asBoolean(false)`), an unset number has no limit (`null`).
 */
export function planLimit(key: string, v: unknown): boolean | number | null {
  if (IS_SWITCH.has(key)) return v === true;
  return typeof v === "number" ? v : null;
}

/** A plan's price in words: its price, "Free" for a price of 0 or for the default plan without one (C-43). */
export function priceKind(p: Pick<Plan, "price" | "default">): "price" | "free" | "onRequest" {
  if (p.price) return p.price.amount === 0 ? "free" : "price";
  return p.default ? "free" : "onRequest";
}

/** `?checkout=success` (back from Paddle's checkout) or `?checkout=changed` (a plan changed in place), else null. */
export function checkoutNotice(search: string = typeof window === "undefined" ? "" : window.location.search): "success" | "changed" | null {
  const returned = new URLSearchParams(search).get("checkout");
  return returned === "success" || returned === "changed" ? returned : null;
}

/**
 * The price a plan card leads with for the chosen billing period, and the other one beside it: per year (with the
 * monthly price as the other) or per month (with the yearly one); a pass's one payment; a plan with one price shows it.
 */
export function shownPrices(p: Pick<Plan, "price" | "annualPrice">, period: "month" | "year"): { main?: Plan["price"]; other?: Plan["price"] } {
  if (p.price?.period === "once" || !p.annualPrice) return { main: p.price };
  if (!p.price) return { main: p.annualPrice };
  return period === "year" ? { main: p.annualPrice, other: p.price } : { main: p.price, other: p.annualPrice };
}

/** S23 (owner): current plan, status, limits with usage, change plan (checkout), manage billing (portal). F14. */
export function BillingSettings() {
  const t = useTranslations("settings.billing");
  const format = useFormatter();
  const message = useErrorMessage();
  const { org, can } = useOrg();
  // Back from Paddle's checkout (`/checkout`) or a plan change in place: a notice, and the plan is read again until it shows.
  // (Read once from the address; the page shows nothing of it before the billing record has loaded.)
  const [notice] = useState(checkoutNotice);
  const billing = useBilling(org.id, { enabled: can("manageBilling"), awaiting: notice !== null });
  // A subscription plan is paid per year unless the owner picks month (the default the API takes too).
  const [period, setPeriod] = useState<"month" | "year">("year");
  const entitlements = useEntitlements(org.id);
  const checkout = useCheckout(org.id);
  const portal = usePortal(org.id);

  if (!can("manageBilling")) return <p className="text-muted-foreground">{t("ownerOnly")}</p>;
  if (billing.isError) return <InlineError error={billing.error} onRetry={() => billing.refetch()} />;
  if (!billing.data || !entitlements.data) return <LoadingLines />;
  const current = billing.data.plans?.find((p) => p.id === billing.data.planId);
  const limits = entitlements.data.limits as Record<string, number | boolean | undefined>;
  const usage = entitlements.data.usage as Record<string, number | undefined>;
  const free = freeSeatRoles(limits);
  const here = () => {
    // Without an earlier notice in the address, so the one that comes back is the only one.
    const url = new URL(window.location.href);
    url.searchParams.delete("checkout");
    return url.toString();
  };
  const yearly = (billing.data.plans ?? []).some((p) => p.annualPrice && p.kind !== "pass");
  const money = (price: NonNullable<Plan["price"]>) =>
    t("price", { amount: format.number(price.amount, { style: "currency", currency: price.currency }), period: price.period });
  const value = (key: string, raw: unknown) => {
    const v = planLimit(key, raw);
    return typeof v === "boolean" ? (v ? t("yes") : t("no")) : typeof v === "number" ? t(`units.${key}`, { n: format.number(v) }) : t("unlimited");
  };

  return (
    <div className="flex max-w-4xl flex-col gap-4" data-testid="billing-settings" data-plan={billing.data.planId}>
      {/* Review C-44, D-15: only a payment provider with a customer portal has one to open; in the top bar (P64). */}
      {billing.data.portal && (
        <PageActions>
          <Button variant="outline" onClick={() => portal.mutate(here())} loading={portal.isPending} data-testid="billing-portal">
            {t("manage")}
          </Button>
        </PageActions>
      )}
      <Panel
        title={t("plan", { name: current?.name ?? billing.data.planId })}
        end={<StatusTag kind="quiet">{t(`status.${billing.data.status}`)}</StatusTag>}
        bodyClassName="flex flex-wrap items-baseline gap-x-6 gap-y-1 px-3 py-2"
      >
        <HelpLink section="billing" />
        {/* Review D-16: a trial or pass ends, and the org drops to the fallback plan. */}
        {billing.data.endsAt && billing.data.fallbackPlanId && (
          <span className="text-muted-foreground" data-testid="plan-ends">
            {t(billing.data.status === "trialing" ? "trialEnds" : "passEnds", {
              date: format.dateTime(new Date(billing.data.endsAt), { dateStyle: "medium", timeZone: "UTC" }),
              plan: billing.data.plans?.find((p) => p.id === billing.data.fallbackPlanId)?.name ?? billing.data.fallbackPlanId,
            })}
          </span>
        )}
        {billing.data.currentPeriodEnd && <span className="text-muted-foreground">{t("renews", { date: format.dateTime(new Date(billing.data.currentPeriodEnd), { dateStyle: "medium" }) })}</span>}
        {billing.data.interval && (
          <span className="text-muted-foreground" data-testid="billing-interval">
            {t("billedEvery", { period: billing.data.interval })}
          </span>
        )}
        {/* Review D-18: the platform admin published newer terms of this plan for the org's next renewal. */}
        {billing.data.nextPlanVersion && (
          <span className="text-muted-foreground" data-testid="plan-next-terms">
            {t("nextTerms")}
          </span>
        )}
      </Panel>

      {notice && (
        <p role="status" className="max-w-2xl" data-testid="checkout-notice" data-notice={notice}>
          {t(notice === "success" ? "checkoutSuccess" : "checkoutChanged")}
        </p>
      )}

      <Panel title={t("limits")} bodyClassName="flex flex-col gap-3">
        <dl className="grid max-w-2xl gap-2">
          {METERED.map((key) => {
            const max = limits[key];
            const used = usage[USAGE_OF[key]] ?? 0;
            const share = typeof max === "number" && max > 0 ? Math.min(1, used / max) : 0;
            return (
              <div key={key} className="grid grid-cols-[12rem_1fr_auto] items-center gap-3" data-testid={`limit-${key}`} data-used={used} data-max={typeof max === "number" ? max : ""}>
                <dt>{t(`limitNames.${key}`)}</dt>
                <dd className="h-1.5 bg-control" aria-hidden>
                  <div className={cn("h-1.5", share >= 1 ? "bg-attention" : "bg-[var(--link)]")} style={{ width: `${share * 100}%` }} />
                </dd>
                <dd className="font-mono text-data whitespace-nowrap">
                  {typeof max === "number" ? t(`usedOf.${key}`, { used: format.number(used), max: format.number(max) }) : t(`usedUnlimited.${key}`, { used: format.number(used) })}
                </dd>
              </div>
            );
          })}
        </dl>
        {/* Review D-20: on this plan viewers and/or approvers use no seat. */}
        {free && (
          <p className="max-w-2xl text-muted-foreground" data-testid="free-seat-roles" data-roles={free}>
            {t("freeSeats", { roles: free })}
          </p>
        )}
      </Panel>

      <Panel
        title={t("change")}
        end={
          yearly ? (
            <div role="group" aria-label={t("periodLabel")} className="flex gap-1" data-testid="billing-period">
              {(["year", "month"] as const).map((value) => (
                <Button key={value} size="sm" variant="outline" aria-pressed={period === value} onClick={() => setPeriod(value)} data-testid={`billing-period-${value}`}>
                  {t(value === "year" ? "periodYear" : "periodMonth")}
                </Button>
              ))}
            </div>
          ) : undefined
        }
        bodyClassName="flex flex-col gap-3"
      >
        {/*
          P69: one plan per row, as wide as the page (13 limits in a 200 px card were too dense to read): the name,
          the price, what it is for and its action on the left; its limits and features in two labelled groups.
        */}
        <ul className="flex flex-col gap-3">
          {(billing.data.plans ?? []).map((p: Plan) => {
            const isCurrent = p.id === billing.data.planId;
            const e = p.entitlements as Record<string, unknown>;
            const prices = shownPrices(p, period);
            // Enterprise and other plans without a self-serve price are asked for, whatever the provider.
            const ask = !billing.data.checkout || p.kind === "contact";
            const group = (label: string, keys: readonly string[]) => (
              <div className="flex min-w-0 flex-col gap-2">
                <h4 className="label-caps text-muted-foreground">{label}</h4>
                <dl className="flex flex-col">
                  {keys.map((key) => {
                    const off = planLimit(key, e[key]) === false;
                    return (
                      <div key={key} className="flex items-baseline justify-between gap-4 border-b border-border py-1.5 last:border-b-0" data-testid={`plan-limit-${key}`}>
                        <dt className="min-w-0 text-muted-foreground">{t(`limitNames.${key}`)}</dt>
                        <dd className={cn("font-mono text-data whitespace-nowrap text-right", off ? "text-muted-foreground" : "text-foreground-strong")}>{value(key, e[key])}</dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
            );
            return (
              <li
                key={p.id}
                className={cn(
                  "grid gap-x-8 gap-y-5 rounded-[var(--radius)] border border-border bg-background p-5 md:grid-cols-[minmax(12rem,15rem)_1fr]",
                  isCurrent && "border-[var(--link)] shadow-[inset_3px_0_0_var(--link)]",
                  p.recommended && !isCurrent && "border-foreground",
                )}
                data-testid="plan-card"
                data-plan={p.id}
                data-recommended={p.recommended ? "" : undefined}
              >
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-title font-semibold text-foreground-strong">{p.name}</h3>
                      {p.recommended && (
                        <StatusTag kind="confirmed" data-testid="plan-recommended">
                          {t("recommended")}
                        </StatusTag>
                      )}
                    </div>
                    {/* The price as the platform admin set it, in the platform currency (P57); what is charged is the payment provider's price. */}
                    <p className="font-mono text-foreground-strong" data-testid="plan-price">
                      {priceKind({ ...p, price: prices.main }) === "price" ? money(prices.main!) : priceKind({ ...p, price: prices.main }) === "free" ? t("free") : t("noPrice")}
                    </p>
                    {prices.other && (
                      <p className="font-mono text-muted-foreground" data-testid="plan-price-other">
                        {t("orPrice", { price: money(prices.other) })}
                      </p>
                    )}
                    {p.kind === "pass" && p.passDays && <p className="text-muted-foreground" data-testid="plan-pass-days">{t("passDays", { days: p.passDays })}</p>}
                  </div>
                  {p.description && <p className="text-muted-foreground">{p.description}</p>}
                  {/* Review C-53: one primary per screen: the recommended plan's Choose; every other is secondary. */}
                  {/* The plan the firm is on has a label, not an action that is off (QA BUG-126). */}
                  <div className="mt-auto pt-1">
                    {isCurrent ? (
                      <StatusTag kind="working" data-testid="current-plan">
                        {t("current")}
                      </StatusTag>
                    ) : !ask ? (
                      <Button
                        variant={p.recommended ? "default" : "outline"}
                        disabled={checkout.isPending}
                        loading={checkout.isPending && checkout.variables?.planId === p.id}
                        onClick={() => checkout.mutate({ planId: p.id, returnUrl: here(), ...(p.kind === "pass" ? {} : { interval: period }) })}
                        data-testid="choose-plan"
                      >
                        {t(p.kind === "pass" ? "buyPass" : "choose")}
                      </Button>
                    ) : (
                      <RequestPlan
                        plan={p}
                        contact={p.kind === "contact"}
                        requested={billing.data.request?.planId === p.id}
                        pending={checkout.isPending}
                        onRequest={(message) => checkout.mutateAsync({ planId: p.id, returnUrl: here(), message })}
                      />
                    )}
                  </div>
                </div>
                <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
                  {group(t("limits"), NUMBERS)}
                  {group(t("features"), SWITCHES)}
                </div>
              </li>
            );
          })}
        </ul>
        {/* Review D-19: the open request stays visible until the boqlet team changes the plan. */}
        {billing.data.request && (
          <div className="flex flex-col gap-1" role="status" id="plan-requested" data-testid="plan-requested" data-plan={billing.data.request.planId}>
            <p>
              {t("requested", {
                plan: billing.data.plans?.find((p) => p.id === billing.data.request!.planId)?.name ?? billing.data.request.planId,
                date: format.dateTime(new Date(billing.data.request.requestedAt), { dateStyle: "medium" }),
              })}
            </p>
            <SupportLine className="text-muted-foreground" />
          </div>
        )}
        {/* Review E-25: a request the boqlet team closed says why, until the owner asks again (30 days). */}
        {!billing.data.request && billing.data.closedRequest && (
          <div className="flex flex-col gap-1" role="status" data-testid="plan-request-closed" data-plan={billing.data.closedRequest.planId}>
            <p>
              {t("requestClosed", {
                plan: billing.data.plans?.find((p) => p.id === billing.data.closedRequest!.planId)?.name ?? billing.data.closedRequest.planId,
                date: format.dateTime(new Date(billing.data.closedRequest.closedAt), { dateStyle: "medium" }),
              })}
            </p>
            <p className="whitespace-pre-wrap break-words border-l-2 border-border pl-3" data-testid="plan-request-closed-reason">
              {billing.data.closedRequest.reason}
            </p>
            <p className="text-muted-foreground">{t("requestClosedAgain")}</p>
          </div>
        )}
        {(checkout.isError || portal.isError) && (
          <div className="flex flex-col gap-1">
            <p role="alert" className="text-error">
              {message(checkout.error ?? portal.error)}
            </p>
            {/* Review D-11: "contact us" says where. */}
            <SupportLine className="text-muted-foreground" />
          </div>
        )}
      </Panel>
    </div>
  );
}

/**
 * Review D-19: without a checkout page (manual billing) a plan is asked for: an optional message for the
 * boqlet team, who are emailed and set the plan. Asking again for the plan already asked for changes nothing.
 */
function RequestPlan({ plan, contact = false, requested, pending, onRequest }: { plan: Plan; contact?: boolean; requested: boolean; pending: boolean; onRequest: (message: string) => Promise<unknown> }) {
  const t = useTranslations("settings.billing");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger render={<Button variant="outline" disabled={requested || pending} aria-describedby={requested ? "plan-requested" : undefined} data-testid="choose-plan" />}>
        {requested ? t("requestSent") : t(contact ? "contactUs" : "request")}
      </DialogTrigger>
      <DialogContent data-testid="request-plan-dialog">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await onRequest(message.trim());
              setOpen(false);
              setMessage("");
            } catch {
              // the page shows the error; the dialog stays open
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t(contact ? "contactTitle" : "requestTitle", { plan: plan.name })}</DialogTitle>
            <DialogDescription>{t(contact ? "contactBody" : "requestBody")}</DialogDescription>
          </DialogHeader>
          <Field id={`request-${plan.id}`} label={t("requestMessage")} hint={t("requestMessageHint")}>
            <Textarea
              id={`request-${plan.id}`}
              maxLength={2000}
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="rounded-[var(--radius)] border border-input bg-transparent px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="request-plan-message"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending} data-testid="request-plan-submit">
              {t("requestSend")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
