import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LISTED, priceKind } from "./billing-settings";

/** Review C-43: the plan cards list every limit the API enforces, and the free plan says "Free". */
const catalogue = readFileSync(path.resolve(__dirname, "../../../../../services/api/src/main/java/com/boqlet/api/billing/EntitlementCatalogue.java"), "utf8");
const keysIn = (block: RegExp) => [...catalogue.match(block)![1]!.matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);

describe("billing settings", () => {
  it("lists the catalogue's core limits, in its order (11)", () => {
    const numbers = keysIn(/new String\[\] \{([^}]*)\}\) \{\s*core\.put\(key, EntitlementType\.NUMBER\)/);
    const switches = keysIn(/new String\[\] \{([^}]*)\}\) \{\s*core\.put\(key, EntitlementType\.BOOLEAN\)/);
    expect([...LISTED]).toEqual([...numbers, ...switches]);
    expect(LISTED).toHaveLength(11);
  });

  it("says Free for a price of 0 or the default plan without a price, and Price on request otherwise", () => {
    expect(priceKind({ default: true })).toBe("free");
    expect(priceKind({ price: { amount: 0, currency: "EUR", period: "month" } })).toBe("free");
    expect(priceKind({ price: { amount: 49, currency: "EUR", period: "month" }, default: true })).toBe("price");
    expect(priceKind({})).toBe("onRequest");
  });
});
