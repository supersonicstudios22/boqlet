// QA-S-187 (BUG-047) · The Excel of a 25,000-line saved version on the one engine slot, and what waits behind it.
// A Duplex run is inflated to 25,000 lines (as the e2e harness does) and version A saved: the frozen Excel's
// `export_xlsx` job starts by itself. While it is being written, Generate is pressed on a small BoQ: its wait is
// what is left of the workbook (a job that has started keeps the slot). Then the working workbook of the same run
// (every audit sheet, about 2.2 million cells) is exported. Times from `jobs` (started_at - created_at,
// finished_at - started_at); the job's progress is sampled while it runs.
import * as qa from "./lib/qa.mjs";
import { robFixture, boqWithRun, until, finish } from "./QA-S-ROB-lib.mjs";
import { inflateRun } from "./QA-S-sheet-fixture.mjs";

const LINES = Number(process.env.QA_LINES ?? 25_000);
const t = qa.checks("QA-S-187-export");
const f = await robFixture({ reuse: true });
const who = f.lead;
const ev = { lines: LINES };
const job = (id) => {
  const [status, waitS, workS, pct] = qa.rows(`SELECT status, coalesce(extract(epoch FROM started_at - created_at), -1)::numeric(10,1),
    coalesce(extract(epoch FROM finished_at - started_at), -1)::numeric(10,1), coalesce(progress->>'pct', '') FROM jobs WHERE id = ${qa.quote(id)}`)[0];
  return { status, waitS: Number(waitS), workS: Number(workS), pct: pct === "" ? null : Number(pct) };
};
const idle = () => Number(qa.sql("SELECT count(*) FROM jobs WHERE status IN ('queued','running')")) === 0;
/** Follows a job to its end, noting each percent it reports; `whenRunning` is called once, as soon as it runs. */
async function follow(id, whenRunning) {
  const seen = [];
  let started = false;
  for (;;) {
    const now = job(id);
    if (now.status === "running" && !started) { started = true; await whenRunning?.(); }
    if (now.pct !== null && seen.at(-1) !== now.pct) seen.push(now.pct);
    if (!["queued", "running"].includes(now.status)) return { ...now, percents: seen };
    await qa.sleep(200);
  }
}

const big = await boqWithRun(f, f, `Export big ${qa.RUN}`);
const small = await boqWithRun(f, f, `Export small ${qa.RUN}`);
t.ok((await inflateRun(big.run.id, LINES)) === LINES, `a Duplex run inflated to ${LINES} lines (as the e2e harness does)`);
// the first read indexes the inflated run (RunIndex.ensure)
await until(async () => (await qa.call(who, "GET", `/runs/${big.run.id}/lines?limit=1`)).status === 200, "the inflated run's lines", 300_000, 1000);
await until(async () => idle(), "an idle queue", 300_000, 1000);

// 1. the frozen Excel, and a Generate pressed while it is written
const issue = await qa.call(who, "POST", `/revisions/${big.revision.id}/issue`, { label: "A", notModelledConfirmed: true });
t.ok(issue.status < 300, "version A saved on the large run", [issue.status, issue.body?.code]);
if (issue.status < 300) {
  const exportJob = qa.sql(`SELECT job_id FROM exports WHERE revision_id = ${qa.quote(big.revision.id)} AND kind = 'issued_boq_xlsx' ORDER BY created_at DESC LIMIT 1`);
  let generated = null;
  const frozen = await follow(exportJob, async () => { generated = await qa.generateRun(who, small.revision.id); });
  ev.frozen = frozen;
  t.ok(frozen.status === "succeeded", "the frozen Excel was written", frozen);
  t.ok(frozen.workS <= 60, `the frozen Excel of ${LINES} lines is written within 60 s (it took 212 and 412 s)`, frozen.workS);
  t.ok(frozen.workS < 3 || new Set(frozen.percents).size > 1, "its progress moves while it is written (a workbook that takes over 3 s)", frozen.percents);
  if (generated) {
    const run = await qa.waitRun(who, (generated.run ?? generated).id);
    const runJob = job(generated.job?.id ?? qa.sql(`SELECT job_id FROM runs WHERE id = ${qa.quote(run.id)}`));
    ev.generate = { status: run.status, ...runJob };
    t.ok(["complete", "needs_input"].includes(run.status), "the Generate pressed during it finished", run.status);
    t.ok(runJob.waitS <= frozen.workS + 2, "the Generate waited no longer than the workbook took (it waited 64 to 369 s)", runJob);
    t.ok(runJob.waitS <= 10, "the Generate's queue wait is within the NFR's 10 s", runJob.waitS);
  } else t.ok(false, "the export was seen running, and Generate pressed during it", frozen);
}

// 2. the working workbook of the same run (every audit sheet)
await until(async () => idle(), "an idle queue", 300_000, 1000);
const working = await qa.call(who, "POST", `/runs/${big.run.id}/exports`, { format: "xlsx", profile: "working", revisionId: big.revision.id });
t.ok(working.status === 202, "the working workbook of the large run is asked for", [working.status, working.body?.code]);
if (working.status === 202) {
  const done = await follow(working.body.id);
  ev.working = done;
  t.ok(done.status === "succeeded", "the working workbook was written", done);
  t.ok(done.workS <= 120, "within the 120 s the app waits for an export", done.workS);
  t.ok(new Set(done.percents).size > 2, "its progress moves while it is written", done.percents);
}

await qa.evidence("QA-S-187-export-wait", ev);
finish(t);
