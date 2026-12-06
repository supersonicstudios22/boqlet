// QA-S-187 (deepening SHEET-10 / RUN-9 / PRJ-6, not a new bug) · What one "Import lines" batch holds while it runs.
// `POST /boqs/{id}/overrides/batch` with 250, 500 and 1,000 manual lines (never more: 5,000 stalled the platform) on
// this area's own org. While each runs: who holds the platform-wide event lock (`pg_advisory_xact_lock(384214905)`,
// V8 `boq_event`), for how long, who waits on it, and how long a person of ANOTHER org waits for a write that emits
// an event (renaming the org) and for a plain read.
import * as qa from "./lib/qa.mjs";
import { robFixture, boqWithRun, finish } from "./QA-S-ROB-lib.mjs";

const t = qa.checks("QA-S-187-batch-lock");
const f = await robFixture({ reuse: true });
const other = await qa.person("qa-rob-other", "Rob Other Firm");
const otherOrg = await qa.createOrg(other, "QA Rob Other Firm", "qa-rob-other");
await qa.cancelSampleParse(other, otherOrg.id);
await qa.finishSetup(other, otherOrg.id);
const ev = { sizes: [] };
const timed = async (fn) => { const s = Date.now(); const r = await fn(); return { status: r.status, ms: Date.now() - s }; };
const locks = () => qa.rows(`SELECT l.granted, a.pid, a.state, extract(epoch FROM now() - a.xact_start)::numeric(8,1), left(regexp_replace(a.query, '\\s+', ' ', 'g'), 80)
  FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.locktype = 'advisory' AND l.objid = 384214905 ORDER BY l.granted DESC, a.xact_start`);

const idle = { write: await timed(() => qa.call(other, "PATCH", `/orgs/${otherOrg.id}`, { name: `QA Rob Other Firm ${Date.now() % 1000}` })), read: await timed(() => qa.call(other, "GET", "/me")) };
ev.idle = idle;

for (const n of (process.env.QA_SIZES ?? "250,500,1000").split(",").map(Number)) {
  const b = await boqWithRun(f, f, `Batch lock ${n} ${qa.RUN}`);
  const items = Array.from({ length: n }, (_, i) => ({ item: { id: `qa-lock-${n}-${i}`, kind: "other", description: `Lock line ${n} ${i}`, unit: "m2", quantity: i + 0.5 } }));
  const s0 = Date.now();
  let done = false;
  const batch = timed(() => qa.call(f.lead, "POST", `/boqs/${b.boq.id}/overrides/batch`, { manualItems: items }, { timeoutMs: 600_000 })).then((r) => { done = true; return r; });
  const samples = [];
  const bystanders = [];
  let fired = false;
  while (!done) {
    const l = locks();
    if (l.length) samples.push({ atMs: Date.now() - s0, holder: l.find((x) => x[0] === "t") ?? null, waiters: l.filter((x) => x[0] === "f").length, waiterQueries: l.filter((x) => x[0] === "f").map((x) => x[4]).slice(0, 3) });
    if (!fired && Date.now() - s0 > 300) {
      fired = true; // another org's person acts while the batch runs
      bystanders.push(timed(() => qa.call(other, "PATCH", `/orgs/${otherOrg.id}`, { name: `QA Rob Other Firm ${n}` })).then((r) => ({ what: "another org's rename (PATCH /orgs/{id}: audited, emits an event)", ...r, sentAtMs: 300 })));
      bystanders.push(timed(() => qa.call(other, "GET", "/me")).then((r) => ({ what: "another org's GET /me", ...r })));
    }
    await qa.sleep(120);
  }
  const res = await batch;
  const by = await Promise.all(bystanders);
  const held = samples.filter((x) => x.holder);
  const row = { lines: n, batch: res, lockFirstSeenAtMs: held[0]?.atMs ?? null, lockLastSeenAtMs: held.at(-1)?.atMs ?? null, lockHeldForS: held.length ? Number(held.at(-1).holder[3]) : 0, holderState: held.at(-1)?.holder[2] ?? null, holderQuery: held.at(-1)?.holder[4] ?? null, maxWaiters: Math.max(0, ...samples.map((x) => x.waiters)), waiterQueries: [...new Set(samples.flatMap((x) => x.waiterQueries))].slice(0, 4), bystanders: by };
  ev.sizes.push(row);
  console.log(JSON.stringify(row));
  t.ok(res.status === 200, `${n} manual lines: the batch is saved`, res);
  const write = by.find((x) => x.what.includes("rename"));
  t.ok(write && write.ms < Math.max(1000, idle.write.ms * 5), `${n} manual lines: another org's write is not held up by it`, { duringMs: write?.ms, idleMs: idle.write.ms, batchMs: res.ms });
}
const s = ev.sizes;
ev.growth = s.map((x) => `${x.lines}: ${x.batch.ms} ms`).join(", ");
t.ok(s.at(-1).batch.ms <= 5000, "1,000 manual lines are saved within 5 s (SHEET-10's gate)", ev.growth);
t.ok(s.every((x) => x.lockHeldForS < 1), "the platform-wide event lock is held for under a second by each batch", s.map((x) => `${x.lines}: ${x.lockHeldForS} s`));
await qa.evidence("QA-S-187-batch-lock", ev);
finish(t);
