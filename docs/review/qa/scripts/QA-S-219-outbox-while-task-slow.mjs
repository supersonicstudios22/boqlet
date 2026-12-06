// QA-S-219 · The email outbox keeps sending while another scheduled task is slow (0be8ff1b: the scheduled tasks run
// on a pool of four threads). The slow task: the retention task's purge of a large deleted org (QA_RUNS runs of
// 50,000 lines each, its deleting_at moved past the grace period). The retention task runs hourly, first one minute
// after the API starts: with QA_RESTART=1 the script restarts the api container (ROB area only) so the purge starts
// then; without it, it waits for the hourly tick (up to QA_WAIT_MIN, default 65). While the purge runs, three
// invitations are sent in another org; each mail's arrival in MailHog is timed.
import * as qa from "./lib/qa.mjs";
import { robFixture, compose, apiReady, until, finish } from "./QA-S-ROB-lib.mjs";
import { inflateRun } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-219");
const f = await robFixture({ reuse: true });
const ev = {};
const RUNS = Number(process.env.QA_RUNS ?? 3), LINES = Number(process.env.QA_LINES ?? 50_000);

// ---- the large org to purge
const owner = await qa.person("qa-rob-purge", "Rob Purge Owner");
const org = await qa.createOrg(owner, `QA Rob Purge ${qa.RUN}`, "qa-rob-purge");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);
await qa.setPlan(org.id, "team");
const project = await qa.createProject(owner, org.id, "P-purge");
const { model, version } = await qa.modelWith(owner, project.id, "S05");
for (let i = 0; i < RUNS; i++) {
  const boq = await qa.createBoq(owner, project.id, `Purge ${i}`, { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
  const run = await qa.waitRun(owner, (await qa.generateRun(owner, boq.currentRevision.id)).run.id);
  await inflateRun(run.id, LINES);
  await qa.call(owner, "GET", `/runs/${run.id}/lines?limit=1`, undefined, { timeoutMs: 600_000 }); // the API indexes the run on its first read
  await until(() => qa.sql(`SELECT indexed_at IS NOT NULL FROM runs WHERE id = ${qa.quote(run.id)}`) === "t", "the run indexed", 600_000, 1000);
}
ev.large = { runs: RUNS, runLines: Number(qa.sql(`SELECT count(*) FROM run_lines l JOIN runs r ON r.id = l.run_id WHERE r.org_id = ${qa.quote(org.id)}`)), links: Number(qa.sql(`SELECT count(*) FROM run_line_elements e JOIN runs r ON r.id = e.run_id WHERE r.org_id = ${qa.quote(org.id)}`)) };
t.ok(ev.large.runLines >= RUNS * LINES, `the org to purge has at least ${RUNS * LINES} indexed lines`, ev.large);
const del = await qa.call(owner, "DELETE", `/orgs/${org.id}`, { confirmName: org.name });
t.ok(del.status === 202, "the org is deleted (202)", del.status);
qa.sql(`UPDATE orgs SET deleting_at = now() - interval '40 days' WHERE id = ${qa.quote(org.id)}`);

// ---- the retention task
if (process.env.QA_RESTART === "1") {
  const r = compose(["restart", "api"]);
  ev.restart = { status: r.status, readyMs: await apiReady(240_000) };
}
const since = new Date().toISOString();
const purging = () => qa.rows(`SELECT pid, state, extract(epoch FROM now() - xact_start)::int, left(regexp_replace(query, '\\s+', ' ', 'g'), 70) FROM pg_stat_activity
  WHERE datname = 'boqlet' AND state <> 'idle' AND (query ILIKE 'DELETE FROM orgs WHERE id%' OR query ILIKE 'DELETE FROM audit_events WHERE org_id%' OR query ILIKE '%deleting_at <= now()%') AND pid <> pg_backend_pid()`);
const gone = () => qa.sql(`SELECT count(*) FROM orgs WHERE id = ${qa.quote(org.id)}`) === "0";
const waitMs = Number(process.env.QA_WAIT_MIN ?? 65) * 60_000;
const t0 = Date.now();
let purgeStart = null, purgeEnd = null;
const mails = [];
const sendOne = async (i) => {
  const address = `qa+rob-219-${i}-${qa.RUN}@example.test`;
  const s = Date.now();
  const r = await qa.invite(f.lead, f.org.id, address, { role: "member" });
  const acceptedMs = Date.now() - s;
  const row = { i, status: r.status, inviteAnsweredMs: acceptedMs, duringPurge: !gone(), sentAt: new Date(s).toISOString() };
  mails.push(row);
  row.arrival = (async () => { try { await qa.waitMail(address, /invit/i, 180_000); row.mailAfterMs = Date.now() - s; } catch { row.mailAfterMs = null; } row.purgeStillRunningAtArrival = !gone(); })();
};
for (;;) {
  if (gone()) { purgeEnd ??= Date.now(); break; }
  const p = purging();
  if (p.length && purgeStart === null) {
    purgeStart = Date.now();
    ev.purgeSeen = p;
    for (let i = 0; i < 3; i++) { await sendOne(i); await qa.sleep(2000); if (gone()) break; }
  }
  if (Date.now() - t0 > waitMs) break;
  await qa.sleep(purgeStart === null ? 250 : 500);
}
await Promise.all(mails.map((m) => m.arrival));
for (const m of mails) delete m.arrival;
// a control after the purge: the same three invitations with nothing else going on
const control = [];
if (gone()) for (let i = 10; i < 13; i++) { const address = `qa+rob-219-${i}-${qa.RUN}@example.test`; const s = Date.now(); const r = await qa.invite(f.lead, f.org.id, address, { role: "member" }); await qa.waitMail(address, /invit/i, 60_000).catch(() => {}); control.push({ status: r.status, mailAfterMs: Date.now() - s }); }
ev.purge = { detectedAfterS: purgeStart ? Math.round((purgeStart - t0) / 1000) : null, tookS: purgeStart && purgeEnd ? Math.round((purgeEnd - purgeStart) / 1000) : null, gone: gone() };
ev.mails = mails; ev.control = control;
t.ok(ev.purge.gone, "the retention task purged the large org", ev.purge);
t.ok(mails.length >= 2 && mails.every((m) => m.status === 201), "invitations were sent while the purge ran (three when it lasts over 4 s more)", mails.map((m) => `${m.status} in ${m.inviteAnsweredMs} ms${m.duringPurge ? "" : " (purge over)"}`));
t.ok(mails.filter((m) => m.duringPurge).length >= 1, "at least one invitation was sent while the purge was still running", ev.purge);
t.ok(mails.every((m) => m.mailAfterMs !== null && m.mailAfterMs <= 60_000), "each invitation reached MailHog within a minute", mails.map((m) => m.mailAfterMs));
t.ok(mails.some((m) => m.purgeStillRunningAtArrival), "a mail arrived while the purge was still running (the outbox did not wait for it)", mails.map((m) => ({ ms: m.mailAfterMs, purgeRunning: m.purgeStillRunningAtArrival })));
t.ok(mails.every((m) => m.inviteAnsweredMs < 5000), "sending an invitation is not held up by the purge (answers within 5 s)", mails.map((m) => m.inviteAnsweredMs));

// the scheduled tasks' threads, from the API log
const log = qa.containerLog("api", since);
const threads = [...new Set((log.match(/\[\s*scheduling-\d+\]/g) ?? []).map((s) => s.replace(/[\[\]\s]/g, "")))].sort();
ev.schedulingThreads = threads;
ev.schedulingLines = log.split("\n").filter((l) => /scheduling-\d+\]/.test(l)).slice(0, 6).map((l) => l.slice(0, 230));
t.ok(threads.length === 0 || threads.every((n) => /^scheduling-\d+$/.test(n)), "scheduled tasks log from the pool's threads (scheduling-N)", threads);
const errors = log.split("\n").filter((l) => / ERROR /.test(l) && /scheduling-|EmailOutbox|Maintenance/.test(l)).map((l) => l.slice(0, 220));
ev.apiErrors = errors.slice(0, 8);
t.ok(errors.length === 0, "the scheduled tasks logged no ERROR meanwhile", errors.slice(0, 3));
await qa.evidence("QA-S-219-outbox", ev);
finish(t);
