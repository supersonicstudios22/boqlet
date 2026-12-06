// QA-S-115 · Viewer tab: pick an element and read its lines, a line and its elements (O3, both ways); each colour mode
// (coverage, code, source, edited) with colours from the design tokens, also in dark mode (C-55, G-021); section box,
// storey filter, isolate and hide; box-select facade elements in the sheet's model pane → "n lines" → move them to a
// facade code (FL-9 step 5, overrides/batch); shared filters (class, type, material, "changed since" a saved version)
// give the same set in the sheet and in 3D (review D-54, G-024). Headless Chromium: WebGL is software-rendered
// (SwiftShader), so the timings are slower than on a GPU.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl, regenerate } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-115");
const f = await sheetFixture();
const who = f.est;
const timings = {};
const { boq, run } = await newBoq(f, "Viewer", who);
const lines = await qa.allLines(who, run.id); // the summary trace carries every element's GlobalId
const elementsOf = (l) => (l.trace?.elements ?? []).map((e) => e.guid);
const wall = lines.find((l) => l.key === "walls | Exterior - Brick on Block | True |  | m2") ?? lines.find((l) => l.ruleId === "walls" && elementsOf(l).length > 1);
// an edit, so the "edited" colour mode has something to show
const edited = lines.find((l) => l.ruleId !== "walls" && l.source === "measured" && elementsOf(l).length);
await qa.must(who, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: edited.key, quantity: Math.round((edited.quantity ?? 1) * 1.1 * 100) / 100, reason: "QA viewer: edited colour" }] });

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const page = await ctx.newPage();
const viewerUrl = (extra = "") => `${sheetUrl(f, boq)}?tab=viewer${extra}`;
const ready = async () => {
  const started = Date.now();
  await page.locator('[data-testid="viewer"][data-ready="true"]').waitFor({ timeout: 180_000 });
  await page.waitForTimeout(500);
  return Date.now() - started;
};
const attrs = () => page.getByTestId("viewer").evaluate((n) => Object.fromEntries(["data-meshes", "data-visible", "data-focus", "data-scope", "data-picked", "data-mode"].map((a) => [a.slice(5), n.getAttribute(a)])));
const canvasBox = async () => page.getByTestId("viewer-canvas").boundingBox();
const canvasShot = async () => page.getByTestId("viewer-canvas").screenshot();

// 1. open; pick an element → its lines
let started = Date.now();
await page.goto(viewerUrl());
timings.firstReadyMs = (await ready()) + 0;
timings.openToReadyMs = Date.now() - started;
const noWebgl = await page.getByTestId("viewer-no-webgl").count();
const webgl = await page.evaluate(() => { const c = document.createElement("canvas"); const g = c.getContext("webgl2") ?? c.getContext("webgl"); const d = g?.getExtension("WEBGL_debug_renderer_info"); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : g ? "webgl (renderer hidden)" : "none"; });
let a0 = await attrs();
t.ok(noWebgl === 0 && Number(a0.meshes) > 50 && a0.visible === a0.meshes, "the Viewer loads the model (WebGL)", { renderer: webgl, ...a0, ms: timings.openToReadyMs });
await qa.shot(page, "QA-S-115-open");

// click around the canvas centre until one element is picked
const box = await canvasBox();
let picked = null;
for (const [fx, fy] of [[0.5, 0.5], [0.45, 0.55], [0.55, 0.45], [0.4, 0.5], [0.6, 0.5], [0.5, 0.6], [0.5, 0.4], [0.35, 0.6], [0.65, 0.4]]) {
  started = Date.now();
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await page.waitForTimeout(700);
  if ((await attrs()).picked === "1" && (await page.getByTestId("viewer-element").count())) { picked = await page.getByTestId("viewer-element").getAttribute("data-guid"); timings.pickMs = Date.now() - started; break; }
}
t.ok(!!picked, "a click on the model picks one element", { picked, ms: timings.pickMs });
if (picked) {
  await page.getByTestId("viewer-element-lines").waitFor({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(800);
  const shown = await page.locator('[data-testid="viewer-element-line"]').evaluateAll((ls) => ls.map((l) => l.getAttribute("data-key")));
  const expected = lines.filter((l) => elementsOf(l).includes(picked)).map((l) => l.key);
  t.ok(shown.length > 0 && [...new Set(shown)].sort().join("\n") === [...new Set(expected)].sort().join("\n"), "the picked element lists exactly the lines it is measured in (element → lines, O3)", { shown, expected });
  await qa.shot(page, "QA-S-115-picked");
  // a line from there opens the sheet on it
  const open = page.getByTestId("viewer-open-line").first();
  if (await open.count()) {
    const key = await open.getAttribute("data-key");
    await open.click();
    await page.getByTestId("line-detail").waitFor({ timeout: 30_000 }).catch(() => {});
    const u = new URL(page.url());
    t.ok(u.searchParams.get("tab") === "sheet" && u.searchParams.get("line") === key && (await page.getByTestId("line-detail").isVisible().catch(() => false)), "a line in the element panel opens the sheet on that line", { url: page.url().slice(-120), detail: await page.getByTestId("line-detail").isVisible().catch(() => false) });
  } else t.ok(false, "a line in the element panel opens the sheet on that line: a link", null);
}

// line → elements
await page.goto(viewerUrl(`&line=${encodeURIComponent(wall.key)}`));
await ready();
await page.getByTestId("viewer-focus-line").waitFor({ timeout: 30_000 }).catch(() => {});
const focusText = await page.getByTestId("viewer-focus-line").innerText().catch(() => "");
const focusEls = await page.getByTestId("viewer-line-element").count();
a0 = await attrs();
t.ok(focusEls === elementsOf(wall).length && Number(a0.focus) >= elementsOf(wall).length, "a line lists and highlights exactly its elements (line → elements, O3)", { listed: focusEls, trace: elementsOf(wall).length, focus: a0.focus, text: focusText.slice(0, 120) });
await qa.shot(page, "QA-S-115-line-focus");

// 2. colour modes: legend entries with token colours, light then dark
const tokenColours = () => page.evaluate(() => {
  const names = ["blue", "orange", "yellow", "red", "ink"].flatMap((h) => ["", "-mid", "-pale"].map((s) => `--data-${h}${s}`)).concat(["--status-attention", "--highlight", "--card", "--border"]);
  const st = getComputedStyle(document.documentElement);
  const toRgb = (hex) => { const m = /^#([0-9a-f]{6})$/i.exec(hex.trim()); if (!m) return null; const n = parseInt(m[1], 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
  return Object.fromEntries(names.map((n) => [n, toRgb(st.getPropertyValue(n))]));
});
async function modes(label) {
  const tokens = await tokenColours();
  const allowed = new Set(Object.values(tokens).filter(Boolean));
  const out = {};
  for (const m of ["coverage", "code", "source", "edited"]) {
    started = Date.now();
    await page.getByTestId("viewer-mode").selectOption(m);
    await page.waitForTimeout(1200);
    const legend = await page.locator('[data-testid="viewer-legend-entry"]').evaluateAll((es) => es.map((e) => ({ key: e.getAttribute("data-key"), count: Number(e.getAttribute("data-count")), colour: getComputedStyle(e.querySelector("span")).backgroundColor, text: e.innerText.replace(/\s+/g, " ").trim() })));
    out[m] = { ms: Date.now() - started, mode: (await attrs()).mode, legend };
    if (m === "code") await qa.shot(page, `QA-S-115-mode-code-${label}`);
  }
  return { tokens, allowed, out };
}
await page.goto(viewerUrl());
await ready();
const light = await modes("light");
for (const m of ["coverage", "code", "source", "edited"]) {
  const r = light.out[m];
  const off = r.legend.filter((l) => !light.allowed.has(l.colour));
  t.ok(r.mode === m && r.legend.length > 0 && off.length === 0, `colour mode "${m}": a legend whose colours are design tokens`, { legend: r.legend.map((l) => `${l.text} ${l.colour}`), off });
}
t.ok(light.out.coverage.legend.some((l) => /measured/i.test(l.key ?? l.text)), "coverage shows measured elements", light.out.coverage.legend.map((l) => l.key));
t.ok(light.out.edited.legend.some((l) => l.key === "edited" && l.count >= elementsOf(edited).length), "edited mode shows the edited line's elements as edited", light.out.edited.legend.map((l) => [l.key, l.count]));
// legend click picks those elements
const firstEntry = page.locator('[data-testid="viewer-legend-entry"]').first();
const entryCount = Number(await firstEntry.getAttribute("data-count"));
await firstEntry.click();
await page.waitForTimeout(800);
a0 = await attrs();
t.ok(Number(a0.focus) >= entryCount || Number(a0.picked) >= 1 || Number(a0.scope) >= 1, "clicking a legend entry selects its elements", { entryCount, ...a0 });
await firstEntry.click();
// dark mode
await page.getByTestId("theme-switch").click();
await page.getByTestId("theme-dark").click();
await page.keyboard.press("Escape").catch(() => {});
await page.waitForTimeout(1500);
const dark = await modes("dark");
const darkIsDark = await page.evaluate(() => document.documentElement.classList.contains("dark") || document.documentElement.dataset.theme === "dark");
const changedTokens = Object.keys(light.tokens).filter((k) => light.tokens[k] !== dark.tokens[k]);
const darkOff = Object.fromEntries(["coverage", "code", "source", "edited"].map((m) => [m, dark.out[m].legend.filter((l) => !dark.allowed.has(l.colour)).map((l) => l.colour)]));
t.ok(darkIsDark && Object.values(darkOff).every((o) => o.length === 0) && Object.values(dark.out).every((r) => r.legend.length > 0), "in dark mode the legends use the dark theme's tokens", { darkIsDark, changedTokens: changedTokens.length, darkOff });
const canvasBgDark = await page.getByTestId("viewer-canvas").locator("canvas").evaluate((c) => { const g = c.getContext("webgl2") ?? c.getContext("webgl"); return !!g; }).catch(() => null);
await qa.shot(page, "QA-S-115-dark");
await page.getByTestId("theme-switch").click();
await page.getByTestId("theme-light").click();
await page.keyboard.press("Escape").catch(() => {});
await page.waitForTimeout(800);
await page.getByTestId("viewer-mode").selectOption("type");

// 3. section box, storey filter, isolate, hide
const before = await canvasShot();
await page.getByTestId("viewer-section").click();
await page.getByTestId("viewer-section-box").waitFor({ timeout: 10_000 }).catch(() => {});
const sliders = page.getByTestId("viewer-section-box").locator('input[type="range"]');
const sliderCount = await sliders.count();
if (sliderCount) {
  await sliders.nth(sliderCount - 1).focus();
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(800);
}
const cut = await canvasShot();
t.ok(sliderCount === 6 && !before.equals(cut), "the section box has six faces and moving one cuts the model", { sliderCount, imageChanged: !before.equals(cut) });
await qa.shot(page, "QA-S-115-section");
await page.getByTestId("viewer-reset").click();
await page.waitForTimeout(800);
const storeys = await page.getByTestId("viewer-storey").locator("option").evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
const full0 = Number((await attrs()).meshes);
const perStorey = {};
for (const s of storeys) { await page.getByTestId("viewer-storey").selectOption(s); await page.waitForTimeout(700); perStorey[s] = Number((await attrs()).visible); }
t.ok(storeys.length >= 2 && Object.values(perStorey).every((n) => n > 0 && n < full0), "the storey filter shows only that storey's elements", { full: full0, perStorey });
await page.getByTestId("viewer-reset").click();
await page.waitForTimeout(800);
t.ok((await attrs()).visible === String(full0) && (await page.getByTestId("viewer-storey").inputValue()) === "", "Show all brings every element and the storey filter back", await attrs());
// isolate and hide the picked element
let pickedOk = false;
for (const [fx, fy] of [[0.5, 0.5], [0.45, 0.55], [0.55, 0.45], [0.4, 0.5], [0.6, 0.5], [0.5, 0.6]]) {
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await page.waitForTimeout(700);
  if ((await attrs()).picked === "1") { pickedOk = true; break; }
}
if (pickedOk) {
  await page.getByTestId("viewer-isolate").click();
  await page.waitForTimeout(800);
  const iso = Number((await attrs()).visible);
  t.ok(iso >= 1 && iso < full0 / 4, "Isolate shows only the picked element", { visible: iso, of: full0 });
  await qa.shot(page, "QA-S-115-isolate");
  await page.getByTestId("viewer-reset").click();
  await page.waitForTimeout(800);
  for (const [fx, fy] of [[0.5, 0.5], [0.45, 0.55], [0.55, 0.45], [0.4, 0.5]]) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(700);
    if ((await attrs()).picked === "1") break;
  }
  await page.getByTestId("viewer-hide").click();
  await page.waitForTimeout(800);
  const hid = await attrs();
  t.ok(Number(hid.visible) < full0 && Number(hid.visible) >= full0 - 3 && hid.picked === "0", "Hide removes the picked element and clears the selection", { ...hid, of: full0 });
  await page.getByTestId("viewer-reset").click();
} else t.ok(false, "isolate and hide: an element picked", null);

// 5. shared filters, before the sheet's move changes the codes: class, type, material in 3D then on the sheet
const filterIn = async (where, id, pick) => {
  await page.getByTestId(where).getByTestId("sheet-filters").click();
  const sel = page.getByTestId(id);
  await sel.waitFor({ timeout: 60_000 }).catch(() => {});
  const opts = (await sel.count()) ? await sel.locator("option").evaluateAll((os) => os.map((o) => o.value).filter(Boolean)) : [];
  const v = pick(opts);
  if (v) await sel.selectOption(v);
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(1200);
  return { v, opts: opts.length };
};
const shared = {};
for (const [id, pick] of [["filter-class", (o) => (o.includes("IfcWall") ? "IfcWall" : o[0])], ["filter-type", (o) => o.find((x) => /Brick/.test(x)) ?? o[0]], ["filter-material", (o) => o[0]]]) {
  await page.goto(viewerUrl());
  await ready();
  const set = await filterIn("viewer-filter-bar", id, pick);
  const v3d = { ...(await attrs()), count: await page.getByTestId("viewer-filter-bar").getByTestId("filtered-count").innerText().catch(() => "") };
  await page.getByTestId("tab-sheet").click();
  await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  const sheetCount = await page.getByTestId("filtered-count").first().innerText().catch(() => "");
  const sheetRows = await page.getByTestId("sheet-grid").getAttribute("data-lines");
  const num = (s) => Number((/(\d[\d,]*)/.exec(s ?? "") ?? [, ""])[1].replace(/,/g, ""));
  shared[id] = { value: set.v, options: set.opts, viewer: v3d, sheetCount, sheetRows };
  // the menus list only what the lines carry: the as-modelled rules key no line by material, so there is no material menu
  if (id === "filter-material" && set.opts === 0) { console.log("NOTE no material menu: no line of this run is keyed by a material"); continue; }
  t.ok(!!set.v && Number(v3d.scope) > 0 && Number(v3d.scope) < Number(v3d.meshes) && num(v3d.count) > 0 && num(v3d.count) === num(sheetCount) && Number(sheetRows) === num(sheetCount), `shared filter ${id.replace("filter-", "")} set in 3D: the sheet shows the same lines (D-54)`, shared[id]);
  await page.getByTestId("clear-filters").first().click().catch(() => {});
}

// 4. box select in the sheet's model pane → "n lines" → select → move to a facade code
await page.goto(sheetUrl(f, boq));
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
if ((await page.getByTestId("toggle-model").getAttribute("aria-pressed")) !== "true") await page.getByTestId("toggle-model").click();
await ready();
const pane = await canvasBox();
await page.keyboard.down("Shift");
await page.mouse.move(pane.x + pane.width * 0.08, pane.y + pane.height * 0.2);
await page.mouse.down();
await page.mouse.move(pane.x + pane.width * 0.5, pane.y + pane.height * 0.6, { steps: 8 });
await page.mouse.move(pane.x + pane.width * 0.92, pane.y + pane.height * 0.8, { steps: 8 });
await page.mouse.up();
await page.keyboard.up("Shift");
await page.waitForTimeout(1200);
const selText = await page.getByTestId("model-selection").innerText().catch(() => "");
const boxPicked = Number((await attrs()).picked);
t.ok(boxPicked > 1 && /\d+ lines? from \d+ elements?/.test(selText), "shift-drag selects the elements in the box and says how many lines they are in", { picked: boxPicked, text: selText });
await qa.shot(page, "QA-S-115-box");
if (await page.getByTestId("model-selection-check").count()) {
  await page.getByTestId("model-selection-check").click();
  await page.getByTestId("sheet-bulk-bar").waitFor({ timeout: 10_000 });
  const n = Number((/(\d+)/.exec(await page.getByTestId("sheet-bulk-bar").innerText()) ?? [, 0])[1]);
  const nLines = Number((/(\d+) lines?/.exec(selText) ?? [, 0])[1]);
  let target = null;
  for (const q of ["Facade", "Façade", "External wall", "Exterior", "wall"]) {
    await page.getByTestId("bulk-move").fill(q);
    await page.waitForTimeout(800);
    const opt = page.locator('[data-testid="bulk-move-list"] [role=option]').first();
    if (await opt.count()) { target = { q, text: (await opt.innerText()).replace(/\s+/g, " ") }; break; }
  }
  const resp = page.waitForResponse((r) => /\/overrides\/batch$/.test(r.url()), { timeout: 30_000 }).catch(() => null);
  if (target) await page.locator('[data-testid="bulk-move-list"] [role=option]').first().click();
  const r = await resp;
  const body = r ? r.request().postDataJSON() : null;
  t.ok(n === nLines && !!r && r.status() === 200 && body.overrides?.length === n && body.overrides.every((o) => o.codes && Object.keys(o.codes).length), "\"Select these lines\" ticks them and the move sends exactly those lines (overrides/batch)", { ticked: n, nLines, target, status: r?.status(), sent: body?.overrides?.length });
  await page.waitForTimeout(1500);
} else t.ok(false, "the box selection offers Select these lines", selText);

// changed since a saved version: save A (with the edits), edit on B, regenerate, filter in 3D and on the sheet
await regenerate(who, boq.id); // the edits since the last run (the move) are generated first: saving answers 409 not_ready otherwise
const working = (await qa.must(who, "GET", `/boqs/${boq.id}`)).currentRevision;
const issued = await qa.call(who, "POST", `/revisions/${working.id}/issue`, { note: "QA viewer A", notModelledConfirmed: true }, { headers: { "Idempotency-Key": crypto.randomUUID() } });
t.ok(issued.status === 200, "version A is saved", { status: issued.status, code: issued.body?.code });
const after = await regenerate(who, boq.id);
const bLines = await qa.allLines(who, after.id);
const toChange = bLines.filter((l) => l.source === "measured" && l.ruleId === "walls").slice(0, 2);
await qa.must(who, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: toChange.map((l) => ({ lineKey: l.key, quantity: Math.round(l.quantity * 1.2 * 100) / 100, reason: "QA viewer: changed since A" })) });
const after2 = await regenerate(who, boq.id);
await page.goto(viewerUrl());
await ready();
// after Generate, the Viewer tab's "edited" mode shows the edits (they come from the run, not from the saved edits)
await page.getByTestId("viewer-mode").selectOption("edited");
await page.waitForTimeout(1200);
const editedAfterRun = await page.locator('[data-testid="viewer-legend-entry"]').evaluateAll((es) => es.map((e) => [e.getAttribute("data-key"), Number(e.getAttribute("data-count"))]));
console.log("NOTE edited mode after Generate:", JSON.stringify(editedAfterRun));
await page.getByTestId("viewer-mode").selectOption("coverage");
const since = await filterIn("viewer-filter-bar", "filter-changed-since", (o) => o[0]);
await page.waitForTimeout(3000);
const s3d = { ...(await attrs()), count: await page.getByTestId("viewer-filter-bar").getByTestId("filtered-count").innerText().catch(() => "") };
await page.getByTestId("tab-sheet").click();
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.waitForTimeout(2500);
const sinceSheet = { count: await page.getByTestId("filtered-count").first().innerText().catch(() => ""), rows: await page.getByTestId("sheet-grid").getAttribute("data-lines"), keys: await page.locator('[data-testid="sheet-line"]').evaluateAll((rs) => rs.map((r) => r.getAttribute("data-key"))) };
t.ok(!!since.v && toChange.every((l) => sinceSheet.keys.includes(l.key)) && Number(s3d.scope) > 0 && Number(s3d.scope) < Number(s3d.meshes) && /\d/.test(s3d.count) && s3d.count.replace(/\D+/g, " ").trim().split(" ")[0] === sinceSheet.count.replace(/\D+/g, " ").trim().split(" ")[0], "\"changed since A\" shows the changed lines, the same set in 3D and on the sheet (G-024)", { since: since.v, s3d, sheet: { count: sinceSheet.count, rows: sinceSheet.rows }, changed: toChange.map((l) => l.key) });
await qa.shot(page, "QA-S-115-changed-since");

const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await qa.evidence("QA-S-115-viewer", { renderer: webgl, timings, lightModes: Object.fromEntries(Object.entries(light.out).map(([m, r]) => [m, { ms: r.ms, legend: r.legend.map((l) => [l.key, l.count, l.colour]) }])), darkModes: Object.fromEntries(Object.entries(dark.out).map(([m, r]) => [m, r.legend.map((l) => [l.key, l.colour])])), shared, canvasBgDark, after2: after2.id });
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
