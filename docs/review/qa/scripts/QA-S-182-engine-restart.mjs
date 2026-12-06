// QA-S-182 · The engine stops mid-parse and mid-run (API + DB). RESTARTS THE LOCAL STACK'S engine CONTAINER.
// 1. S10 is parsing: the engine is stopped for 2 minutes, then started: the job waits (queued, no attempt used,
//    progress.stage = waiting_for_worker) and completes. 2. A long run (S10) is going: the engine is killed three times
//    in a row (each time once the job runs again): retried while attempts < 3, then the run is failed, audited, and
//    the BoQ's current run unchanged. 3. The same for a parse: failed parse_error with the cause; Retry recovers it.
// Jobs never stay running, lines are never lost or doubled. QA_ONLY=1, 2 or 3 runs one part.
import { createHash } from "node:crypto";
import * as qa from "./lib/qa.mjs";
import { fedFixture, longBoq as fedBoq, freshCopy, compose, until, finish } from "./QA-S-ROB-lib.mjs";

const only = process.env.QA_ONLY;
const t = qa.checks("QA-S-182");
const f = await fedFixture();
const who = f.lead;
const ev = {};
const digest = (lines) => createHash("sha256").update(lines.map((l) => `${l.key}|${l.quantity}|${l.unit}`).sort().join("\n")).digest("hex").slice(0, 16);
const jobRow = (id) => qa.rows(`SELECT status, attempts, coalesce(progress->>'stage', ''), coalesce(error->>'code', ''), max_attempts FROM jobs WHERE id = ${qa.quote(id)}`)[0];
const engineUp = () => /Up|running/i.test(compose(["ps", "engine", "--format", "{{.Status}}"]).out);

/** Follows a job: every change of status/attempts/stage with its time, until `stop()` or the job ends. */
function follow(id) {
  const log = []; let on = true; const t0 = Date.now();
  const loop = (async () => { let last = ""; while (on) { const r = jobRow(id); const k = r.slice(0, 4).join("/"); if (k !== last) { log.push({ s: Math.round((Date.now() - t0) / 1000), status: r[0], attempts: Number(r[1]), stage: r[2], error: r[3] }); last = k; } await qa.sleep(700); } })();
  return { log, stop: async () => { on = false; await loop; return log; } };
}
const running = (id, ms = 300_000) => until(() => { const r = jobRow(id); return r[0] === "running" && r[2] !== "waiting_for_worker" ? r : (["failed", "succeeded", "cancelled"].includes(r[0]) ? r : null); }, "the job running", ms, 300);
const ended = (id, ms = 1_800_000) => until(() => { const r = jobRow(id); return ["failed", "succeeded", "cancelled"].includes(r[0]) ? r : null; }, "the job ends", ms, 1000);

try {
  // ───── 1. stop the engine for two minutes while S10 parses
  if (!only || only === "1") {
    const model = await qa.createModel(who, f.project.id, `S10 engine stop ${qa.RUN}`);
    const up = await qa.uploadVersion(who, model.id, await freshCopy("S10", `stop-${qa.RUN}`), "S10-stop.ifc");
    const jobId = await until(() => qa.sql(`SELECT coalesce(parse_job_id::text, '') FROM model_versions WHERE id = ${qa.quote(up.version.id)}`), "the parse job", 30_000, 200);
    const fl = follow(jobId);
    await running(jobId);
    await qa.sleep(8000);
    const before = jobRow(jobId);
    const stop = compose(["stop", "-t", "2", "engine"]);
    const stoppedAt = Date.now();
    await qa.sleep(120_000);
    const whileDown = jobRow(jobId);
    const api = await qa.call(who, "GET", `/jobs/${jobId}`);
    const version = await qa.call(who, "GET", `/model-versions/${up.version.id}`);
    ev.stop = { before, stop: stop.status, whileDown, apiJob: { status: api.body?.status, progress: api.body?.progress }, versionWhileDown: version.body?.status };
    t.ok(before[0] === "running", "part 1: the parse was running when the engine stopped", before);
    t.ok(whileDown[0] === "queued" && whileDown[2] === "waiting_for_worker", "part 1: with the engine down the job is queued, stage waiting_for_worker (TF-184)", whileDown);
    t.ok(Number(whileDown[1]) <= Number(before[1]), "part 1: waiting for the worker uses no attempt", { before: before[1], whileDown: whileDown[1] });
    t.ok(["queued", "processing"].includes(version.body?.status), "part 1: the version reads queued or processing, not failed", version.body?.status);
    compose(["start", "engine"]);
    ev.stop.downS = Math.round((Date.now() - stoppedAt) / 1000);
    const end = await ended(jobId);
    ev.stop.timeline = await fl.stop();
    ev.stop.final = end;
    const v = await qa.waitVersion(who, up.version.id, 60_000);
    t.ok(end[0] === "succeeded" && v.status === "ready", "part 1: once the engine is back the parse completes and the version is ready", { job: end, version: v.status });
    t.ok(Number(end[1]) <= 2, "part 1: the job used at most the attempt that was interrupted and one more", end[1]);
  }

  // ───── 2. kill the engine three times in a row during a run
  if (!only || only === "2") {
    const ref = await fedBoq(f, `Engine ref ${qa.RUN}`);
    const refRun = await qa.waitRun(who, (await qa.generateRun(who, ref.revision.id)).run.id);
    const refLines = await qa.allLines(who, refRun.id);
    // the BoQ has a finished run first, so "currentRunId unchanged" means something
    const b = await fedBoq(f, `Engine kill ${qa.RUN}`);
    const first = await qa.waitRun(who, (await qa.generateRun(who, b.revision.id)).run.id);
    const currentBefore = qa.sql(`SELECT current_run_id FROM boq_revisions WHERE id = ${qa.quote(b.revision.id)}`);
    const start = await qa.generateRun(who, b.revision.id);
    const runId = start.run.id;
    const jobId = qa.sql(`SELECT job_id FROM runs WHERE id = ${qa.quote(runId)}`);
    const fl = follow(jobId);
    const kills = [];
    for (let i = 1; i <= 3; i++) {
      const r = await running(jobId, 600_000);
      if (r[0] !== "running") { kills.push({ i, skipped: r }); break; }
      await qa.sleep(700);
      const at = jobRow(jobId);
      compose(["kill", "engine"]);
      await qa.sleep(1500);
      compose(["start", "engine"]);
      await until(engineUp, "the engine container up", 60_000);
      await qa.sleep(2500);
      kills.push({ i, atKill: at, after: jobRow(jobId) });
    }
    const end = await ended(jobId, 1_200_000).catch((e) => ({ error: e.message, row: jobRow(jobId) }));
    const timeline = await fl.stop();
    const run = await qa.must(who, "GET", `/runs/${runId}`);
    const currentAfter = qa.sql(`SELECT current_run_id FROM boq_revisions WHERE id = ${qa.quote(b.revision.id)}`);
    const audits = qa.rows(`SELECT action, count(*) FROM audit_events WHERE entity_id IN (${qa.quote(runId)}, ${qa.quote(b.boq.id)}, ${qa.quote(b.revision.id)}) AND action LIKE 'run.%' GROUP BY 1`);
    ev.kills = { first: first.status, kills, final: end, timeline, run: { status: run.status, error: run.error ?? null, lines: run.stats?.lines }, currentBefore, currentAfter, audits };
    t.ok(!end.error, "part 2: after three kills the job ends (never stays running or queued)", end);
    t.ok(kills.filter((k) => k.atKill).length === 3, "part 2: the engine was killed three times while the job ran", kills);
    if (run.status === "failed") {
      t.ok(Number(end[1]) === 3, "part 2: the job was retried automatically until its third attempt", end);
      t.ok(currentAfter === currentBefore && currentBefore === first.id, "part 2: the failed run did not replace the BoQ's current run", { currentBefore, currentAfter });
      t.ok(audits.some(([a]) => a === "run.failed"), "part 2: run.failed is audited", audits);
      t.ok(!!run.error?.code, "part 2: the failed run names its cause", run.error);
    } else {
      // a kill that reads as "worker unreachable" uses no attempt: then the run completes, with the reference's lines
      t.ok(["complete", "needs_input"].includes(run.status), "part 2: the run completed after the kills (the kills read as an unreachable worker)", { status: run.status, job: end });
      const lines = await qa.allLines(who, runId);
      t.ok(lines.length === refLines.length && digest(lines) === digest(refLines), "part 2: its lines are the reference run's: none lost, none twice", { lines: lines.length, reference: refLines.length });
    }
    const dup = Number(qa.sql(`SELECT count(*) - count(DISTINCT line_key) FROM run_lines WHERE run_id = ${qa.quote(runId)}`));
    t.ok(dup === 0, "part 2: no line is indexed twice for the run", dup);
    // and a run right after works
    const again = await qa.waitRun(who, (await qa.generateRun(who, b.revision.id)).run.id);
    const againLines = ["complete", "needs_input"].includes(again.status) ? await qa.allLines(who, again.id) : [];
    t.ok(digest(againLines) === digest(refLines), "part 2: Generate afterwards gives the reference lines", { status: again.status, lines: againLines.length });
  }

  // ───── 3. kill the engine three times during a parse; then Retry
  if (!only || only === "3") {
    const model = await qa.createModel(who, f.project.id, `S10 engine kill ${qa.RUN}`);
    const up = await qa.uploadVersion(who, model.id, await freshCopy("S10", `kill-${qa.RUN}`), "S10-kill.ifc");
    const jobId = await until(() => qa.sql(`SELECT coalesce(parse_job_id::text, '') FROM model_versions WHERE id = ${qa.quote(up.version.id)}`), "the parse job", 30_000, 200);
    const fl = follow(jobId);
    const kills = [];
    for (let i = 1; i <= 3; i++) {
      const r = await running(jobId, 600_000);
      if (r[0] !== "running") { kills.push({ i, skipped: r }); break; }
      await qa.sleep(6000);
      const at = jobRow(jobId);
      compose(["kill", "engine"]);
      await qa.sleep(1500);
      compose(["start", "engine"]);
      await until(engineUp, "the engine container up", 60_000);
      await qa.sleep(2500);
      kills.push({ i, atKill: at, after: jobRow(jobId) });
    }
    const end = await ended(jobId, 1_800_000).catch((e) => ({ error: e.message, row: jobRow(jobId) }));
    const timeline = await fl.stop();
    const v = (await qa.call(who, "GET", `/model-versions/${up.version.id}`)).body;
    ev.parseKills = { kills, final: end, timeline, version: { status: v.status, error: v.error ?? null } };
    t.ok(!end.error, "part 3: after three kills the parse job ends", end);
    if (v.status === "failed") {
      t.ok(v.error?.code === "parse_error" && !!v.error?.details?.cause, "part 3: the version is failed parse_error with the cause in error.details.cause", v.error);
      const retry = await qa.call(who, "POST", `/model-versions/${up.version.id}/retry`);
      t.ok(retry.status >= 200 && retry.status < 300, "part 3: Retry is accepted", [retry.status, retry.body?.code]);
      const again = await qa.waitVersion(who, up.version.id, 1_800_000);
      ev.parseKills.afterRetry = again.status;
      t.ok(again.status === "ready", "part 3: after Retry the version parses to ready", again.status);
    } else t.ok(v.status === "ready", "part 3: the parse completed after the kills", v.status);
  }
} finally {
  if (!engineUp()) compose(["start", "engine"]);
  ev.engineUpAtEnd = engineUp();
}
// the queue works afterwards
const model = await qa.createModel(who, f.project.id, `After engine ${qa.RUN}`);
const up = await qa.uploadVersion(who, model.id, await freshCopy("S01", `after-${qa.RUN}`), "S01-after.ifc");
const v = await qa.waitVersion(who, up.version.id, 900_000);
t.ok(v.status === "ready", "afterwards a new upload parses to ready", v.status);
const stuck = qa.rows(`SELECT type, status, count(*) FROM jobs WHERE status IN ('queued','running') GROUP BY 1, 2`);
t.ok(stuck.length === 0, "no job is left queued or running on the stack", stuck);
await qa.evidence(`QA-S-182-engine-restart${only ? `-${only}` : ""}`, ev);
finish(t);
