// QA-S-186 (neighbour of the rate-limit check) · ROB-2: N parallel anonymous reads of one share link
// (`GET /public/shares/{token}`). Each must answer 200 quickly; a signed-in person's request in another org at the same
// moment must not wait. Concurrency 4, 8, 12 and 20 (well under the 300 reads a minute the limiter allows).
import * as qa from "./lib/qa.mjs";
import { robFixture, finish } from "./QA-S-ROB-lib.mjs";

const t = qa.checks("QA-S-186-concurrency");
const startedAt = new Date().toISOString();
const f = await robFixture({ reuse: true });
const share = await qa.must(f.lead, "POST", `/boqs/${f.boq.id}/share-links`, { mode: "pinned", revisionId: f.boq.currentRevision.id, label: `QA-S-186 concurrency ${qa.RUN}` });
const token = new URL(share.url).pathname.split("/").pop();
const bystander = await qa.person("qa-rob-bystander", "Rob Bystander"); // no org in common with the share
const ev = { levels: [] };
const timed = async (fn) => { const s = Date.now(); try { const r = await fn(); return { status: r.status, ms: Date.now() - s }; } catch (e) { return { status: `network: ${e.cause?.code ?? e.name}`, ms: Date.now() - s }; } };
const activity = () => qa.rows(`SELECT state, coalesce(wait_event_type, '-'), count(*), left(regexp_replace(max(query), '\\s+', ' ', 'g'), 90) FROM pg_stat_activity
  WHERE datname = 'boqlet' AND application_name ILIKE '%jdbc%' GROUP BY 1, 2 ORDER BY 3 DESC`);

const ROUNDS = Number(process.env.QA_ROUNDS ?? 6);
for (const c of (process.env.QA_LEVELS ?? "8,12,20").split(",").map(Number)) {
  // the same burst several times in a row: the stall needs about ten requests at the same point at the same instant
  const row = { parallel: c, rounds: [] };
  for (let i = 0; i < ROUNDS; i++) {
    const reads = Array.from({ length: c }, () => timed(() => qa.call(null, "GET", `/public/shares/${token}`, undefined, { timeoutMs: 90_000 })));
    await qa.sleep(1500);
    const stalled = (await Promise.race([Promise.all(reads).then(() => false), qa.sleep(10).then(() => true)]));
    const during = stalled ? activity() : null;
    const other = timed(() => qa.call(bystander, "GET", "/me", undefined, { timeoutMs: 90_000 }));
    const health = timed(() => fetch("http://localhost:8080/actuator/health/readiness", { signal: AbortSignal.timeout(90_000) }));
    const rs = await Promise.all(reads);
    row.rounds.push({ statuses: rs.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {}), slowestMs: Math.max(...rs.map((r) => r.ms)), bystanderMe: await other, readiness: await health, ...(during ? { connectionsWhileStalled: during } : {}) });
  }
  ev.levels.push(row);
  const bad = row.rounds.filter((r) => Object.keys(r.statuses).some((k) => k !== "200"));
  const slow = row.rounds.filter((r) => r.slowestMs >= 5000);
  const held = row.rounds.filter((r) => r.bystanderMe.status !== 200 || r.bystanderMe.ms >= 5000);
  t.ok(bad.length === 0, `${c} parallel reads of one share link, ${ROUNDS} rounds: all answer 200`, { roundsWithFailures: bad.length, statuses: row.rounds.map((r) => r.statuses) });
  t.ok(slow.length === 0, `${c} parallel reads: the slowest answers within 5 s in every round`, row.rounds.map((r) => r.slowestMs));
  t.ok(held.length === 0, `${c} parallel reads: another person's GET /me meanwhile answers within 5 s in every round`, row.rounds.map((r) => `${r.bystanderMe.status} ${r.bystanderMe.ms} ms`));
  await qa.sleep(3000);
}
const pool = qa.containerLog("api", startedAt).split("\n").filter((l) => /Connection is not available/.test(l));
ev.poolTimeouts = { count: pool.length, sample: pool[0]?.replace(/^.*Caused by: /, "").slice(0, 200) ?? null };
t.ok(pool.length === 0, "the API's connection pool never ran out (no \"Connection is not available\" in its log)", ev.poolTimeouts);
await qa.evidence("QA-S-186-public-share-concurrency", ev);
finish(t);
