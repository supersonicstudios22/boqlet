// QA-S-181 · The API stops (killed, as a crash) mid-run, mid-edit and mid-export, and starts again.
// A long run (S10, 65 MB) is going, the sheet of another BoQ is open, an org data export has just started.
// While the API is down a cell edit is committed in the sheet; after it is up the edit is offered again and saved
// once; the page that watches the run shows its result without a reload (SSE reconnects); the run finishes or is
// requeued (never stuck running) with the reference run's lines; the export finishes (after its stale heartbeat is
// noticed) or fails with export_interrupted. RESTARTS THE LOCAL STACK'S api CONTAINER (ROB area only).
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import { fedFixture, longBoq as fedBoq, boqWithRun, boqUrl, compose, apiReady, until, finish } from "./QA-S-ROB-lib.mjs";
import { pw } from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-181");
const f = await fedFixture();
const who = f.lead;
const ev = { timeline: [] };
const mark = (what, extra) => ev.timeline.push({ at: new Date().toISOString(), what, ...extra });
const n = (q) => Number(qa.sql(q));
const digest = (lines) => createHash("sha256").update(lines.map((l) => `${l.key}|${l.quantity}|${l.unit}`).sort().join("\n")).digest("hex").slice(0, 16);

// the reference: the same federated BoQ generated with nothing in its way
const ref = await fedBoq(f, `Restart ref ${qa.RUN}`);
const refRun = await qa.waitRun(who, (await qa.generateRun(who, ref.revision.id)).run.id);
const refLines = await qa.allLines(who, refRun.id);
ev.reference = { status: refRun.status, lines: refLines.length, digest: digest(refLines) };

// a BoQ with lines for the edit (S08 alone: quick), and the BoQ whose run will be interrupted
const small = await boqWithRun(f, { model: f.models.S08.model, version: f.models.S08.version }, `Restart edit ${qa.RUN}`);
const target = await fedBoq(f, `Restart run ${qa.RUN}`);
const { chromium } = pw();
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const sheet = await ctx.newPage();
await sheet.goto(boqUrl(f, small.boq));
await sheet.getByTestId("sheet-line").first().waitFor({ timeout: 120_000 });
const watcher = await ctx.newPage();
await watcher.goto(boqUrl(f, target.boq));
await watcher.getByTestId("generate").waitFor({ timeout: 60_000 });
const sse = [];
for (const p of [sheet, watcher]) p.on("request", (r) => { if (/\/events(\?|$)/.test(r.url())) sse.push({ at: new Date().toISOString(), page: p === sheet ? "sheet" : "watcher" }); });

// start the run from the watcher's page, wait until the engine has it
await watcher.getByTestId("generate").click();
const runId = await until(() => qa.sql(`SELECT id FROM runs WHERE revision_id = ${qa.quote(target.revision.id)}`), "the run row", 30_000, 100);
const jobId = qa.sql(`SELECT job_id FROM runs WHERE id = ${qa.quote(runId)}`);
await until(() => qa.sql(`SELECT status FROM jobs WHERE id = ${qa.quote(jobId)}`) === "running", "the run's job running", 120_000, 200);
await qa.sleep(600);
mark("run job running", { progress: qa.sql(`SELECT progress::text FROM jobs WHERE id = ${qa.quote(jobId)}`) });

// start the export and kill the API in the same breath
const kill = spawn("docker", ["compose", "-f", path.join(qa.ROOT, "ops", "local", "compose.yaml"), "kill", "api"], { cwd: qa.ROOT, stdio: "ignore" });
const exp = await qa.call(who, "POST", `/orgs/${f.org.id}/data-exports`).catch((e) => ({ status: `network ${e.cause?.code ?? e.name}` }));
await new Promise((r) => kill.on("exit", r));
mark("api killed", { exportStart: exp.status });
const exportRow = () => qa.rows(`SELECT id, status, attempts, coalesce(error::text, ''), coalesce(to_char(heartbeat_at, 'HH24:MI:SS'), '') FROM org_data_exports WHERE org_id = ${qa.quote(f.org.id)} ORDER BY created_at DESC LIMIT 1`)[0] ?? null;
ev.exportAtKill = exportRow();
ev.jobAtKill = qa.rows(`SELECT status, attempts, progress::text FROM jobs WHERE id = ${qa.quote(jobId)}`)[0];
t.ok(ev.jobAtKill[0] === "running", "the run's job was running when the API was killed", ev.jobAtKill);

// ---- the API is down: commit a cell edit in the open sheet
const row = sheet.getByTestId("sheet-line").first();
const key = await row.getAttribute("data-key");
await row.locator('[data-column="description"]').dblclick();
await sheet.getByTestId("cell-editor").fill("QA edit while the API is down");
await sheet.getByTestId("cell-editor").press("Enter");
await sheet.getByTestId("edit-unsaved").waitFor({ timeout: 60_000 }).catch(() => {});
await qa.sleep(1500);
const downText = (await sheet.locator("body").innerText()).replace(/\s+/g, " ");
ev.whileDown = { unsavedNotice: await sheet.getByTestId("edit-unsaved").innerText().catch(() => null), retryOffered: await sheet.getByTestId("edit-unsaved-retry").count(), saysUnreachable: /(can.t|cannot|could not|couldn.t) (reach|connect)|unreachable|did not answer|offline|not reachable|connection/i.test(downText), cellShows: (await row.locator('[data-column="description"]').innerText().catch(() => "")).trim() };
await qa.shot(sheet, "QA-S-181-edit-while-down");
t.ok(ev.whileDown.unsavedNotice !== null && ev.whileDown.retryOffered === 1, "API down: the sheet says the edit is not saved and offers it again", ev.whileDown);
t.ok(ev.whileDown.saysUnreachable, "API down: the app says the server can't be reached", (ev.whileDown.unsavedNotice ?? "").slice(0, 200));
// saving while it is down fails cleanly and keeps the edit
if (ev.whileDown.retryOffered) { await sheet.getByTestId("edit-unsaved-retry").click(); await sheet.getByTestId("edit-unsaved-retry").waitFor({ timeout: 45_000 }).catch(() => {}); }
ev.whileDown.afterRetryDown = { notice: await sheet.getByTestId("edit-unsaved").count(), retry: await sheet.getByTestId("edit-unsaved-retry").count() };
t.ok(ev.whileDown.afterRetryDown.notice === 1, "API down: trying again keeps the edit and the notice", ev.whileDown.afterRetryDown);
await qa.sleep(15_000); // a down window of about 20 s in all

// ---- start it again
const started = compose(["start", "api"]);
ev.apiReadyMs = await apiReady(240_000);
mark("api ready", { ms: ev.apiReadyMs, start: started.status });
if (await sheet.getByTestId("edit-unsaved-retry").count()) await sheet.getByTestId("edit-unsaved-retry").click();
await until(() => n(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(small.boq.id)}`) > 0, "the edit is stored", 60_000, 300).catch(() => {});
await qa.sleep(3000);
ev.afterUp = { overrides: qa.rows(`SELECT line_key = ${qa.quote(key)}, edit->>'description' FROM line_overrides WHERE boq_id = ${qa.quote(small.boq.id)}`), notice: await sheet.getByTestId("edit-unsaved").count(), cellShows: (await row.locator('[data-column="description"]').innerText().catch(() => "")).trim() };
t.ok(ev.afterUp.overrides.length === 1 && ev.afterUp.overrides[0][0] === "t" && ev.afterUp.overrides[0][1] === "QA edit while the API is down", "API back: the kept edit is saved, once", ev.afterUp);
t.ok(ev.afterUp.notice === 0 && /QA edit while the API is down/.test(ev.afterUp.cellShows), "API back: the notice is gone and the sheet shows the edit", ev.afterUp);
await qa.shot(sheet, "QA-S-181-edit-saved");

// ---- the run: finishes or is requeued, never stuck; the watcher page shows it without a reload
const seen = new Set();
const finalRun = await until(async () => {
  const r = qa.rows(`SELECT r.status, j.status, j.attempts, coalesce(j.progress->>'stage', '') FROM runs r JOIN jobs j ON j.id = r.job_id WHERE r.id = ${qa.quote(runId)}`)[0];
  seen.add(r.join("/"));
  return ["queued", "running"].includes(r[0]) ? null : r;
}, "the interrupted run ends", 1_200_000, 1000).catch((e) => ({ error: e.message }));
ev.run = { statesSeen: [...seen], final: finalRun, runs: n(`SELECT count(*) FROM runs WHERE revision_id = ${qa.quote(target.revision.id)}`) };
mark("run ended", { final: finalRun });
t.ok(!finalRun.error, "the run does not stay queued or running", ev.run);
if (!finalRun.error) {
  t.ok(["complete", "needs_input"].includes(finalRun[0]) || finalRun[0] === "failed", "the run finished (or failed cleanly)", finalRun);
  if (["complete", "needs_input"].includes(finalRun[0])) {
    const lines = await qa.allLines(who, runId);
    ev.run.lines = lines.length; ev.run.digest = digest(lines);
    t.ok(lines.length === refLines.length && ev.run.digest === ev.reference.digest, "the run's lines are the reference run's: none lost, none twice", { lines: lines.length, reference: refLines.length });
    t.ok(new Set(lines.map((l) => l.key)).size === lines.length && n(`SELECT count(*) FROM run_lines WHERE run_id = ${qa.quote(runId)}`) === lines.length, "no duplicate line keys in the run's index");
  } else {
    ev.run.error = qa.sql(`SELECT error::text FROM runs WHERE id = ${qa.quote(runId)}`);
    t.ok(false, "the run completes after the API comes back (the worker's result is ingested or the job retried)", ev.run.error);
  }
  const shown = await watcher.locator('[data-testid="current-run"][data-status="complete"], [data-testid="current-run"][data-status="needs_input"], [data-testid="run-error"]').first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
  ev.watcher = { shown, header: await watcher.getByTestId("boq-header").getAttribute("data-state").catch(() => null), sseRequests: sse.filter((s) => s.page === "watcher").length };
  await qa.shot(watcher, "QA-S-181-watcher-after");
  t.ok(shown, "the page that watched the run shows its end without a reload (SSE reconnected)", ev.watcher);
  t.ok(ev.watcher.sseRequests >= 2, "the watcher's event stream was opened again after the API came back", sse.filter((s) => s.page === "watcher").map((s) => s.at));
}

// ---- the export
if (ev.exportAtKill) {
  const id = ev.exportAtKill[0];
  const states = new Set([ev.exportAtKill.slice(1, 3).join("/")]);
  const end = await until(() => { const r = exportRow(); states.add(`${r[1]}/${r[2]}`); return ["succeeded", "failed"].includes(r[1]) ? r : null; }, "the export ends", 420_000, 2000).catch((e) => ({ error: e.message }));
  ev.export = { atKill: ev.exportAtKill, statesSeen: [...states], final: end };
  mark("export ended", { final: end });
  t.ok(!end.error, "the export does not stay running: it finishes, or fails with export_interrupted", ev.export);
  if (!end.error) {
    t.ok(end[1] === "succeeded" || /export_interrupted/.test(end[3]), "the export succeeded, or failed as export_interrupted", end);
    const got = await qa.call(who, "GET", `/orgs/${f.org.id}/data-exports/${id}`);
    t.ok(got.status === 200 && got.body?.status === end[1], "getOrgDataExport answers its final status", [got.status, got.body?.status]);
    if (end[1] === "succeeded") { const dl = await qa.call(who, "GET", `/orgs/${f.org.id}/data-exports/${id}/download`); t.ok(dl.status === 200 && !!dl.body?.url && (await fetch(dl.body.url)).ok, "the finished export downloads", dl.status); }
    ev.export.interruptedMidWay = ev.exportAtKill[1] === "running";
  }
} else t.ok(false, "an export row exists (the POST reached the API before the kill)", exp.status);

// nothing left behind in this org
const stuck = qa.rows(`SELECT type, status, count(*) FROM jobs WHERE org_id = ${qa.quote(f.org.id)} AND status IN ('queued','running') GROUP BY 1, 2`);
t.ok(stuck.length === 0, "no job of the org is left queued or running", stuck);
const problems = ctx.qa.problems().filter((p) => new Date(ev.timeline.find((x) => x.what === "api ready")?.at ?? 0) < new Date());
ev.problems = problems.slice(0, 12);
ev.sse = sse;
await qa.evidence("QA-S-181-api-restart", ev);
await browser.close();
finish(t);
