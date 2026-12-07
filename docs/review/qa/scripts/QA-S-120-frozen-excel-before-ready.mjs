// QA-S-120 (neighbour) · Download a saved version's frozen Excel before its export job has run.
// The frozen Excel is written by an export job on the shared engine queue; under load it can wait minutes. What does
// the Versions tab do when someone clicks Download meanwhile? (Only reproducible while the queue is busy.)
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-120b");
const s = await v.setup({ prefix: "qa-ver-xl", sample: "S01", people: ["est"] });
const est = s.people.est;
const A = s.boq.currentRevision.id;
// Keep the one worker busy, so the frozen Excel's job waits in the queue while the Versions tab is looked at (BUG-118):
// a few runs of other BoQs on the same model, started and not waited for.
for (let i = 0; i < 5; i++) {
  const other = await qa.createBoq(s.owner, s.project.id, `Queue ${i} ${qa.RUN}`, { models: [{ modelId: s.model.id, modelVersionId: s.version.id, discipline: "architecture" }] });
  await qa.generateRun(s.owner, other.currentRevision.id);
}
const saved = await qa.must(est, "POST", `/revisions/${A}/issue`, { notModelledConfirmed: true });
const exportId = saved.frozen.exportIds[0];
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage(); page.setDefaultTimeout(60_000);
await page.goto(v.boqUrl(s, "?tab=versions"), { waitUntil: "domcontentloaded" });
const row = page.locator('[data-testid="saved-version"][data-label="A"]');
await row.waitFor();
const job = qa.sql(`SELECT j.status FROM exports e JOIN jobs j ON j.id = e.job_id WHERE e.id = ${qa.quote(exportId)}`);
if (job === "succeeded") {
  console.log("INFO the frozen Excel was already written (queue idle): nothing to check");
} else {
  const api = await qa.call(est, "GET", `/exports/${exportId}/download`);
  console.log(`INFO API download while the job is ${job}: ${api.status} ${v.code(api) ?? ""}`);
  t.ok(api.status !== 404, "the API does not answer 404 for an export that exists but is not written yet", `${api.status} ${v.code(api)}`);
  ctx.qa.clear();
  // BUG-118: the row reads "Writing the Excel…" and offers no download until the export's job has written the file
  // (before that fix the download was offered at once and answered 409 export_not_ready in an alert).
  const cell = row.getByTestId("version-excel-state");
  await page.waitForFunction(() => { const c = document.querySelector('[data-testid="saved-version"][data-label="A"] [data-testid="version-excel-state"]'); return c && c.getAttribute("data-state") !== "reading"; }, null, { timeout: 20_000 }).catch(() => {});
  const state = await cell.getAttribute("data-state").catch(() => null);
  const offered = await row.getByTestId("version-excel").count();
  const jobNow = qa.sql(`SELECT j.status FROM exports e JOIN jobs j ON j.id = e.job_id WHERE e.id = ${qa.quote(exportId)}`);
  const problems = ctx.qa.problems();
  await qa.shot(page, "QA-S-120b-download-before-ready");
  t.ok(state === "writing" || jobNow === "succeeded", "UI: the row reads \"Writing the Excel…\" while the export's job works (BUG-118)", { state, jobNow });
  t.ok(state !== "writing" || offered === 0, "UI: no download is offered before the file is written (BUG-118)", { state, offered });
  t.ok(problems.length === 0, "UI: no failed request in the console", problems.map((p) => p.text));
  const done = await v.waitExport(est, exportId);
  t.ok(done.status === "succeeded", "the frozen Excel is written later", done.status);
  const shown = await row.getByTestId("version-excel").waitFor({ timeout: 30_000 }).then(() => true, () => false);
  t.ok(shown && (await row.getByTestId("version-excel").isEnabled()), "UI: the download is offered once the file is written, without a reload (BUG-118)");
}
await browser.close();
const r = t.done();
console.log(`QA-S-120b: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
