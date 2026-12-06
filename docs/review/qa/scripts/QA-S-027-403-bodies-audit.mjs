// QA-S-027: a viewer's refused writes answer 403 with `required` (TF-013) and leave access.denied rows (D-49). By D189
// those rows carry no org (a probe must not show in an org's audit): the owner's org audit does not list them; the
// rows hold the actor, method, route pattern, resource type, status and code, and the platform health counts them.
import * as qa from "./lib/qa.mjs";
import { audit, shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-027");
const { a } = await shared();
const since = new Date(Date.now() - 1000).toISOString();
const line = (await qa.allLines(a.lead, a.run.id))[0];
const qs = await qa.must(a.lead, "GET", `/runs/${a.run.id}/questions`);
const health0 = (await qa.adminCall("GET", "/admin/health")).body?.deniedAccess24h;
const ops = [
  ["applyLineEdits", "POST", `/boqs/${a.boq.id}/overrides/batch`, { overrides: [{ lineKey: line.key, description: "viewer edit" }] }, "editLines"],
  ["generateRun", "POST", `/revisions/${a.rev.id}/runs`, undefined, "editBoqs"],
  ["updateProject", "PATCH", `/projects/${a.project.id}`, { name: "viewer rename" }, "edit"],
  ["upsertDecisions", "POST", `/projects/${a.project.id}/decisions`, { decisions: [{ questionId: qs[0].id, kind: qs[0].kind, answer: "viewer" }] }, "answerQuestions"],
  ["createBoq", "POST", `/projects/${a.project.id}/boqs`, { name: "viewer BoQ" }, "editBoqs"],
  ["createModel", "POST", `/projects/${a.project.id}/models`, { name: "viewer model", discipline: "architecture" }, "editModels"],
];
const pattern = (m, p) => `${m} ${p.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "{id}")}`;
const want = new Set();
for (const [op, M, p, body] of ops) {
  const r = await qa.call(a.viewer, M, p, body);
  want.add(pattern(M, p));
  t.ok(r.status === 403 && r.body?.code === "forbidden" && typeof r.body?.details?.required === "string", `viewer ${op} → 403 forbidden with details.required`, `${r.status} ${JSON.stringify(r.body)}`);
}
await qa.sleep(1500);
const rows = audit(`action = 'access.denied' AND actor_id = ${qa.quote(a.viewer.id)}`, since);
const got = new Set(rows.map((d) => `${d.data.method} ${d.data.route.replace(/^\/api\/v1/, "").replace(/\{[^}]+\}/g, "{id}")}`));
t.ok([...want].every((w) => got.has(w)) && rows.length === want.size, `one access.denied row per refused method and route (${want.size}), actor = the viewer`, { rows: rows.length, missing: [...want].filter((w) => !got.has(w)) });
t.ok(rows.every((d) => d.data.resourceType || d.entityType), "each row names the resource type", rows.map((d) => d.data.resourceType ?? d.entityType));
t.ok(rows.every((d) => d.org === "" && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(JSON.stringify(d.data))), "rows hold no org and no ids (D189)", rows.slice(0, 2).map((d) => d.data));
// a second burst in the same minute is only counted
for (const [, M, p, body] of ops.slice(0, 2)) await qa.call(a.viewer, M, p, body);
const rows2 = audit(`action = 'access.denied' AND actor_id = ${qa.quote(a.viewer.id)}`, since);
t.ok(rows2.length === rows.length, "repeats in the same minute add no rows", { before: rows.length, after: rows2.length });
const ownerAudit = await qa.call(a.owner, "GET", `/orgs/${a.org.id}/audit?action=access.denied`);
const listed = (ownerAudit.body?.items ?? ownerAudit.body ?? []).filter?.((e) => e.action === "access.denied") ?? [];
t.ok(ownerAudit.status === 200 && listed.length === 0, "the owner's org audit (filter access.denied) answers 200 and lists none of them (D189 supersedes the plan's 'listed in the org audit')", `${ownerAudit.status} ${listed.length}`);
const health1 = (await qa.adminCall("GET", "/admin/health")).body?.deniedAccess24h;
t.ok(typeof health1 === "number" && health1 >= (health0 ?? 0) + want.size - 1, "the platform health counts them (deniedAccess24h)", { health0, health1 });
await qa.evidence("QA-S-027-denied", rows.map((r) => ({ actor: r.actor === a.viewer.id ? "viewer" : r.actor, ...r.data })));
process.exit(t.done() === "pass" ? 0 : 1);
