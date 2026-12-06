// QA-S-085 · Line and element reads, earlier runs read-only (viewer; UI Playwright + API). S01 with two finished runs:
// the first needs input, the second (after two answers by the estimator) is complete.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-085");
const { org, project, people } = await run.runOrg("s085", ["lead", "est", "appr", "viewer"]);
const { lead, est, appr, viewer } = people;
const s01 = await run.modelWith(est, project.id, "S01", "Wall");
const boq = await qa.createBoq(est, project.id, "Reads", { models: [{ modelId: s01.model.id, modelVersionId: s01.version.id, discipline: "architecture" }] });
const rev = boq.currentRevision.id;
const r1 = await run.generateAndWait(est, rev);
await qa.must(est, "POST", `/projects/${project.id}/decisions`, { decisions: (await run.questions(est, r1.id)).map((q) => ({ questionId: q.id, kind: q.kind, answer: "concrete" })) });
const r2 = await run.generateAndWait(est, rev);
const wall = (await qa.allLines(est, r2.id)).find((l) => l.ruleId === "walls");
const guid = wall.trace.elements[0].guid;
const browser = await chromium.launch();
try {
  t.ok(r1.status === "needs_input" && r2.status === "complete", "two finished runs", [r1.status, r2.status]);
  // 3. API-only reads, every project role.
  for (const [role, who] of Object.entries({ lead, est, appr, viewer })) {
    const res = await qa.call(who, "GET", `/runs/${r2.id}/result`);
    const loc = res.headers.get("location");
    let body = null;
    if (loc) { const f = await fetch(loc); body = f.ok ? (f.headers.get("content-type") ?? "") + ` ${f.status}` : `${f.status}`; }
    t.ok(res.status === 302 && loc && /200/.test(body ?? ""), `${role}: GET /runs/{id}/result redirects to the stored result`, `${res.status} ${body}`);
    const rv = await qa.call(who, "GET", `/revisions/${rev}`);
    t.ok(rv.status === 200 && rv.body.id === rev, `${role}: GET /revisions/{id} answers`, rv.status);
    const el = await qa.call(who, "GET", `/runs/${r2.id}/elements/${guid}`);
    t.ok(el.status === 200 && JSON.stringify(el.body).includes(wall.key), `${role}: getElementLines lists the element's lines`, el.status);
    const keys = await qa.call(who, "POST", `/runs/${r2.id}/lines/by-keys`, { keys: [wall.key, "no-such-key"] });
    t.ok(keys.status === 200 && keys.body.total === 1, `${role}: listLinesByKeys finds the one known key`, `${keys.status} ${keys.body?.total}`);
  }
  const outsider = await qa.person("qa-run-out-s085");
  const out = await qa.call(outsider, "GET", `/runs/${r2.id}/result`);
  t.ok(out.status === 404, "someone outside the org gets 404 for the result", out.status);
  // 1. The viewer opens a line's detail.
  const line = await qa.must(viewer, "GET", `/runs/${r2.id}/lines/by-key?key=${encodeURIComponent(wall.key)}`);
  t.ok(line.trace?.formula && line.trace.elements?.length && (line.trace.steps ?? []).length, "getLine gives the formula, the elements and the steps", Object.keys(line.trace ?? {}));
  const ctx = await qa.signedInContext(browser, viewer);
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`;
  await page.goto(`${base}?tab=sheet&line=${encodeURIComponent(wall.key)}`);
  const detail = page.getByTestId("line-detail");
  await detail.waitFor({ timeout: 30_000 });
  await page.getByTestId("detail-formula").waitFor({ timeout: 15_000 });
  const formula = await page.getByTestId("detail-formula").innerText();
  const elements = await page.getByTestId("detail-element").count();
  const how = await page.getByTestId("how-decision").allInnerTexts();
  t.ok(formula.length > 0 && elements === wall.trace.elements.length, "the detail shows the formula, the values and the elements", { formula: formula.slice(0, 80), elements });
  t.ok(how.length > 0 && how.some((h) => h.includes("Run est")), "the detail names the decisions applied, with who and when (A-06, E-10)", how);
  await qa.shot(page, "QA-S-085-line-detail");
  // ... and picks one of its elements in 3D.
  await page.getByTestId("show-in-3d").click();
  await page.waitForURL(/tab=viewer/, { timeout: 15_000 });
  const pick = page.locator('[data-testid="viewer-line-element"], [data-testid="viewer-list-element"]').first();
  await pick.waitFor({ timeout: 60_000 });
  await pick.click();
  const open = page.locator(`[data-testid="viewer-selection"] [data-testid="viewer-open-line"][data-key="${wall.key.replace(/"/g, '\\"')}"]`);
  t.ok(await open.waitFor({ timeout: 30_000 }).then(() => true).catch(() => false), "the picked element lists its lines");
  await qa.shot(page, "QA-S-085-element");
  // 2. Versions tab → the earlier run, read-only.
  await page.goto(`${base}?tab=versions`);
  const row = page.locator(`[data-testid="run-row"]`).filter({ has: page.locator(`[data-testid="open-run"]`) });
  await page.getByTestId("run-history").waitFor({ timeout: 30_000 });
  const openRuns = page.getByTestId("open-run");
  t.ok(await openRuns.count() >= 1, "the run history offers to open the earlier run", await openRuns.count());
  await page.goto(`${base}?run=${r1.id}`);
  await page.getByTestId("viewing-run").waitFor({ timeout: 30_000 });
  const tabs = await page.locator('nav a[href*="tab="], [role="tablist"] a').evaluateAll((els) => els.map((e) => new URL(e.href).searchParams.get("tab")).filter(Boolean));
  t.ok(JSON.stringify([...new Set(tabs)].sort()) === JSON.stringify(["log", "sheet", "viewer"]), "the earlier run opens with Sheet, Viewer and Log only (D-33)", [...new Set(tabs)]);
  t.ok((await page.getByTestId("current-run").getAttribute("data-run").catch(() => null)) !== null, "the header still shows a run");
  const sheetLines = await page.locator("[data-testid=sheet-line], [data-key]").count();
  const edits = await page.locator('[data-testid="add-line"], [data-testid="import-lines"], [data-testid="generate"]').count();
  t.ok(sheetLines > 0 && edits === 0, "the earlier run's sheet shows its lines, read-only", { sheetLines, edits });
  await qa.shot(page, "QA-S-085-earlier-run");
  // The estimator too sees the earlier run read-only (no edits on a past run).
  const ectx = await qa.signedInContext(browser, est);
  const epage = await ectx.newPage();
  await epage.goto(`${base}?run=${r1.id}`);
  await epage.getByTestId("viewing-run").waitFor({ timeout: 30_000 });
  const eEdits = await epage.locator('[data-testid="add-line"], [data-testid="import-lines"]').count();
  t.ok(eEdits === 0, "for the estimator the earlier run is read-only too", eEdits);
  // the earlier run is unchanged (BR-06)
  const r1Now = await qa.must(viewer, "GET", `/runs/${r1.id}`);
  t.ok(r1Now.status === "needs_input" && r1Now.finishedAt === r1.finishedAt, "the earlier run is unchanged");
  for (const c of [ctx, ectx]) t.ok(c.qa.problems().length === 0, "no console errors, failed requests or 5xx", c.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-085", { runs: [r1.id, r2.id], line: wall.key, formula, how, tabs: [...new Set(tabs)] });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
