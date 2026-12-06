// QA-S-051 · The sample project.
// The org's sample (made with the org, C-34) is archived; the dashboard offers "Try with a sample project",
// which makes the Duplex with its BoQ; its decision by "boqlet sample" reads as a sentence (G-010); the sample
// isn't an active project (quota) and its jobs write zero minutes (FL-1, BR-62).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-051");
const { owner, org } = await prj.teamOrg("qa-prj-051", "free", undefined, true);   // Free: 1 active project, so the quota is visible

const first = (await qa.must(owner, "GET", `/orgs/${org.id}/projects`)).filter((p) => p.sample);
t.ok(first.length === 1, "the org was made with a sample project", first.length);
for (const p of first) await qa.must(owner, "POST", `/projects/${p.id}/archive`);

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await ctx.newPage();
await prj.open(page, `${qa.APP}/${org.slug}`, /\S/);
const tryBtn = page.locator('[data-testid="try-sample"]').first();
await tryBtn.waitFor({ timeout: 20_000 }).catch(() => {});
t.ok(await tryBtn.isVisible(), "dashboard offers 'Try with a sample project' once the sample is archived");
await qa.shot(page, "QA-S-051-dashboard");
await tryBtn.click();
await page.waitForURL(/\/projects\/[0-9a-f-]{36}/, { timeout: 60_000 }).catch(() => {});
const m = page.url().match(/projects\/([0-9a-f-]{36})/);
t.ok(!!m, "the button opens the new sample project", page.url());
const projectId = m?.[1];
const project = await qa.must(owner, "GET", `/projects/${projectId}`);
t.ok(project.sample === true, "the new project is a sample", project.sample);

// wait for its model to be ready and its BoQ to have a run
const until = Date.now() + prj.LONG;
let boqs = [], models = [], runStatus;
while (Date.now() < until) {
  models = await qa.must(owner, "GET", `/projects/${projectId}/models`);
  boqs = await qa.must(owner, "GET", `/projects/${projectId}/boqs`);
  const b = (boqs.items ?? boqs)[0];
  if (b) {
    const full = await qa.must(owner, "GET", `/boqs/${b.id}`);
    const rev = await qa.must(owner, "GET", `/revisions/${full.currentRevision.id}`);
    const run = rev.currentRun ?? full.currentRevision?.currentRun;
    runStatus = run?.status;
    if (runStatus && !["queued", "running"].includes(runStatus)) break;
  }
  await qa.sleep(3000);
}
t.ok(models.length === 1, "the sample has the Duplex model", models.map((x) => x.name));
t.ok((boqs.items ?? boqs).length === 1, "the sample has its BoQ", (boqs.items ?? boqs).length);
t.ok(["complete", "needs_input"].includes(runStatus), "the sample BoQ's run finished", runStatus);

const decisions = await qa.must(owner, "GET", `/projects/${projectId}/decisions`);
const list = decisions.items ?? decisions;
t.ok(list.length >= 1, "the sample carries a decision", list.length);
await prj.open(page, `${qa.APP}/${org.slug}/projects/${projectId}/decisions`, /sample/i);
const dtext = (await page.locator("main").innerText()).replace(/\s+/g, " ");
t.ok(/boqlet sample/i.test(dtext), "the decision names 'boqlet sample' as its author", dtext.slice(0, 300));
t.ok(!/\b[a-z]+_[a-z_]+\b/.test(dtext.replace(/qa-prj[^\s]*/g, "")), "the decision reads as a sentence (no raw codes)", (dtext.match(/\b[a-z]+_[a-z_]+\b/g) ?? []).slice(0, 5));
await qa.shot(page, "QA-S-051-decisions");

const usage = await qa.must(owner, "GET", `/orgs/${org.id}/usage`);
const quota = await qa.must(owner, "GET", `/orgs/${org.id}/projects?status=active`);
const nonSample = quota.filter((p) => !p.sample).length;
t.ok(nonSample === 0, "only the sample is active (no ordinary project)", quota.length);
// a sample does not count: an ordinary project can still be made on Free (1 active project)
const ordinary = await qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "QA-S-051 ordinary" });
t.ok(ordinary.status === 201, "an ordinary project still fits the Free plan's one active project", ordinary.status);
const usageJson = JSON.stringify(usage);
const meteredRows = qa.rows(`SELECT type, metered, coalesce(processing_ms,0) FROM jobs WHERE project_id = ${qa.quote(projectId)}`);
t.ok(meteredRows.length >= 2 && meteredRows.every((r) => r[1] === "f"), "the sample's jobs are not metered", meteredRows);
const events = qa.rows(`SELECT kind, duration_ms FROM usage_events WHERE project_id = ${qa.quote(projectId)}`);
t.ok(events.every((e) => Number(e[1]) === 0), "the sample's usage events write zero minutes", events);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-051-sample", { meteredRows, events, usage: usageJson.slice(0, 1500), decisions: list.slice(0, 2) });
process.exit(t.done() === "pass" ? 0 : 1);
