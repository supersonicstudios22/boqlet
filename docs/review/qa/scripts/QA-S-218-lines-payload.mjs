// QA-S-218 · A lines page carries summaries; a line's detail carries its trace (G-060, V61).
// API: GET /runs/{id}/lines (bytes per line, trace summary) vs GET /runs/{id}/lines/by-key (full trace).
// UI: open three lines' "How it is calculated" one after another; no request fails; numbers match the line.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, sheetUrl } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-218");
const f = await sheetFixture();
const who = f.est;
const runId = f.run.id;

// 1. a page: bytes per line, and what the trace carries
const res = await fetch(`${qa.API}/runs/${runId}/lines`, { headers: { Cookie: who.cookie, Origin: qa.APP } });
const raw = await res.text();
const page = JSON.parse(raw);
const n = page.items.length;
const bytesPerLine = Math.round(Buffer.byteLength(raw) / n);
t.ok(res.status === 200 && n > 0, "GET /lines answers a page of lines", { lines: n, bytes: Buffer.byteLength(raw), bytesPerLine });
const withTrace = await fetch(`${qa.API}/runs/${runId}/lines?include=trace`, { headers: { Cookie: who.cookie, Origin: qa.APP } });
const rawFull = await withTrace.text();
const bytesPerLineFull = Math.round(Buffer.byteLength(rawFull) / n);
t.ok(bytesPerLine < bytesPerLineFull, "the default page is smaller than include=trace", { bytesPerLine, bytesPerLineFull });
const elemKeys = new Set(page.items.flatMap((l) => (l.trace?.elements ?? []).flatMap((e) => Object.keys(e))));
t.ok([...elemKeys].every((k) => ["guid", "quantity", "model"].includes(k)), "page trace elements carry only guid, quantity, model", [...elemKeys]);
t.ok(page.items.every((l) => !l.trace?.steps?.length && !Object.keys(l.trace?.params ?? {}).length), "page trace has no steps and empty params");
t.ok(page.items.every((l) => typeof l.description === "string" && "quantity" in l && typeof l.unit === "string"), "page lines carry description, unit, quantity");

// 2. getLine: the full trace of a measured line
const measured = page.items.filter((l) => l.source === "measured" && (l.trace?.elements?.length ?? 0) > 0);
const sample = measured[0];
const d = await qa.call(who, "GET", `/runs/${runId}/lines/by-key?key=${encodeURIComponent(sample.key)}`);
t.ok(d.status === 200, "getLine answers 200", d.status);
const detail = d.body;
t.ok(detail.quantity === sample.quantity && detail.unit === sample.unit && detail.description === sample.description, "the detail's quantity, unit and description equal the page line's", { page: sample.quantity, detail: detail.quantity });
t.ok(typeof detail.trace?.formula === "string" && detail.trace.formula.length > 0, "the detail has the formula", detail.trace?.formula);
t.ok((detail.trace?.elements ?? []).length === sample.trace.elements.length, "the detail lists the same elements", { page: sample.trace.elements.length, detail: detail.trace?.elements?.length });
const detElemKeys = new Set((detail.trace?.elements ?? []).flatMap((e) => Object.keys(e)));
t.ok(detElemKeys.size > 3, "the detail's elements carry more than the summary (names, inputs)", [...detElemKeys]);
t.ok(Array.isArray(detail.elementLog), "the detail has the element log", detail.elementLog?.length);
const sumEl = (detail.trace?.elements ?? []).reduce((s, e) => s + (e.quantity ?? 0), 0);
t.ok(Math.abs(sumEl - detail.quantity) < 0.02 * Math.max(1, Math.abs(detail.quantity)), "the elements' quantities add up to the line (within rounding, gross minus openings aside)", { sumEl: +sumEl.toFixed(3), line: detail.quantity });
const missing = await qa.call(who, "GET", `/runs/${runId}/lines/by-key?key=${encodeURIComponent("no such key")}`);
t.ok(missing.status === 404, "getLine of an unknown key answers 404", missing.status);
await qa.evidence("QA-S-218-payload", { lines: n, bytes: Buffer.byteLength(raw), bytesPerLine, bytesFull: Buffer.byteLength(rawFull), bytesPerLineFull, summaryElementKeys: [...elemKeys], detailElementKeys: [...detElemKeys] });

// 3. UI: three lines' "How it is calculated" one after another
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const p = await ctx.newPage();
const failed = [];
p.on("response", (r) => { if (r.url().includes("/api/v1/") && r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
await p.goto(sheetUrl(f));
await p.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
const three = measured.slice(0, 3);
for (const line of three) {
  const detailReq = p.waitForResponse((r) => r.url().includes("/lines/by-key") && r.url().includes(encodeURIComponent(line.key).slice(0, 20)), { timeout: 30_000 }).catch(() => null);
  await p.locator(`[data-testid="sheet-line"][data-key="${line.key.replaceAll('"', '\\"')}"] [data-column="description"]`).click();
  const r = await detailReq;
  const panel = p.getByTestId("line-detail");
  await panel.waitFor({ timeout: 30_000 });
  await p.waitForTimeout(500);
  const text = await panel.innerText();
  const shown = (await p.getByTestId("detail-quantity").innerText().catch(() => "")).trim();
  const qty = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(line.quantity);
  t.ok(r && r.status() === 200, `the detail of "${line.description.slice(0, 40)}" was read through getLine`, r?.status());
  t.ok(text.includes(qty) || text.includes(qty.replaceAll(",", " ")) || text.includes(String(line.quantity)), `the drawer shows the line's quantity ${qty}`);
}
await qa.shot(p, "QA-S-218-detail");
t.ok(failed.length === 0, "no API request failed while opening the details", failed);
t.ok(ctx.qa.problems().length === 0, "no console errors or failed requests", ctx.qa.problems());
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
