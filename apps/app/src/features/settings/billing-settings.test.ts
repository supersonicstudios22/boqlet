import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkoutNotice, LISTED, planLimit, priceKind, shownPrices } from "./billing-settings";

/** Review C-43: the plan cards list every limit the API enforces, and the free plan says "Free". */
const catalogue = readFileSync(path.resolve(__dirname, "../../../../../services/api/src/main/java/com/boqlet/api/billing/EntitlementCatalogue.java"), "utf8");
const keysIn = (block: RegExp) => [...catalogue.match(block)![1]!.matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);

describe("billing settings", () => {
  it("lists the catalogue's core limits, in its order (13)", () => {
    const numbers = keysIn(/new String\[\] \{([^}]*)\}\) \{\s*core\.put\(key, EntitlementType\.NUMBER\)/);
    const switches = keysIn(/new String\[\] \{([^}]*)\}\) \{\s*core\.put\(key, EntitlementType\.BOOLEAN\)/);
    expect([...LISTED]).toEqual([...numbers, ...switches]);
    expect(LISTED).toHaveLength(13);
  });

  it("reads an unset switch as off and an unset number as no limit, as the API enforces them (G-008)", () => {
    // Free's entitlements don't set the D-20 seat switches: the card must say "No", not "No limit".
    expect(planLimit("viewerSeatsFree", undefined)).toBe(false);
    expect(planLimit("approverSeatsFree", undefined)).toBe(false);
    expect(planLimit("approvalWorkflow", undefined)).toBe(false);
    expect(planLimit("viewerSeatsFree", true)).toBe(true);
    expect(planLimit("approverSeatsFree", false)).toBe(false);
    expect(planLimit("seats", undefined)).toBeNull();
    expect(planLimit("seats", 2)).toBe(2);
    expect(planLimit("processingMinutesPerMonth", 0)).toBe(0);
  });

  it("says Free for a price of 0 or the default plan without a price, and Price on request otherwise", () => {
    expect(priceKind({ default: true })).toBe("free");
    expect(priceKind({ price: { amount: 0, currency: "EUR", period: "month" } })).toBe("free");
    expect(priceKind({ price: { amount: 49, currency: "EUR", period: "month" }, default: true })).toBe("price");
    expect(priceKind({})).toBe("onRequest");
  });

  it("leads with the chosen period's price and shows the other beside it; a pass or a single price shows alone", () => {
    const month = { amount: 199, currency: "EUR", period: "month" as const };
    const year = { amount: 1990, currency: "EUR", period: "year" as const };
    expect(shownPrices({ price: month, annualPrice: year }, "year")).toEqual({ main: year, other: month });
    expect(shownPrices({ price: month, annualPrice: year }, "month")).toEqual({ main: month, other: year });
    expect(shownPrices({ price: month }, "year")).toEqual({ main: month });
    expect(shownPrices({ annualPrice: year }, "month")).toEqual({ main: year });
    const once = { amount: 249, currency: "EUR", period: "once" as const };
    expect(shownPrices({ price: once }, "year")).toEqual({ main: once });
    expect(shownPrices({}, "year")).toEqual({ main: undefined });
  });

  it("reads the notice the checkout comes back with, and nothing else", () => {
    expect(checkoutNotice("?checkout=success")).toBe("success");
    expect(checkoutNotice("?x=1&checkout=changed")).toBe("changed");
    expect(checkoutNotice("?checkout=other")).toBeNull();
    expect(checkoutNotice("")).toBeNull();
  });
});
