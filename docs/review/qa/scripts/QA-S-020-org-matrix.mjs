// QA-S-020: org permission matrix rows 1–8 of permissions.md (settings, billing, delete, data export, members,
// teams, make owner) for owner, admin, library_editor and member; every refusal is 403 with `required` and an
// access.denied audit row (D-49; D189: no org, one row a minute per person, method and route pattern).
import * as qa from "./lib/qa.mjs";
import { audit, join, personOf, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-020");
const { org, owner } = await teamOrg("a20");
const roles = { owner, admin: await personOf("admin"), libed: await personOf("libed"), member: await personOf("member") };
await join(owner, org.id, roles.admin, "admin");
await join(owner, org.id, roles.libed, "library_editor");
await join(owner, org.id, roles.member, "member");
const targets = {};
for (const r of Object.keys(roles)) { targets[r] = await personOf(`tgt-${r}`); await join(owner, org.id, targets[r], "member"); }
const since = new Date(Date.now() - 1000).toISOString();
const allowed = {
  rename: ["owner", "admin"], approval: ["owner", "admin"], billing: ["owner"], checkout: ["owner"], dataExport: ["owner", "admin"],
  invite: ["owner", "admin"], changeRole: ["owner", "admin"], remove: ["owner", "admin"], createTeam: ["owner", "admin"],
  listTeams: ["owner", "admin", "libed", "member"], makeOwner: ["owner"], deleteOrg: ["owner"],
};
const matrix = [];
const refusals = {}; // role → Set of "METHOD /route-pattern" refused
const pattern = (m, p) => `${m} ${p.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "{id}")}`;
for (const [role, who] of Object.entries(roles)) {
  refusals[role] = new Set();
  const tgt = targets[role];
  const ops = {
    rename: () => qa.call(who, "PATCH", `/orgs/${org.id}`, { name: `QA Auth a20 by ${role}` }),
    approval: () => qa.call(who, "PATCH", `/orgs/${org.id}`, { settings: { approvalRequired: role === "owner" } }),
    billing: () => qa.call(who, "GET", `/orgs/${org.id}/billing`),
    checkout: () => qa.call(who, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "enterprise", returnUrl: `${qa.APP}/${org.slug}/settings/billing`, message: "QA run AUTH" }),
    dataExport: () => qa.call(who, "POST", `/orgs/${org.id}/data-exports`),
    invite: () => qa.call(who, "POST", `/orgs/${org.id}/invitations`, { email: qa.email(`auth-inv-${role}`), role: "member" }),
    changeRole: () => qa.call(who, "PATCH", `/orgs/${org.id}/members/${tgt.id}`, { role: "library_editor" }),
    makeOwner: () => qa.call(who, "PATCH", `/orgs/${org.id}/members/${tgt.id}`, { role: "owner" }),
    remove: () => qa.call(who, "DELETE", `/orgs/${org.id}/members/${tgt.id}`),
    createTeam: () => qa.call(who, "POST", `/orgs/${org.id}/teams`, { name: `Team by ${role}`, defaultRole: "estimator" }),
    listTeams: () => qa.call(who, "GET", `/orgs/${org.id}/teams`),
    deleteOrg: () => qa.call(who, "DELETE", `/orgs/${org.id}`, { confirmName: "not the name" }),
  };
  for (const [op, run] of Object.entries(ops)) {
    const r = await run();
    r.pattern = pattern(...{ rename: ["PATCH", `/orgs/${org.id}`], approval: ["PATCH", `/orgs/${org.id}`], billing: ["GET", `/orgs/${org.id}/billing`],
      checkout: ["POST", `/orgs/${org.id}/billing/checkout`], dataExport: ["POST", `/orgs/${org.id}/data-exports`], invite: ["POST", `/orgs/${org.id}/invitations`],
      changeRole: ["PATCH", `/orgs/${org.id}/members/${tgt.id}`], makeOwner: ["PATCH", `/orgs/${org.id}/members/${tgt.id}`], remove: ["DELETE", `/orgs/${org.id}/members/${tgt.id}`],
      createTeam: ["POST", `/orgs/${org.id}/teams`], listTeams: ["GET", `/orgs/${org.id}/teams`], deleteOrg: ["DELETE", `/orgs/${org.id}`] }[op]);
    const may = allowed[op].includes(role);
    let pass;
    if (op === "deleteOrg") pass = may ? r.status === 400 && r.body?.code === "confirm_mismatch" : r.status === 403;
    else if (op === "dataExport") pass = may ? [202, 409].includes(r.status) : r.status === 403;
    else if (op === "makeOwner" && role === "owner") pass = r.status === 200 || r.status === 402;
    else pass = may ? r.status >= 200 && r.status < 300 : r.status === 403 && !!r.body?.details?.required;
    if (!may) refusals[role].add(r.pattern);
    matrix.push({ role, op, may, status: r.status, code: r.body?.code, required: r.body?.details?.required });
    t.ok(pass, `${role} ${op} → ${may ? "allowed" : "403 with required"}`, `${r.status} ${r.body?.code ?? ""} ${r.body?.details?.required ?? r.body?.details?.setting ?? ""}`);
  }
  // one's own role
  const own = await qa.call(who, "PATCH", `/orgs/${org.id}/members/${who.id}`, { role: "member" });
  t.ok(role === "owner" || role === "admin" ? own.status === 409 && own.body?.code === "own_role" : own.status === 403, `${role} changing their own role → ${role === "owner" || role === "admin" ? "409 own_role" : "403"}`, `${own.status} ${own.body?.code}`);
  if (!(role === "owner" || role === "admin")) refusals[role].add(pattern("PATCH", `/orgs/${org.id}/members/${who.id}`));
}
t.ok(qa.sql(`SELECT count(*) FROM orgs WHERE id = ${qa.quote(org.id)} AND deleting_at IS NULL`) === "1", "the org still exists");
const ids = Object.values(roles).map((r) => qa.quote(r.id)).join(",");
const denied = audit(`action = 'access.denied' AND actor_id IN (${ids})`, since);
for (const role of Object.keys(roles)) {
  const mine = denied.filter((d) => d.actor === roles[role].id);
  const got = new Set(mine.map((d) => `${d.data.method} ${d.data.route.replace(/^\/api\/v1/, "").replace(/\{[^}]+\}/g, "{id}")}`));
  const want = refusals[role];
  t.ok(mine.length === want.size && [...want].every((w) => got.has(w)), `${role}: one access.denied row per refused method and route in the minute (${want.size})`, { rows: mine.length, missing: [...want].filter((w) => !got.has(w)) });
}
t.ok(denied.every((d) => d.org === "" && d.data.route.includes("{") && !/[0-9a-f]{8}-[0-9a-f]{4}/.test(JSON.stringify(d.data))), "the rows belong to no org and keep only the route pattern, never ids (D189)", denied.slice(0, 2).map((d) => d.data));
const ownerAudit = await qa.call(owner, "GET", `/orgs/${org.id}/audit?action=access.denied`);
t.ok(ownerAudit.status === 200, "the owner's org audit answers (the rows are not in it by D189)", `${ownerAudit.status} ${JSON.stringify(ownerAudit.body).slice(0, 80)}`);
await qa.evidence("QA-S-020-org-matrix", matrix);
process.exit(t.done() === "pass" ? 0 : 1);
