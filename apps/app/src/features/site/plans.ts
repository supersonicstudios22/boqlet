import type { Schemas } from "@ifc-boq/api";
import { serverApiGet } from "@/lib/server-api";
import type { OfferPlan } from "./seo";

type PlanPrice = Schemas["PlanPrice"];

/** A plan as `GET /plans` sends it: `kind`, `annualPrice`, `recommended` and `passDays` when the API sets them. */
export type SitePlan = Schemas["Plan"];

/** The public plans, in the admin's order, or null when the API can't be reached from the server. */
export function fetchPlans(): Promise<SitePlan[] | null> {
  return serverApiGet<SitePlan[]>("/plans", { revalidate: 300 });
}

export type PlanKind = "free" | "subscription" | "pass" | "contact";

/**
 * What a plan card offers: free, a subscription, a one-off pass, or a conversation (no self-serve price). The API's
 * `kind` decides; a plan without one (an older API) is read from its id and price.
 */
export function planKind(plan: SitePlan): PlanKind {
  if (plan.kind === "pass" || plan.kind === "contact") return plan.kind;
  if (plan.kind === "subscription") return plan.price || plan.annualPrice ? "subscription" : "free";
  if (plan.id === "project-pass") return "pass";
  if (plan.price && plan.price.amount > 0) return "subscription";
  if (plan.annualPrice && plan.annualPrice.amount > 0) return "subscription";
  return plan.default || plan.price?.amount === 0 ? "free" : "contact";
}

/** The plan's price per month and per year, as far as it has them. */
export function planPrices(plan: SitePlan): { month?: PlanPrice; year?: PlanPrice } {
  const month = plan.price?.period === "month" ? plan.price : undefined;
  const year = plan.annualPrice ?? (plan.price?.period === "year" ? plan.price : undefined);
  return { ...(month ? { month } : {}), ...(year ? { year } : {}) };
}

/** The highlighted plan: the one the API marks (it sends only `recommended: true`), or Studio while it marks none. */
export function isRecommended(plan: SitePlan, plans: SitePlan[]): boolean {
  return plans.some((p) => p.recommended === true) ? plan.recommended === true : plan.id === "studio";
}

/** The plans as schema.org offers (the landing page's structured data): every plan with a price. */
export function offersOf(plans: SitePlan[]): OfferPlan[] {
  return plans.flatMap((plan): OfferPlan[] => {
    const kind = planKind(plan);
    if (kind === "contact") return [];
    if (kind === "pass" && plan.price) return [{ name: plan.name, amount: plan.price.amount, currency: plan.price.currency, period: "once" }];
    const { month, year } = planPrices(plan);
    const price = month ?? year ?? (kind === "free" && plan.price ? plan.price : undefined);
    if (kind === "free") return [{ name: plan.name, amount: 0, currency: price?.currency ?? "EUR", period: "month" }];
    return price ? [{ name: plan.name, amount: price.amount, currency: price.currency, period: price.period }] : [];
  });
}
