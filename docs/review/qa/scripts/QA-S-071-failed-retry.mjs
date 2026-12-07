// QA-S-071 (the run's `failed` state, R5) · A run that fails, its header, Retry, and recovery (estimator; UI + API).
// The path to a failed run was a manual line whose formula the engine can't read ("1 +* 2"); since BUG-030 the API
// refuses it (`400 invalid_formula`) and a stored one only flags its line. What is left is an input stored before
// its check existed: a model scope whose expression can't be read (BUG-021), put into the revision's inputs by SQL.
// The run fails `invalid_formula` naming the model and the scope rule (BUG-024). S01.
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
  t.ok(add.status === 400 && add.body?.code === "invalid_formula" && add.body?.details?.items?.[0]?.id === "qa-bad-formula", "the API refuses a manual line with an unreadable formula, naming it (BUG-030)", `${add.status} ${add.body?.code ?? ""}`);
  const brokenScope = JSON.stringify({ exclude: [{ expr: "length >" }] });
  qa.sql(`UPDATE boq_revisions SET inputs = jsonb_set(inputs, '{models,0,scope}', ${qa.quote(brokenScope)}::jsonb) WHERE id = ${qa.quote(rev)}`);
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
  t.ok(failed.error?.code === "invalid_formula" && failed.error?.details?.where === "scope" && failed.error?.details?.rule === 1 && failed.error?.details?.model === "Wall",
    "the error says where: the model and its scope rule, as values too", JSON.stringify(failed.error));
  t.ok(!/Unexpected|ends too early|at \d+ in '/.test(errText) && /scope/i.test(errText) && /generate again|scope/i.test(errText), "the message is in plain words, not the engine's parser text, and names the scope", errText);
  t.ok(await page.getByText("The last complete run is still shown.").count() === 1, "the header says the last good run is still shown");
  t.ok(await page.getByTestId("retry-run").count() === 1 && await page.getByTestId("generate").count() === 0, "Retry replaces Generate");
  const cur = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun?.id;
  t.ok(cur === good.id, "currentRunId stays on the last finished run");
  await qa.sleep(500);
  t.ok(/run\.failed/.test(auditOf(failed.id)), "audited run.failed", auditOf(failed.id));
  await qa.shot(page, "QA-S-071-failed");
  // Retry with the same inputs, at once: a new run, fails the same way. This run fails within a second (the scope
  // is read before the models are loaded), inside the 3 s for which the app repeats a click's Idempotency-Key (its
  // double-click guard): the Retry was answered with the first run (BUG-130; this script waited 3.5 s). A Retry
  // has its own key now, and a double click on it is still one run.
  const others = async () => (await qa.must(est, "GET", `/revisions/${rev}/runs`)).filter((r) => r.id !== failed.id && r.id !== good.id);
  const ended = (r) => !["queued", "running"].includes(r.status);
  const clicked = Date.now();
  await page.getByTestId("retry-run").dblclick();
  let retried;
  for (let i = 0; i < 2400 && !retried; i++) { retried = (await others()).find(ended); if (!retried) await qa.sleep(250); }
  t.ok(retried?.status === "failed", "Retry starts a new run, which fails the same way", retried?.status);
  // The second Retry, as soon as the first one's run has failed: inside the 3 s of the first Retry's key.
  await page.locator('[data-testid="retry-run"]:not([disabled])').waitFor({ timeout: 30_000 });
  await qa.sleep(400);
  const between = Date.now() - clicked;
  await page.getByTestId("retry-run").click();
  let again = [];
  for (let i = 0; i < 2400 && again.length < 2; i++) { again = (await others()).filter(ended); if (again.length < 2) await qa.sleep(250); if (i === 40 && again.length < 2) break; }
  t.ok(again.length === 2 && between < 3000, "a Retry within 3 s of the last one starts a new run too (BUG-130)", `${again.length} runs after two Retries, ${between} ms between the clicks`);
  await qa.sleep(1500);
  const all = await others();
  t.ok(all.length === 2, "the double click on the first Retry was one run", `${all.length} runs after a double click and a click`);
  // Fix the input; Generate recovers.
  qa.sql(`UPDATE boq_revisions SET inputs = jsonb_set(inputs, '{models,0,scope}', '{}'::jsonb) WHERE id = ${qa.quote(rev)}`);
  const fixed = await run.generateAndWait(est, rev);
  t.ok(fixed.status === "needs_input", "after correcting the scope the next run finishes", fixed.status);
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
