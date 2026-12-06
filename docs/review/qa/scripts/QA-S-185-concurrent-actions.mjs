// QA-S-185 · Concurrent actions on one BoQ and one library preset (API, parallel requests):
// 1 both save the version at the same instant; 2 one confirms while the other edits; 3 both Generate on two BoQs of
// one project at once; 4 two library editors publish the same draft at once. Each race is repeated.
import * as qa from "./lib/qa.mjs";
import { robFixture, boqWithRun, finish } from "./QA-S-ROB-lib.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-185");
const startedAt = new Date().toISOString();
const f = await robFixture({ reuse: true });
const ev = { saves: [], confirms: [], generates: [], publishes: [] };
const count = (q) => Number(qa.sql(q));
const both = (a, b) => Promise.all([a(), b()]);

const ROUNDS = Number(process.env.QA_ROUNDS ?? 4);

// ---- 1. two saves of one working revision at the same instant
for (let i = 0; i < ROUNDS; i++) {
  const b = await boqWithRun(f, f, `Race save ${i} ${qa.RUN}`);
  const rev = b.boq.currentRevision;
  const [x, y] = await both(
    () => qa.call(f.lead, "POST", `/revisions/${rev.id}/issue`, { label: `S${i}a`, notModelledConfirmed: true }),
    () => qa.call(f.lead2, "POST", `/revisions/${rev.id}/issue`, { label: `S${i}b`, notModelledConfirmed: true }),
  );
  const issued = count(`SELECT count(*) FROM boq_revisions WHERE boq_id = ${qa.quote(b.boq.id)} AND status = 'issued'`);
  const drafts = count(`SELECT count(*) FROM boq_revisions WHERE boq_id = ${qa.quote(b.boq.id)} AND status = 'draft'`);
  const row = { statuses: [x.status, y.status].sort(), codes: [x.body?.code, y.body?.code].filter(Boolean), issued, drafts };
  ev.saves.push(row);
  const wins = [x, y].filter((r) => r.status >= 200 && r.status < 300).length;
  t.ok(wins === 1 && [x, y].some((r) => r.status === 409), `save race ${i}: one save wins, the other answers 409`, row);
  t.ok(issued === 1 && drafts === 1, `save race ${i}: one saved version and one working draft in the database`, row);
  t.ok(![x, y].some((r) => r.status >= 500), `save race ${i}: no 5xx`);
}

// ---- 2. confirm while the other edits
for (let i = 0; i < ROUNDS; i++) {
  const b = await boqWithRun(f, f, `Race confirm ${i} ${qa.RUN}`);
  const lines = await qa.allLines(f.lead, b.run.id);
  const line = lines.find((l) => l.quantity != null) ?? lines[0];
  const [c, e] = await both(
    () => qa.call(f.lead, "POST", `/boqs/${b.boq.id}/confirm`, { notModelledConfirmed: true }),
    () => qa.call(f.est, "POST", `/boqs/${b.boq.id}/overrides/batch`, { overrides: [{ lineKey: line.key, description: `QA race ${i}` }] }),
  );
  const boq = await qa.must(f.lead, "GET", `/boqs/${b.boq.id}`);
  const overrides = count(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(b.boq.id)}`);
  const row = { confirm: c.status, confirmCode: c.body?.code, edit: e.status, editCode: e.body?.code, boqStatus: boq.status, overrides };
  ev.confirms.push(row);
  t.ok(![c, e].some((r) => r.status >= 500), `confirm/edit race ${i}: no 5xx`, row);
  t.ok(c.status < 300 || c.status === 409, `confirm/edit race ${i}: the confirm wins or loses with 409`, row);
  t.ok(e.status === 200 || (e.status === 409 && /confirmed|locked|read_only|issued/.test(e.body?.code ?? "")), `confirm/edit race ${i}: the edit is applied or refused with 409`, row);
  if (c.status < 300 && e.status === 200) {
    // Both succeeded: the edit saved first. An edit after the confirm must be refused.
    const late = await qa.call(f.est, "POST", `/boqs/${b.boq.id}/overrides/batch`, { overrides: [{ lineKey: line.key, description: "QA after confirm" }] });
    row.editAfterConfirm = [late.status, late.body?.code];
    t.ok(late.status === 409, `confirm/edit race ${i}: an edit after the confirm answers 409`, row.editAfterConfirm);
  }
}

// ---- 3. two Generates on two BoQs of the same project at once
for (let i = 0; i < 2; i++) {
  const b1 = await boqWithRun(f, f, `Race gen ${i}a ${qa.RUN}`, f.lead, false);
  const b2 = await boqWithRun(f, f, `Race gen ${i}b ${qa.RUN}`, f.lead, false);
  const [g1, g2] = await both(
    () => qa.call(f.est, "POST", `/revisions/${b1.revision.id}/runs`),
    () => qa.call(f.est2, "POST", `/revisions/${b2.revision.id}/runs`),
  );
  t.ok(g1.status === 202 && g2.status === 202, `generate race ${i}: both Generates are accepted`, [g1.status, g2.status]);
  if (g1.status !== 202 || g2.status !== 202) continue;
  const [r1, r2] = await Promise.all([qa.waitRun(f.est, g1.body.run.id), qa.waitRun(f.est2, g2.body.run.id)]);
  const row = { runs: [r1.status, r2.status], lines: [r1.stats?.lines, r2.stats?.lines], reference: f.run.stats?.lines };
  ev.generates.push(row);
  t.ok(["complete", "needs_input"].includes(r1.status) && r1.status === r2.status, `generate race ${i}: both runs finish`, row);
  t.ok(r1.stats?.lines === r2.stats?.lines && r1.stats?.lines === f.run.stats?.lines, `generate race ${i}: both have the reference run's line count`, row);
  const n = count(`SELECT count(*) FROM runs WHERE revision_id IN (${qa.quote(b1.revision.id)}, ${qa.quote(b2.revision.id)})`);
  t.ok(n === 2, `generate race ${i}: exactly two runs exist`, n);
}
// The same person pressing Generate twice on one BoQ at the same instant (no idempotency key, as two tabs would).
{
  const b = await boqWithRun(f, f, `Race gen same ${qa.RUN}`, f.lead, false);
  const [g1, g2] = await both(() => qa.call(f.est, "POST", `/revisions/${b.revision.id}/runs`), () => qa.call(f.est2, "POST", `/revisions/${b.revision.id}/runs`));
  const runs = qa.rows(`SELECT id, status FROM runs WHERE revision_id = ${qa.quote(b.revision.id)}`);
  const row = { statuses: [g1.status, g2.status], codes: [g1.body?.code, g2.body?.code], sameRun: g1.body?.run?.id === g2.body?.run?.id, runs: runs.length };
  ev.generateSameBoq = row;
  t.ok(![g1, g2].some((r) => r.status >= 500), "two Generates on one BoQ at once: no 5xx", row);
  for (const [id] of runs) await qa.waitRun(f.est, id);
  const active = count(`SELECT count(*) FROM runs WHERE revision_id = ${qa.quote(b.revision.id)} AND status IN ('queued','running')`);
  const boq = await qa.must(f.lead, "GET", `/boqs/${b.boq.id}`);
  row.currentRunId = qa.sql(`SELECT coalesce(current_run_id::text, '') FROM boq_revisions WHERE id = ${qa.quote(b.revision.id)}`) || null; void boq;
  t.ok(active === 0 && !!row.currentRunId, "two Generates on one BoQ at once: every run finished and one is current", row);
}

// ---- 4. two library editors publish the same draft at once
const am = await lib.presetBySlug(f.lead, f.org.id, "acme-cost-codes", "classification") ?? (await qa.must(f.lead, "GET", `/orgs/${f.org.id}/presets?kind=classification`))[0];
for (let i = 0; i < ROUNDS; i++) {
  const { preset } = await lib.createPreset(f.lead, f.org.id, { kind: "dictionary", name: `QA 185 names ${i} ${qa.RUN}`, start: { mode: "empty" } });
  const [p1, p2] = await both(() => lib.publish(f.lead, preset.id, "racer one"), () => lib.publish(f.lead2, preset.id, "racer two"));
  const versions = qa.rows(`SELECT number, status FROM preset_versions WHERE preset_id = ${qa.quote(preset.id)} ORDER BY created_at`);
  const published = versions.filter(([, s]) => s === "published").length;
  const row = { statuses: [p1.status, p2.status].sort(), codes: [p1.body?.code, p2.body?.code].filter(Boolean), versions };
  ev.publishes.push(row);
  t.ok(![p1, p2].some((r) => r.status >= 500), `publish race ${i}: no 5xx`, row);
  t.ok([p1, p2].filter((r) => r.status < 300).length === 1 && [p1, p2].some((r) => r.status === 409), `publish race ${i}: one publish wins, the other answers 409`, row);
  t.ok(published === 1, `publish race ${i}: one published version in the database`, row);
}
void am;

const errors = qa.containerLog("api", startedAt).split("\n").filter((l) => / ERROR /.test(l)).map((l) => l.slice(0, 240));
ev.apiErrors = errors.slice(0, 10);
t.ok(errors.length === 0, "the API logged no ERROR during the races", errors.slice(0, 3));
await qa.evidence("QA-S-185-races", ev);
finish(t);
