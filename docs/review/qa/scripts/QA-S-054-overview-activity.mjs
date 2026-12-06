// QA-S-054 · Project overview and activity.
// A project with a model (S02), two BoQs (one confirmed); the overview lists models, BoQs (working / confirmed)
// and recent activity; the lead and approver open Activity, filter by action and download the CSV (rows equal
// the filtered list); the estimator gets the forbidden state by URL and 403 from the API.
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-054");
const { owner, org } = await prj.teamOrg("qa-prj-054");
const lead = await prj.member(owner, org.id, "qa-prj-054-lead", "member", undefined, "Lead Ljiljana");
const appr = await prj.member(owner, org.id, "qa-prj-054-appr", "member", undefined, "Approver Ana");
const est = await prj.member(owner, org.id, "qa-prj-054-est", "member", undefined, "Estimator Đorđe");
const project = await qa.createProject(lead, org.id, `QA-S-054 ${qa.RUN}`);
await prj.toProject(lead, project.id, appr, "approver");
await prj.toProject(lead, project.id, est, "estimator");
const { model } = await prj.modelWith(est, project.id, "S02", "Column S02");
const working = await prj.boqRun(est, project.id, "Working BoQ");
const done = await prj.boqRun(est, project.id, "Confirmed BoQ");
const conf = await qa.call(lead, "POST", `/boqs/${done.boq.id}/confirm`, { label: "Final", notModelledConfirmed: true });
t.ok(conf.status === 200, "a BoQ confirmed by the lead", `${conf.status} ${conf.body?.code ?? ""}`);

const browser = await chromium.launch();
const base = `${qa.APP}/${org.slug}/projects/${project.id}`;
for (const [who, label] of [[lead, "lead"], [appr, "approver"]]) {
  const ctx = await qa.signedInContext(browser, who, { acceptDownloads: true });
  const page = await ctx.newPage();
  if (who === lead) {
    const ov = await prj.open(page, base, /Confirmed BoQ/);
    const models = (await page.locator('[data-testid="overview-models"]').innerText()).replace(/\s+/g, " ");
    const boqs = (await page.locator('[data-testid="overview-boqs"]').innerText()).replace(/\s+/g, " ");
    t.ok(models.includes("Column S02"), "overview lists the model", models.slice(0, 150));
    t.ok(boqs.includes("Working BoQ") && boqs.includes("Confirmed BoQ"), "overview lists both BoQs", boqs.slice(0, 200));
    t.ok(/confirmed/i.test(boqs) && /working|draft/i.test(boqs), "overview says which BoQ is working and which confirmed", boqs.slice(0, 200));
    t.ok(/recent activity/i.test(ov) && /Confirmed BoQ|Created|Uploaded/i.test(ov.split(/recent activity/i)[1] ?? ""), "overview shows recent activity");
    await qa.shot(page, "QA-S-054-overview", { fullPage: true });
  }
  await prj.open(page, `${base}/activity`, /\S/);
  await page.locator('[data-testid="audit-row"]').first().waitFor({ timeout: 20_000 });
  const rows = page.locator('[data-testid="audit-row"]');
  const all = await rows.count();
  t.ok(all >= 6, `${label}: Activity lists the project's events`, all);
  const subjects = await page.locator('[data-testid="audit-on"]').allInnerTexts();
  const unnamed = subjects.filter((s) => !s.trim());
  t.ok(unnamed.length === 0, `${label}: every Activity row names its subject (G-019)`, subjects.slice(0, 6));
  const raw = (await page.locator('[data-testid="audit-view"]').innerText()).match(/\b[a-z]+\.[a-z_]+\b/g) ?? [];
  t.ok(raw.length === 0, `${label}: no raw action codes shown`, raw.slice(0, 5));
  // filter by action and download the CSV
  const options = await page.locator('[data-testid="audit-action"] option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
  const pick = options.includes("project.member_added") ? "project.member_added" : options[0];
  await page.selectOption('[data-testid="audit-action"]', pick);
  await page.waitForTimeout(1500);
  const filtered = await page.locator('[data-testid="audit-row"]').count();
  const api = await qa.must(who, "GET", `/projects/${project.id}/audit?action=${pick}&limit=100`);
  t.ok(filtered === (api.items ?? api).length && filtered > 0 && filtered < all, `${label}: filter by ${pick} shows only those`, { filtered, api: (api.items ?? api).length, all });
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.click('[data-testid="audit-csv"]')]);
  const csv = await readFile(await dl.path(), "utf8");
  const csvRows = csv.trim().split(/\r?\n/).length - 1;
  t.ok(csvRows === filtered, `${label}: the CSV holds the filtered rows`, { csvRows, filtered, file: dl.suggestedFilename() });
  t.ok(dl.suggestedFilename().endsWith("_audit.csv"), `${label}: CSV file name`, dl.suggestedFilename());
  await qa.shot(page, `QA-S-054-activity-${label}`);
  const problems = ctx.qa.problems();
  t.ok(problems.length === 0, `${label}: no console errors, failed requests or 5xx`, problems.slice(0, 5));
  await ctx.close();
}
const ectx = await qa.signedInContext(browser, est);
const epage = await ectx.newPage();
const etext = await prj.open(epage, `${base}/activity`, /leads and approvers|activity/i);
t.ok(/Only leads and approvers see the project's activity/.test(etext), "estimator by URL: the forbidden state", etext.slice(0, 200));
t.ok((await epage.locator('[data-testid="audit-row"]').count()) === 0, "estimator: no audit rows");
const tabs = await epage.locator("main").innerText();
await qa.shot(epage, "QA-S-054-activity-estimator");
const eapi = await qa.call(est, "GET", `/projects/${project.id}/audit`);
const ecsv = await qa.call(est, "GET", `/projects/${project.id}/audit.csv`);
t.ok(eapi.status === 403 && ecsv.status === 403, "estimator: audit and CSV answer 403", [eapi.status, ecsv.status]);
t.ok(!/\bACTIVITY\b/.test(tabs), "estimator: no Activity tab in the project header", tabs.slice(0, 80));
const eProblems = ectx.qa.problems();
t.ok(eProblems.length === 0, "estimator: no console errors, failed requests or 5xx", eProblems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-054-activity", { confirm: conf.status, estimator: { audit: eapi.status, csv: ecsv.status, activityTab: /\bACTIVITY\b/.test(tabs) } });
process.exit(t.done() === "pass" ? 0 : 1);
