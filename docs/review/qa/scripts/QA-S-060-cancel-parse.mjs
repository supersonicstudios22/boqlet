// QA-S-060 · Cancel a parse while queued and while processing.
// The engine queue is shared and serial: an S01 upload sits queued behind other jobs; it is cancelled there
// (UI cancel where offered, else API). S06 (17.9 MB; QA_BIG=S10 for the 65 MB file) is cancelled once processing.
// Expected: failed with error.code cancelled; jobs cancelled; audited job.cancelled (TF-034); no usage minutes for
// the queued one; the parse process terminated (D-45).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-060");
const BIG = process.env.QA_BIG ?? "S06";
const { owner, org } = await prj.teamOrg("qa-prj-060");
const est = await prj.member(owner, org.id, "qa-prj-060-est", "member");
const project = await qa.createProject(owner, org.id, `QA-S-060 ${qa.RUN}`);
await prj.toProject(owner, project.id, est, "estimator");
const mBig = await qa.createModel(est, project.id, `Big ${BIG}`);
const mQ = await qa.createModel(est, project.id, "Queued S01");

// the big one first, then S01 behind it
const upBig = await qa.uploadVersion(est, mBig.id, qa.samplePath(BIG), qa.SAMPLE[BIG]);
const upQ = await qa.uploadVersion(est, mQ.id, qa.samplePath("S01"), qa.SAMPLE.S01);
const jobQ = upQ.complete.body.parseJobId, jobBig = upBig.complete.body.parseJobId;
const stQ = (await qa.must(est, "GET", `/jobs/${jobQ}`)).status;
t.ok(stQ === "queued", "S01's parse is queued behind other jobs", stQ);

// 1. cancel the queued one in the UI (version page), else by API
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/models/${mQ.id}/versions/${upQ.version.id}`, /\S/);
const cancelBtn = page.getByRole("button", { name: /^Cancel/i }).first();
const uiCancel = await cancelBtn.isVisible().catch(() => false);
t.ok(uiCancel, "the version page offers Cancel while queued");
await qa.shot(page, "QA-S-060-queued");
if (uiCancel) {
  await cancelBtn.click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: /cancel/i }).last();
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
} else await qa.must(est, "POST", `/jobs/${jobQ}/cancel`);
const vQ = await qa.waitVersion(est, upQ.version.id, 120_000);
const jQ = await qa.must(est, "GET", `/jobs/${jobQ}`);
t.ok(vQ.status === "failed" && vQ.error?.code === "cancelled", "queued → failed cancelled", `${vQ.status} ${vQ.error?.code}`);
t.ok(jQ.status === "cancelled", "the queued job is cancelled", jQ.status);
const usageQ = qa.rows(`SELECT kind, duration_ms FROM usage_events WHERE job_id = ${qa.quote(jobQ)}`);
const metQ = qa.rows(`SELECT metered, coalesce(processing_ms,0) FROM jobs WHERE id = ${qa.quote(jobQ)}`)[0];
t.ok(usageQ.every((u) => Number(u[1]) === 0) && Number(metQ[1]) === 0, "no usage minutes for the queued one", { usageQ, metQ });
await prj.open(page, page.url(), /cancel/i);
await qa.shot(page, "QA-S-060-cancelled-queued");

// 2. the big one, once processing
const t0 = Date.now();
let jb;
while (Date.now() - t0 < 30 * 60_000) {
  jb = await qa.must(est, "GET", `/jobs/${jobBig}`);
  if (jb.status !== "queued") break;
  await qa.sleep(300);
}
t.ok(jb.status === "running" || jb.status === "processing", `${BIG}'s parse reaches processing`, `${jb.status} after ${Math.round((Date.now() - t0) / 1000)} s in the queue`);
await qa.sleep(3000);
const tc = Date.now();
const c = await qa.call(est, "POST", `/jobs/${jobBig}/cancel`);
t.ok(c.status === 200, "cancel while processing: 200", `${c.status} ${c.body?.code ?? c.body?.status}`);
const vB = await qa.waitVersion(est, upBig.version.id, 600_000);
const stopS = Math.round((Date.now() - tc) / 100) / 10;
const jB = await qa.must(est, "GET", `/jobs/${jobBig}`);
t.ok(vB.status === "failed" && vB.error?.code === "cancelled", "processing → failed cancelled", `${vB.status} ${vB.error?.code} in ${stopS}s`);
t.ok(jB.status === "cancelled", "the processing job is cancelled", jB.status);
t.ok(stopS < 60, "the parse stops promptly (process terminated, D-45)", `${stopS} s`);
const log = qa.containerLog("engine", "30m").split("\n").filter((l) => l.includes(jobBig)).slice(-6);
// audit
const audit = qa.rows(`SELECT entity_id, action FROM audit_events WHERE action = 'job.cancelled' AND entity_id IN (${qa.quote(jobQ)}, ${qa.quote(jobBig)})`);
t.ok(audit.length === 2, "both cancellations audited job.cancelled (TF-034)", audit);
// cancel a finished job
const again = await qa.call(est, "POST", `/jobs/${jobBig}/cancel`);
t.ok(again.status === 409 || again.status === 200, "cancelling a cancelled job: 409 or idempotent 200, never 5xx", `${again.status} ${again.body?.code ?? ""}`);
const viewerCancel = await qa.call(owner, "POST", `/jobs/${jobQ}/cancel`);
t.ok(viewerCancel.status < 500, "another person's cancel of a finished job: no 5xx", viewerCancel.status);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-060-cancel", { queued: { version: vQ.error, job: jQ.status, usageQ, metQ }, big: { sample: BIG, version: vB.error, job: jB.status, stopSeconds: stopS, log }, audit, again: [again.status, again.body] });
process.exit(t.done() === "pass" ? 0 : 1);
