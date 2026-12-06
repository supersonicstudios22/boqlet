// QA-S-055 · Upload S05 through the drop zone: version lifecycle to ready.
// An estimator drops S05 on an empty project's Models drop zone (a real drop event with a File); a model is made
// from the file with a detected discipline; the version goes awaiting_upload → queued → processing → ready (polled,
// and the DB's job row); a notification arrives; the version page shows the summary, storeys, elements by class,
// checks (each opens the viewer) and the names preview; parse job succeeded; a usage event of kind parse.
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-055");
const { owner, org } = await prj.teamOrg("qa-prj-055");
const est = await prj.member(owner, org.id, "qa-prj-055-est", "member");
const project = await qa.createProject(owner, org.id, `QA-S-055 ${qa.RUN}`);
await prj.toProject(owner, project.id, est, "estimator");

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
const modelsUrl = `${qa.APP}/${org.slug}/projects/${project.id}/models`;
await prj.open(page, modelsUrl, /\S/);
await page.waitForSelector('[data-testid="model-drop-zone"]');
await qa.shot(page, "QA-S-055-empty");
const b64 = (await readFile(qa.samplePath("S05"))).toString("base64");
const dt = await page.evaluateHandle(({ b64, name }) => {
  const bin = atob(b64); const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  const d = new DataTransfer(); d.items.add(new File([arr], name, { type: "" })); return d;
}, { b64, name: qa.SAMPLE.S05 });
await page.dispatchEvent('[data-testid="model-drop-zone"]', "dragover", { dataTransfer: dt });
const t0 = Date.now();
await page.dispatchEvent('[data-testid="model-drop-zone"]', "drop", { dataTransfer: dt });

// watch the API for the model and the version's statuses
const seen = [];
const uiSeen = new Set();
let model, version;
const until = Date.now() + prj.LONG;
while (Date.now() < until) {
  const ms = await qa.must(est, "GET", `/projects/${project.id}/models`);
  model = ms[0];
  if (model) {
    const vs = await qa.must(est, "GET", `/models/${model.id}/versions`);
    version = vs[0];
    if (version && seen.at(-1) !== version.status) seen.push(version.status);
    if (version && ["ready", "failed"].includes(version.status)) break;
  }
  const ui = await page.locator('[data-testid="model-drop-files"], [data-testid="models-list"]').allInnerTexts().catch(() => []);
  for (const s of ui.join(" ").replace(/\s+/g, " ").match(/Uploading[^·]*?%|Uploaded|Queued[^.]*|Processing[^.]*|Reading[^.]*|Measuring[^.]*|Ready/gi) ?? []) uiSeen.add(s.slice(0, 60));
  await qa.sleep(250);
}
const totalS = Math.round((Date.now() - t0) / 100) / 10;
t.ok(!!model, "a model is made from the dropped file", model?.name);
t.ok(model?.discipline === "architecture", "the model's discipline is detected (architecture)", model?.discipline);
t.ok(version?.status === "ready", "the version reaches ready", `${version?.status} after ${totalS}s`);
t.ok(seen.includes("queued") || seen.includes("processing"), "the API showed the version queued/processing before ready", seen);
t.ok(seen[0] === "awaiting_upload" || seen[0] === "queued", "the API saw the version before its parse (awaiting_upload, then queued)", seen);
t.ok(uiSeen.size > 0, "the page showed live progress", [...uiSeen].slice(0, 8));
await qa.shot(page, "QA-S-055-models-ready");

const job = qa.rows(`SELECT status, type, coalesce(processing_ms,0) FROM jobs WHERE id = ${qa.quote(version.parseJobId)}`)[0];
t.ok(job?.[0] === "succeeded" && job?.[1] === "parse", "the parse job succeeded", job);
const usage = qa.rows(`SELECT kind, duration_ms, model_bytes FROM usage_events WHERE job_id = ${qa.quote(version.parseJobId)}`);
t.ok(usage.length === 1 && usage[0][0] === "parse", "one usage event of kind parse (BR-62)", usage);
await qa.sleep(2000);
const notes = await qa.must(est, "GET", "/notifications");
const list = notes.items ?? notes;
const mine = list.filter((n) => JSON.stringify(n).includes(version.id) || JSON.stringify(n).includes(model.id) || /ready|processed|parsed/i.test(JSON.stringify(n)));
t.ok(mine.length >= 1, "a notification arrives for the ready version", list.slice(0, 2).map((n) => n.title ?? n.text ?? n.kind));

// version page
const vurl = `${qa.APP}/${org.slug}/projects/${project.id}/models/${model.id}/versions/${version.id}`;
const vtext = await prj.open(page, vurl, /IFC2X3|IFC 2x3|elements/i);
const summary = (await page.locator('[data-testid="check-summary"]').innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(summary.length > 20, "the one-line summary", summary);
t.ok(/Level 1|Level 2|Roof|storey/i.test(vtext), "the storeys are listed", (vtext.match(/Level \d[^,]{0,10}/g) ?? []).slice(0, 4));
const byClass = (await page.locator('[data-testid="by-class"]').innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(/Wall/i.test(byClass) && !/\bIfcWallStandardCase\b(?! )/.test(byClass.replace(/IfcWallStandardCase\s+Wall/, "")), "elements by class with plain names", byClass.slice(0, 200));
const checks = page.locator('[data-testid="checks"]');
const nChecks = await page.locator('[data-testid^="check-"][data-testid]').filter({ has: page.locator('[data-testid="check-count"]') }).count();
t.ok(nChecks >= 1, "checks are listed", nChecks);
if (nChecks) {
  await checks.evaluate((d) => { d.open = true; });
  const show = page.locator('[data-testid="check-show-in-3d"]').first();
  if (await show.count()) {
    await show.click();
    await page.waitForTimeout(5000);
    const canvas = await page.locator("canvas").count();
    t.ok(canvas >= 1, "a check's 'Show in 3D' opens the viewer", canvas);
    await qa.shot(page, "QA-S-055-check-viewer");
  } else t.ok(false, "a check offers 'Show in 3D'");
}
t.ok(await page.locator('[data-testid="names-preview"]').count() === 1, "the names preview is on the page");
await page.click('[data-testid="load-names"]').catch(() => {});
await page.locator('[data-testid="names-summary"]').waitFor({ timeout: 60_000 }).catch(() => {});
const names = (await page.locator('[data-testid="names-summary"]').innerText().catch(() => "")).trim();
t.ok(/\d+/.test(names) && !/^0 /.test(names), "the names preview counts the model's names", names);
const [nTotal, nUnres] = (names.match(/(\d+) names, (\d+) not resolved/) ?? []).slice(1).map(Number);
t.ok(nUnres < nTotal, "the names preview resolves names with the project's dictionaries (the global seed knows the Duplex's)", names);
await qa.shot(page, "QA-S-055-version", { fullPage: true });
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-055-drop-zone", { statuses: seen, ui: [...uiSeen], totalSeconds: totalS, job, usage, summary, names, notifications: list.slice(0, 3) });
process.exit(t.done() === "pass" ? 0 : 1);
