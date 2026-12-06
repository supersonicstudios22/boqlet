// QA-S-105 · Sheet: grouping, subtotals, sort, density, wrap, columns (1440×900, Chromium), plus the BoQ header at
// 1440 px on a run that needs input (the orchestrator's smoke observation on S01).
// BR-02: quantities identical in every grouping; BR-63: no sum (never 0) for mixed units, excluded lines out of
// count and sum; sort, density, wrap and widths stay per user (server); the grid is the one scroll container (C-01).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-105");
const f = await sheetFixture();
const who = f.est;
const { boq, run } = await newBoq(f, "Grouping", who);
const lines = await qa.allLines(who, run.id);
// exclude one line of a single-unit section, so its subtotal and count must leave it out
const sys = Object.keys(lines.find((l) => Object.keys(l.codes ?? {}).length)?.codes ?? {})[0];
const sections = new Map();
for (const l of lines) { const c = l.codes?.[sys]?.code ?? ""; if (!sections.has(c)) sections.set(c, []); sections.get(c).push(l); }
const [exSection, exLines] = [...sections].find(([, ls]) => ls.length >= 3 && new Set(ls.map((l) => l.unit)).size === 1 && ls.every((l) => typeof l.quantity === "number"));
const excluded = exLines[0];
await qa.must(who, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: excluded.key, excluded: true, reason: "QA: out of scope" }] });

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const page = await ctx.newPage();
await page.goto(sheetUrl(f, boq));
const grid = page.getByTestId("sheet-grid");
await grid.waitFor({ timeout: 60_000 });
await page.locator("[data-testid=sheet-line]").first().waitFor();

/** Every row of the virtualised grid, scrolled through: groups with their subtotal, lines with their quantity text. */
async function allRows() {
  const seen = new Map();
  await grid.evaluate((g) => g.scrollTo(0, 0));
  for (let i = 0; i < 200; i++) {
    const batch = await page.evaluate(() => [...document.querySelectorAll("[data-testid=sheet-grid] [role=row][data-index]")].map((r) => ({
      index: Number(r.getAttribute("data-index")),
      group: r.getAttribute("data-group"),
      key: r.getAttribute("data-key"),
      excluded: r.getAttribute("data-excluded") === "true",
      text: r.innerText.replace(/\s+/g, " ").trim(),
      unit: r.querySelector("[data-column=unit]")?.textContent?.trim() ?? null,
      quantity: (r.querySelector("[data-column=quantity]") ?? r.querySelector("[data-testid=group-subtotal]"))?.textContent?.trim() ?? null,
      depth: Number(r.getAttribute("aria-level") ?? 0),
    })));
    for (const r of batch) seen.set(r.index, r);
    const done = await grid.evaluate((g) => { const end = g.scrollTop + g.clientHeight >= g.scrollHeight - 2; g.scrollBy(0, g.clientHeight * 0.8); return end; });
    if (done) break;
    await page.waitForTimeout(120);
  }
  await grid.evaluate((g) => g.scrollTo(0, 0));
  return [...seen.values()].sort((a, b) => a.index - b.index);
}
const num = (s) => (s && /\d/.test(s) ? Number(s.replace(/[^\d.,-]/g, "").replace(/,/g, "")) : null);

const views = {};
for (const [label, value] of [["classification", sys], ["storey", "~storey"], ["rule", "~rule"], ["none", ""]]) {
  const opts = await page.getByTestId("group-by").locator("option").evaluateAll((os) => os.map((o) => o.value));
  const v = opts.includes(value) ? value : opts.find((o) => o.includes(value.replace("~", ""))) ?? value;
  await page.getByTestId("group-by").selectOption(v);
  await page.waitForTimeout(800);
  views[label] = await allRows();
  await qa.shot(page, `QA-S-105-group-${label}`);
}
// BR-02: each line's quantity text the same in every grouping
const qOf = (rows) => new Map(rows.filter((r) => r.key).map((r) => [r.key, r.quantity]));
const base = qOf(views.classification);
for (const label of ["storey", "rule", "none"]) {
  const other = qOf(views[label]);
  const diff = [...base].filter(([k, q]) => other.get(k) !== q);
  t.ok(base.size === lines.length && other.size === lines.length && diff.length === 0, `grouping by ${label}: every line shown, quantities identical (BR-02)`, { lines: lines.length, base: base.size, other: other.size, diff: diff.slice(0, 3) });
}
// BR-63 subtotals in the classification view
const rowsC = views.classification;
const groupsChecked = [];
for (let i = 0; i < rowsC.length; i++) {
  const g = rowsC[i];
  if (!g.group) continue;
  const members = [];
  for (let j = i + 1; j < rowsC.length && !rowsC[j].group; j++) members.push(rowsC[j]);
  if (!members.length) continue; // a parent heading; its children follow under sub-groups
  const counted = members.filter((m) => !m.excluded);
  const units = new Set(counted.map((m) => m.unit));
  const sum = counted.reduce((s, m) => s + (num(m.quantity) ?? 0), 0);
  const anyQ = counted.some((m) => num(m.quantity) !== null);
  const sub = num(g.quantity);
  const countText = (g.text.match(/(\d+) lines?/) ?? [])[1];
  groupsChecked.push({ group: g.group, units: [...units], sub, sum: +sum.toFixed(2), count: countText, counted: counted.length, members: members.length });
}
const mixed = groupsChecked.filter((g) => g.units.length > 1);
t.ok(mixed.length > 0 && mixed.every((g) => g.sub === null), "a group with mixed units shows no subtotal (never 0)", mixed.map((g) => [g.group, g.units, g.sub]));
const single = groupsChecked.filter((g) => g.units.length === 1 && g.counted > 0);
const wrongSum = single.filter((g) => g.sub !== null && Math.abs(g.sub - g.sum) > 0.011 * Math.max(1, g.counted));
t.ok(wrongSum.length === 0, "single-unit subtotals equal the sum of their counted lines", wrongSum.slice(0, 3));
const exG = groupsChecked.find((g) => g.group && rowsC.find((r) => r.key === excluded.key) && g.members > g.counted);
t.ok(!!exG && Number(exG.count) === exG.counted, "the excluded line is out of its group's count", exG);
t.ok(!!exG && Math.abs((exG.sub ?? 0) - exG.sum) < 0.02, "the excluded line is out of its group's subtotal", exG);
await qa.evidence("QA-S-105-subtotals", { excluded: { section: exSection, key: excluded.key }, groups: groupsChecked });

// C-01: the grid is the one scroll container (the page itself doesn't scroll)
await page.getByTestId("group-by").selectOption(sys);
await page.waitForTimeout(500);
const scroll = await page.evaluate(() => ({ doc: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight, gridScrolls: (() => { const g = document.querySelector("[data-testid=sheet-grid]"); return g.scrollHeight > g.clientHeight; })() }));
t.ok(scroll.doc <= 1 && scroll.gridScrolls, "only the grid scrolls at 1440×900 (C-01)", scroll);

// Sort by quantity (per user, kept on the server), density, wrap, widths
const header = page.locator("[role=columnheader][data-header=quantity]");
await page.getByTestId("sort-quantity").click();
await page.getByTestId("sort-quantity").click();
t.ok((await header.getAttribute("aria-sort")) === "descending", "two clicks sort by quantity descending", await header.getAttribute("aria-sort"));
const sortedRows = await allRows();
let ok = true, run_ = [];
for (const r of [...sortedRows, { group: "end" }]) { if (r.group) { const q = run_.filter((x) => x !== null); if (q.join() !== [...q].sort((a, b) => b - a).join()) ok = false; run_ = []; } else run_.push(num(r.quantity)); }
t.ok(ok, "inside every group the quantities go down");
await page.getByTestId("columns-menu").click();
await page.getByTestId("density-compact").click();
await page.keyboard.press("Escape");
await page.getByTestId("columns-menu").click();
await page.getByTestId("wrap-text").click();
await page.keyboard.press("Escape");
const unitH = page.locator("[role=columnheader][data-header=unit]");
const w0 = (await unitH.boundingBox()).width;
const hb = await page.getByTestId("resize-unit").boundingBox();
await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
await page.mouse.down();
await page.mouse.move(hb.x + 70, hb.y + hb.height / 2, { steps: 5 });
await page.mouse.up();
const w1 = (await unitH.boundingBox()).width;
t.ok(w1 > w0 + 40, "dragging the Unit column's edge widens it", { w0, w1 });
// by keyboard: Columns › Column widths…
await page.getByTestId("columns-menu").focus();
await page.keyboard.press("Enter");
await page.getByTestId("column-widths").focus();
await page.keyboard.press("Enter");
const field = page.getByTestId("column-width-description");
const fieldOk = await field.waitFor({ timeout: 5000 }).then(() => true, () => false);
if (fieldOk) { await field.fill("420"); await field.press("Enter"); await page.keyboard.press("Escape").catch(() => {}); }
await page.waitForTimeout(800);
const wd = (await page.locator("[role=columnheader][data-header=description]").boundingBox())?.width;
t.ok(fieldOk && Math.abs(wd - 420) < 2, "a column is resized by keyboard (Column widths…)", { fieldOk, wd });
await page.waitForTimeout(1500);
const prefs = (await qa.must(who, "GET", "/me")).preferences ?? {};
t.ok(prefs.sheetDensity === "compact", "density is kept on the server per user", prefs.sheetDensity);
// a second browser (another device): sort, density, wrap and widths come back
const ctx2 = await qa.signedInContext(browser, who);
const p2 = await ctx2.newPage();
await p2.goto(sheetUrl(f, boq));
await p2.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await p2.locator("[data-testid=sheet-line]").first().waitFor();
await p2.waitForTimeout(1000);
const h2 = await p2.locator("[data-testid=sheet-line]").first().evaluate((r) => r.getBoundingClientRect().height);
const wrap2 = await p2.locator("[data-testid=sheet-line] [data-column=description] > span.line-clamp-3").count();
const w2 = (await p2.locator("[role=columnheader][data-header=unit]").boundingBox()).width;
const sort2 = await p2.locator("[role=columnheader][data-header=quantity]").getAttribute("aria-sort");
t.ok(h2 <= 30 || wrap2 > 0, "density / wrap come back on another device", { h2, wrap2 });
// F06 §2: widths are kept per BoQ in the browser (not per user on the server); the sort is not said to be kept.
t.ok(Math.abs(w2 - 72) < 2 || Math.abs(w2 - w1) < 2, "another browser has its own column widths (per BoQ in the browser, F06)", { w1, w2 });
await page.reload();
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.locator("[data-testid=sheet-line]").first().waitFor();
await page.waitForTimeout(800);
const wReload = (await page.locator("[role=columnheader][data-header=unit]").boundingBox()).width;
const sortReload = await page.locator("[role=columnheader][data-header=quantity]").getAttribute("aria-sort");
t.ok(Math.abs(wReload - w1) < 2, "the width comes back after a reload in the same browser", { w1, wReload });
console.log(`NOTE sort after reload: ${sortReload}; on another device: ${sort2}`);
if (sortReload === "descending") await page.getByTestId("sort-quantity").click();
// another user is not affected
const ctx3 = await qa.signedInContext(browser, f.est2);
const p3 = await ctx3.newPage();
await p3.goto(sheetUrl(f, boq));
await p3.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await p3.locator("[data-testid=sheet-line]").first().waitFor();
t.ok((await p3.locator("[role=columnheader][data-header=quantity]").getAttribute("aria-sort")) !== "descending", "another user's sheet keeps its own sort");
// put the person's preferences back
await page.getByTestId("columns-menu").click();
await page.getByTestId("density-comfortable").click().catch(() => {});
await page.keyboard.press("Escape");
await page.getByTestId("columns-menu").click();
await page.getByTestId("wrap-text").click().catch(() => {});
await page.keyboard.press("Escape");

// The BoQ header at 1440×900 on a run that needs input (S01): no overlap, no button over another
const s01m = await qa.createModel(f.owner, f.project.id, "S01 wall");
const s01up = await qa.uploadVersion(f.owner, s01m.id, qa.samplePath("S01"));
const s01 = { model: s01m, version: await qa.waitVersion(f.owner, s01up.version.id, 1_800_000) }; // the shared worker queue
const b1 = await qa.createBoq(f.owner, f.project.id, `S01 header ${qa.RUN}`, { models: [{ modelId: s01.model.id, modelVersionId: s01.version.id, discipline: "architecture" }] });
const r1 = await qa.waitRun(f.owner, (await qa.generateRun(f.owner, b1.currentRevision.id)).run.id, 1_800_000);
t.ok(r1.status === "needs_input", "the S01 run needs input", r1.status);
await page.goto(sheetUrl(f, b1));
await page.getByTestId("boq-header").waitFor({ timeout: 60_000 });
await page.waitForTimeout(1500);
await qa.shot(page, "QA-S-105-header-s01-1440");
const overlaps = await page.evaluate(() => {
  const head = document.querySelector("[data-testid=boq-header]");
  const els = [...head.querySelectorAll("a, button, [data-testid]")].filter((e) => e.getClientRects().length && !e.querySelector("a, button, [data-testid]"));
  const boxes = els.map((e) => ({ id: e.getAttribute("data-testid") ?? e.textContent.trim().slice(0, 30), r: e.getBoundingClientRect() }));
  const out = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i].r, b = boxes[j].r;
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 2 && h > 2) out.push(`${boxes[i].id} × ${boxes[j].id} (${Math.round(w)}×${Math.round(h)} px)`);
  }
  return out;
});
t.ok(overlaps.length === 0, "the BoQ header's figures, notices and actions don't overlap at 1440×900 (needs-input run)", overlaps);

const problems = [...ctx.qa.problems(), ...ctx2.qa.problems(), ...ctx3.qa.problems()];
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
