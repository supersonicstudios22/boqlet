import { describe, expect, it } from "vitest";
import { client } from "../support/env";

describe("billing: GET /plans", () => {
  it("is public and lists the plans of docs/product/plans-and-limits.md in the contract's shape", async () => {
    const { data, response } = await client(null).GET("/plans");
    expect(response.status).toBe(200);
    // The tiers of V65 (Professional is retired, hidden).
    expect(data!.map((p) => p.id)).toEqual(["free", "solo", "studio", "team", "project-pass", "enterprise"]);
    const free = data!.find((p) => p.id === "free")!;
    // Free is one person with one org (P57).
    expect(free.entitlements).toMatchObject({ seats: 1, ownedOrgsPerUser: 1, activeProjects: 1, approvalWorkflow: false, exportWatermark: true });
    expect(typeof free.description).toBe("string");
    expect(free).toMatchObject({ default: true, kind: "subscription" });
    // A price per month and per year, one plan recommended, a pass paid once, a plan to ask for without a price.
    const studio = data!.find((p) => p.id === "studio")!;
    expect(studio).toMatchObject({ recommended: true, kind: "subscription", price: { amount: 199, period: "month" }, annualPrice: { amount: 1990, period: "year" } });
    expect(data!.filter((p) => p.recommended).map((p) => p.id)).toEqual(["studio"]);
    expect(data!.find((p) => p.id === "project-pass")).toMatchObject({ kind: "pass", passDays: 60, price: { amount: 249, period: "once" } });
    const enterprise = data!.find((p) => p.id === "enterprise")!;
    expect(enterprise.kind).toBe("contact");
    expect(enterprise.price).toBeUndefined();
  });
});
