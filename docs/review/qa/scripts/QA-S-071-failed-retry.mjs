// QA-S-071 (the run's `failed` state, R5) · A run that fails, its header, Retry, and recovery (estimator; UI + API).
// The product path to a failed run: a manual line whose formula the engine can't read ("1 +* 2"), which the API
// accepts (found by the SHEET area) and the engine refuses (`invalid_input`). S01.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-071-failed");
const { org, project, people } = await run.runOrg("s071f", ["est"]);
const { est } = people;
const s01 = await run.modelWith(est, project.id, "S01", "Wall");
const boq = await qa.createBoq(est, project.id, "Fails", { models: [{ modelId: s01.model.id, modelVersionId: s01.version.id, discipline: "architecture" }] });
const rev = boq.currentRevision.id;
const auditOf = (id) => qa.sql(`SELECT string_agg(action, ',' ORDER BY created_at) FROM audit_events WHERE entity_id = ${qa.quote(id)}`);
const browser = await chromium.launch();
try {
  const good = await run.generateAndWait(est, rev);
  const add = await qa.call(est, "POST", `/boqs/${boq.id}/manual-items`, { item: { id: "qa-bad-formula", kind: "other", description: "Bad formula", unit: "m2", formula: "1 +* 2" } });
  t.ok(add.status === 201 || add.status === 200, "the API takes a manual line with an unreadable formula (see SHEET)", `${add.status} ${add.body?.code ?? ""}`);
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`;
  await page.goto(base);
  await page.getByTestId("generate").click();
  await page.getByTestId("run-error").waitFor({ timeout: 1_800_000 });
  const runs = await qa.must(est, "GET", `/revisions/${rev}/runs`);
  const failed = runs[0];
  t.ok(failed.status === "failed" && failed.error?.code, "the run ends failed, with an error", `${failed.status} ${JSON.stringify(failed.error)}`);
  const job = await qa.must(est, "GET", `/jobs/${failed.jobId}`);
  const attempts = Number(qa.sql(`SELECT attempts FROM jobs WHERE id = ${qa.quote(failed.jobId)}`));
  t.ok(job.status === "failed" && attempts === 1, "its job failed once, not retried (not retryable)", `${job.status} attempts=${attempts}`);
  const errText = await page.getByTestId("run-error").innerText();
  t.ok(/Generating failed/.test(errText), "the header says generating failed", errText);
  t.ok(!/\+\*|Unexpected '\*'/.test(errText), "the message is in plain words, not the engine's parser text", errText);
  t.ok(await page.getByText("The last complete run is still shown.").count() === 1, "the header says the last good run is still shown");
  t.ok(await page.getByTestId("retry-run").count() === 1 && await page.getByTestId("generate").count() === 0, "Retry replaces Generate");
  const cur = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun?.id;
  t.ok(cur === good.id, "currentRunId stays on the last finished run");
  await qa.sleep(500);
  t.ok(/run\.failed/.test(auditOf(failed.id)), "audited run.failed", auditOf(failed.id));
  await qa.shot(page, "QA-S-071-failed");
  // Retry with the same inputs: a new run, fails the same way.
  await page.getByTestId("retry-run").click();
  let retried;
  for (let i = 0; i < 600 && !retried; i++) { retried = (await qa.must(est, "GET", `/revisions/${rev}/runs`)).find((r) => r.id !== failed.id && r.id !== good.id && !["queued", "running"].includes(r.status)); if (!retried) await qa.sleep(1000); }
  t.ok(retried?.status === "failed", "Retry starts a new run, which fails the same way", retried?.status);
  // Fix the input; Generate recovers.
  await qa.must(est, "DELETE", `/manual-items/${add.body.id}`);
  const fixed = await run.generateAndWait(est, rev);
  t.ok(fixed.status === "needs_input", "after removing the bad line the next run finishes", fixed.status);
  await page.reload();
  await page.locator('[data-testid="current-run"][data-status="needs_input"]').waitFor({ timeout: 30_000 });
  t.ok(await page.getByTestId("run-error").count() === 0, "the error is gone from the header");
  t.ok(ctx.qa.problems().length === 0, "no console errors, failed requests or 5xx", ctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-071-failed", { failed: { status: failed.status, error: failed.error }, job: { status: job.status, attempts }, header: errText, retried: retried?.status, fixed: fixed.status });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
