import { describe, expect, it } from "vitest";
import { isRecommended, offersOf, planKind, planPrices, type SitePlan } from "./plans";
import { utmQuery } from "./site-page";

const plan = (p: Partial<SitePlan> & { id: string }): SitePlan => ({ name: p.id, entitlements: {}, ...p });
const eur = (amount: number, period: "month" | "year" | "once" = "month") => ({ amount, currency: "EUR", period });

describe("the pricing page's plans", () => {
  it("reads the plan's kind and prices from the contract, and the price alone from a plan without a kind", () => {
    expect(planKind(plan({ id: "solo", kind: "subscription", price: eur(79), annualPrice: eur(790, "year") }))).toBe("subscription");
    expect(planKind(plan({ id: "free", kind: "subscription", default: true }))).toBe("free");
    expect(planKind(plan({ id: "pass", kind: "pass", price: eur(249, "once"), passDays: 90 }))).toBe("pass");
    expect(planPrices(plan({ id: "pass", kind: "pass", price: eur(249, "once"), passDays: 90 }))).toEqual({});
    expect(planKind(plan({ id: "free", default: true }))).toBe("free");
    expect(planKind(plan({ id: "solo", price: eur(79) }))).toBe("subscription");
    expect(planKind(plan({ id: "enterprise" }))).toBe("contact");
    expect(planKind(plan({ id: "enterprise", kind: "contact", price: eur(1000) }))).toBe("contact");
    expect(planKind(plan({ id: "project-pass", price: eur(249) }))).toBe("pass");
    expect(planKind(plan({ id: "x", kind: "pass", price: eur(249) }))).toBe("pass");
    expect(planPrices(plan({ id: "s", price: eur(199), annualPrice: eur(1990, "year") }))).toEqual({ month: eur(199), year: eur(1990, "year") });
    expect(planPrices(plan({ id: "s", price: eur(1990, "year") }))).toEqual({ year: eur(1990, "year") });
  });

  it("highlights Studio, or the plan the API marks", () => {
    const plans = [plan({ id: "solo" }), plan({ id: "studio" })];
    expect(isRecommended(plans[1]!, plans)).toBe(true);
    // The API sends only `recommended: true`.
    const marked = [plan({ id: "solo", recommended: true }), plan({ id: "studio" })];
    expect(isRecommended(marked[0]!, marked)).toBe(true);
    expect(isRecommended(marked[1]!, marked)).toBe(false);
  });

  it("offers every plan with a price, not the ones you talk to us about", () => {
    expect(
      offersOf([
        plan({ id: "free", kind: "subscription", default: true }),
        plan({ id: "solo", kind: "subscription", price: eur(79), annualPrice: eur(790, "year") }),
        plan({ id: "enterprise", kind: "contact" }),
        plan({ id: "project-pass", kind: "pass", price: eur(249, "once"), passDays: 90 }),
      ]),
    ).toEqual([
      { name: "free", amount: 0, currency: "EUR", period: "month" },
      { name: "solo", amount: 79, currency: "EUR", period: "month" },
      { name: "project-pass", amount: 249, currency: "EUR", period: "once" },
    ]);
  });

  it("carries a visit's utm parameters on to sign-up, nothing else", () => {
    expect(utmQuery({ utm_source: "news", utm_campaign: ["a", "b"], ref: "x", utm_BAD: "y" })).toBe("?utm_source=news&utm_campaign=a");
    expect(utmQuery({})).toBe("");
  });
});
