// QA-S-059 · Retry a failed version.
// 1. S13 (truncated_file, not retryable): the version page offers no Retry; the API answers 409 naming the state.
//    (The plan expected failed → queued → failed again; the code retries only a failure marked retryable, TF-020.)
// 2. A retryable failure (a parse cancelled while queued or processing): Retry on the version page → queued →
//    processing → ready, same version number.
// 3. Retry of a ready version: 409 invalid_transition naming the state.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-059");
const { owner, org } = await prj.teamOrg("qa-prj-059");
const est = await prj.member(owner, org.id, "qa-prj-059-est", "member");
const project = await qa.createProject(owner, org.id, `QA-S-059 ${qa.RUN}`);
await prj.toProject(owner, project.id, est, "estimator");

// 1. S13
const m13 = await qa.createModel(est, project.id, "S13 truncated");
const up13 = await qa.uploadVersion(est, m13.id, qa.samplePath("S13"), qa.SAMPLE.S13);
const v13 = await qa.waitVersion(est, up13.version.id, prj.LONG);
t.ok(v13.status === "failed" && v13.error?.code === "truncated_file", "S13 fails truncated_file", `${v13.status} ${v13.error?.code}`);
t.ok(v13.error?.details?.retryable === false, "S13's error says it isn't retryable", v13.error?.details);
const r13 = await qa.call(est, "POST", `/model-versions/${v13.id}/retry`);
t.ok(r13.status === 409 && r13.body?.code === "invalid_transition" && JSON.stringify(r13.body).includes("failed"), "retry S13: 409 invalid_transition naming the state", r13.body);

// 2. a cancelled parse is retryable
const m1 = await qa.createModel(est, project.id, "S01 cancelled");
const up1 = await qa.uploadVersion(est, m1.id, qa.samplePath("S01"), qa.SAMPLE.S01);
const job = up1.complete.body.parseJobId;
const c = await qa.call(est, "POST", `/jobs/${job}/cancel`);
t.ok(c.status === 200, "cancel the S01 parse", `${c.status} ${c.body?.status ?? c.body?.code}`);
const vc = await qa.waitVersion(est, up1.version.id, prj.LONG);
t.ok(vc.status === "failed" && vc.error?.code === "cancelled", "the cancelled version is failed cancelled", `${vc.status} ${vc.error?.code}`);
t.ok(vc.error?.details?.retryable === true, "cancelled is retryable", vc.error?.details);

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/models/${m13.id}/versions/${v13.id}`, /cut short|truncated/i);
t.ok((await page.locator('[data-testid="version-retry"]').count()) === 0, "S13's page offers no Retry (it can't help)");
await qa.shot(page, "QA-S-059-s13-no-retry");
await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/models/${m1.id}/versions/${vc.id}`, /cancel/i);
const retryBtn = page.locator('[data-testid="version-retry"]');
t.ok(await retryBtn.isVisible(), "the cancelled version's page offers Retry");
await qa.shot(page, "QA-S-059-cancelled");
await retryBtn.click();
const seen = [];
const until = Date.now() + prj.LONG;
let v;
while (Date.now() < until) {
  v = await qa.must(est, "GET", `/model-versions/${vc.id}`);
  if (seen.at(-1) !== v.status) seen.push(v.status);
  if (v.status === "ready" || (v.status === "failed" && seen.length > 1)) break;
  await qa.sleep(500);
}
t.ok(v.status === "ready" && v.number === vc.number, "Retry: queued → … → ready, same number", { seen, number: v.number });
t.ok(seen.includes("queued") || seen.includes("processing"), "the retry went through queued/processing", seen);
const r2 = await qa.call(est, "POST", `/model-versions/${vc.id}/retry`);
t.ok(r2.status === 409 && r2.body?.code === "invalid_transition" && JSON.stringify(r2.body).includes("ready"), "retry of a ready version: 409 invalid_transition naming 'ready'", r2.body);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-059-retry", { s13: { error: v13.error, retry: r13.body }, cancelled: vc.error, seen, readyRetry: r2.body });
process.exit(t.done() === "pass" ? 0 : 1);
