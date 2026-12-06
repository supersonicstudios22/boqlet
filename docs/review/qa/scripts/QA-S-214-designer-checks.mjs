// QA-S-214 · Persona: a designer's look at the estimator's BoQ workspace. A 600-line BoQ (S05's run made 600 lines
// the way the e2e harness does, inflateRun) at compact, default and comfortable density; every status tag the
// workspace shows, by text and style (one vocabulary, review C-54); the empty and read-only states; the flow by
// keyboard only (tabs, the sheet, a line's detail, a manual line); 200 % zoom (1440×900 at 200 % = 720×450 CSS px);
// axe-core on the key screens. Screenshots of each state under docs/review/qa/screenshots/QA-S-214-*.
// The plan names the seeded `qa-ui` org; this script makes its own small org instead (the UI area owns qa-ui and
// inflating one of its runs would change its fixture). Setup is by API; the checks are in the browser.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as per from "./QA-S-PER-lib.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";
import { inflateRun } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-214");
const LINES = 600;

// ------------------------------------------------------------------ setup (API)
const owner = await qa.person("per-des-owner", "Dana Designer-Owner");
const org = await qa.createOrg(owner, `Design Check ${qa.RUN}`, "qa-per-des");
await qa.setPlan(org.id, "team");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);
const project = await qa.createProject(owner, org.id, "Designer checks");
const empty = await qa.createProject(owner, org.id, "Nothing here yet");
const est = await prj.member(owner, org.id, "per-des-est", "member", [{ projectId: project.id, role: "estimator" }, { projectId: empty.id, role: "estimator" }], "Esme Estimator");
const viewer = await prj.member(owner, org.id, "per-des-view", "member", [{ projectId: project.id, role: "viewer" }], "Vic Viewer");
const { model, version } = await qa.modelWith(owner, project.id, "S05", "Duplex");
const models = [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }];
async function boqWithRun(name) {
  const boq = await qa.createBoq(owner, project.id, name, { models });
  const start = await qa.generateRun(owner, boq.currentRevision.id);
  const run = await qa.waitRun(owner, (start.run ?? start).id);
  return { boq, run };
}
const dense = await boqWithRun("Dense BoQ");
t.ok((await inflateRun(dense.run.id, LINES)) === LINES, `the Dense BoQ's run is made ${LINES} lines (as the e2e harness)`);
const issued = await boqWithRun("Issued BoQ");
await qa.must(owner, "POST", `/revisions/${issued.boq.currentRevision.id}/issue`, { note: "A for the status tags", notModelledConfirmed: true });
const never = await qa.createBoq(owner, project.id, "Never generated", { models });
const O = `${qa.APP}/${org.slug}`;
const P = `${O}/projects/${project.id}`;
const D = `${P}/boqs/${dense.boq.id}`;

const browser = await chromium.launch();
const contexts = [];
async function as(who, options = {}) {
  const c = await qa.signedInContext(browser, who, options);
  contexts.push(c);
  return c.newPage();
}
const evidence = { lines: LINES, densities: {}, tags: [], empty: {}, readOnly: {}, keyboard: {}, zoom: {}, axe: {} };
const page = await as(est);
async function openSheet(p, url = `${D}?tab=sheet`) {
  await p.goto(url);
  await p.locator('[role="grid"], [role="treegrid"]').first().waitFor({ timeout: 60_000 });
  await p.locator('[role="row"][data-key]').first().waitFor({ timeout: 60_000 });
}

// ------------------------------------------------------------------ 1. dense table at three densities
{
  const started = Date.now();
  await openSheet(page);
  evidence.openMs = Date.now() - started;
  const count = Number(await page.locator('[aria-rowcount]').first().getAttribute("aria-rowcount"));
  t.ok(count >= LINES, `the sheet holds the ${LINES} lines (aria-rowcount)`, count);
  const rendered = await page.locator('[role="row"][data-key]').count();
  t.ok(rendered < 200, "rows are virtualised (only those in view are drawn)", rendered);
  for (const d of ["compact", "default", "comfortable"]) {
    await page.getByTestId("columns-menu").click();
    await page.getByTestId(`density-${d}`).click();
    await page.keyboard.press("Escape").catch(() => {});
    await qa.sleep(800);
    const heights = await page.locator('[role="row"][data-key]').evaluateAll((els) => els.slice(2, 8).map((e) => Math.round(e.getBoundingClientRect().height)));
    const visible = await page.locator('[role="row"][data-key]').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).length);
    evidence.densities[d] = { heights, visibleRows: visible };
    await qa.shot(page, `QA-S-214-density-${d}`);
  }
  const h = (d) => Math.min(...evidence.densities[d].heights);
  t.ok(h("compact") === 28 && h("default") === 32 && h("comfortable") === 36, "row heights are 28 / 32 / 36 px (design guidelines, C-06)", { compact: h("compact"), default: h("default"), comfortable: h("comfortable") });
  t.ok(evidence.densities.compact.visibleRows > evidence.densities.comfortable.visibleRows, "compact shows more lines than comfortable at 1440×900", [evidence.densities.compact.visibleRows, evidence.densities.comfortable.visibleRows]);
  const pref = await qa.must(est, "GET", "/me/preferences").catch(() => null);
  evidence.densityPreference = pref?.sheetDensity;
  await page.reload();
  await page.locator('[role="row"][data-key]').first().waitFor({ timeout: 60_000 });
  const after = await page.locator('[role="row"][data-key]').nth(3).evaluate((e) => Math.round(e.getBoundingClientRect().height));
  t.ok(after === 36, "the chosen density is kept after a reload (the user's preference)", after);
  await page.getByTestId("columns-menu").click();
  await page.getByTestId("density-default").click();
  await page.keyboard.press("Escape").catch(() => {});
}

// ------------------------------------------------------------------ 2. status tags: one vocabulary
const tagsOn = async (p, where) => {
  const tags = await p.locator("[data-status-kind]").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => ({ text: e.innerText.replace(/\s+/g, " ").trim(), kind: e.getAttribute("data-status-kind") })));
  for (const x of tags) evidence.tags.push({ where, ...x });
  return tags;
};
{
  const visits = [
    ["dashboard", `${O}`, "project-cards"],
    ["projects", `${O}/projects`, null],
    ["boqs", `${P}/boqs`, null],
    ["models", `${P}/models`, null],
    ["sheet", `${D}?tab=sheet`, null],
    ["questions", `${D}?tab=questions`, "questions-tab"],
    ["versions", `${D}?tab=versions`, null],
    ["issued-versions", `${P}/boqs/${issued.boq.id}?tab=versions`, null],
    ["decisions", `${P}/decisions`, null],
  ];
  for (const [where, url, sel] of visits) {
    await page.goto(url);
    if (sel) await page.getByTestId(sel).waitFor({ timeout: 30_000 }).catch(() => {});
    await qa.sleep(2500);
    await tagsOn(page, where);
    await qa.shot(page, `QA-S-214-tags-${where}`, { fullPage: true });
  }
  const sel = page.getByTestId("questions-state");
  await page.goto(`${D}?tab=questions`);
  await page.getByTestId("questions-tab").waitFor({ timeout: 30_000 });
  if (await sel.count()) { await sel.selectOption("all"); await qa.sleep(1000); await tagsOn(page, "questions-all"); }
  const byText = new Map();
  for (const x of evidence.tags) { const k = x.text.toLowerCase(); if (!byText.has(k)) byText.set(k, new Set()); byText.get(k).add(x.kind); }
  const clashes = [...byText].filter(([, kinds]) => kinds.size > 1).map(([text, kinds]) => `${text}: ${[...kinds].join("/")}`);
  evidence.tagVocabulary = Object.fromEntries([...byText].map(([k, v]) => [k, [...v]]));
  t.ok(evidence.tags.length >= 5, "the workspace shows its states as status tags", evidence.tags.length);
  t.ok(clashes.length === 0, "one word, one style: no status text is drawn in two styles (C-54)", clashes);
  const blocking = evidence.tags.filter((x) => x.kind === "blocking").map((x) => x.text.toLowerCase());
  t.ok(blocking.every((w) => /block|needs|input|answer|open|question|failed|required/.test(w)), "the blocking (attention fill) style is used only for things that block", [...new Set(blocking)]);
}

// ------------------------------------------------------------------ 3. empty and read-only states
{
  const states = [
    ["project-without-models", `${O}/projects/${empty.id}/models`],
    ["project-without-boqs", `${O}/projects/${empty.id}/boqs`],
    ["boq-never-generated-sheet", `${P}/boqs/${never.id}?tab=sheet`],
    ["boq-never-generated-questions", `${P}/boqs/${never.id}?tab=questions`],
    ["boq-never-generated-exports", `${P}/boqs/${never.id}?tab=exports`],
    ["project-without-decisions", `${O}/projects/${empty.id}/decisions`],
  ];
  for (const [name, url] of states) {
    await page.goto(url);
    await page.locator("main").waitFor({ timeout: 30_000 });
    await qa.sleep(2500);
    const text = (await page.locator("main").innerText()).replace(/\s+/g, " ").trim();
    const actions = await page.locator("main").locator('button:visible, a[href]:visible').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()).filter(Boolean));
    const errored = /something went wrong|error|not found|undefined|null|NaN/i.test(text) && !/no errors/i.test(text);
    evidence.empty[name] = { text: text.slice(0, 400), actions: actions.slice(0, 15), errored };
    await qa.shot(page, `QA-S-214-empty-${name}`, { fullPage: true });
    t.ok(text.length > 20 && !errored, `empty state "${name}" explains itself (no error, no blank)`, text.slice(0, 160));
  }
  const pv = await as(viewer);
  await openSheet(pv);
  const ro = {
    generate: await pv.getByTestId("generate").count(),
    addLine: await pv.getByTestId("add-line").count(),
    save: await pv.getByTestId("save-version").count() + await pv.getByTestId("submit-for-review").count(),
  };
  await pv.locator('[role="row"][data-key] [data-column="quantity"]').first().dblclick().catch(() => {});
  await qa.sleep(800);
  ro.cellEditor = await pv.getByTestId("cell-editor").count();
  ro.excel = await pv.getByTestId("export-xlsx").count();
  evidence.readOnly = ro;
  await qa.shot(pv, "QA-S-214-read-only-viewer");
  t.ok(ro.generate === 0 && ro.addLine === 0 && ro.save === 0 && ro.cellEditor === 0, "the viewer's sheet is read-only: no Generate, Add line, Save, cell editor", ro);
  t.ok(ro.excel > 0, "the viewer still has the Excel export", ro.excel);
  await pv.goto(`${P}/boqs/${issued.boq.id}?tab=versions`);
  await qa.sleep(2000);
  await qa.shot(pv, "QA-S-214-read-only-versions");
}

// ------------------------------------------------------------------ 4. keyboard only
{
  const kp = await as(est);
  await openSheet(kp);
  await kp.locator("body").click({ position: { x: 1, y: 1 } }).catch(() => {});
  await kp.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const reached = [];
  const unringed = [];
  for (let i = 0; i < 90; i++) {
    await kp.keyboard.press("Tab");
    const f = await kp.evaluate(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return null;
      const s = getComputedStyle(e);
      const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== "none");
      return { id: e.getAttribute("data-testid"), tag: e.tagName, label: (e.getAttribute("aria-label") || e.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40), ring, visible: e.getBoundingClientRect().width > 0 };
    });
    if (!f) continue;
    reached.push(f.id ?? `${f.tag}:${f.label}`);
    if (!f.ring && f.visible) unringed.push(f.id ?? `${f.tag}:${f.label}`);
    // a toolbar is one Tab stop (WAI-ARIA, review C-04): its other controls are reached with the arrows
    const inBar = await kp.evaluate(() => !!document.activeElement?.closest("[role=toolbar]"));
    if (inBar) {
      for (let j = 0; j < 15; j++) {
        await kp.keyboard.press("ArrowRight");
        const id = await kp.evaluate(() => { const e = document.activeElement; return e?.closest("[role=toolbar]") ? (e.getAttribute("data-testid") ?? `${e.tagName}:${(e.innerText || "").trim().slice(0, 30)}`) : null; });
        if (!id || reached.includes(`→${id}`)) break;
        reached.push(`→${id}`);
      }
    }
  }
  evidence.keyboard.order = reached;
  evidence.keyboard.withoutRing = [...new Set(unringed)];
  const want = ["tab-sheet", "tab-questions", "generate", "export-xlsx", "columns-menu", "sheet-search", "add-line"];
  const missing = want.filter((w) => !reached.includes(w) && !reached.includes(`→${w}`));
  t.ok(missing.length === 0, "Tab (and the arrows inside a toolbar) reaches the workspace's actions (tabs, Generate, Excel, columns, search, add line)", { missing, first: reached.slice(0, 40) });
  t.ok(evidence.keyboard.withoutRing.length === 0, "every element reached by Tab shows a focus ring", evidence.keyboard.withoutRing.slice(0, 10));
  // tabs by keyboard
  await kp.getByTestId("tab-questions").focus();
  await kp.keyboard.press("Enter");
  const qOpen = await kp.getByTestId("questions-tab").waitFor({ timeout: 15_000 }).then(() => true, () => false);
  t.ok(qOpen, "Enter on the Questions tab opens it");
  // a question answered by keyboard: focus the first suggested radio and press Space
  const radio = kp.locator('[data-testid="questions-list"] [data-testid="question-row"] input[type="radio"]:checked').first();
  if (await radio.count()) {
    const row = radio.locator("xpath=ancestor::*[@data-question-id][1]");
    const id = await row.getAttribute("data-question-id");
    const suggested = await radio.getAttribute("value");
    const decided = async () => (await qa.must(est, "GET", `/projects/${project.id}/decisions`)).filter((d) => d.questionId === id);
    await radio.focus();
    await kp.keyboard.press("Space");
    let done = await per.until(async () => (await decided()).length || null, 8_000, 500, "decision").then(() => true, () => false);
    if (!done) { await radio.focus().catch(() => {}); await kp.keyboard.press("Enter"); done = await per.until(async () => (await decided()).length || null, 5_000, 500, "decision").then(() => true, () => false); }
    t.ok(done, "Space (or Enter) on the preselected suggested answer accepts it, as a click does (Q60, TF-173) (PER-6)");
    if (!done) {
      // the keyboard workaround: an arrow picks the other option (answered at once), the other arrow comes back
      await radio.focus().catch(() => {});
      await kp.keyboard.press("ArrowRight");
      await qa.sleep(2000);
      const first = (await decided()).map((d) => d.answer);
      await kp.keyboard.press("ArrowLeft");
      await qa.sleep(2000);
      const all = qa.rows(`SELECT answer::text, superseded_at IS NULL FROM decisions WHERE project_id = ${qa.quote(project.id)} AND question_id = ${qa.quote(id)} ORDER BY decided_at`);
      evidence.keyboard.radioWorkaround = { suggested, afterArrowRight: first, history: all };
    }
  }
  // the sheet: a line's detail by keyboard, closed with Escape
  await kp.getByTestId("tab-sheet").focus();
  await kp.keyboard.press("Enter");
  await kp.locator('[role="row"][data-key]').first().waitFor({ timeout: 30_000 });
  await kp.getByTestId("sheet-grid").focus();
  let detail = false;
  for (let i = 0; i < 4 && !detail; i++) {
    await kp.keyboard.press("ArrowDown"); // the first row is the storey heading, then the lines
    detail = await kp.getByTestId("how-calculated").first().waitFor({ timeout: 2_500 }).then(() => true, () => false);
  }
  t.ok(detail, "in the grid, the arrows select a line and open its detail (how it is calculated)");
  await qa.shot(kp, "QA-S-214-keyboard-detail");
  await kp.keyboard.press("Escape");
  await qa.sleep(800);
  t.ok((await kp.getByTestId("how-calculated").count()) === 0, "Escape closes the line's detail");
  // a manual line by keyboard
  await kp.getByTestId("add-line").focus();
  await kp.keyboard.press("Enter");
  const dlg = await kp.getByTestId("manual-line-dialog").waitFor({ timeout: 10_000 }).then(() => true, () => false);
  t.ok(dlg, "Enter on Add line opens its dialog");
  if (dlg) {
    await kp.getByTestId("manual-description").focus();
    await kp.keyboard.type("Keyboard-only line");
    await kp.keyboard.press("Tab");
    const focusedUnit = await kp.evaluate(() => document.activeElement?.getAttribute("data-testid"));
    await kp.getByTestId("manual-unit").focus();
    await kp.keyboard.type("m");
    await kp.getByTestId("manual-quantity").focus();
    await kp.keyboard.type("3.5");
    await kp.keyboard.press("Enter");
    const closed = await kp.getByTestId("manual-line-dialog").waitFor({ state: "hidden", timeout: 10_000 }).then(() => true, () => false);
    evidence.keyboard.afterDescriptionTab = focusedUnit;
    t.ok(closed, "Enter in the dialog saves the manual line and closes it");
    const back = await kp.evaluate(() => document.activeElement?.getAttribute("data-testid"));
    evidence.keyboard.focusAfterDialog = back;
  }
}

// ------------------------------------------------------------------ 5. 200 % zoom (720×450 CSS px at 2×)
{
  const zp = await as(est, { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
  for (const [name, url, sel] of [["sheet", `${D}?tab=sheet`, '[role="row"][data-key]'], ["questions", `${D}?tab=questions`, '[data-testid="questions-tab"]'], ["dashboard", O, '[data-testid="project-cards"]'], ["boqs", `${P}/boqs`, "main"]]) {
    await zp.goto(url);
    await zp.locator(sel).first().waitFor({ timeout: 60_000 });
    await qa.sleep(2000);
    const m = await zp.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, width: innerWidth }));
    const wide = await zp.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1; }).map((e) => e.getAttribute("data-testid") ?? e.tagName).slice(0, 6));
    const hidden = await zp.evaluate(() => [...document.querySelectorAll("main button, main a[href]")].filter((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && s.visibility !== "hidden" && (r.right > document.documentElement.scrollWidth + 1); }).map((e) => e.innerText.trim().slice(0, 30)));
    evidence.zoom[name] = { ...m, offPage: hidden, wider: wide };
    await qa.shot(zp, `QA-S-214-zoom200-${name}`);
    t.ok(m.scrollWidth <= m.width + 1, `200 %: "${name}" has no page-wide horizontal scroll (PER-7)`, m);
  }
  await zp.goto(`${D}?tab=sheet`);
  await zp.locator('[role="row"][data-key]').first().waitFor({ timeout: 60_000 });
  const gen = zp.getByTestId("generate");
  await gen.scrollIntoViewIfNeeded().catch(() => {});
  t.ok(await gen.isVisible(), "200 %: Generate can still be reached");
}

// ------------------------------------------------------------------ 6. axe-core on the key screens
{
  const ap = await as(est);
  const screens = [
    ["dashboard", O, '[data-testid="project-cards"]'],
    ["boqs", `${P}/boqs`, "main"],
    ["sheet", `${D}?tab=sheet`, '[role="row"][data-key]'],
    ["questions", `${D}?tab=questions`, '[data-testid="questions-tab"]'],
    ["versions", `${D}?tab=versions`, "main"],
    ["exports", `${D}?tab=exports`, "main"],
    ["decisions", `${P}/decisions`, "main"],
    ["empty-models", `${O}/projects/${empty.id}/models`, "main"],
  ];
  for (const [name, url, sel] of screens) {
    await ap.goto(url);
    await ap.locator(sel).first().waitFor({ timeout: 60_000 });
    await qa.sleep(2500);
    const v = await per.axe(ap);
    evidence.axe[name] = v.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes, help: x.help, target: x.target?.slice?.(0, 3), html: x.html?.slice?.(0, 2) }));
  }
  const serious = Object.entries(evidence.axe).flatMap(([s, v]) => v.filter((x) => ["serious", "critical"].includes(x.impact)).map((x) => `${s}: ${x.id} (${x.nodes})`));
  t.ok(serious.length === 0, "axe-core: no serious or critical violations on the key screens", serious);
}

const problems = contexts.flatMap((c) => per.problems(c));
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await qa.evidence("QA-S-214-designer", { org: { id: org.id, slug: org.slug }, project: project.id, dense: dense.boq.id, ...evidence });
await browser.close();
const r = t.done();
console.log(`QA-S-214: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
