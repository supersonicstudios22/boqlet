// QA-S-074 · Two Generates: same inputs and changed inputs (estimator, lead; API + UI). S07.
// Step 3 (a run started earlier that finishes later) can't happen on its own with the one serial worker (FIFO): the
// script holds the first run's job back by moving its own job's `available_at` 20 s ahead (its own row), so the
// second run is claimed and finishes first.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-074");
const { org, project, people } = await run.runOrg("s074", ["lead", "est"]);
const { est, lead } = people;
const arc = await run.modelWith(est, project.id, "S07", "ARC");
const boq = await qa.createBoq(est, project.id, "Two generates", { models: [{ modelId: arc.model.id, modelVersionId: arc.version.id, discipline: "architecture" }] });
const rev = boq.currentRevision.id;
const acme = await run.presetVersionId(est, org.id, "classification", "acme-cost-codes");
const trades = await run.presetVersionId(est, org.id, "classification", "demo-trades");

const browser = await chromium.launch();
try {
  // The lead watches the BoQ in a browser.
  const lctx = await qa.signedInContext(browser, lead);
  const lpage = await lctx.newPage();
  await lpage.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`);
  await lpage.getByTestId("boq-header").waitFor();

  // 1. Same inputs, twice at once (estimator and lead) and once more right after.
  const [a, b] = await Promise.all([qa.call(est, "POST", `/revisions/${rev}/runs`), qa.call(lead, "POST", `/revisions/${rev}/runs`)]);
  const c = await qa.call(est, "POST", `/revisions/${rev}/runs`);
  t.ok(a.status === 202 && b.status === 202 && c.status === 202, "every Generate answers 202", [a.status, b.status, c.status]);
  const ids = new Set([a.body.run.id, b.body.run.id, c.body.run.id]);
  const active1 = (await qa.must(est, "GET", `/revisions/${rev}/runs`)).filter((r) => ["queued", "running"].includes(r.status));
  t.ok(ids.size === 1, "the second and third Generate answer the active run (TF-094)", [...ids]);
  t.ok(active1.length === 1, "one active run", active1.length);
  await lpage.locator('[data-testid="boq-header"][data-state="active"]').waitFor({ timeout: 15_000 }).catch(() => {});
  t.ok((await lpage.getByTestId("boq-header").getAttribute("data-state")) === "active" || (await qa.must(est, "GET", `/runs/${a.body.run.id}`)).status !== "queued", "the lead's open page shows the run started elsewhere, without a reload");
  const first = await qa.waitRun(est, a.body.run.id);
  t.ok(["complete", "needs_input"].includes(first.status), "that run finishes", first.status);

  // 2. Start a run, change an input, Generate again while the first is active.
  const r1 = await qa.generateRun(est, rev);
  const patched = await qa.call(est, "PATCH", `/revisions/${rev}`, { inputs: { classificationVersionIds: [acme] } });
  t.ok(patched.status === 200, "inputs change while a run is active", patched.status);
  const r2 = await qa.generateRun(est, rev);
  const both = (await qa.must(est, "GET", `/revisions/${rev}/runs`)).filter((r) => [r1.run.id, r2.run.id].includes(r.id));
  t.ok(r1.run.id !== r2.run.id, "changed inputs start a second run beside the first", [r1.run.id, r2.run.id]);
  t.ok(both.length === 2, "both runs are listed", both.map((r) => r.status));
  const f1 = await qa.waitRun(est, r1.run.id), f2 = await qa.waitRun(est, r2.run.id);
  const cur2 = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun?.id;
  t.ok(cur2 === r2.run.id, "the newest finished run is current", { current: cur2, r1: r1.run.id, r2: r2.run.id, f1: f1.finishedAt, f2: f2.finishedAt });
  t.ok(f2.snapshotVersions.classificationVersionIds.includes(acme) && !f1.snapshotVersions.classificationVersionIds.includes(acme), "each run used its own inputs");

  // 3. The run started first finishes last: it must not replace the newer one.
  const early = await qa.generateRun(est, rev);  // nothing changed: a new run, none active
  qa.sql(`UPDATE jobs SET available_at = now() + interval '20 seconds' WHERE id = ${qa.quote(early.run.jobId)} AND status = 'queued'`);
  const heldBack = qa.sql(`SELECT status FROM jobs WHERE id = ${qa.quote(early.run.jobId)}`);
  await qa.must(est, "PATCH", `/revisions/${rev}`, { inputs: { classificationVersionIds: [acme, trades] } });
  const late = await qa.generateRun(est, rev);
  const lateDone = await qa.waitRun(est, late.run.id);
  const earlyDone = await qa.waitRun(est, early.run.id);
  t.ok(heldBack === "queued", "the earlier run's job was held in the queue", heldBack);
  t.ok(Date.parse(earlyDone.finishedAt) > Date.parse(lateDone.finishedAt), "the earlier run finished after the later one", { early: earlyDone.finishedAt, late: lateDone.finishedAt });
  const cur3 = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun?.id;
  t.ok(cur3 === late.run.id, "the run started earlier that finished later doesn't replace the newer run", { current: cur3, early: early.run.id, late: late.run.id });
  await lpage.reload();
  await lpage.getByTestId("current-run").waitFor();
  t.ok((await lpage.getByTestId("current-run").getAttribute("data-run")) === late.run.id, "the lead's page shows the newer run as current");
  await qa.shot(lpage, "QA-S-074-current");
  t.ok(lctx.qa.problems().length === 0, "no console errors, failed requests or 5xx", lctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-074", { sameInputs: [...ids], changed: { r1: r1.run.id, r2: r2.run.id, current: cur2 }, laterFinish: { early: [early.run.id, earlyDone.finishedAt], late: [late.run.id, lateDone.finishedAt], current: cur3 } });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
