// QA-S-185 (neighbour) · ROB-2's shape on signed-in reads: 20 parallel GETs of one endpoint, six rounds each, by one
// person; a round is "stalled" when a read takes over 5 s or answers 5xx (the API's 10 connections ran out).
// Lists every endpoint that stalls. QA_ROUNDS, QA_PARALLEL change the load.
import * as qa from "./lib/qa.mjs";
import { robFixture, finish } from "./QA-S-ROB-lib.mjs";

const t = qa.checks("QA-S-185-parallel-reads");
const startedAt = new Date().toISOString();
const f = await robFixture({ reuse: true });
const who = f.lead;
const ROUNDS = Number(process.env.QA_ROUNDS ?? 6), PARALLEL = Number(process.env.QA_PARALLEL ?? 20);
const share = await qa.must(who, "POST", `/boqs/${f.boq.id}/share-links`, { mode: "pinned", revisionId: f.boq.currentRevision.id, label: `QA parallel ${qa.RUN}` });
const token = new URL(share.url).pathname.split("/").pop();
const routes = [
  ["GET /me", "/me"],
  ["GET /orgs/{id}", `/orgs/${f.org.id}`],
  ["GET /orgs/{id}/projects", `/orgs/${f.org.id}/projects`],
  ["GET /orgs/{id}/members", `/orgs/${f.org.id}/members`],
  ["GET /orgs/{id}/presets", `/orgs/${f.org.id}/presets`],
  ["GET /orgs/{id}/share-links", `/orgs/${f.org.id}/share-links`],
  ["GET /projects/{id}", `/projects/${f.project.id}`],
  ["GET /projects/{id}/models", `/projects/${f.project.id}/models`],
  ["GET /projects/{id}/boqs", `/projects/${f.project.id}/boqs`],
  ["GET /boqs/{id}", `/boqs/${f.boq.id}`],
  ["GET /boqs/{id}/revisions", `/boqs/${f.boq.id}/revisions`],
  ["GET /boqs/{id}/share-links", `/boqs/${f.boq.id}/share-links`],
  ["GET /runs/{id}", `/runs/${f.run.id}`],
  ["GET /runs/{id}/lines?limit=50", `/runs/${f.run.id}/lines?limit=50`],
  ["GET /runs/{id}/questions", `/runs/${f.run.id}/questions`],
  ["GET /model-versions/{id}", `/model-versions/${f.version.id}`],
  ["GET /notifications", "/notifications"],
  ["GET /public/shares/{token}/lines", `/public/shares/${token}/lines`, null],
];
const ev = {};
const stalledRoutes = [];
for (const [name, route, as] of routes) {
  const rounds = [];
  for (let i = 0; i < ROUNDS; i++) {
    const rs = await Promise.all(Array.from({ length: PARALLEL }, async () => { const s = Date.now(); const r = await qa.call(as === null ? null : who, "GET", route, undefined, { timeoutMs: 90_000 }).catch((e) => ({ status: `network ${e.name}` })); return { status: r.status, ms: Date.now() - s }; }));
    rounds.push({ slowestMs: Math.max(...rs.map((r) => r.ms)), statuses: rs.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {}) });
  }
  const stalled = rounds.filter((r) => r.slowestMs > 5000 || Object.keys(r.statuses).some((k) => !/^(2|4)\d\d$/.test(k)));
  ev[name] = { stalledRounds: stalled.length, slowestMs: rounds.map((r) => r.slowestMs), statuses: rounds[0].statuses, ...(stalled.length ? { stalled } : {}) };
  if (stalled.length) stalledRoutes.push(name);
  t.ok(stalled.length === 0, `${name}: ${PARALLEL} parallel reads, ${ROUNDS} rounds, none stalls`, { slowestMs: rounds.map((r) => r.slowestMs), statuses: stalled[0]?.statuses });
}
const pool = qa.containerLog("api", startedAt).split("\n").filter((l) => /Connection is not available/.test(l)).length;
ev.poolTimeouts = pool; ev.stalledRoutes = stalledRoutes;
t.ok(pool === 0, "the API's connection pool never ran out", pool);
await qa.evidence("QA-S-185-parallel-reads", ev);
finish(t);
