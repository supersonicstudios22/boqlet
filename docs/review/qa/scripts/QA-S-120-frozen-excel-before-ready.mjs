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
  await row.getByTestId("version-excel").click();
  await qa.sleep(3000);
  const alert = (await page.locator('[data-testid="saved-versions"] [role="alert"]').allTextContents()).join(" ");
  const problems = ctx.qa.problems();
  await qa.shot(page, "QA-S-120b-download-before-ready");
  t.ok(alert.length > 0 && !/not found|doesn.t exist|does not exist/i.test(alert), "UI: Download says the Excel is still being written", alert || "(no message)");
  t.ok(problems.length === 0, "UI: no failed request in the console", problems.map((p) => p.text));
  const done = await v.waitExport(est, exportId);
  t.ok(done.status === "succeeded", "the frozen Excel is written later", done.status);
}
await browser.close();
const r = t.done();
console.log(`QA-S-120b: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
