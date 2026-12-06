// QA-S-116 · Command palette (Ctrl+K): a project, a BoQ, a model, a preset; a line by text and by code; an element by
// the first 8 characters of a GlobalId; an action ("Export Excel"); 7 characters find no element; a viewer of one
// project never sees the other project (review C-09, E-31). A line opens the sheet on it, an element the Viewer with
// it selected.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl, addMember } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-116");
const f = await sheetFixture();
const who = f.est;
// a second project the viewer is not on, with a BoQ named so it can be searched
const other = await qa.createProject(f.owner, f.org.id, `Zeta Hidden Project ${qa.RUN}`);
await qa.must(f.owner, "POST", `/projects/${other.id}/members`, { userId: who.id, role: "estimator" });
const viewer1 = await addMember(f.owner, f.org, f.project, "qa-sheet-pviewer", "Palette Viewer", "viewer");
const { boq, run } = await newBoq(f, "Palette Quartz", f.owner);
const lines = await qa.allLines(who, run.id); // reads (indexes) the run
const wall = lines.find((l) => l.ruleId === "walls" && l.trace?.elements?.length);
const guid = wall.trace.elements[0].guid;
const code = Object.values(wall.codes ?? {})[0]?.code;

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const page = await ctx.newPage();
await page.goto(sheetUrl(f, boq));
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
async function search(p, text) {
  if (!(await p.getByTestId("palette").isVisible().catch(() => false))) { await p.keyboard.press("Control+k"); await p.getByTestId("palette").waitFor(); }
  await p.getByTestId("palette-input").fill(text);
  await p.waitForTimeout(1200);
  return p.locator('[data-testid="palette-option"]').evaluateAll((os) => os.map((o) => ({ id: o.getAttribute("data-id"), kind: o.getAttribute("data-kind"), text: o.textContent.trim().slice(0, 80) })));
}
await page.keyboard.press("Control+k");
t.ok(await page.getByTestId("palette").isVisible() && await page.getByTestId("palette-input").evaluate((e) => e === document.activeElement), "Ctrl+K opens the palette with the input focused");
const hasKind = (r, kind, re) => r.some((o) => (o.id ?? "").startsWith(`${kind}:`) && (!re || re.test(o.text)));
let r = await search(page, "P-sheet");
t.ok(hasKind(r, "project", /P-sheet/), "a project by name", r.slice(0, 4));
r = await search(page, "Palette Quartz");
t.ok(hasKind(r, "boq", /Palette Quartz/), "a BoQ by name", r.slice(0, 4));
r = await search(page, "Duplex A");
t.ok(hasKind(r, "model", /Duplex A/), "a model by name", r.slice(0, 4));
r = await search(page, "ACME");
t.ok(hasKind(r, "preset"), "a preset by name", r.slice(0, 6));
r = await search(page, "Brick on Block");
t.ok(hasKind(r, "line", /Brick on Block/), "a line by its text", r.slice(0, 4));
r = await search(page, code);
t.ok(hasKind(r, "line"), `a line by its code (${code})`, r.filter((o) => o.id?.startsWith("line:")).slice(0, 3));
r = await search(page, guid.slice(0, 8));
t.ok(hasKind(r, "element"), "an element by the first 8 characters of its GlobalId", r.filter((o) => o.id?.startsWith("element:")).slice(0, 3));
const elementHit = r.find((o) => o.id?.startsWith("element:"));
r = await search(page, guid.slice(0, 7));
t.ok(!hasKind(r, "element"), "7 characters find no element", r.filter((o) => o.id?.startsWith("element:")));
r = await search(page, "Excel");
t.ok(r.some((o) => o.kind === "actions" && /Excel/.test(o.text)), "an action (Export Excel) on the BoQ page", r.filter((o) => o.kind === "actions"));
r = await search(page, "Zeta Hidden");
t.ok(hasKind(r, "project", /Zeta Hidden/), "the estimator on both projects finds the second one");
// a line opens the sheet on it
r = await search(page, "Brick on Block");
const lineHit = r.find((o) => o.id?.startsWith("line:"));
if (lineHit) {
  await page.locator(`[data-testid="palette-option"][data-id="${lineHit.id.replaceAll('"', '\\"')}"]`).click();
  await page.waitForTimeout(2500);
  const detail = await page.getByTestId("line-detail").innerText().catch(() => "");
  t.ok(/Brick on Block/.test(detail) && page.url().includes(lineHit.id.split(":")[1]), "picking a line opens its BoQ's sheet with the line's detail", { detail: detail.slice(0, 80), url: page.url() });
} else t.ok(false, "picking a line opens the sheet with its detail: a line hit in this BoQ", r.slice(0, 4));
// an element opens the Viewer with it selected
r = await search(page, guid.slice(0, 8));
const el = r.find((o) => o.id?.startsWith("element:"));
if (el) {
  await page.locator(`[data-testid="palette-option"][data-id="${el.id.replaceAll('"', '\\"')}"]`).click();
  await page.waitForTimeout(4000);
  const v = await page.getByTestId("viewer").evaluate((n) => ({ picked: n.getAttribute("data-picked"), focus: n.getAttribute("data-focus"), url: location.href })).catch(() => null);
  t.ok(!!v && (Number(v.picked) > 0 || Number(v.focus) > 0 || v.url.includes(guid)), "picking an element opens the Viewer with it selected", v);
  await qa.shot(page, "QA-S-116-element");
} else t.ok(false, "picking an element: an element hit", elementHit);
await page.keyboard.press("Escape");

// the viewer of P-sheet only
const vctx = await qa.signedInContext(browser, viewer1);
const vp = await vctx.newPage();
await vp.goto(`${qa.APP}/${f.org.slug}/projects/${f.project.id}`);
await vp.waitForTimeout(3000);
r = await search(vp, "Zeta Hidden");
t.ok(!r.some((o) => /Zeta Hidden/.test(o.text)), "a viewer of one project never sees the other project", r.slice(0, 4));
const api = await qa.call(viewer1, "GET", `/orgs/${f.org.id}/search?q=${encodeURIComponent("Zeta Hidden")}`);
t.ok(api.status === 200 && !JSON.stringify(api.body).includes("Zeta Hidden"), "the search API leaves it out for the viewer too", api.status);
r = await search(vp, "Palette Quartz");
t.ok(hasKind(r, "boq", /Palette Quartz/), "the viewer finds the BoQ of their own project");
await qa.shot(vp, "QA-S-116-viewer");
const problems = [...ctx.qa.problems(), ...vctx.qa.problems()];
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
