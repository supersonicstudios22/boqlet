// QA-S-073 · Cancel a run while queued and while running (estimator; UI Playwright + API). S07+S08 federated (the
// slowest run of the set); a parse of S07 keeps the shared worker busy so the first run waits in the queue.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-073");
const { org, project, people } = await run.runOrg("s073", ["est"]);
const { est } = people;
const arc = await run.modelWith(est, project.id, "S07", "ARC", "architecture");
const str = await run.modelWith(est, project.id, "S08", "STR", "structure");
const models = [
  { modelId: arc.model.id, modelVersionId: arc.version.id, discipline: "architecture" },
  { modelId: str.model.id, modelVersionId: str.version.id, discipline: "structure" },
];
const boq = await qa.createBoq(est, project.id, "Federated", { models });
const rev = boq.currentRevision.id;
const auditOf = (id) => qa.sql(`SELECT string_agg(action, ',' ORDER BY created_at) FROM audit_events WHERE entity_id = ${qa.quote(id)}`);

// A finished run first: it must stay current through both cancels.
const done = await run.generateAndWait(est, rev);
t.ok(["complete", "needs_input"].includes(done.status), "a first run finishes", done.status);

const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`;

  // 1. Keep the worker busy (a new S07 parse), Generate, cancel while queued (UI).
  const busyModel = await qa.createModel(est, project.id, "Busy", "architecture");
  const busy = await qa.uploadVersion(est, busyModel.id, await run.freshCopy("S07"), "S07-busy.ifc");
  await page.goto(base);
  await page.getByTestId("generate").click();
  let queuedRun;
  for (let i = 0; i < 100 && !queuedRun; i++) { queuedRun = (await qa.must(est, "GET", `/revisions/${rev}/runs`)).find((r) => r.id !== done.id && ["queued", "running"].includes(r.status)); if (!queuedRun) await qa.sleep(100); }
  const q0 = (await qa.call(est, "GET", `/runs/${queuedRun.id}`)).body.status;
  await page.getByTestId("cancel-run").waitFor({ timeout: 15_000 });
  await qa.shot(page, "QA-S-073-queued");
  await page.getByTestId("cancel-run").click();
  const c1 = await run.waitStatus(est, queuedRun.id, ["cancelled"], 120_000);
  t.ok(q0 === "queued", "the run waited in the queue behind the busy worker", q0);
  t.ok(c1.status === "cancelled", "cancelling the queued run (UI) leaves it cancelled", c1.status);
  const j1 = await qa.must(est, "GET", `/jobs/${c1.jobId}`);
  t.ok(j1.status === "cancelled", "its job is cancelled", j1.status);
  await qa.sleep(500);
  const a1 = auditOf(queuedRun.id) + "," + auditOf(c1.jobId);
  t.ok(/run\.cancelled/.test(a1), "audited run.cancelled", a1);
  t.ok(/job\.cancelled/.test(a1), "audited job.cancelled", a1);
  let cur = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun?.id;
  t.ok(cur === done.id, "currentRunId stays on the last finished run");
  await page.locator('[data-testid="boq-header"]:not([data-state="active"])').waitFor({ timeout: 15_000 });
  const headerAfterQueued = await page.getByTestId("boq-header").getAttribute("data-state");
  t.ok(headerAfterQueued === done.status, "the header goes back to the last finished run", headerAfterQueued);
  const again = await qa.call(est, "POST", `/jobs/${c1.jobId}/cancel`);
  t.ok(again.status === 409 || again.status === 200, "cancelling a cancelled job again is refused or harmless", `${again.status} ${again.body?.code}`);
  await qa.shot(page, "QA-S-073-after-queued-cancel");

  // 2. Generate again; cancel it while running (API, once the worker has it).
  await qa.waitVersion(est, busy.version.id, 2_400_000);
  // Change nothing; a new run starts because none is active.
  const start2 = await qa.generateRun(est, rev);
  const r2 = await run.waitStatus(est, start2.run.id, ["running"], 900_000, 50);
  const wasRunning = r2.status === "running";
  const cancel2 = await qa.call(est, "POST", `/jobs/${start2.run.jobId}/cancel`);
  const f2 = await qa.waitRun(est, start2.run.id, 300_000);
  t.ok(wasRunning, "the second run was caught running", r2.status);
  t.ok(cancel2.status === 200, "cancel while running answers 200", `${cancel2.status} ${cancel2.body?.code}`);
  t.ok(f2.status === "cancelled" || (f2.status !== "failed" && wasRunning), "a run cancelled while running ends cancelled (or finishes its pass, known limitation)", f2.status);
  t.ok(f2.status === "cancelled", "the running run ended cancelled", f2.status);
  await qa.sleep(500);
  const a2 = auditOf(start2.run.id);
  t.ok(f2.status !== "cancelled" || /run\.cancelled/.test(a2), "audited run.cancelled (running)", a2);
  cur = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun?.id;
  t.ok(cur === (f2.status === "cancelled" ? done.id : f2.id), "currentRunId stays on the last finished run after the running cancel");
  const j2 = await qa.must(est, "GET", `/jobs/${start2.run.jobId}`);
  t.ok(j2.status === (f2.status === "cancelled" ? "cancelled" : "succeeded"), "the job's state agrees with the run's", `${j2.status} / ${f2.status}`);
  const runs = await qa.must(est, "GET", `/revisions/${rev}/runs`);
  t.ok(runs.filter((r) => r.status === "cancelled").length === (f2.status === "cancelled" ? 2 : 1), "listRuns shows the cancelled runs", runs.map((r) => r.status));
  await page.goto(`${base}?tab=versions`);
  await qa.sleep(2000);
  await qa.shot(page, "QA-S-073-history");
  const viewerCancel = await qa.call((await qa.person("qa-run-out-s073")), "POST", `/jobs/${start2.run.jobId}/cancel`);
  t.ok(viewerCancel.status === 404 || viewerCancel.status === 403, "someone outside the project can't cancel its job", viewerCancel.status);
  t.ok(ctx.qa.problems().length === 0, "no console errors, failed requests or 5xx", ctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-073", { queued: { status: c1.status, job: j1.status, audit: a1 }, running: { caught: r2.status, final: f2.status, job: j2.status, audit: a2 }, runs: runs.map((r) => r.status) });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
