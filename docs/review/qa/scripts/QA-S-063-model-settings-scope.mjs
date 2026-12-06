// QA-S-063 · Model settings, discipline, scope rules and scope preview.
// The Duplex (S05, with furniture) stands in for S07 (lighter on the shared queue): rename the model; discipline to a
// federation key, to `nonsense` (400 invalid_discipline, details.allowed); the scope dialog counts what
// "exclude IfcFurnishingElement" selects by class; an invalid scope is 400 invalid_scope; a viewer sees no edit
// controls and gets 403.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-063");
const { owner, org } = await prj.teamOrg("qa-prj-063");
const est = await prj.member(owner, org.id, "qa-prj-063-est", "member");
const viewer = await prj.member(owner, org.id, "qa-prj-063-viewer", "member");
const project = await qa.createProject(owner, org.id, `QA-S-063 ${qa.RUN}`);
await prj.toProject(owner, project.id, est, "estimator");
await prj.toProject(owner, project.id, viewer, "viewer");
const { model, version } = await prj.modelWith(est, project.id, "S05", "Duplex");
t.ok(version.status === "ready", "S05 ready", version.status);
const furniture = version.summary?.byClass?.IfcFurnishingElement ?? 0;

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
const url = `${qa.APP}/${org.slug}/projects/${project.id}/models/${model.id}`;
await prj.open(page, url, /Duplex/);
// 1. rename + discipline (UI)
await page.fill("#m-name", "Duplex arhitektura Đ");
const disciplines = await page.locator("#m-discipline option").evaluateAll((os) => os.map((o) => o.value));
t.ok(disciplines.includes("structure") && disciplines.includes("architecture"), "the discipline picker lists the federation keys", disciplines);
await page.selectOption("#m-discipline", "structure");
await page.getByRole("button", { name: /^Save$/ }).first().click();
await page.waitForTimeout(1500);
let m = await qa.must(est, "GET", `/models/${model.id}`);
t.ok(m.name === "Duplex arhitektura Đ" && m.discipline === "structure", "renamed and discipline set from the model page", { name: m.name, discipline: m.discipline });
const bad = await qa.call(est, "PATCH", `/models/${model.id}`, { discipline: "nonsense" });
t.ok(bad.status === 400 && bad.body?.code === "invalid_discipline" && Array.isArray(bad.body?.details?.allowed), "discipline 'nonsense': 400 invalid_discipline with details.allowed", bad.body);
const longName = await qa.call(est, "PATCH", `/models/${model.id}`, { name: "m".repeat(201) });
t.ok(longName.status === 400, "a 201-character model name: 400", longName.status);
await qa.must(est, "PATCH", `/models/${model.id}`, { discipline: "architecture" });

// 2. scope dialog with its preview
await prj.open(page, url, /Duplex/);
await page.click('[data-testid="edit-model-scope"]');
await page.waitForSelector('[data-testid="scope-dialog"]');
await page.locator('[data-testid="scope-exclude"] [data-testid="class-picker"]').selectOption("IfcFurnishingElement");
const pv = page.locator('[data-testid="scope-exclude"] [data-testid="scope-preview"]').first();
await page.waitForFunction(() => document.querySelector('[data-testid="scope-exclude"] [data-testid="scope-preview"]')?.getAttribute("data-state") !== "counting", null, { timeout: 60_000 }).catch(() => {});
const state = await pv.getAttribute("data-state");
const count = Number(await pv.getAttribute("data-count"));
const pvText = (await pv.innerText()).trim();
t.ok(state === "count" && count === furniture && furniture > 0, "the dialog counts what 'exclude furniture' selects", { state, count, furniture, text: pvText });
t.ok(/furnish|furniture/i.test(pvText), "the count names the class", pvText);
await qa.shot(page, "QA-S-063-scope-dialog");
await page.click('[data-testid="scope-save"]');
await page.waitForTimeout(1500);
m = await qa.must(est, "GET", `/models/${model.id}`);
t.ok(JSON.stringify(m.scope ?? {}).includes("IfcFurnishingElement"), "the scope is saved on the model", m.scope);
t.ok(/1 rule|rule/i.test(await page.locator('[data-testid="model-scope-summary"]').innerText()), "the model page says the scope has a rule");
// API preview with several selectors, one picking nothing, one invalid
const prev = await qa.call(est, "POST", `/model-versions/${version.id}/scope-preview`, { scope: { exclude: [{ ifcClass: "IfcFurnishingElement" }, { ifcClass: "IfcPile" }, { expr: "length >" }, { field: "Pset_Nonsense.Field", op: "eq", value: 1 }] } });
t.ok(prev.status === 200 && prev.body.exclude?.[0]?.count === furniture && prev.body.exclude?.[0]?.classes?.[0]?.ifcClass === "IfcFurnishingElement", "preview: furniture counted by class", prev.body?.exclude?.[0]);
t.ok(prev.body.exclude?.[1]?.count === 0, "preview: a selector picking nothing says 0", prev.body?.exclude?.[1]);
t.ok(!!prev.body.exclude?.[2]?.problem, "preview: an invalid selector (an expression cut short) names its problem", prev.body?.exclude?.[2]);
t.ok(prev.body.exclude?.[3]?.count === 0, "preview: a property no element has selects 0 (a property path is a valid field)", prev.body?.exclude?.[3]);
// 3. invalid scope saved
const inv = await qa.call(est, "PATCH", `/models/${model.id}`, { scope: { exclude: [{ expr: "length >" }] } });
t.ok(inv.status === 400 && inv.body?.code === "invalid_scope", "invalid scope: 400 invalid_scope", { status: inv.status, code: inv.body?.code, scope: inv.body?.scope, problems: inv.body?.details?.problems });
let invRun;
if (inv.status === 200) {
  // The broken expression was saved: what does a run on the model do with it? (never silently drop or ignore it)
  const r = await prj.boqRun(est, project.id, "Run on the saved broken scope");
  const warns = await qa.call(est, "GET", `/runs/${r.run.id}/warnings`);
  invRun = { status: r.run.status, error: r.run.error, lines: r.lines.length, inputsScope: (await qa.must(est, "GET", `/revisions/${r.revId}`)).inputs.models.map((x) => x.scope), warnings: JSON.stringify(warns.body).slice(0, 600) };
  t.ok(r.run.status === "failed" ? /scope|model/i.test(r.run.error?.message ?? "") : /scope|expr/i.test(invRun.warnings), "a run on the saved broken scope fails naming the scope, or warns about it (not silently ignored)", invRun);
  await qa.must(est, "PATCH", `/models/${model.id}`, { scope: { exclude: [{ ifcClass: "IfcFurnishingElement" }] } });
}
const inv2 = await qa.call(est, "PATCH", `/models/${model.id}`, { scope: { exclude: [{ bogus: 1 }] } });
t.ok(inv2.status === 400, "a scope that breaks the schema: 400", `${inv2.status} ${inv2.body?.code}`);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "estimator: no console errors, failed requests or 5xx", problems.slice(0, 5));

// 4. viewer
const vctx = await qa.signedInContext(browser, viewer);
const vpage = await vctx.newPage();
await prj.open(vpage, url, /Duplex/);
t.ok((await vpage.locator("#m-name").count()) === 0 && (await vpage.locator('[data-testid="edit-model-scope"]').count()) === 0, "viewer: no model settings or scope controls");
t.ok((await vpage.getByRole("button", { name: /Upload|Remove/i }).count()) === 0, "viewer: no upload or remove buttons", await vpage.getByRole("button").allInnerTexts());
await qa.shot(vpage, "QA-S-063-viewer", { fullPage: true });
const vpatch = await qa.call(viewer, "PATCH", `/models/${model.id}`, { name: "viewer" });
t.ok(vpatch.status === 403, "viewer PATCH model: 403", vpatch.status);
const vprev = await qa.call(viewer, "POST", `/model-versions/${version.id}/scope-preview`, { scope: { exclude: [{ ifcClass: "IfcWall" }] } });
t.ok(vprev.status === 200, "viewer may preview a scope (anyone who can see the model)", vprev.status);
const vproblems = vctx.qa.problems();
t.ok(vproblems.length === 0, "viewer: no console errors, failed requests or 5xx", vproblems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-063-scope", { bad: bad.body, preview: prev.body, invalid: { status: inv.status, code: inv.body?.code, scope: inv.body?.scope }, invalid2: inv2.body, invRun });
process.exit(t.done() === "pass" ? 0 : 1);
