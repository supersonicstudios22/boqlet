import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { client } from "../support/env";
import { allowProjects } from "../support/plans";
import { signUp, uniqueEmail, type TestUser } from "../support/users";
import { cents, centsOf, duplexBoq, pricing, rerun, setPricing, type Estimate, type EstimateLine, type PricedBoq } from "./pricing-support";

/**
 * D-61 (WP-D15), F20's acceptance criteria: pricebooks per firm (an Excel import reviewed before it is saved), "Pick a
 * price" with remembered matches across projects, the estimate following the BoQ, estimates frozen per saved version,
 * and no core data changed by pricing (BR-02). Needs the module on for the platform (pricing-support.ts).
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.resolve(HERE, "..", "..", "engine");
const python = process.env.IFC_BOQ_PYTHON ?? (existsSync(path.join(ENGINE, ".venv", "Scripts", "python.exe")) ? path.join(ENGINE, ".venv", "Scripts", "python.exe") : path.join(ENGINE, ".venv", "bin", "python"));

/** An .xlsx of these rows (openpyxl, the engine's environment), as a firm's Excel would be. */
function xlsx(rows: (string | number)[][]): Buffer {
  const dir = mkdtempSync(path.join(os.tmpdir(), "boqlet-pricebook-"));
  try {
    const json = path.join(dir, "rows.json");
    const file = path.join(dir, "pricebook.xlsx");
    writeFileSync(json, JSON.stringify(rows));
    const code = ["import json, sys", "from openpyxl import Workbook", "wb = Workbook()", "ws = wb.active", "ws.title = 'Prices'",
      "for row in json.load(open(sys.argv[1], encoding='utf-8')): ws.append(row)", "wb.save(sys.argv[2])"].join("\n");
    const res = spawnSync(python, ["-c", code, json, file], { encoding: "utf8" });
    if (res.status !== 0) throw new Error(`openpyxl: ${res.stderr}`);
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

let owner: TestUser;
let first: PricedBoq;
let currency: string;
let pricebookId: string;
/** The 10 lines priced by hand, one per item number and unit. */
let picked: EstimateLine[] = [];

const estimateOf = async (boqId: string, revisionId?: string) => {
  const res = await pricing<Estimate>(owner, "GET", `/pricing/boqs/${boqId}/estimate${revisionId ? `?revisionId=${revisionId}` : ""}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};
const setLines = (boqId: string, lines: unknown[]) => pricing<Estimate>(owner, "POST", `/pricing/boqs/${boqId}/estimate/lines/batch`, { lines });
const keyOf = (l: Pick<EstimateLine, "itemCode" | "unit">) => `${l.itemCode}|${l.unit}`;

/** 500 items: the first per unit the BoQ uses (refs P-1…), the rest filler; rates as the row number. */
function pricebookRows(units: string[], changed: Record<number, string> = {}): (string | number)[][] {
  const rows: (string | number)[][] = [["Ref", "Description", "Unit", "Rate", "Trade", "Price date", "Notes"]];
  for (let i = 1; i <= 500; i++) {
    const unit = units[(i - 1) % units.length]!;
    rows.push([`P-${i}`, `Suite item ${i}`, unit, changed[i] ?? `${i}.25`, i % 2 ? "Masonry" : "Concrete", "2026-01-15", ""]);
  }
  return rows;
}

async function upload(rows: (string | number)[][]) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(xlsx(rows))], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "prices.xlsx");
  return pricing<{ upsert: { id?: string; ref?: string; rate: string }[]; delete: string[]; problems: unknown[]; summary: { added: number; changed: number; removed: number } }>(
    owner, "POST", `/pricing/pricebooks/${pricebookId}/import`, form);
}

beforeAll(async () => {
  owner = await signUp("Estimates Owner", uniqueEmail("estimates"));
  first = await duplexBoq(owner, "Estimates");
  await allowProjects(first.orgId);
  await setPricing(first.orgId, true);
  currency = (await client(owner.token).GET("/projects/{projectId}", { params: { path: { projectId: first.projectId } } })).data!.currency;
}, 300_000);

describe("F20-AC1: a 500-item pricebook from Excel, reviewed, then exactly the changes of a later upload", () => {
  it("creates a pricebook in the project's currency", async () => {
    const res = await pricing<{ id: string; currency: string; itemCount: number }>(owner, "POST", `/pricing/orgs/${first.orgId}/pricebooks`, { name: "2026 general", currency });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ currency, itemCount: 0 });
    pricebookId = res.body.id;
  });

  it("an upload proposes 500 new items and saves nothing; applying them saves them", async () => {
    const units = [...new Set((await estimateOf(first.boq.id)).lines.map((l) => l.unit))];
    const proposal = await upload(pricebookRows(units));
    expect(proposal.status, JSON.stringify(proposal.body)).toBe(200);
    expect(proposal.body.summary).toEqual({ added: 500, changed: 0, removed: 0 });
    expect(proposal.body.problems).toEqual([]);
    expect((await pricing<{ itemCount: number }>(owner, "GET", `/pricing/pricebooks/${pricebookId}`)).body.itemCount).toBe(0);
    const applied = await pricing<{ itemCount: number }>(owner, "POST", `/pricing/pricebooks/${pricebookId}/items/batch`, { upsert: proposal.body.upsert, delete: [] });
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    expect(applied.body.itemCount).toBe(500);
  });

  it("a later upload with 3 changed rates shows exactly those 3 changes; applying keeps the old rates in the history", async () => {
    const units = [...new Set((await estimateOf(first.boq.id)).lines.map((l) => l.unit))];
    const proposal = await upload(pricebookRows(units, { 17: "99.99", 250: "1.5", 498: "0" }));
    expect(proposal.status).toBe(200);
    expect(proposal.body.summary).toEqual({ added: 0, changed: 3, removed: 0 });
    expect(proposal.body.upsert.map((u) => `${u.ref}=${u.rate}`).sort()).toEqual(["P-17=99.99", "P-250=1.50", "P-498=0.00"].sort());
    expect(proposal.body.upsert.every((u) => u.id)).toBe(true);
    expect((await pricing(owner, "POST", `/pricing/pricebooks/${pricebookId}/items/batch`, { upsert: proposal.body.upsert })).status).toBe(200);
    const items = await pricing<{ items: { ref: string; rate: string; history?: { rate: string }[] }[] }>(owner, "GET", `/pricing/pricebooks/${pricebookId}/items?q=suite%20item%2017&limit=10`);
    const item = items.body.items.find((i) => i.ref === "P-17")!;
    expect(item.rate).toBe("99.99");
    expect(item.history?.map((h) => h.rate)).toEqual(["17.25"]);
  });

  it("the CSV download reads back as nothing to change", async () => {
    const { authentication, API_URL } = await import("../support/env");
    const csv = await fetch(`${API_URL}/pricing/pricebooks/${pricebookId}/items.csv`, { headers: await authentication(owner.token) });
    expect(csv.status).toBe(200);
    const form = new FormData();
    form.append("file", new Blob([await csv.arrayBuffer()], { type: "text/csv" }), "prices.csv");
    const proposal = await pricing<{ summary: { added: number; changed: number; removed: number } }>(owner, "POST", `/pricing/pricebooks/${pricebookId}/import`, form);
    expect(proposal.status, JSON.stringify(proposal.body)).toBe(200);
    expect(proposal.body.summary).toEqual({ added: 0, changed: 0, removed: 0 });
  });
});

describe("F20-AC3: Pick a price searches the firm's pricebooks, filtered to the line's unit", () => {
  it("with the line's unit only items in it; without, every unit", async () => {
    const line = (await estimateOf(first.boq.id)).lines.find((l) => l.itemCode && l.quantity)!;
    const inUnit = await pricing<{ pricebookId: string; ownerKind: string; item: { unit: string } }[]>(owner, "GET", `/pricing/orgs/${first.orgId}/price-search?unit=${encodeURIComponent(line.unit)}&limit=200`);
    expect(inUnit.status).toBe(200);
    expect(inUnit.body.length).toBeGreaterThan(0);
    expect(inUnit.body.every((r) => r.item.unit === line.unit && r.pricebookId === pricebookId && r.ownerKind === "org")).toBe(true);
    const all = await pricing<{ item: { unit: string } }[]>(owner, "GET", `/pricing/orgs/${first.orgId}/price-search?q=suite&limit=200`);
    expect(all.body.some((r) => r.item.unit !== line.unit)).toBe(true);
    // Another org's pricebooks are never found (vendors' shared lists come with WP-D16; none exist).
    const other = await signUp("Other Firm Owner", uniqueEmail("estimates-other"));
    const { data: org } = await client(other.token).POST("/orgs", { body: { name: "Other Firm", slug: `other-${Date.now().toString(36)}` } });
    await setPricing(org!.id, true);
    expect((await pricing<unknown[]>(other, "GET", `/pricing/orgs/${org!.id}/price-search?q=suite`)).body).toEqual([]);
  });
});

describe("F20-AC2: 10 prices picked on the Duplex BoQ prefill a second project with the same item numbers as remembered", () => {
  it("picks a price for 10 lines (one per item number and unit): rate copied, source the pricebook item", async () => {
    const e = await estimateOf(first.boq.id);
    const distinct = [...new Map(e.lines.filter((l) => l.itemCode && l.quantity !== null).map((l) => [keyOf(l), l])).values()];
    picked = distinct.slice(0, 10);
    expect(picked.length).toBe(Math.min(10, distinct.length));
    const lines = [];
    for (const line of picked) {
      const found = await pricing<{ item: { id: string; rate: string } }[]>(owner, "GET", `/pricing/orgs/${first.orgId}/price-search?unit=${encodeURIComponent(line.unit)}&limit=1`);
      lines.push({ lineKey: line.lineKey, pricebookItemId: found.body[0]!.item.id });
    }
    const res = await setLines(first.boq.id, lines);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    for (const line of picked) {
      const now = res.body.lines.find((l) => l.lineKey === line.lineKey)!;
      expect(now.source).toMatchObject({ kind: "pricebook" });
      expect(now.source?.remembered).toBeFalsy();
      if (now.quantity !== null) expect(centsOf(now.amount!)).toBe(cents(now.rate!, now.quantity));
    }
    const matches = await pricing<{ key: { itemCode?: string; unit?: string } }[]>(owner, "GET", `/pricing/orgs/${first.orgId}/price-matches`);
    expect(matches.body.map((m) => `${m.key.itemCode}|${m.key.unit}`).sort()).toEqual(picked.map(keyOf).sort());
  });

  it("a second project's BoQ shows those lines priced, marked remembered; Fill remembered prices makes them its own", async () => {
    const second = await duplexBoq(owner, "Estimates two", first.orgId);
    const e = await estimateOf(second.boq.id);
    const wanted = new Set(picked.map(keyOf));
    const remembered = e.lines.filter((l) => wanted.has(keyOf(l)));
    expect(new Set(remembered.map(keyOf))).toEqual(wanted);
    for (const l of remembered) expect(l.source).toMatchObject({ kind: "pricebook", remembered: true });
    const filled = await pricing<{ filled: number; estimate: Estimate }>(owner, "POST", `/pricing/boqs/${second.boq.id}/estimate/fill-remembered`);
    expect(filled.status).toBe(200);
    expect(filled.body.filled).toBe(remembered.length);
    expect((await pricing<{ filled: number }>(owner, "POST", `/pricing/boqs/${second.boq.id}/estimate/fill-remembered`)).body.filled).toBe(0);
  });
});

describe("picks the module refuses", () => {
  it("another unit needs a confirmation and is flagged; a typed rate is manual; clearing gives the line back to the rate list", async () => {
    const e = await estimateOf(first.boq.id);
    const line = e.lines.find((l) => l.quantity !== null && !picked.some((p) => p.lineKey === l.lineKey))!;
    const other = (await pricing<{ item: { id: string; unit: string } }[]>(owner, "GET", `/pricing/orgs/${first.orgId}/price-search?q=suite&limit=200`))
      .body.find((r) => r.item.unit !== line.unit)!;
    const refused = await setLines(first.boq.id, [{ lineKey: line.lineKey, pricebookItemId: other.item.id }]);
    expect(refused.status).toBe(409);
    expect((refused.body as unknown as { code: string }).code).toBe("unit_mismatch");
    const confirmed = await setLines(first.boq.id, [{ lineKey: line.lineKey, pricebookItemId: other.item.id, confirmUnitMismatch: true }]);
    expect(confirmed.body.lines.find((l) => l.lineKey === line.lineKey)!.unitMismatch).toBe(true);
    // QA BUG-110: the API takes a plain number; a comma is refused, never read as a decimal mark ("1,250" was 1.25).
    const comma = await setLines(first.boq.id, [{ lineKey: line.lineKey, rate: "1,250" }]);
    expect(comma.status).toBe(400);
    const typed = await setLines(first.boq.id, [{ lineKey: line.lineKey, rate: "7.5" }]);
    expect(typed.body.lines.find((l) => l.lineKey === line.lineKey)).toMatchObject({ rate: "7.50", source: { kind: "manual" } });
    const cleared = await setLines(first.boq.id, [{ lineKey: line.lineKey, rate: null }]);
    expect(cleared.body.lines.find((l) => l.lineKey === line.lineKey)!.source?.kind ?? null).not.toBe("manual");
    expect((await setLines(first.boq.id, [{ lineKey: "no-such-line", rate: "1" }])).status).toBe(400);
  });

  it("a pricebook in another currency is 409 currency_mismatch (no exchange rates); a tax percentage gives the gross total", async () => {
    const otherCurrency = currency.toUpperCase() === "XTS" ? "XXX" : "XTS";
    const book = await pricing<{ id: string }>(owner, "POST", `/pricing/orgs/${first.orgId}/pricebooks`, { name: "Foreign", currency: otherCurrency });
    const line = (await estimateOf(first.boq.id)).lines.find((l) => l.quantity !== null)!;
    await pricing(owner, "POST", `/pricing/pricebooks/${book.body.id}/items/batch`, { upsert: [{ ref: "F-1", description: "Foreign item", unit: line.unit, rate: "1" }] });
    const item = (await pricing<{ items: { id: string }[] }>(owner, "GET", `/pricing/pricebooks/${book.body.id}/items`)).body.items[0]!;
    const refused = await setLines(first.boq.id, [{ lineKey: line.lineKey, pricebookItemId: item.id }]);
    expect(refused.status).toBe(409);
    expect((refused.body as unknown as { code: string }).code).toBe("currency_mismatch");
    expect((await pricing(owner, "PUT", `/pricing/boqs/${first.boq.id}/estimate`, { taxPct: "20", exchangeRates: { EUR: "1.1" } })).status).toBe(400);
    const taxed = await pricing<Estimate>(owner, "PUT", `/pricing/boqs/${first.boq.id}/estimate`, { taxPct: "20" });
    expect(taxed.status).toBe(200);
    expect(centsOf(taxed.body.totals.tax!)).toBe(Math.round(centsOf(taxed.body.totals.net) * 0.2));
    expect(centsOf(taxed.body.totals.gross!)).toBe(centsOf(taxed.body.totals.net) + centsOf(taxed.body.totals.tax!));
  });
});

describe("F20-AC5 (BR-02): editing an estimate changes no quantity, line or classification", () => {
  it("the run's lines, the BoQ's current run and its edits are the same after every pricing change", async () => {
    const api = client(owner.token);
    const before = (await api.GET("/runs/{runId}/lines", { params: { path: { runId: first.run.id }, query: { limit: 1000 } } })).data!.items;
    const boqBefore = (await api.GET("/boqs/{boqId}", { params: { path: { boqId: first.boq.id } } })).data!;
    const overridesBefore = (await api.GET("/boqs/{boqId}/overrides", { params: { path: { boqId: first.boq.id } } })).data;
    const e = await estimateOf(first.boq.id);
    await setLines(first.boq.id, e.lines.slice(0, 5).map((l, i) => ({ lineKey: l.lineKey, rate: `${i + 1}` })));
    await pricing(owner, "POST", `/pricing/boqs/${first.boq.id}/estimate/fill-remembered`);
    await pricing(owner, "PUT", `/pricing/boqs/${first.boq.id}/estimate`, { taxPct: "10" });
    const after = (await api.GET("/runs/{runId}/lines", { params: { path: { runId: first.run.id }, query: { limit: 1000 } } })).data!.items;
    expect(after).toEqual(before);
    const boqAfter = (await api.GET("/boqs/{boqId}", { params: { path: { boqId: first.boq.id } } })).data!;
    expect(boqAfter.currentRevision.currentRun?.id).toBe(boqBefore.currentRevision.currentRun?.id);
    expect(boqAfter.currentRevision.inputs).toEqual(boqBefore.currentRevision.inputs);
    expect((await api.GET("/boqs/{boqId}/overrides", { params: { path: { boqId: first.boq.id } } })).data).toEqual(overridesBefore);
  });
});

describe("F20-AC4: the estimate follows the BoQ", () => {
  it("a quantity changed by a line edit and a new run changes the amount; a new line appears without a price", async () => {
    const api = client(owner.token);
    const e = await estimateOf(first.boq.id);
    const line = e.lines.find((l) => l.rate !== null && l.quantity)!;
    const edited = Math.round(line.quantity! * 2 * 100) / 100 + 1;
    const override = await api.POST("/boqs/{boqId}/overrides", { params: { path: { boqId: first.boq.id } }, body: { lineKey: line.lineKey, quantity: edited, reason: "Pricing suite" } });
    expect(override.response.status, JSON.stringify(override.error)).toBe(200);
    const manual = await api.POST("/boqs/{boqId}/manual-items", { params: { path: { boqId: first.boq.id } }, body: { item: { id: "PRICING-NEW", description: "Site setup", unit: "nr", kind: "other", quantity: 1 } as never } });
    expect(manual.response.status, JSON.stringify(manual.error)).toBeLessThan(300);
    const { run } = await rerun(owner, first.boq.currentRevision.id);
    const after = await estimateOf(first.boq.id);
    expect(after.runId).toBe(run.id);
    const priced = after.lines.find((l) => l.lineKey === line.lineKey)!;
    expect(priced.quantity).toBe(edited);
    expect(priced.rate).toBe(line.rate);
    expect(centsOf(priced.amount!)).toBe(cents(priced.rate!, edited));
    const added = after.lines.filter((l) => !e.lines.some((o) => o.lineKey === l.lineKey));
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((l) => l.rate === null)).toBe(true);
    expect(after.totals.unpricedLines).toBeGreaterThanOrEqual(added.length);
  });
});

describe("estimates per BoQ version", () => {
  it("saving a version freezes the estimate: it keeps its rates when the working one changes", async () => {
    const api = client(owner.token);
    const boq = (await api.GET("/boqs/{boqId}", { params: { path: { boqId: first.boq.id } } })).data!;
    const working = await estimateOf(first.boq.id);
    const saved = await api.POST("/revisions/{revisionId}/issue", { params: { path: { revisionId: boq.currentRevision.id } }, body: { notModelledConfirmed: true } as never });
    expect(saved.response.status, JSON.stringify(saved.error)).toBe(200);
    // The module freezes it on the core event, after the save's commit.
    let versions: Estimate["versions"] = [];
    for (let i = 0; i < 40 && !versions?.length; i++) {
      versions = (await estimateOf(first.boq.id)).versions;
      if (!versions?.length) await new Promise((r) => setTimeout(r, 250));
    }
    expect(versions?.map((v) => v.revisionId)).toContain(saved.data!.id);
    const frozen = await estimateOf(first.boq.id, saved.data!.id);
    expect(frozen.revisionId).toBe(saved.data!.id);
    expect(frozen.canEdit).toBe(false);
    expect(frozen.totals.net).toBe(working.totals.net);
    const line = working.lines.find((l) => l.rate !== null)!;
    expect((await setLines(first.boq.id, [{ lineKey: line.lineKey, rate: "12345" }])).status).toBe(200);
    expect((await estimateOf(first.boq.id, saved.data!.id)).lines.find((l) => l.lineKey === line.lineKey)!.rate).toBe(line.rate);
  });

  it("the priced BoQ export is the working workbook of the current run", async () => {
    const res = await pricing<{ id: string; type: string }>(owner, "POST", `/pricing/boqs/${first.boq.id}/estimate/export`);
    expect(res.status).toBe(202);
    expect(res.body.type).toBe("export_xlsx");
  });
});
