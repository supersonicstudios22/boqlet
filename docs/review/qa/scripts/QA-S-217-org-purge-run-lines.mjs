// QA-S-217 · An org's purge leaves no run lines or line index behind (V60's delete trigger on runs, G-059).
// Makes an org on Team with S05 and a BoQ with two complete runs, counts the run index rows by run id, deletes the
// org, moves orgs.deleting_at past the grace period (BOQLET_ORG_PURGE_HOURS, 24 h by default) and waits for the
// hourly retention task (Maintenance.retain, BOQLET_RETENTION_POLL_MS 3,600,000 ms) to purge it, then counts again.
// The wait is up to QA_PURGE_WAIT_MIN minutes (default 75). Control rows: three runs of other orgs, counted before
// and after. Env QA_SAMPLE=S01 uses the tiny sample when the queue is slow.
import { randomUUID } from "node:crypto";
import * as qa from "./lib/qa.mjs";

const t = qa.checks("QA-S-217");
const sample = process.env.QA_SAMPLE ?? "S05";
const waitMin = Number(process.env.QA_PURGE_WAIT_MIN ?? 75);
const TABLES = ["run_lines", "run_line_elements", "run_questions", "run_warnings", "run_log_entries"];

const owner = await qa.person("qa-org-purge", "QA Org Purge Owner");
const org = await qa.createOrg(owner, `QA Org Purge ${qa.RUN}`, "qa-org-purge");
await qa.setPlan(org.id, "team");
await qa.finishSetup(owner, org.id);
const project = await qa.createProject(owner, org.id, "P-purge");
const { model, version } = await qa.modelWith(owner, project.id, sample);
t.ok(version.status === "ready", `${sample} parsed`, version.status);

const boq = await qa.createBoq(owner, project.id, "Purge BoQ", {
  models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }],
});
const revisionId = boq.currentRevision?.id ?? boq.revision?.id;
const runIds = [];
for (let i = 0; i < 2; i++) {
  const start = await qa.call(owner, "POST", `/revisions/${revisionId}/runs`, undefined, { headers: { "Idempotency-Key": randomUUID() } });
  t.ok(start.status === 202, `run ${i + 1} accepted`, start.status === 202 ? undefined : start.body);
  const runId = start.body?.run?.id ?? start.body?.id;
  const run = await qa.waitRun(owner, runId);
  t.ok(["complete", "needs_input"].includes(run.status), `run ${i + 1} complete`, run.status);
  runIds.push(runId);
}
t.ok(new Set(runIds).size === 2, "two distinct runs", runIds);

const ids = runIds.map(qa.quote).join(",");
const count = (where) => Object.fromEntries(TABLES.map((tb) => [tb, Number(qa.sql(`SELECT count(*) FROM ${tb} WHERE run_id IN (${where})`))]));
const before = count(ids);
t.ok(before.run_lines > 0 && before.run_line_elements > 0, "the runs have lines and a line index", before);
t.ok(qa.sql(`SELECT to_regclass('run_line_heads')`) === "", "run_line_heads is not a table (the plan names it; only run_lines and run_line_elements exist)");

// Control: three runs of other orgs that pruneIndex can't touch (each is a revision's current run).
const control = qa.rows(`SELECT r.id FROM runs r JOIN boq_revisions v ON v.current_run_id = r.id
  JOIN boqs b ON b.id = v.boq_id JOIN projects p ON p.id = b.project_id JOIN orgs o ON o.id = p.org_id
  WHERE o.status = 'active' AND o.id <> ${qa.quote(org.id)} AND r.created_at < now() - interval '1 hour'
    AND EXISTS (SELECT 1 FROM run_lines l WHERE l.run_id = r.id) ORDER BY r.created_at LIMIT 3`).map((r) => r[0]);
const controlIds = control.map(qa.quote).join(",") || "NULL";
const controlBefore = count(controlIds);

const del = await qa.call(owner, "DELETE", `/orgs/${org.id}`, { confirmName: org.name });
t.ok(del.status === 202, "delete answers 202", del.status);
const [status, deletingAt] = qa.rows(`SELECT status, deleting_at FROM orgs WHERE id = ${qa.quote(org.id)}`)[0];
t.ok(status === "deleting" && deletingAt, "the org reads deleting with deleting_at", { status, deletingAt });

// Past the grace period, older than any other deleting org, so the task (one org per tick) takes it first.
qa.sql(`UPDATE orgs SET deleting_at = now() - interval '40 days' WHERE id = ${qa.quote(org.id)}`);
const evidence = { org: org.id, runIds, before, control, controlBefore, movedAt: new Date().toISOString() };
await qa.evidence("QA-S-217-before", evidence);
console.log(`waiting up to ${waitMin} min for the retention task to purge ${org.id}`);

const until = Date.now() + waitMin * 60_000;
let gone = false;
while (Date.now() < until) {
  if (qa.sql(`SELECT count(*) FROM orgs WHERE id = ${qa.quote(org.id)}`) === "0") { gone = true; break; }
  await qa.sleep(30_000);
}
t.ok(gone, "the maintenance task purged the org", gone ? new Date().toISOString() : `still there after ${waitMin} min`);
if (gone) {
  const after = count(ids);
  t.ok(Object.values(after).every((n) => n === 0), "no run_lines, run_line_elements, questions, warnings or log rows of its runs remain", after);
  t.ok(qa.sql(`SELECT count(*) FROM runs WHERE id IN (${ids})`) === "0", "its runs are gone");
  t.ok(qa.sql(`SELECT count(*) FROM projects WHERE id = ${qa.quote(project.id)}`) === "0", "its project is gone");
  t.ok(qa.sql(`SELECT count(*) FROM boqs WHERE id = ${qa.quote(boq.id)}`) === "0", "its BoQ is gone");
  const controlAfter = count(controlIds);
  t.ok(JSON.stringify(controlAfter) === JSON.stringify(controlBefore), "other orgs' rows unchanged", { controlBefore, controlAfter });
  await qa.evidence("QA-S-217-after", { ...evidence, after, controlAfter, purgedSeenAt: new Date().toISOString() });
}
process.exit(t.done() === "pass" ? 0 : 1);
