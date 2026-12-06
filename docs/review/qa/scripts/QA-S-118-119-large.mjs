// QA-S-118 · A sheet with thousands of lines (browser-grouped). The plan's way, 5,000 rows through "Import lines", holds
// the API for minutes (SHEET-10: one batch of N manual lines costs O(N²)), so: the batch cost is measured at 250, 500
// and 1,000 lines; "Import lines" runs through the dialog with 300 rows; then the run is made 5,000 lines the way the
// e2e harness does (inflateRun, QA-S-sheet-fixture.mjs). First row, scroll, filter, sort, search typing, an edit.
// QA-S-119 · Above 20,000 lines (server-grouped): a Duplex run inflated to 25,000 lines; groups collapsed with
// subtotals, a group's lines 500 at a time, detail on click, a
// quantity edit with a reason, tick a group / every filtered line (`/lines/keys`), move and exclude, drag a line onto
// another, add a manual line (G-057), group by storey / measured as, the filters named as not applied.
// Timings are taken on the shared local stack while other QA agents run (see the results' Notes).
// QA_ONLY=118 or 119 runs one of the two.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl, regenerate, inflateRun } from "./QA-S-sheet-fixture.mjs";

const only = process.env.QA_ONLY;
const f = await sheetFixture();
const who = f.est;
const WORDS = ["Wall plaster", "Slab screed", "Door ironmongery", "Window sealant", "Roof membrane", "Floor tiling", "Ceiling board", "Skirting", "Paint coat", "Waterproofing"];
const CODES = ["A.01", "A.02", "A.03", "B.01", "B.02", "B.03", "C.01", "C.02", "D.01", "D.02", "E.01", "E.02"];
const UNITS = ["m2", "m", "m3", "nr", "item", "kg"];
const rowsFor = (n, tag) => Array.from({ length: n }, (_, i) => [CODES[i % CODES.length], `${WORDS[i % WORDS.length]} ${tag} ${String(i + 1).padStart(5, "0")}`, UNITS[(i * 7) % UNITS.length], String(((i * 37) % 997) + 0.25)]);
const timings = {};
const browser = await chromium.launch();

async function openTimed(page, url, firstSel) {
  const started = Date.now();
  await page.goto(url, { waitUntil: "commit" });
  await page.locator(firstSel).first().waitFor({ timeout: 180_000 });
  return Date.now() - started;
}
async function longTasksWhileTyping(page, word) {
  await page.evaluate(() => { window.__lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push({ s: e.startTime, d: e.duration }))).observe({ type: "longtask" }); window.__k = []; addEventListener("keydown", () => window.__k.push(performance.now()), true); });
  const search = page.getByTestId("sheet-search");
  await search.click();
  await search.fill("");
  await search.pressSequentially(word, { delay: 120 });
  await page.waitForTimeout(1500);
  return page.evaluate(() => { const last = Math.max(...window.__k) + 300; return Math.round(Math.max(0, ...window.__lt.filter((t) => t.s < last).map((t) => t.d))); });
}

// ───────────────────────────── QA-S-118 ─────────────────────────────
if (only !== "119") {
  const t = qa.checks("QA-S-118");
  // the cost of one batch of N manual lines (the app's Import lines / Excel import path)
  const scale = {};
  for (const n of [250, 500, 1000]) {
    const { boq: b } = await newBoq(f, `Batch ${n}`, who);
    const items = rowsFor(n, `b${n}`).map((r, i) => ({ item: { id: `qa-b${n}-${i}`, kind: "other", description: r[1], unit: r[2], quantity: Number(r[3]) }, codes: { "acme-cost-codes": r[0] } }));
    const s0 = Date.now();
    const res = await qa.call(who, "POST", `/boqs/${b.id}/overrides/batch`, { manualItems: items }, { timeoutMs: 600_000 });
    scale[n] = { status: res.status, ms: Date.now() - s0 };
  }
  timings.manualBatch = scale;
  // 5,000 lines in one batch took about 4 minutes on 2026-12-06 and held the API's connections (SHEET-10)
  t.ok(scale[1000].status === 200 && scale[1000].ms <= 5000, "a batch of 1,000 manual lines (an Import lines of 1,000 rows) is saved within 5 s", scale);
  const { boq } = await newBoq(f, "Large 5k", who);
  const dir = path.join(os.tmpdir(), `qa-s-118-${qa.RUN}`);
  await mkdir(dir, { recursive: true });
  const csvPath = path.join(dir, "qa-300-lines.csv");
  await writeFile(csvPath, ["Code,Description,Unit,Quantity", ...rowsFor(300, "k5").map((r) => r.join(","))].join("\r\n"));
  const ctx = await qa.signedInContext(browser, who);
  const page = await ctx.newPage();
  await page.goto(sheetUrl(f, boq));
  await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
  // Import lines: the dialog, 300 rows
  let started = Date.now();
  await page.getByTestId("import-lines").click();
  await page.getByTestId("line-import-file").setInputFiles(csvPath);
  await page.getByTestId("line-import-result").waitFor({ timeout: 180_000 });
  await page.waitForFunction(() => /300 lines to add/.test(document.querySelector("[data-testid=line-import-result]")?.textContent ?? ""), null, { timeout: 180_000 }).catch(() => {});
  timings.import300ReadBuildMs = Date.now() - started;
  const resultText = (await page.getByTestId("line-import-result").innerText()).slice(0, 120).replace(/\s+/g, " ");
  started = Date.now();
  const applied = page.waitForResponse((r) => /\/overrides\/batch$/.test(r.url()), { timeout: 600_000 });
  await page.getByTestId("line-import-apply").click();
  const ar = await applied;
  timings.import300ApplyMs = Date.now() - started;
  t.ok(ar.status() === 200, "300 rows are added through Import lines", { status: ar.status(), resultText, read: timings.import300ReadBuildMs, apply: timings.import300ApplyMs });
  let run = await regenerate(who, boq.id);
  t.ok(run.status === "complete" && run.stats.lines === 344, "Generate places them (344 lines)", { status: run.status, lines: run.stats?.lines });
  started = Date.now();
  t.ok((await inflateRun(run.id, 5000)) === 5000, "the run is made 5,000 lines (as the e2e harness's inflate)");
  run = await qa.must(who, "GET", `/runs/${run.id}`);
  // first row (warm once, then 3)
  const url = sheetUrl(f, boq);
  await openTimed(page, url, "[data-testid=sheet-line]");
  const firsts = [];
  for (let i = 0; i < 3; i++) firsts.push(await openTimed(page, url, "[data-testid=sheet-line]"));
  timings.firstRow5k = firsts;
  const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  t.ok(median(firsts) <= 4000, "the first row within the nightly's 4 s gate (G-055 blocked: a miss links there)", firsts);
  const grid = page.getByTestId("sheet-grid");
  t.ok(Number(await grid.getAttribute("data-lines")) === 5000, "the sheet holds every line (browser-grouped)", await grid.getAttribute("data-lines"));
  // scroll top to bottom
  started = Date.now();
  const frames = await page.evaluate(async () => {
    const g = document.querySelector("[data-testid=sheet-grid]");
    const gaps = []; let last = performance.now();
    while (g.scrollTop + g.clientHeight < g.scrollHeight - 2) { g.scrollBy(0, g.clientHeight); await new Promise((r) => requestAnimationFrame(r)); const now = performance.now(); gaps.push(now - last); last = now; }
    const rendered = g.querySelectorAll("[data-testid=sheet-line]").length;
    return { steps: gaps.length, worstFrameMs: Math.round(Math.max(...gaps)), meanFrameMs: Math.round(gaps.reduce((s, x) => s + x, 0) / gaps.length), rendered };
  });
  timings.scroll5k = { ...frames, totalMs: Date.now() - started };
  t.ok(frames.rendered < 200 && frames.worstFrameMs < 250, "scrolling top to bottom is virtualised and smooth (rows drawn < 200, worst frame < 250 ms)", timings.scroll5k);
  await grid.evaluate((g) => g.scrollTo(0, 0));
  // search typing
  const typing = [];
  for (let i = 0; i < 3; i++) typing.push(await longTasksWhileTyping(page, "wall"));
  timings.searchLongestTask5k = typing;
  t.ok(median(typing) <= 100, "typing in the search: the longest task <= 100 ms (E-33)", typing);
  started = Date.now();
  await page.getByTestId("sheet-search").fill("Door ironmongery k5 00023");
  await page.locator('[data-testid=sheet-line]').first().waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=sheet-line]").length <= 20, null, { timeout: 10_000 }).catch(() => {});
  timings.filter5kMs = Date.now() - started;
  const filtered = await page.locator("[data-testid=sheet-line]").count();
  t.ok(filtered >= 1 && filtered <= 20, "the search filters the 5,000 lines", { filtered, ms: timings.filter5kMs });
  await page.getByTestId("sheet-search").fill("");
  // sort by quantity
  started = Date.now();
  await page.getByTestId("sort-quantity").click();
  await page.waitForFunction(() => document.querySelector("[role=columnheader][data-header=quantity]")?.getAttribute("aria-sort") === "ascending");
  await page.waitForTimeout(50);
  timings.sort5kMs = Date.now() - started;
  t.ok(timings.sort5kMs < 2000, "sorting 5,000 lines by quantity takes < 2 s", timings.sort5kMs);
  await page.getByTestId("sort-quantity").click();
  await page.getByTestId("sort-quantity").click();
  // edit a cell
  const line = page.locator('[data-testid="sheet-line"][data-source="manual"]').first();
  await line.locator('[data-column="description"]').dblclick();
  await page.getByTestId("cell-editor").fill("QA edited in the 5k sheet");
  started = Date.now();
  const er = page.waitForResponse((r) => /\/overrides\/batch$/.test(r.url()));
  await page.getByTestId("cell-editor").press("Enter");
  const erRes = await er;
  await line.locator('[data-column="description"]').filter({ hasText: "QA edited in the 5k sheet" }).waitFor({ timeout: 10_000 }).catch(() => {});
  timings.edit5kMs = Date.now() - started;
  t.ok(erRes.status() === 200, "an edit in the 5,000-line sheet is applied", { status: erRes.status(), ms: timings.edit5kMs });
  await qa.shot(page, "QA-S-118-5k-sheet");
  const problems = ctx.qa.problems();
  t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
  await ctx.close();
  await qa.evidence("QA-S-118-timings", timings);
  if (t.done() !== "pass") process.exitCode = 1;
}

// ───────────────────────────── QA-S-119 ─────────────────────────────
if (only !== "118") {
  const t = qa.checks("QA-S-119");
  const { boq, run: run0 } = await newBoq(f, "Large 25k", who);
  let started = Date.now();
  t.ok((await inflateRun(run0.id, 25_000)) === 25_000, "a Duplex run inflated to 25,000 lines (as the e2e harness)");
  const run = await qa.must(who, "GET", `/runs/${run0.id}`);
  const ctx = await qa.signedInContext(browser, who);
  const page = await ctx.newPage();
  const url = sheetUrl(f, boq);
  await openTimed(page, url, "[data-testid=sheet-group]");
  const opens = [];
  for (let i = 0; i < 3; i++) opens.push(await openTimed(page, url, "[data-testid=sheet-group]"));
  timings.firstGroups25k = opens;
  const large = page.getByTestId("large-sheet");
  t.ok(Number(await large.getAttribute("data-total")) === run.stats.lines, "the sheet opens server-grouped with the run's total", { total: await large.getAttribute("data-total"), opens });
  t.ok((await page.locator('[data-testid="sheet-group"][data-open="true"]').count()) === 0 && (await page.getByTestId("sheet-line").count()) === 0, "its groups open collapsed, no line loaded");
  const subtotals = await page.getByTestId("sheet-group-subtotal").allInnerTexts();
  t.ok(subtotals.length > 0, "the groups show subtotals (or none for mixed units)", subtotals.slice(0, 6));
  await qa.shot(page, "QA-S-119-groups");
  // the header's run figures at 1440×900 with a five-digit line count
  const overlap = await page.evaluate(() => {
    const ids = ["run-line-count", "run-generated", "run-complete", "run-to-confirm", "models-to-check"];
    const boxes = ids.map((id) => [id, document.querySelector(`[data-testid=${id}]`)?.getBoundingClientRect()]).filter(([, r]) => r && r.width);
    const out = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i][1], b = boxes[j][1];
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > 1) out.push(`${boxes[i][0]} × ${boxes[j][0]} (${Math.round(w)} px)`);
    }
    return out;
  });
  t.ok(overlap.length === 0, "the header's \"25,000 lines\" doesn't overlap the run status at 1440×900", overlap);
  // open a group: 500 at a time
  const g0 = page.getByTestId("sheet-group").first();
  started = Date.now();
  await g0.getByTestId("sheet-group-toggle").click();
  await page.getByTestId("sheet-line").first().waitFor({ timeout: 60_000 });
  timings.openGroup25kMs = Date.now() - started;
  const firstPage = await page.getByTestId("sheet-line").count();
  const more = page.getByTestId("sheet-more-lines");
  t.ok(firstPage <= 500 && firstPage > 0 && (await more.count()) > 0, "a group's lines come 500 at a time with \"more\"", { firstPage, more: await more.count(), ms: timings.openGroup25kMs });
  // click a line: its detail (G-003)
  const line = page.getByTestId("sheet-line").first();
  started = Date.now();
  const detailRead = page.waitForResponse((r) => r.url().includes("/lines/by-key"), { timeout: 60_000 });
  await line.getByTestId("large-quantity").click();
  await page.getByTestId("line-detail").waitFor({ timeout: 60_000 });
  timings.detail25kMs = Date.now() - started;
  t.ok((await detailRead).ok(), "a click opens the line's detail (G-003)", timings.detail25kMs);
  // double-click a quantity: edit with a reason
  await line.getByTestId("large-quantity").dblclick();
  await line.getByTestId("large-quantity-input").fill("42.5");
  await line.getByTestId("large-quantity-input").press("Enter");
  await page.getByTestId("reason-input").fill("QA 25k quantity");
  started = Date.now();
  await page.getByTestId("reason-confirm").click();
  const editedOk = await line.getByTestId("large-quantity").filter({ hasText: "42.5" }).waitFor({ timeout: 30_000 }).then(() => true, () => false);
  timings.edit25kMs = Date.now() - started;
  t.ok(editedOk && (await line.getAttribute("data-edited")) === "true", "a quantity edited with a reason shows at once", timings.edit25kMs);
  // tick a whole group: at once, keys from /lines/keys, no lines loaded
  const keysReqs = [];
  page.on("request", (r) => { if (/\/lines\/keys/.test(r.url())) keysReqs.push(r.url()); });
  const g1 = page.getByTestId("sheet-group").nth(1);
  started = Date.now();
  await g1.getByTestId("group-check").check();
  const tickNow = Date.now() - started;
  await page.getByTestId("sheet-bulk-bar").waitFor({ timeout: 30_000 });
  timings.tickGroup25kMs = Date.now() - started;
  t.ok(tickNow < 500 && keysReqs.length > 0, "a group's tick shows at once and its keys come from /lines/keys", { tickNow, bar: timings.tickGroup25kMs, keysReqs: keysReqs.length });
  const groupBulkText = (await page.getByTestId("sheet-bulk-bar").innerText()).replace(/\s+/g, " ");
  await g1.getByTestId("group-check").uncheck();
  await page.getByTestId("sheet-bulk-bar").waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  // every line the filter leaves (a Duplex line repeated: ~570 lines): tick, move, exclude
  const word = "Bearing Footing";
  const expected = (await qa.must(who, "GET", `/runs/${run.id}/lines/keys?q=${encodeURIComponent(word)}`)).total;
  started = Date.now();
  await page.getByTestId("sheet-search").fill(word);
  await page.getByTestId("filtered-count").waitFor({ timeout: 30_000 }).catch(() => {});
  await page.getByTestId("sheet-group").first().waitFor({ timeout: 30_000 });
  timings.filter25kMs = Date.now() - started;
  await page.waitForTimeout(1000);
  // the large sheet ticks what the filter leaves group by group (its group boxes; no header box while collapsed)
  const tickAll = async () => { const boxes = page.getByTestId("group-check"); for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).check(); };
  await tickAll();
  await page.getByTestId("sheet-bulk-bar").waitFor({ timeout: 30_000 });
  const bulkText = (await page.getByTestId("sheet-bulk-bar").innerText()).replace(/\s+/g, " ");
  t.ok(bulkText.includes(String(expected)) || bulkText.includes(expected.toLocaleString("en-US")), "ticking every filtered line counts them all", { bulkText: bulkText.slice(0, 80), expected });
  const moveTo = "E.02";
  started = Date.now();
  const moved = page.waitForResponse((r) => /\/overrides\/batch$/.test(r.url()), { timeout: 600_000 });
  await page.getByTestId("bulk-move").fill(moveTo);
  await page.locator('[data-testid="bulk-move-list"] [role=option]').first().click();
  const mr = await moved;
  timings.moveFiltered25kMs = Date.now() - started;
  const moveBody = mr.request().postDataJSON();
  t.ok(mr.status() === 200 && moveBody.overrides?.length === expected, "moving them sends exactly those lines", { status: mr.status(), sent: moveBody.overrides?.length, expected, ms: timings.moveFiltered25kMs });
  await page.waitForTimeout(1500);
  if (!(await page.getByTestId("sheet-bulk-bar").isVisible().catch(() => false))) {
    await page.getByTestId("sheet-search").fill(word);
    await page.waitForTimeout(2500);
    await tickAll();
    await page.getByTestId("sheet-bulk-bar").waitFor({ timeout: 30_000 });
  }
  const exclReq = page.waitForResponse((r) => /\/overrides\/batch$/.test(r.url()), { timeout: 600_000 });
  await page.getByTestId("bulk-exclude").click();
  await page.getByTestId("reason-input").fill("QA 25k bulk exclude");
  started = Date.now();
  await page.getByTestId("reason-confirm").click();
  const xr = await exclReq;
  timings.excludeFiltered25kMs = Date.now() - started;
  const xBody = xr.request().postDataJSON();
  t.ok(xr.status() === 200 && xBody.overrides?.length === expected && xBody.overrides.every((o) => o.excluded), "excluding them sends exactly those lines, excluded", { status: xr.status(), sent: xBody.overrides?.length, expected, ms: timings.excludeFiltered25kMs });
  await page.getByTestId("clear-filters").click().catch(() => {});
  await page.waitForTimeout(1000);
  if ((await page.getByTestId("sheet-group").first().getAttribute("data-open")) !== "true") await page.getByTestId("sheet-group").first().getByTestId("sheet-group-toggle").click().catch(() => {});
  await page.getByTestId("sheet-line").first().waitFor({ timeout: 60_000 }).catch(() => {});
  // drag a line onto another (in the open group)
  const lines2 = page.getByTestId("sheet-line");
  if ((await lines2.count()) >= 3) {
    const from = lines2.nth(2), onto = lines2.nth(0);
    const fromKey = await from.getAttribute("data-key"), ontoKey = await onto.getAttribute("data-key");
    const dr = page.waitForResponse((r) => /\/overrides\/batch$/.test(r.url()), { timeout: 20_000 }).catch(() => null);
    await from.dragTo(onto, { sourcePosition: { x: 300, y: 10 }, targetPosition: { x: 300, y: 10 } });
    const d = await dr;
    const body = d ? d.request().postDataJSON() : null;
    t.ok(!!d && d.status() === 200 && body.overrides?.some((o) => o.lineKey === fromKey && o.sortAfter === ontoKey), "dragging a line onto another saves its place (sortAfter)", { status: d?.status(), body: body?.overrides?.slice(0, 1) });
  } else t.ok(false, "dragging a line onto another: an open group with lines", await lines2.count());
  // add a manual line: no "Not found" (G-057)
  const byKeyReads = [];
  page.on("response", (r) => { if (r.url().includes("/lines/by-key") && r.status() === 404) byKeyReads.push(r.url()); });
  await page.getByTestId("add-line").click();
  await page.getByTestId("manual-description").fill("QA site fence 25k");
  await page.getByTestId("manual-quantity").fill("40");
  await page.getByTestId("manual-save").click();
  const pendingOk = await page.getByTestId("large-sheet-pending").filter({ hasText: "QA site fence 25k" }).waitFor({ timeout: 30_000 }).then(() => true, () => false);
  t.ok(pendingOk && (await large.isVisible()) && byKeyReads.length === 0 && !/not found/i.test(await page.locator("main").innerText()), "a saved manual line is listed on top; the page is not \"Not found\" (G-057)", { pendingOk, byKeyReads });
  // group by storey / measured as
  for (const g of ["~storey", "~rule"]) {
    started = Date.now();
    await page.getByTestId("group-by").selectOption(g);
    await page.getByTestId("sheet-group").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(300);
    timings[`groupBy${g}25kMs`] = Date.now() - started;
    t.ok((await page.getByTestId("sheet-group").count()) >= 1, `grouping by ${g} works on the server`, { groups: await page.getByTestId("sheet-group").count(), ms: timings[`groupBy${g}25kMs`] });
  }
  // the filters the server doesn't apply are named
  // the large sheet offers no IFC class list; the class is set in the Viewer tab (shared filters, D-54) and the sheet names it
  await page.getByTestId("sheet-filters").click();
  const sheetOffersClass = await page.getByTestId("filter-class").count();
  await page.keyboard.press("Escape").catch(() => {});
  await page.getByTestId("tab-viewer").click();
  await page.getByTestId("viewer-filter-bar").waitFor({ timeout: 60_000 });
  await page.getByTestId("viewer-filter-bar").getByTestId("sheet-filters").click();
  const cls = page.getByTestId("filter-class");
  await cls.waitFor({ timeout: 120_000 }).catch(() => {});
  const clsOpts = (await cls.count()) ? await cls.locator("option").evaluateAll((os) => os.map((o) => o.value).filter(Boolean)) : [];
  if (clsOpts[0]) await cls.selectOption(clsOpts.includes("IfcWall") ? "IfcWall" : clsOpts[0]);
  await page.keyboard.press("Escape").catch(() => {});
  await page.getByTestId("tab-sheet").click();
  await page.getByTestId("large-sheet").waitFor({ timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  console.log("NOTE large sheet offers the IFC class filter:", sheetOffersClass > 0, "viewer class options:", clsOpts.length);
  const notApplied = await page.getByTestId("large-filters-not-applied").innerText().catch(() => "");
  t.ok(notApplied.length > 0, "the IFC class / type / \"only these lines\" filters are named as not applied (known-limitations)", notApplied.slice(0, 200));
  await qa.shot(page, "QA-S-119-after");
  const problems = ctx.qa.problems();
  t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
  await ctx.close();
  await qa.evidence("QA-S-118-119-timings", timings);
  if (t.done() !== "pass") process.exitCode = 1;
}
await browser.close();
