import { beforeAll, describe, expect, it } from "vitest";
import { client } from "../support/env";
import { signUp, uniqueEmail, type TestUser } from "../support/users";
import { xlsxRows } from "../support/xlsx";
import { cents, centsOf, duplexBoq, pricing, setPricing, waitForJob, type Estimate, type PricedBoq } from "./pricing-support";

/**
 * D-60 (WP-D15): the pricing module's first slice. A firm rate list keyed by item code and unit; the Pricing tab's
 * estimate prices the run's lines from it (amounts per line, section totals, the total); the working workbook's Rate
 * column carries the rates. Off for an org (the plan entitlement `pricingModule`), every route is 404 and `GET /me`
 * doesn't list it. Needs the module on for the platform (pricing-support.ts).
 */

let owner: TestUser;
let fixture: PricedBoq;
let currency: string;

const estimate = async () => {
  const res = await pricing<Estimate>(owner, "GET", `/pricing/boqs/${fixture.boq.id}/estimate`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};
const rates = (body: unknown) => pricing<{ id: string; code: string }[]>(owner, "POST", `/pricing/orgs/${fixture.orgId}/rates/batch`, body);

beforeAll(async () => {
  owner = await signUp("Rates Owner", uniqueEmail("rates"));
  fixture = await duplexBoq(owner, "Rates");
  currency = (await client(owner.token).GET("/projects/{projectId}", { params: { path: { projectId: fixture.projectId } } })).data!.currency;
}, 300_000);

describe("the module off for an org", () => {
  it("answers 404 on every route and is not in GET /me", async () => {
    expect((await pricing(owner, "GET", `/pricing/orgs/${fixture.orgId}/rates`)).status).toBe(404);
    expect((await pricing(owner, "GET", `/pricing/boqs/${fixture.boq.id}/estimate`)).status).toBe(404);
    expect((await pricing(owner, "GET", `/pricing/orgs/${fixture.orgId}/settings`)).status).toBe(404);
    const me = (await client(owner.token).GET("/me")).data!;
    expect(((me.modules?.pricing as { orgs?: string[] } | undefined)?.orgs ?? []).includes(fixture.orgId)).toBe(false);
  });
});

describe("the rate list and the priced BoQ (D-60)", () => {
  beforeAll(async () => {
    await setPricing(fixture.orgId, true);
  });

  it("on: GET /me lists the org; the estimate has every line of the run, unpriced, with its item code", async () => {
    const me = (await client(owner.token).GET("/me")).data!;
    expect((me.modules?.pricing as { orgs: string[] }).orgs).toContain(fixture.orgId);
    const e = await estimate();
    expect(e.runId).toBe(fixture.run.id);
    expect(e.currency).toBe(currency);
    expect(e.canEdit).toBe(true);
    const included = fixture.lines.filter((l) => !l.excluded);
    expect(e.lines.map((l) => l.lineKey).sort()).toEqual(included.map((l) => l.key).sort());
    // Quantities are the run's, never measured again (BR-02).
    for (const l of e.lines) expect(l.quantity).toBe(included.find((r) => r.key === l.lineKey)!.quantity);
    expect(e.lines.every((l) => l.rate === null)).toBe(true);
    expect(e.totals.unpricedLines).toBe(e.lines.length);
    expect(e.totals.net).toBe("0.00");
    expect(e.lines.filter((l) => l.itemCode).length).toBeGreaterThan(e.lines.length / 2);
  });

  it("an entry prices every line with its code and unit; amounts, section totals and the total add up", async () => {
    const before = await estimate();
    const [first, second] = [...new Map(before.lines.filter((l) => l.itemCode && l.quantity).map((l) => [`${l.itemCode}|${l.unit}`, l])).values()];
    expect(first && second).toBeTruthy();
    const res = await rates({ upsert: [
      { code: first!.itemCode, unit: first!.unit, rate: "12.5", description: "Suite rate" },
      { code: second!.itemCode, unit: second!.unit, rate: "3,25", validFrom: "2020-01-01" },
    ] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.map((r) => r.code)).toEqual(expect.arrayContaining([first!.itemCode, second!.itemCode]));

    const e = await estimate();
    const priced = e.lines.filter((l) => l.rate !== null);
    const expected = e.lines.filter((l) => (l.itemCode === first!.itemCode && l.unit === first!.unit) || (l.itemCode === second!.itemCode && l.unit === second!.unit));
    expect(priced.map((l) => l.lineKey).sort()).toEqual(expected.map((l) => l.lineKey).sort());
    for (const l of priced) {
      expect(l.source?.kind).toBe("rateList");
      expect(l.rate).toBe(l.itemCode === first!.itemCode && l.unit === first!.unit ? "12.50" : "3.25");
      if (l.quantity !== null) expect(centsOf(l.amount!)).toBe(cents(l.rate!, l.quantity));
    }
    const total = priced.reduce((sum, l) => sum + (l.amount ? centsOf(l.amount) : 0), 0);
    expect(centsOf(e.totals.net)).toBe(total);
    expect(e.totals.unpricedLines).toBe(e.lines.length - priced.length);
    // The top-level sections' nets add up to the total.
    expect(e.sections.filter((s) => s.depth === 0).reduce((sum, s) => sum + centsOf(s.net), 0)).toBe(total);
  });

  it("a newer entry from a later date wins; one from the future is not in force yet", async () => {
    const e = await estimate();
    const line = e.lines.find((l) => l.rate === "3.25")!;
    expect((await rates({ upsert: [{ code: line.itemCode, unit: line.unit, rate: "4", validFrom: "2021-06-01" }] })).status).toBe(200);
    expect((await rates({ upsert: [{ code: line.itemCode, unit: line.unit, rate: "99", validFrom: "2999-01-01" }] })).status).toBe(200);
    expect((await estimate()).lines.find((l) => l.lineKey === line.lineKey)!.rate).toBe("4.00");
  });

  it("code, unit and date are unique together (409 rate_exists); a wrong rate is 400 and nothing is applied", async () => {
    const e = await estimate();
    const line = e.lines.find((l) => l.rate === "12.50")!;
    const clash = await rates({ upsert: [{ code: line.itemCode, unit: line.unit, rate: "1", validFrom: new Date().toISOString().slice(0, 10) }] });
    expect(clash.status).toBe(409);
    expect((clash.body as unknown as { code: string }).code).toBe("rate_exists");
    const wrong = await rates({ upsert: [{ code: "X-1", unit: "m2", rate: "-1" }] });
    expect(wrong.status).toBe(400);
    const list = await pricing<{ code: string }[]>(owner, "GET", `/pricing/orgs/${fixture.orgId}/rates`);
    expect(list.body.some((r) => r.code === "X-1")).toBe(false);
  });

  it("an entry in another currency is not used (no exchange rates) and the line says so", async () => {
    const e = await estimate();
    const line = e.lines.find((l) => l.rate === null && l.itemCode && l.quantity)!;
    const other = currency.toUpperCase() === "XTS" ? "XXX" : "XTS";
    expect((await rates({ upsert: [{ code: line.itemCode, unit: line.unit, rate: "1", currency: other }] })).status).toBe(200);
    const after = (await estimate()).lines.find((l) => l.lineKey === line.lineKey)!;
    expect(after.rate).toBeNull();
    expect(after.otherCurrency).toBe(true);
  });

  it("the working workbook carries the rates in its Rate column; the issue workbook doesn't", async () => {
    const e = await estimate();
    const priced = e.lines.find((l) => l.rate === "12.50")!;
    const api = client(owner.token);
    for (const profile of ["working", "issue"] as const) {
      const { data: job, response } = await api.POST("/runs/{runId}/exports", { params: { path: { runId: fixture.run.id } }, body: { format: "xlsx", profile } });
      expect(response.status).toBe(202);
      const done = await waitForJob(owner, job!.id);
      expect(done.status).toBe("succeeded");
      const rows = await xlsxRows(owner, (done.output as { exportId: string }).exportId, "BoQ");
      const row = rows.find((r) => r[8] === priced.lineKey);
      expect(row, `line ${priced.lineKey} in the ${profile} workbook`).toBeTruthy();
      expect(row![4]).toBe(profile === "working" ? 12.5 : null);
    }
  });

  it("the list is searchable by code and description", async () => {
    const list = await pricing<unknown[]>(owner, "GET", `/pricing/orgs/${fixture.orgId}/rates?q=suite`);
    expect(list.status).toBe(200);
    expect(list.body.length).toBeGreaterThanOrEqual(1);
  });

  it("off again: 404, and the rates are kept for when it is back", async () => {
    await setPricing(fixture.orgId, false);
    expect((await pricing(owner, "GET", `/pricing/orgs/${fixture.orgId}/rates`)).status).toBe(404);
    await setPricing(fixture.orgId, true);
    expect((await pricing<unknown[]>(owner, "GET", `/pricing/orgs/${fixture.orgId}/rates`)).body.length).toBeGreaterThan(0);
  });
});
