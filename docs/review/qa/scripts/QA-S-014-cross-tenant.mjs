// QA-S-014: cross-tenant access (BR-50, D99): the owner of qa-auth-b calls every id-bearing operation of
// packages/api/openapi.yaml with qa-auth-a's real ids (and, for the operations that take ids in the body, puts A's
// ids into B's own requests), compares each answer with the one for unknown ids, and opens A's routes by URL.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-014");
const { a, b } = await shared();
const attacker = b.owner;
// ---------------------------------------------------------------- A's ids (made here as A's people where needed)
const sysDict = a.project.defaults.dictionaryVersionIds[0];
const preset = await qa.must(a.owner, "POST", `/orgs/${a.org.id}/presets`, { kind: "dictionary", name: `QA A private ${qa.RUN}`, start: { mode: "copy", fromVersionId: sysDict } });
const pub = await qa.call(a.owner, "POST", `/presets/${preset.id}/publish`, { changeNote: "QA A private" });
const rsPreset = await qa.must(a.owner, "POST", `/orgs/${a.org.id}/presets`, { kind: "rule_set", name: `QA A private rules ${qa.RUN}`, start: { mode: "copy", fromVersionId: a.project.defaults.ruleSetVersionId } });
const rsVersionId = (await qa.must(a.owner, "POST", `/presets/${rsPreset.id}/publish`, { changeNote: "QA A private" })).id;
const presetVersionId = pub.body?.id ?? pub.body?.version?.id ?? (await qa.must(a.owner, "GET", `/presets/${preset.id}/versions`)).items?.[0]?.id;
const qs = (await qa.must(a.lead, "GET", `/runs/${a.run.id}/questions`));
const dec = await qa.must(a.lead, "POST", `/projects/${a.project.id}/decisions`, { decisions: [{ questionId: qs[0].id, kind: qs[0].kind, answer: "concrete" }] });
const decisionId = dec.decisions[0].id;
const proposal = await qa.call(a.lead, "POST", `/decisions/${decisionId}/propose`, { note: "QA" });
const exp = await qa.must(a.lead, "POST", `/runs/${a.run.id}/exports`, { format: "csv" });
const share = await qa.must(a.lead, "POST", `/boqs/${a.boq.id}/share-links`, { mode: "pinned", revisionId: a.rev.id, label: "QA A link" });
const team = await qa.must(a.owner, "POST", `/orgs/${a.org.id}/teams`, { name: `QA A team ${qa.RUN}`, defaultRole: "viewer" });
const line = (await qa.allLines(a.lead, a.run.id)).find((l) => /Wall/.test(l.description));
await qa.must(a.lead, "POST", `/boqs/${a.boq.id}/overrides/batch`, { overrides: [{ lineKey: line.key, description: `A's private text ${qa.RUN}` }] });
const override = (await qa.must(a.lead, "GET", `/boqs/${a.boq.id}/overrides`)).find?.((o) => o.lineKey === line.key) ?? (await qa.must(a.lead, "GET", `/boqs/${a.boq.id}/overrides`)).items?.[0];
const manual = await qa.call(a.lead, "POST", `/boqs/${a.boq.id}/manual-items`, { item: { id: `qa-${qa.RUN}`, kind: "lump_sum", description: "QA A manual", unit: "item", quantity: 1 } });
const invitation = await qa.must(a.owner, "POST", `/orgs/${a.org.id}/invitations`, { email: qa.email("auth-a-invitee"), role: "member" });
const dataExport = await qa.call(a.owner, "POST", `/orgs/${a.org.id}/data-exports`);
const domain = `a-${qa.RUN}.example.test`;
await qa.call(a.owner, "POST", `/orgs/${a.org.id}/domains`, { domain });
const notification = qa.sql(`SELECT id FROM notifications WHERE user_id IN (${Object.values(a.people).map((p) => qa.quote(p.id)).join(",")}) ORDER BY created_at DESC LIMIT 1`) || randomUUID();
// a diff: a second run on the same revision compared with the first
const run2 = await qa.waitRun(a.lead, (await qa.must(a.lead, "POST", `/revisions/${a.rev.id}/runs`)).run.id, 30 * 60_000);
const cmp = await qa.call(a.lead, "POST", `/runs/${run2.id}/compare`, { againstRunId: a.run.id });
const diffId = cmp.body?.id ?? cmp.body?.diff?.id ?? cmp.body?.subjectId ?? randomUUID();
const jobId = exp.id;
const ids = {
  orgId: a.org.id, userId: a.people.lead.id, invitationId: invitation.id, teamId: team.id, domain, projectId: a.project.id,
  modelId: a.model.id, versionId: a.version.id, presetId: preset.id, presetVersionId, decisionId, proposalId: proposal.body?.id ?? randomUUID(),
  boqId: a.boq.id, revisionId: a.rev.id, overrideId: override?.id ?? randomUUID(), itemId: manual.body?.id ?? randomUUID(), runId: a.run.id,
  guid: line.trace?.elements?.[0]?.guid ?? "3ZYW59sxj8lei475l7EhLU", diffId, jobId, notificationId: notification, shareLinkId: share.id,
  kind: "terms", model: a.model.id,
};
const exportIdFor = (p) => (p.includes("data-exports") ? dataExport.body?.id ?? randomUUID() : exp.subjectId);
await qa.evidence("QA-S-014-victim-ids", Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 8) + "…" : v])));
t.ok(Object.values(ids).every(Boolean) && rsVersionId, "A's ids collected", { n: Object.keys(ids).length, missing: Object.entries(ids).filter(([, v]) => !v).map(([k]) => k), rsVersionId: !!rsVersionId, manual: manual.status, proposal: proposal.status, cmp: cmp.status });

// ---------------------------------------------------------------- the sweep
const yaml = createRequire(import.meta.url)("js-yaml");
const spec = yaml.load(readFileSync(path.join(qa.ROOT, "packages/api/openapi.yaml"), "utf8"));
const skip = (p) => p.startsWith("/public/") || p.startsWith("/scim/") || p.startsWith("/webhooks/") || p.includes("{token}") || p.startsWith("/legal/") || p.startsWith("/admin/");
const results = [];
const holes = []; const leaks = []; const odd = [];
const fillWith = (p, values) => p.replace(/\{([^}]+)\}/g, (_, n) => encodeURIComponent(n === "exportId" ? values.exportId(p) : values[n] ?? randomUUID()));
const randomValues = new Proxy({}, { get: (_, n) => (n === "exportId" ? () => randomUUID() : n === "domain" ? `nobody-${qa.RUN}.example.test` : n === "guid" ? "0000000000000000000000" : n === "kind" ? "terms" : randomUUID()) });
const victimValues = { ...ids, exportId: exportIdFor };
const bodyFor = (m) => (["post", "put", "patch"].includes(m) ? {} : undefined);
let swept = 0;
for (const [p, item] of Object.entries(spec.paths)) {
  if (!p.includes("{") || skip(p)) continue;
  for (const [m, op] of Object.entries(item)) {
    if (!["get", "post", "put", "patch", "delete"].includes(m)) continue;
    swept++;
    const M = m.toUpperCase();
    const timeoutMs = p === "/events" ? 5000 : 30000;
    const rv = await qa.call(attacker, M, fillWith(p, victimValues), bodyFor(m), { timeoutMs }).catch((e) => ({ status: `error ${e.name}`, body: null }));
    const rr = await qa.call(attacker, M, fillWith(p, randomValues), bodyFor(m), { timeoutMs }).catch((e) => ({ status: `error ${e.name}`, body: null }));
    const same = rv.status === rr.status && rv.body?.code === rr.body?.code && rv.body?.message === rr.body?.message;
    const rec = { op: op.operationId, method: M, path: p, victim: `${rv.status} ${rv.body?.code ?? ""}`, unknown: `${rr.status} ${rr.body?.code ?? ""}` };
    results.push(rec);
    if (typeof rv.status === "number" && rv.status >= 200 && rv.status < 300) holes.push({ ...rec, body: JSON.stringify(rv.body).slice(0, 200) });
    else if (!same) leaks.push(rec);
    else if (rv.status !== 404) odd.push(rec);
  }
}
t.ok(swept >= 150, `${swept} id-bearing operations swept (admin, public, token and SCIM paths aside)`);
t.ok(holes.length === 0, "no 2xx with A's ids (critical)", holes);
t.ok(leaks.length === 0, "every answer with A's ids equals the answer for unknown ids (no existence leak)", leaks);
t.ok(true, "operations answering the same non-404 for A's and unknown ids (validated before the access check)", odd.map((o) => `${o.op} ${o.victim}`));

// a second pass for those: a minimal valid body made from the operation's schema (required fields; ids by name from A)
const resolve = (s) => { let x = s; for (let i = 0; x?.$ref && i < 10; i++) x = x.$ref.startsWith("#/") ? x.$ref.slice(2).split("/").reduce((o, k) => o?.[k], spec) : null; return x; };
const idFor = { modelId: a.model.id, modelVersionId: a.version.id, versionId: a.version.id, boqId: a.boq.id, revisionId: a.rev.id, runId: a.run.id, againstRunId: a.run.id,
  projectId: a.project.id, fromProjectId: a.project.id, userId: a.people.lead.id, decisionId, dictionaryPresetId: preset.id, presetId: preset.id, fromVersionId: presetVersionId, teamId: team.id };
function sample(schema, name = "", depth = 0) {
  const s = resolve(schema);
  if (!s || depth > 5) return name.endsWith("Id") ? idFor[name] ?? randomUUID() : "QA";
  if (s.enum) return s.enum[0];
  if (s.oneOf || s.anyOf) return sample((s.oneOf ?? s.anyOf)[0], name, depth + 1);
  const type = Array.isArray(s.type) ? s.type.find((x) => x !== "null") : s.type;
  if (type === "object" || s.properties) {
    const o = {};
    for (const k of s.required ?? []) o[k] = sample(s.properties?.[k], k, depth + 1);
    return o;
  }
  if (type === "array") return Array.from({ length: Math.max(1, s.minItems ?? 1) }, () => sample(s.items, name.replace(/Ids$/, "Id").replace(/s$/, ""), depth + 1));
  if (type === "boolean") return true;
  if (type === "integer" || type === "number") return Math.max(1, s.minimum ?? 1);
  if (s.format === "uuid") return idFor[name] ?? idFor[name.replace(/Ids?$/, "Id")] ?? randomUUID();
  if (s.format === "email" || /email/i.test(name)) return qa.email("auth-b-x");
  if (s.format === "uri" || /url$/i.test(name)) return `${qa.APP}/`;
  if (name === "confirmName") return a.org.name;
  if (name === "domain") return domain;
  return "QA";
}
const second = [];
for (const o of odd) {
  const op = spec.paths[o.path][o.method.toLowerCase()];
  const schema = op.requestBody?.content?.["application/json"]?.schema;
  if (!schema) continue;
  const body = sample(schema);
  const rv = await qa.call(attacker, o.method, fillWith(o.path, victimValues), body).catch((e) => ({ status: `error ${e.name}` }));
  let swapped = JSON.stringify(body); for (const id of Object.values(idFor)) if (id) swapped = swapped.split(id).join(randomUUID());
  const rr = await qa.call(attacker, o.method, fillWith(o.path, randomValues), JSON.parse(swapped)).catch((e) => ({ status: `error ${e.name}` }));
  const rec = { op: o.op, victim: `${rv.status} ${rv.body?.code ?? ""}`, unknown: `${rr.status} ${rr.body?.code ?? ""}`, body: JSON.stringify(body).slice(0, 160) };
  second.push(rec);
  results.push({ ...rec, op: `valid-body ${o.op}` });
  if (typeof rv.status === "number" && rv.status >= 200 && rv.status < 300) holes.push({ ...rec, resp: JSON.stringify(rv.body).slice(0, 200) });
  else if (rv.status !== rr.status || rv.body?.code !== rr.body?.code) leaks.push({ ...rec, op: `valid-body ${o.op}` });
}
t.ok(second.every((s) => !/^2/.test(s.victim)), `the ${second.length} operations retried with a schema-valid body: no 2xx with A's ids (critical)`, second.filter((s) => /^2/.test(s.victim)));
t.ok(second.every((s) => s.victim === s.unknown), "…and each answers as for unknown ids", second.filter((s) => s.victim !== s.unknown));
t.ok(true, "after the retry, still refused at validation (400) with A's and unknown ids alike", second.filter((s) => /^400/.test(s.victim)).map((s) => `${s.op} ${s.victim}`));
// the rest need a query parameter or a multipart file
const multipart = async (route) => {
  const form = new FormData();
  form.append("file", new Blob([Buffer.from("PK\u0003\u0004 not really a workbook")], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "edits.xlsx");
  const res = await fetch(`${qa.API}${route}`, { method: "POST", headers: { Origin: qa.APP, Cookie: attacker.cookie }, body: form });
  const text = await res.text(); let body = text; try { body = JSON.parse(text); } catch { /* text */ }
  return { status: res.status, body };
};
const third = [];
for (const [op, victim, unknown] of [
  ["searchOrg", () => qa.call(attacker, "GET", `/orgs/${a.org.id}/search?q=P-auth`), () => qa.call(attacker, "GET", `/orgs/${randomUUID()}/search?q=P-auth`)],
  ["listDecisionHistory", () => qa.call(attacker, "GET", `/projects/${a.project.id}/decisions/history?questionId=${encodeURIComponent(qs[0].id)}`), () => qa.call(attacker, "GET", `/projects/${randomUUID()}/decisions/history?questionId=${encodeURIComponent(qs[0].id)}`)],
  ["getLine", () => qa.call(attacker, "GET", `/runs/${a.run.id}/lines/by-key?key=${encodeURIComponent(line.key)}`), () => qa.call(attacker, "GET", `/runs/${randomUUID()}/lines/by-key?key=${encodeURIComponent(line.key)}`)],
  ["readLineImportFile", () => multipart(`/boqs/${a.boq.id}/line-import/read`), () => multipart(`/boqs/${randomUUID()}/line-import/read`)],
  ["importBoqEdits", () => multipart(`/revisions/${a.rev.id}/edits-import`), () => multipart(`/revisions/${randomUUID()}/edits-import`)],
  ["importPresetTemplate", () => multipart(`/presets/${preset.id}/template-import`), () => multipart(`/presets/${randomUUID()}/template-import`)],
]) {
  const rv = await victim(); const rr = await unknown();
  const rec = { op, victim: `${rv.status} ${rv.body?.code ?? ""}`, unknown: `${rr.status} ${rr.body?.code ?? ""}` };
  third.push(rec); results.push({ ...rec, op: `query/multipart ${op}` });
  if (rv.status >= 200 && rv.status < 300) holes.push({ ...rec, resp: JSON.stringify(rv.body).slice(0, 200) });
  else if (rec.victim !== rec.unknown) leaks.push({ ...rec, op: `query/multipart ${op}` });
}
t.ok(third.every((s) => !/^2/.test(s.victim)) && third.every((s) => s.victim === s.unknown), "the 6 query/multipart operations with A's ids: no 2xx, the same answer as unknown ids", third);

// ---------------------------------------------------------------- A's ids inside B's own requests
const bProject = b.project.id;
const inBody = [
  ["POST", `/projects/${bProject}/boqs`, { name: "B uses A's model", inputs: { models: [{ modelId: a.model.id, modelVersionId: a.version.id, discipline: "architecture" }] } }],
  ["PATCH", `/revisions/${b.rev.id}`, { inputs: { models: [{ modelId: a.model.id, modelVersionId: a.version.id, discipline: "architecture" }] } }],
  ["PATCH", `/revisions/${b.rev.id}`, { inputs: { dictionaryVersionIds: [presetVersionId] } }],
  ["PATCH", `/revisions/${b.rev.id}`, { inputs: { ruleSetVersionId: rsVersionId } }],
  ["POST", `/orgs/${b.org.id}/presets`, { kind: "rule_set", name: "copy of A's rules", start: { mode: "copy", fromVersionId: rsVersionId } }],
  ["POST", `/projects/${bProject}/boqs`, { name: "B uses A's dictionary", inputs: { dictionaryVersionIds: [presetVersionId] } }],
  ["POST", `/orgs/${b.org.id}/presets`, { kind: "dictionary", name: "copy of A's", start: { mode: "copy", fromVersionId: presetVersionId } }],
  ["POST", `/presets/check`, { kind: "dictionary", doc: {}, parentVersionIds: [presetVersionId] }],
  ["POST", `/presets/check`, { kind: "rule_set", doc: {}, parentVersionIds: [rsVersionId] }],
  ["POST", `/runs/${b.run.id}/compare`, { againstRunId: a.run.id }],
  ["POST", `/boqs/${b.boq.id}/share-links`, { mode: "pinned", revisionId: a.rev.id }],
  ["POST", `/projects/${bProject}/members`, { userId: a.people.lead.id, role: "viewer" }],
  ["POST", `/projects/${bProject}/members/bulk`, { fromProjectId: a.project.id }],
  ["POST", `/projects/${bProject}/members/bulk`, { teamIds: [team.id] }],
  ["POST", `/orgs/${b.org.id}/teams`, { name: "B team with A's people", defaultRole: "viewer", memberIds: [a.people.lead.id] }],
  ["POST", `/orgs/${b.org.id}/invitations`, { email: qa.email("auth-b-invitee"), role: "member", projects: [{ projectId: a.project.id, role: "lead" }] }],
  ["POST", `/support/messages`, { subject: "QA", body: "QA cross-org", orgId: a.org.id }],
  ["POST", `/model-versions/${b.version.id}/names`, { dictionaryVersionIds: [presetVersionId] }],
];
const bodyHoles = [];
for (const [M, p, body] of inBody) {
  const r = await qa.call(attacker, M, p, body);
  // the same request with every A id swapped for an unknown one: the answers should match (nothing told about A)
  const aIds = [a.model.id, a.version.id, presetVersionId, rsVersionId, a.run.id, a.rev.id, a.people.lead.id, a.project.id, team.id, a.org.id];
  let swapped = JSON.stringify(body); for (const id of aIds) swapped = swapped.split(id).join(randomUUID());
  const ru = await qa.call(attacker, M, p, JSON.parse(swapped));
  const sameAsUnknown = r.status === ru.status && r.body?.code === ru.body?.code && r.body?.message === ru.body?.message;
  if (!sameAsUnknown) leaks.push({ op: `body ${M} ${p.replace(/[0-9a-f-]{36}/g, "{id}")}`, victim: `${r.status} ${r.body?.code ?? ""} ${r.body?.message ?? ""}`, unknown: `${ru.status} ${ru.body?.code ?? ""} ${ru.body?.message ?? ""}` });
  const ok = !(r.status >= 200 && r.status < 300) || (p.endsWith("/invitations") && !JSON.stringify(r.body).includes(a.project.id)) || (p.endsWith("/teams") && !(r.body?.members ?? []).some?.((x) => x.id === a.people.lead.id));
  results.push({ op: `body ${M} ${p.replace(/[0-9a-f-]{36}/g, "{id}")}`, victim: `${r.status} ${r.body?.code ?? ""} ${r.body?.message ?? ""}`, unknown: `${ru.status} ${ru.body?.code ?? ""} ${ru.body?.message ?? ""}` });
  if (!ok) bodyHoles.push({ M, p: p.replace(/[0-9a-f-]{36}/g, "{id}"), status: r.status, body: JSON.stringify(r.body).slice(0, 300) });
  t.ok(ok, `B's own ${M} ${p.replace(/[0-9a-f-]{36}/g, "{id}")} with A's id in the body is refused`, `${r.status} ${r.body?.code ?? ""}`);
}
t.ok(leaks.filter((l) => l.op.startsWith("body ")).length === 0, "B's body requests answer the same for A's ids and unknown ids", leaks.filter((l) => l.op.startsWith("body ")));
await qa.evidence("QA-S-014-sweep", { swept, holes, leaks, odd: odd.map((o) => `${o.op} ${o.victim}`), bodyHoles, second, third, results });
// A unchanged by the sweep
t.ok(qa.sql(`SELECT name FROM projects WHERE id = ${qa.quote(a.project.id)}`) === "P-auth", "A's project is unchanged");
t.ok(qa.sql(`SELECT count(*) FROM memberships WHERE org_id = ${qa.quote(a.org.id)} AND user_id = ${qa.quote(attacker.id)}`) === "0", "B's owner did not become a member of A");
t.ok(qa.sql(`SELECT count(*) FROM share_links WHERE id = ${qa.quote(share.id)} AND revoked_at IS NULL`) === "1", "A's share link is not revoked");

// ---------------------------------------------------------------- the UI by URL
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, attacker);
  const page = await ctx.newPage();
  const urls = [`/${a.org.slug}`, `/${a.org.slug}/projects`, `/${a.org.slug}/projects/${a.project.id}`, `/${a.org.slug}/projects/${a.project.id}/boqs/${a.boq.id}`,
    `/${a.org.slug}/settings/members`, `/${a.org.slug}/library`, `/${b.org.slug}/projects/${a.project.id}`, `/${b.org.slug}/projects/${a.project.id}/boqs/${a.boq.id}`,
    `/${a.org.slug}/projects/${a.project.id}/models/${a.model.id}/versions/${a.version.id}`, `/${b.org.slug}/library/dictionary/${preset.id}`];
  for (const u of urls) {
    await page.goto(`${qa.APP}${u}`);
    await page.waitForLoadState("networkidle").catch(() => {});
    await qa.sleep(500);
    const text = await page.locator("body").innerText();
    const leak = text.includes("P-auth\n") || text.includes("B-auth\n") || text.includes(`A's private text`) || text.includes("QA A private") || text.includes(a.org.name) || text.includes("QA auth lead");
    t.ok(/not found/i.test(text) && !leak, `B's owner at ${u.replace(/[0-9a-f-]{36}/g, "{id}").replace(a.org.slug, "{A}").replace(b.org.slug, "{B}")} sees the not-found page, no A data`, text.replace(/\s+/g, " ").slice(0, 100));
  }
  await qa.shot(page, "QA-S-014-b-at-a");
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
