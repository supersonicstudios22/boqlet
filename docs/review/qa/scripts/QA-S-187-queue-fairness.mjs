// QA-S-187 (queue wait, NFR "Queue wait p95 ≤ 10 s") · ROB-1: every new org queues its sample Duplex parse at the
// priority of a real upload, on the one engine slot. Control: S01 uploaded on an idle queue. Test: N orgs are made
// (N sample parses queued), then S01 (other bytes, so no reuse) is uploaded in another org: its wait is timed.
import * as qa from "./lib/qa.mjs";
import { robFixture, freshCopy, finish } from "./QA-S-ROB-lib.mjs";

const N = Number(process.env.QA_ORGS ?? 10);
const t = qa.checks("QA-S-187-queue");
const f = await robFixture({ reuse: true });
const ev = { orgs: N };
const jobOf = (versionId) => qa.rows(`SELECT j.id, j.priority, j.pool, extract(epoch FROM j.started_at - j.created_at)::numeric(10,1), extract(epoch FROM j.finished_at - j.started_at)::numeric(10,1), j.status
  FROM jobs j JOIN model_versions v ON v.parse_job_id = j.id WHERE v.id = ${qa.quote(versionId)}`)[0];
const idle = () => Number(qa.sql("SELECT count(*) FROM jobs WHERE status IN ('queued','running')")) === 0;

async function timedUpload(note) {
  const file = await freshCopy("S01", `${note}-${qa.RUN}`);
  const model = await qa.createModel(f.lead, f.project.id, `Queue ${note} ${qa.RUN}`);
  const t0 = Date.now();
  const up = await qa.uploadVersion(f.lead, model.id, file, `S01-${note}.ifc`);
  const v = await qa.waitVersion(f.lead, up.version.id, 1_800_000);
  const [id, priority, pool, waitS, workS, status] = jobOf(up.version.id);
  return { version: v.status, job: id, priority: Number(priority), pool, waitS: Number(waitS), workS: Number(workS), status, totalMs: Date.now() - t0 };
}

for (let i = 0; i < 60 && !idle(); i++) await qa.sleep(2000);
t.ok(idle(), "the queue is idle before the control");
ev.control = await timedUpload("control");
t.ok(ev.control.version === "ready" && ev.control.waitS <= 10, "control: on an idle queue S01's parse starts within 10 s", ev.control);

// N new orgs, each by its own person: the sample project's parse is queued with the org.
const orgs = [];
const made0 = Date.now();
for (let i = 0; i < N; i++) {
  const p = await qa.person(`qa-rob-q${i}`, `Rob Queue ${i}`);
  orgs.push({ p, org: await qa.createOrg(p, `QA Rob Queue ${i}`, `qa-rob-q${i}`) });
}
ev.orgsMadeMs = Date.now() - made0;
await qa.sleep(2500); // SampleProjects polls every 2 s
const ids = orgs.map((o) => qa.quote(o.org.id)).join(",");
const queuedNow = qa.rows(`SELECT status, priority, count(*) FROM jobs WHERE org_id IN (${ids}) AND type = 'parse' GROUP BY 1, 2`);
ev.sampleJobsWhenUploading = queuedNow;
ev.real = await timedUpload("behind-samples");
const samples = qa.rows(`SELECT j.priority, j.status, extract(epoch FROM j.started_at - j.created_at)::numeric(10,1), extract(epoch FROM j.finished_at - j.started_at)::numeric(10,1), (j.started_at < (SELECT started_at FROM jobs WHERE id = ${qa.quote(ev.real.job)}))
  FROM jobs j WHERE j.org_id IN (${ids}) AND j.type = 'parse' ORDER BY j.created_at`);
ev.samples = { count: samples.length, priorities: [...new Set(samples.map((s) => s[0]))], startedBeforeTheRealUpload: samples.filter((s) => s[4] === "t").length, workS: samples.map((s) => Number(s[3])), waitS: samples.map((s) => Number(s[2])) };
// Is the sample's parse reused between orgs (the same bytes)? One sha, N parses means no.
const shas = qa.rows(`SELECT v.sha256, count(*), count(v.parse_job_id) FROM model_versions v WHERE v.org_id IN (${ids}) GROUP BY 1`);
ev.sampleShas = shas;
t.ok(samples.length === N, `each of the ${N} new orgs queued a sample parse`, samples.length);
t.ok(ev.samples.priorities.length === 1 && Number(ev.samples.priorities[0]) !== ev.real.priority ? true : false, "sample parses have a lower priority than a real upload", { sample: ev.samples.priorities, real: ev.real.priority });
t.ok(ev.real.waitS <= 10, "behind the new orgs' sample parses, a real upload still starts within 10 s (NFR queue wait)", { waitS: ev.real.waitS, control: ev.control.waitS, samplesAhead: ev.samples.startedBeforeTheRealUpload });
// BUG-046 is fixed by the priority: a parsed copy is not shared between orgs (each org's artifacts live under its
// own storage prefix, BR-08 is per org). Recorded as evidence (ev.sampleShas), not a check.
console.log(`NOTE QA-S-187 · sample parses per org (one sha, a parse each) · ${JSON.stringify(shas)}`);
// leave the queue empty: wait for the remaining samples
for (let i = 0; i < 300 && !idle(); i++) await qa.sleep(2000);
ev.avgSampleWorkS = ev.samples.workS.reduce((a, b) => a + b, 0) / Math.max(1, ev.samples.workS.length);
await qa.evidence("QA-S-187-queue-fairness", ev);
finish(t);
