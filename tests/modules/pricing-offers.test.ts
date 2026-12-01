import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { API_URL, authentication, client } from "../support/env";
import { mailsTo } from "../support/mail";
import { allowSeats } from "../support/plans";
import { signUp, uniqueEmail, type TestUser } from "../support/users";
import { cents, centsOf, colleague, duplexBoq, linkedVendor, pricing, rerun, setPricing, slug, type Estimate, type LinkedVendor, type PricedBoq } from "./pricing-support";

/**
 * D-63 (WP-D16), F11's acceptance criteria: an estimator sends two sections to two vendors and each vendor sees exactly
 * those lines and nothing else of the firm; "Fill from my pricebook" prefills only the lines a vendor's remembered
 * matches for this firm price; "Send update" re-freezes the lines, tells the vendors and carries their rates over by
 * line key and unit; the comparison shows every vendor's rates, totals, lowest, median and the firm's estimate, and "Use
 * these rates" copies them into the estimate with the source shown; the request workbook filled in Excel and in
 * LibreOffice imports with every line matched. No packages, sealed bids or award (P34). Needs the module on for the
 * platform (pricing-support.ts).
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.resolve(HERE, "..", "..", "engine");
const python = process.env.IFC_BOQ_PYTHON ?? (existsSync(path.join(ENGINE, ".venv", "Scripts", "python.exe")) ? path.join(ENGINE, ".venv", "Scripts", "python.exe") : path.join(ENGINE, ".venv", "bin", "python"));

let owner: TestUser;
let estimator: TestUser;
let fixture: PricedBoq;
let currency: string;
let system: string;
let one: LinkedVendor;
let two: LinkedVendor;
let three: LinkedVendor;
let outsider: LinkedVendor;
let first: { id: string; keys: string[] };
let whole: string;

interface RequestLine {
  lineKey: string;
  positionNo: string;
  code?: string;
  unit: string;
  quantity: number | null;
  changedInUpdate?: string;
}
interface OfferRequest {
  id: string;
  name: string;
  status: string;
  currentUpdate: number;
  boqChangedSinceSent?: boolean;
  counts: { lines: number; invited: number; submitted: number; declined: number };
}
interface Summary {
  invitationId: string;
  firmName: string;
  requestName: string;
  requestStatus: string;
  status: string;
  needsResubmit?: boolean;
}
interface Offer {
  id: string;
  update: number;
  status: string;
  total: string | null;
  missingRates: number;
  lines: { lineKey: string; rate: string | null; amount: string | null; remembered?: boolean; carried?: boolean }[];
  lastImportReport?: { matched: number; rows: number; unknownRows: number[]; invalid: unknown[] };
}
interface Comparison {
  update: number;
  estimateTotal: string | null;
  vendors: { invitationId: string; companyName: string; offerId: string | null; total: string | null; rank: number | null; complete: boolean }[];
  lines: { line: RequestLine; rates: { invitationId: string; rate: string | null; amount: string | null; flags: string[] }[]; lowest: string | null; median: string | null; estimate: string | null }[];
}

const sections = (l: Schemas["RunLine"]) => ((l.codes?.[system] as { path?: { code: string }[] } | undefined)?.path ?? []).map((p) => p.code);
const included = () => fixture.lines.filter((l) => !l.excluded);
const unitKey = (unit: string) => unit.trim().toLowerCase().replace(/²/g, "2").replace(/³/g, "3").replace(/[\s^]/g, "");

async function invitationOf(v: LinkedVendor, requestName: string): Promise<string> {
  const list = await pricing<Summary[]>(v.vendor, "GET", "/pricing/vendor/requests");
  expect(list.status, JSON.stringify(list.body)).toBe(200);
  const found = list.body.find((s) => s.requestName === requestName);
  expect(found, `${v.email} has ${requestName}`).toBeTruthy();
  return found!.invitationId;
}

const linesOf = async (v: LinkedVendor, invitation: string) => {
  const res = await pricing<RequestLine[]>(v.vendor, "GET", `/pricing/vendor/requests/${invitation}/lines`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};
const offerOf = async (v: LinkedVendor, invitation: string) => {
  const res = await pricing<Offer>(v.vendor, "GET", `/pricing/vendor/requests/${invitation}/offer`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};
const save = (v: LinkedVendor, invitation: string, body: unknown) => pricing<Offer>(v.vendor, "PUT", `/pricing/vendor/requests/${invitation}/offer`, body);
const comparison = async (id: string) => {
  const res = await pricing<Comparison>(owner, "GET", `/pricing/offer-requests/${id}/comparison`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};

beforeAll(async () => {
  owner = await signUp("Offers Owner", uniqueEmail("offers"));
  fixture = await duplexBoq(owner, "Offers");
  await allowSeats(fixture.orgId);
  await setPricing(fixture.orgId, true);
  currency = (await client(owner.token).GET("/projects/{projectId}", { params: { path: { projectId: fixture.projectId } } })).data!.currency;
  system = fixture.run.classifications![0]!.id;
  estimator = await colleague(owner, fixture.orgId, fixture.projectId, "estimator", "Offers Estimator");
  one = await linkedVendor(owner, fixture.orgId, "Vendor One", "One Build", ["Concrete"]);
  two = await linkedVendor(owner, fixture.orgId, "Vendor Two", "Two Build", ["Masonry"]);
  three = await linkedVendor(owner, fixture.orgId, "Vendor Three", "Three Build");
  const otherOwner = await signUp("Other Firm Owner", uniqueEmail("offers-other"));
  const { data: org } = await client(otherOwner.token).POST("/orgs", { body: { name: "Other Firm", slug: slug("offers-other") } });
  await setPricing(org!.id, true);
  outsider = await linkedVendor(otherOwner, org!.id, "Outside Vendor", "Outside Build");
}, 600_000);

describe("F11-AC1: two sections to two vendors; each sees exactly those lines and nothing else of the firm", () => {
  it("an estimator sends two sections of the sheet, without a deadline", async () => {
    // Sections with measured lines (the preliminaries' lines are items without a quantity, nothing to price per unit).
    const tops = [...new Set(included().filter((l) => l.quantity !== null).map((l) => sections(l)[0]).filter((c): c is string => !!c))];
    expect(tops.length).toBeGreaterThanOrEqual(2);
    const chosen = tops.slice(0, 2);
    const keys = included().filter((l) => sections(l).some((c) => chosen.includes(c))).map((l) => l.key);
    const res = await pricing<OfferRequest>(estimator, "POST", `/pricing/boqs/${fixture.boq.id}/offer-requests`, {
      name: "Two sections",
      message: "Please price these.",
      selection: { byCode: [{ system, codes: chosen }] },
      vendors: [{ vendorLinkId: one.linkId }, { vendorLinkId: two.linkId }],
      deadline: null,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ status: "open", currentUpdate: 0, counts: { lines: keys.length, invited: 2, submitted: 0, declined: 0 } });
    first = { id: res.body.id, keys };
    const frozen = await pricing<RequestLine[]>(owner, "GET", `/pricing/offer-requests/${first.id}/lines`);
    expect(frozen.body.map((l) => l.lineKey).sort()).toEqual([...keys].sort());
  });

  it("each vendor has it at once, by email and in the list, with exactly those lines and only the request's fields", async () => {
    for (const v of [one, two]) {
      const invitation = await invitationOf(v, "Two sections");
      const list = (await pricing<Summary[]>(v.vendor, "GET", "/pricing/vendor/requests")).body;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ firmName: expect.any(String), requestStatus: "open" });
      const lines = await linesOf(v, invitation);
      expect(lines.map((l) => l.lineKey).sort()).toEqual([...first.keys].sort());
      const allowed = new Set(["lineKey", "positionNo", "code", "groupPath", "description", "unit", "quantity", "changedInUpdate"]);
      for (const l of lines) for (const k of Object.keys(l)) expect(allowed.has(k), k).toBe(true);
      const detail = await pricing<{ message: string; canEdit: boolean; status: string }>(v.vendor, "GET", `/pricing/vendor/requests/${invitation}`);
      expect(detail.body).toMatchObject({ message: "Please price these.", canEdit: true, status: "viewed" });
      const links = (await mailsTo(v.email)).flatMap((m) => m.links);
      expect(links.some((l) => l.includes(`/vendor/requests/${invitation}`))).toBe(true);
    }
    const invitations = await pricing<{ companyName: string; status: string }[]>(owner, "GET", `/pricing/offer-requests/${first.id}/invitations`);
    expect(invitations.body.map((i) => [i.companyName, i.status]).sort()).toEqual([["One Build", "viewed"], ["Two Build", "viewed"]]);
  });

  it("a vendor reaches nothing of the firm but the request: no firm route, no other vendor's invitation", async () => {
    const mine = await invitationOf(one, "Two sections");
    const theirs = await invitationOf(two, "Two sections");
    expect((await pricing(one.vendor, "GET", `/pricing/vendor/requests/${theirs}`)).status).toBe(404);
    expect((await pricing(one.vendor, "GET", `/pricing/vendor/requests/${theirs}/lines`)).status).toBe(404);
    expect((await pricing(one.vendor, "GET", `/pricing/vendor/requests/${theirs}/offer`)).status).toBe(404);
    expect((await pricing(one.vendor, "PUT", `/pricing/vendor/requests/${theirs}/offer`, { notes: "x" })).status).toBe(404);
    expect((await pricing(one.vendor, "GET", `/pricing/offer-requests/${first.id}`)).status).toBe(404);
    expect((await pricing(one.vendor, "GET", `/pricing/offer-requests/${first.id}/comparison`)).status).toBe(404);
    expect((await pricing(one.vendor, "GET", `/pricing/offer-requests/${first.id}/invitations`)).status).toBe(404);
    expect((await pricing(one.vendor, "GET", `/pricing/projects/${fixture.projectId}/offer-requests`)).status).toBe(404);
    expect((await pricing(one.vendor, "GET", `/pricing/boqs/${fixture.boq.id}/estimate`)).status).toBe(404);
    expect((await client(one.vendor.token).GET("/projects/{projectId}", { params: { path: { projectId: fixture.projectId } } })).response.status).toBe(404);
    // A vendor of the same firm who wasn't sent it, and another firm's vendor, see nothing.
    expect((await pricing<Summary[]>(three.vendor, "GET", "/pricing/vendor/requests")).body).toEqual([]);
    expect((await pricing(three.vendor, "GET", `/pricing/vendor/requests/${mine}`)).status).toBe(404);
    expect((await pricing(outsider.vendor, "GET", `/pricing/vendor/requests/${mine}/lines`)).status).toBe(404);
    // A firm member is no vendor: the vendor routes are not there for them.
    expect((await pricing(owner, "GET", "/pricing/vendor/requests")).status).toBe(404);
    expect((await pricing(owner, "GET", `/pricing/vendor/requests/${mine}`)).status).toBe(404);
  });
});

describe("F11-AC2: Fill from my pricebook prefills the lines a remembered match prices; the rest stay empty", () => {
  let item: { id: string; rate: string };
  let picked: RequestLine;

  it("a pick from the vendor's own pricebook on one request is remembered for this firm", async () => {
    const invitation = await invitationOf(one, "Two sections");
    const lines = await linesOf(one, invitation);
    picked = lines.find((l) => l.code && l.quantity !== null)!;
    const book = await pricing<{ id: string }>(one.vendor, "POST", "/pricing/vendor/pricebooks", { name: "One's list", currency });
    expect(book.status, JSON.stringify(book.body)).toBe(201);
    const filled = await pricing<{ id: string }>(one.vendor, "POST", `/pricing/pricebooks/${book.body.id}/items/batch`, {
      upsert: [{ ref: "ONE-1", description: "One's item", unit: picked.unit, rate: "31.25" }],
    });
    expect(filled.status, JSON.stringify(filled.body)).toBe(200);
    const items = await pricing<{ items: { id: string; rate: string }[] }>(one.vendor, "GET", `/pricing/pricebooks/${book.body.id}/items`);
    item = items.body.items[0]!;
    const res = await save(one, invitation, { lines: [{ lineKey: picked.lineKey, pricebookItemId: item.id }] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.lines.find((l) => l.lineKey === picked.lineKey)?.rate).toBe("31.25");
    // The vendor's item is theirs: another vendor can't pick it.
    const theirs = await invitationOf(two, "Two sections");
    expect((await save(two, theirs, { lines: [{ lineKey: picked.lineKey, pricebookItemId: item.id }] })).status).toBe(404);
  });

  it("on the next request from the firm, Fill prefills exactly the lines with that item number and unit", async () => {
    const res = await pricing<OfferRequest>(estimator, "POST", `/pricing/boqs/${fixture.boq.id}/offer-requests`, {
      name: "Whole BoQ", selection: { wholeBoq: true }, vendors: [{ vendorLinkId: one.linkId }, { vendorLinkId: two.linkId }],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    whole = res.body.id;
    const invitation = await invitationOf(one, "Whole BoQ");
    const lines = await linesOf(one, invitation);
    expect((await offerOf(one, invitation)).lines.every((l) => l.rate === null)).toBe(true);
    const fill = await pricing<{ filled: number; offer: Offer }>(one.vendor, "POST", `/pricing/vendor/requests/${invitation}/offer/fill`);
    expect(fill.status, JSON.stringify(fill.body)).toBe(200);
    const same = lines.filter((l) => l.code === picked.code && unitKey(l.unit) === unitKey(picked.unit)).map((l) => l.lineKey);
    expect(same).toContain(picked.lineKey);
    expect(fill.body.filled).toBe(same.length);
    for (const l of fill.body.offer.lines) {
      if (same.includes(l.lineKey)) expect(l).toMatchObject({ rate: "31.25", remembered: true });
      else expect(l.rate).toBeNull();
    }
    // Another vendor's matches are not theirs to fill from.
    const theirs = await invitationOf(two, "Whole BoQ");
    expect((await pricing<{ filled: number }>(two.vendor, "POST", `/pricing/vendor/requests/${theirs}/offer/fill`)).body.filled).toBe(0);
    // Any other line takes a typed rate.
    const other = lines.find((l) => !same.includes(l.lineKey))!;
    const typed = await save(one, invitation, { lines: [{ lineKey: other.lineKey, rate: "7" }] });
    expect(typed.body.lines.find((l) => l.lineKey === other.lineKey)?.rate).toBe("7.00");
  });
});

describe("F11-AC3: after the BoQ changes, Send update re-freezes, tells the vendors and carries their rates", () => {
  let changedKey: string;

  it("both vendors submit rates for every line", async () => {
    for (const [index, v] of [one, two].entries()) {
      const invitation = await invitationOf(v, "Two sections");
      const lines = await linesOf(v, invitation);
      const res = await save(v, invitation, { lines: lines.map((l, i) => ({ lineKey: l.lineKey, rate: String(10 + i + index * 3) })) });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const submitted = await pricing<Offer>(v.vendor, "POST", `/pricing/vendor/requests/${invitation}/offer/submit`);
      expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
      expect(submitted.body).toMatchObject({ status: "submitted", missingRates: 0 });
    }
    expect((await pricing<OfferRequest>(owner, "GET", `/pricing/offer-requests/${first.id}`)).body.counts.submitted).toBe(2);
  });

  it("a quantity edit and a new run: the request says the BoQ changed; a dry run lists the change", async () => {
    const line = included().find((l) => first.keys.includes(l.key) && l.quantity !== null)!;
    changedKey = line.key;
    const api = client(owner.token);
    const edited = Math.round((line.quantity ?? 0) * 2 * 100) / 100 + 1;
    const override = await api.POST("/boqs/{boqId}/overrides", { params: { path: { boqId: fixture.boq.id } }, body: { lineKey: line.key, quantity: edited, reason: "Offers suite" } });
    expect(override.response.status, JSON.stringify(override.error)).toBe(200);
    await rerun(owner, fixture.boq.currentRevision.id);
    const request = await pricing<OfferRequest>(owner, "GET", `/pricing/offer-requests/${first.id}`);
    expect(request.body.boqChangedSinceSent).toBe(true);
    const dry = await pricing<{ update: number; changes: { added: string[]; removed: string[]; changed: string[] } }>(owner, "POST", `/pricing/offer-requests/${first.id}/updates`, { dryRun: true });
    expect(dry.status, JSON.stringify(dry.body)).toBe(200);
    expect(dry.body.update).toBe(0);
    expect(dry.body.changes.changed).toContain(changedKey);
  });

  it("Send update: update 1, the line marked changed, the vendors told, rates carried over by line key and unit", async () => {
    const before = new Map<string, Map<string, string | null>>();
    for (const v of [one, two]) {
      const invitation = await invitationOf(v, "Two sections");
      before.set(v.email, new Map((await offerOf(v, invitation)).lines.map((l) => [l.lineKey, l.rate])));
    }
    const mailsBefore = (await mailsTo(one.email)).length;
    const sent = await pricing<{ update: number; changes: { changed: string[] } }>(estimator, "POST", `/pricing/offer-requests/${first.id}/updates`, { note: "Quantities revised." });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body.update).toBe(1);
    expect(sent.body.changes.changed).toContain(changedKey);
    const frozen = await pricing<RequestLine[]>(owner, "GET", `/pricing/offer-requests/${first.id}/lines`);
    expect(frozen.body.find((l) => l.lineKey === changedKey)?.changedInUpdate).toBe("changed");
    expect((await pricing<OfferRequest>(owner, "GET", `/pricing/offer-requests/${first.id}`)).body.counts.submitted).toBe(0);
    expect((await mailsTo(one.email)).length).toBeGreaterThan(mailsBefore);
    for (const v of [one, two]) {
      const invitation = await invitationOf(v, "Two sections");
      const summary = (await pricing<Summary[]>(v.vendor, "GET", "/pricing/vendor/requests")).body.find((s) => s.invitationId === invitation)!;
      expect(summary.needsResubmit).toBe(true);
      const detail = await pricing<{ currentUpdate: number; updateSummary: { changed: number } }>(v.vendor, "GET", `/pricing/vendor/requests/${invitation}`);
      expect(detail.body.currentUpdate).toBe(1);
      expect(detail.body.updateSummary.changed).toBeGreaterThanOrEqual(1);
      const offer = await offerOf(v, invitation);
      expect(offer).toMatchObject({ update: 1, status: "draft" });
      const lines = await linesOf(v, invitation);
      for (const l of offer.lines) {
        const was = before.get(v.email)!.get(l.lineKey);
        // Same key and the same unit: the rate stays, marked carried (a quantity change keeps the rate).
        if (lines.some((x) => x.lineKey === l.lineKey) && was) expect(l).toMatchObject({ rate: was, carried: true });
      }
      const resubmitted = await pricing<Offer>(v.vendor, "POST", `/pricing/vendor/requests/${invitation}/offer/submit`);
      expect(resubmitted.status, JSON.stringify(resubmitted.body)).toBe(200);
    }
  });
});

describe("F11-AC4: the comparison; Use these rates copies them into the estimate with the source", () => {
  it("shows every vendor's rates and totals, lowest and median per line, and the firm's estimate", async () => {
    const line = included().find((l) => first.keys.includes(l.key) && l.quantity !== null && l.key !== undefined)!;
    const typed = await pricing<Estimate>(owner, "POST", `/pricing/boqs/${fixture.boq.id}/estimate/lines/batch`, { lines: [{ lineKey: line.key, rate: "5.00" }] });
    expect(typed.status, JSON.stringify(typed.body)).toBe(200);
    const c = await comparison(first.id);
    expect(c.update).toBe(1);
    expect(c.vendors.map((v) => v.companyName).sort()).toEqual(["One Build", "Two Build"]);
    expect(c.vendors.every((v) => v.offerId && v.complete)).toBe(true);
    for (const row of c.lines) {
      const rates = row.rates.map((r) => Number(r.rate));
      expect(row.rates).toHaveLength(2);
      expect(Number(row.lowest)).toBe(Math.min(...rates));
      expect(Number(row.median)).toBeCloseTo((rates[0]! + rates[1]!) / 2, 4);
      if (row.line.quantity !== null) for (const r of row.rates) expect(centsOf(r.amount!)).toBe(cents(r.rate!, row.line.quantity));
    }
    expect(c.lines.find((r) => r.line.lineKey === line.key)?.estimate).toBe("5.00");
    for (const v of c.vendors) {
      const sum = c.lines.reduce((s, row) => s + centsOf(row.rates.find((r) => r.invitationId === v.invitationId)!.amount ?? "0"), 0);
      expect(centsOf(v.total!)).toBe(sum);
    }
    const ranked = [...c.vendors].sort((a, b) => a.rank! - b.rank!);
    expect(Number(ranked[0]!.total)).toBeLessThanOrEqual(Number(ranked[1]!.total));
  });

  it("Use these rates: a vendor's rates become the estimate's for the lines in the run, the offer and vendor as source", async () => {
    const c = await comparison(first.id);
    const vendor = c.vendors.find((v) => v.companyName === "One Build")!;
    const estimate = (await pricing<Estimate>(owner, "GET", `/pricing/boqs/${fixture.boq.id}/estimate`)).body;
    const inRun = new Map(estimate.lines.map((l) => [l.lineKey, unitKey(l.unit)]));
    const usable = c.lines.filter((row) => inRun.get(row.line.lineKey) === unitKey(row.line.unit));
    const res = await pricing<Estimate>(owner, "POST", `/pricing/boqs/${fixture.boq.id}/estimate/lines/batch`, {
      lines: usable.map((row) => ({ lineKey: row.line.lineKey, offerId: vendor.offerId })),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    for (const row of usable) {
      const priced = res.body.lines.find((l) => l.lineKey === row.line.lineKey)!;
      const offered = row.rates.find((r) => r.invitationId === vendor.invitationId)!.rate;
      expect(Number(priced.rate)).toBe(Number(offered));
      expect(priced.source).toMatchObject({ kind: "offer", offerId: vendor.offerId, vendorName: "One Build" });
    }
    // Only a submitted offer, and only on this BoQ: a withdrawn one is not usable.
    const theirs = await invitationOf(two, "Two sections");
    expect((await pricing(two.vendor, "POST", `/pricing/vendor/requests/${theirs}/offer/withdraw`)).status).toBe(200);
    const withdrawn = c.vendors.find((v) => v.companyName === "Two Build")!;
    expect((await pricing(owner, "POST", `/pricing/boqs/${fixture.boq.id}/estimate/lines/batch`, { lines: [{ lineKey: usable[0]!.line.lineKey, offerId: withdrawn.offerId }] })).status).toBe(404);
    expect((await comparison(first.id)).vendors.map((v) => v.companyName)).toEqual(["One Build"]);
  });
});

/** Runs a Python snippet on the downloaded workbook (openpyxl, the engine's environment): what Excel or LibreOffice saves. */
function spreadsheet(code: string, input: Buffer, output: string): Buffer {
  const dir = mkdtempSync(path.join(os.tmpdir(), "boqlet-offer-"));
  try {
    const source = path.join(dir, "request.xlsx");
    const target = path.join(dir, output);
    writeFileSync(source, input);
    const res = spawnSync(python, ["-c", code, source, target], { encoding: "utf8" });
    if (res.status !== 0) throw new Error(`python: ${res.stderr}`);
    return readFileSync(target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Excel: the workbook opened, a rate typed in every open Rate cell, saved as .xlsx. */
const EXCEL = [
  "import sys", "from openpyxl import load_workbook", "wb = load_workbook(sys.argv[1])", "ws = wb.active",
  "head = [c.value for c in ws[1]]", "col = head.index('Rate') + 1",
  "for r in range(2, ws.max_row + 1): ws.cell(row=r, column=col, value=round(10 + r * 1.25, 2))", "wb.save(sys.argv[2])",
].join("\n");

/** LibreOffice in a locale with a decimal comma: rates typed, saved as CSV with `;` and `,` decimals. */
const LIBREOFFICE = [
  "import sys, csv", "from openpyxl import load_workbook", "ws = load_workbook(sys.argv[1]).active", "rows = list(ws.iter_rows(values_only=True))",
  "col = list(rows[0]).index('Rate')", "out = open(sys.argv[2], 'w', encoding='utf-8', newline='')", "w = csv.writer(out, delimiter=';')",
  "w.writerow(rows[0])",
  "for i, row in enumerate(rows[1:]):",
  "    cells = ['' if v is None else (str(v).replace('.', ',') if isinstance(v, float) else str(v)) for v in row]",
  "    cells[col] = ('%.2f' % (20 + i * 0.5)).replace('.', ',')",
  "    w.writerow(cells)",
  "out.close()",
].join("\n");

describe("F11-AC5: the request workbook filled in Excel and in LibreOffice imports with every line matched", () => {
  async function download(v: LinkedVendor, invitation: string): Promise<Buffer> {
    const res = await fetch(`${API_URL}/pricing/vendor/requests/${invitation}/request.xlsx`, { headers: await authentication(v.vendor.token) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    return Buffer.from(await res.arrayBuffer());
  }

  async function upload(v: LinkedVendor, invitation: string, file: Buffer, name: string, type: string) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(file)], { type }), name);
    return pricing<Offer>(v.vendor, "POST", `/pricing/vendor/requests/${invitation}/offer/import`, form);
  }

  it("Excel's .xlsx: every row matched by its hidden line key, the rates in the draft, nothing submitted", async () => {
    const invitation = await invitationOf(two, "Whole BoQ");
    const lines = await linesOf(two, invitation);
    const filled = spreadsheet(EXCEL, await download(two, invitation), "offer.xlsx");
    const res = await upload(two, invitation, filled, "offer.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.lastImportReport).toMatchObject({ matched: lines.length, rows: lines.length, unknownRows: [], invalid: [] });
    expect(res.body.lines.every((l) => l.rate !== null)).toBe(true);
    expect(res.body.status).toBe("draft");
  });

  it("LibreOffice's .csv with decimal commas: every row matched, the rates read", async () => {
    const invitation = await invitationOf(one, "Whole BoQ");
    const lines = await linesOf(one, invitation);
    const filled = spreadsheet(LIBREOFFICE, await download(one, invitation), "offer.csv");
    const res = await upload(one, invitation, filled, "offer.csv", "text/csv");
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.lastImportReport).toMatchObject({ matched: lines.length, rows: lines.length, unknownRows: [], invalid: [] });
    expect(res.body.lines.find((l) => l.lineKey === lines[0]!.lineKey)?.rate).toBe("20.00");
    expect(res.body.lines.every((l) => l.rate !== null)).toBe(true);
  });
});

describe("closing (F11 section 2, BR-45)", () => {
  it("after close no offer changes; extending reopens the request", async () => {
    expect((await pricing(owner, "POST", `/pricing/offer-requests/${whole}/close`)).status).toBe(200);
    const invitation = await invitationOf(one, "Whole BoQ");
    const refused = await save(one, invitation, { notes: "late" });
    expect(refused.status).toBe(409);
    expect((refused.body as unknown as { code: string }).code).toBe("deadline_passed");
    const deadline = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const extended = await pricing<OfferRequest>(owner, "POST", `/pricing/offer-requests/${whole}/extend`, { deadline });
    expect(extended.status, JSON.stringify(extended.body)).toBe(200);
    expect(extended.body.status).toBe("open");
    expect((await save(one, invitation, { notes: "in time" })).status).toBe(200);
  });
});
