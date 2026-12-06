// QA-S-021: org permission matrix rows 9–21 of permissions.md (projects, team view, library, preview, draft names,
// promote, answers, proposals, setup) for owner, admin, library_editor and member, on the shared qa-auth-a (P-auth has
// a parsed S01 version and a run with a name question). The member is then put on P-auth (viewer, estimator) and made
// lead of a project to repeat its calls; those memberships are taken back at the end.
import * as qa from "./lib/qa.mjs";
import { shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-021");
const { a } = await shared();
const org = a.org;
const roles = { owner: a.owner, admin: a.admin, libed: a.libed, member: a.member };
const matrix = [];
const short = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "{id}");
const ok2 = (r) => r.status >= 200 && r.status < 300;
const refused = (r) => r.status === 403 && !!r.body?.details?.required;
function cell(role, op, r, pass, want) {
  matrix.push({ role, op, status: r.status, code: r.body?.code, required: r.body?.details?.required });
  t.ok(pass, `${role} ${op} → ${want}`, `${r.status} ${r.body?.code ?? ""} ${r.body?.details?.required ?? ""}`.trim());
}
const settings = (await qa.must(a.owner, "GET", `/orgs/${org.id}`)).settings ?? {};
t.ok(!settings.projectCreation || settings.projectCreation === "everyone", "projectCreation is the default (everyone)", settings.projectCreation ?? "unset");
const leads = (id) => qa.sql(`SELECT count(*) FROM project_members pm JOIN projects p ON p.id = pm.project_id WHERE pm.user_id = ${qa.quote(id)} AND pm.role = 'lead' AND p.org_id = ${qa.quote(org.id)} AND p.status = 'active'`);
t.ok(leads(a.libed.id) === "0" && leads(a.member.id) === "0", "the library editor and the member lead no project at first", { libed: leads(a.libed.id), member: leads(a.member.id) });

// the company presets: a published dictionary (used by a BoQ of P-auth) and a published rule set
const sysDict = a.project.defaults.dictionaryVersionIds[0];
const dict = await qa.must(a.owner, "POST", `/orgs/${org.id}/presets`, { kind: "dictionary", name: `QA-S-021 dictionary ${qa.RUN}`, start: { mode: "copy", fromVersionId: sysDict } });
const dictV = await qa.must(a.owner, "POST", `/presets/${dict.id}/publish`, { changeNote: "QA-S-021" });
const rules = await qa.must(a.owner, "POST", `/orgs/${org.id}/presets`, { kind: "rule_set", name: `QA-S-021 rules ${qa.RUN}`, start: { mode: "copy", fromVersionId: a.project.defaults.ruleSetVersionId } });
await qa.must(a.owner, "POST", `/presets/${rules.id}/publish`, { changeNote: "QA-S-021" });
await qa.must(a.lead, "POST", `/projects/${a.project.id}/boqs`, { name: `QA-S-021 uses the dictionary ${qa.RUN}`, inputs: { dictionaryVersionIds: [dictV.id] } });
const dictDoc = (await qa.must(a.owner, "GET", `/preset-versions/${dictV.id}`)).doc;
// a project decision on the name question
const qs = await qa.must(a.lead, "GET", `/runs/${a.run.id}/questions`);
const nameQ = qs.find((q) => q.kind === "unknown_name") ?? qs[0];
const dec = (await qa.must(a.lead, "POST", `/projects/${a.project.id}/decisions`, { decisions: [{ questionId: nameQ.id, kind: nameQ.kind, answer: "concrete" }] })).decisions[0];

const memberProjectIds = [];
async function orgCalls(role, who, phase = "") {
  const R = `${role}${phase}`;
  const all = ["owner", "admin"].includes(role);
  const lib = ["owner", "admin", "libed"].includes(role);
  // team view first (before a create makes them lead)
  const team = await qa.call(who, "GET", `/orgs/${org.id}/team`);
  const leadsNow = leads(who.id) !== "0";
  cell(R, "GET team", team, all ? team.status === 200 : leadsNow ? team.status === 200 && team.body?.scope === "led_projects" : refused(team),
    all ? "200 every project" : leadsNow ? "200 scope led_projects" : "403 required lead");
  const list = await qa.call(who, "GET", `/orgs/${org.id}/projects`);
  const items = list.body?.items ?? list.body ?? [];
  const seesPAuth = items.some?.((p) => p.id === a.project.id);
  const onPAuth = qa.sql(`SELECT count(*) FROM project_members WHERE project_id = ${qa.quote(a.project.id)} AND user_id = ${qa.quote(who.id)}`) !== "0";
  cell(R, "GET projects", list, list.status === 200 && seesPAuth === (all || onPAuth), all ? "200 all projects" : onPAuth ? "200 own projects (P-auth among them)" : "200 own projects (not P-auth)");
  if (!all && !onPAuth) {
    const direct = await qa.call(who, "GET", `/projects/${a.project.id}`);
    cell(R, "GET project they are not on", direct, direct.status === 404 && direct.body?.code === "not_found", "404 not_found (D-26, D99)");
  }
  if (!phase) {
    const created = await qa.call(who, "POST", `/orgs/${org.id}/projects`, { name: `QA-S-021 by ${role} ${qa.RUN}` });
    cell(R, "POST project", created, created.status === 201, "201 (projectCreation everyone)");
    if (created.status === 201 && !all) memberProjectIds.push(created.body.id);
    if (created.status === 201 && !all) {
      const team2 = await qa.call(who, "GET", `/orgs/${org.id}/team`);
      cell(R, "GET team after leading a project", team2, team2.status === 200 && team2.body?.scope === "led_projects", "200 scope led_projects");
    }
  }
  const presets = await qa.call(who, "GET", `/orgs/${org.id}/presets`);
  cell(R, "GET presets", presets, presets.status === 200, "200");
  const usage = await qa.call(who, "GET", `/presets/${dict.id}/usage`);
  const inPAuth = (usage.body ?? []).filter?.((u) => u.projectId === a.project.id) ?? [];
  const usageOk = usage.status === 200 && (lib ? inPAuth.length > 0 : (inPAuth.length > 0) === onPAuth);
  cell(R, "GET preset usage", usage, usageOk, lib ? "200 every project's use (by name)" : onPAuth ? "200 with P-auth (on it)" : "200 without P-auth (not on it)");
  if (role === "libed" && !onPAuth) t.ok(inPAuth.every((u) => u.member === false), "libed: P-auth's use is named with member: false", inPAuth.map((u) => u.member));
  // preset writes
  let mine = dict.id;
  const create = await qa.call(who, "POST", `/orgs/${org.id}/presets`, { kind: "dictionary", name: `QA-S-021 ${role}${phase} ${qa.RUN}`, start: { mode: "copy", fromVersionId: sysDict } });
  cell(R, "POST preset", create, lib ? create.status === 201 : refused(create), lib ? "201" : "403 required");
  if (create.status === 201) mine = create.body.id;
  const draft = await qa.call(who, "PUT", `/presets/${mine}/draft`, { doc: dictDoc });
  cell(R, "PUT draft", draft, lib ? draft.status === 200 : refused(draft), lib ? "200" : "403 required");
  const publish = await qa.call(who, "POST", `/presets/${mine}/publish`, { changeNote: `QA-S-021 ${role}` });
  cell(R, "POST publish", publish, lib ? publish.status === 200 : refused(publish), lib ? "200" : "403 required");
  const archive = await qa.call(who, "POST", `/presets/${lib ? mine : dict.id}/archive`);
  cell(R, "POST archive", archive, lib ? archive.status === 200 : refused(archive), lib ? "200" : "403 required");
  const unarchive = await qa.call(who, "POST", `/presets/${lib ? mine : dict.id}/unarchive`);
  cell(R, "POST unarchive", unarchive, lib ? unarchive.status === 200 : refused(unarchive), lib ? "200" : "403 required");
  // preview on P-auth's model: any project role, or an org owner/admin; others don't see the model
  const seesModel = all || onPAuth;
  const preview = await qa.call(who, "POST", `/presets/${dict.id}/preview`, { draft: false, modelVersionIds: [a.version.id] });
  cell(R, "POST preview on P-auth's model", preview, seesModel ? preview.status === 202 : preview.status === 404, seesModel ? "202" : "404 (model not visible)");
  // names with draftDictionaries: lib roles, or lead/estimator of the model's project
  const projRole = qa.sql(`SELECT coalesce(max(role),'') FROM project_members WHERE project_id = ${qa.quote(a.project.id)} AND user_id = ${qa.quote(who.id)}`);
  const names = await qa.call(who, "POST", `/model-versions/${a.version.id}/names`, { draftDictionaries: [dictDoc] });
  // the model must be visible first (a library editor opens only projects they are on, D-26); then lib roles or lead/estimator
  const mayDraftNames = seesModel && (lib || ["lead", "estimator"].includes(projRole));
  cell(R, "POST names with draftDictionaries", names, mayDraftNames ? names.status === 200 : seesModel ? refused(names) : names.status === 404,
    mayDraftNames ? "200" : seesModel ? "403 required" : "404 (model not visible)");
  // promote, answers, proposals
  const promote = await qa.call(who, "POST", `/decisions/${dec.id}/promote`, { dictionaryPresetId: dict.id });
  cell(R, "POST promote", promote, lib ? promote.status === 200 : refused(promote) || (!onPAuth && promote.status === 404), lib ? "200" : "403 required");
  const answers = await qa.call(who, "GET", `/orgs/${org.id}/answers`);
  cell(R, "GET answers", answers, lib ? answers.status === 200 : refused(answers), lib ? "200" : "403 required");
  const proposals = await qa.call(who, "GET", `/orgs/${org.id}/decision-proposals`);
  cell(R, "GET proposals", proposals, lib ? proposals.status === 200 : refused(proposals), lib ? "200" : "403 required");
  const propose = await qa.call(who, "POST", `/decisions/${dec.id}/propose`, { note: `QA-S-021 ${R}` });
  const mayPropose = lib || ["lead", "estimator"].includes(projRole);
  cell(R, "POST propose", propose, mayPropose ? [201, 409].includes(propose.status) && propose.status !== 403 : onPAuth ? refused(propose) : propose.status === 404,
    mayPropose ? "201 (or 409 already open)" : onPAuth ? "403 required" : "404 (decision's project not visible)");
  const setup = await qa.call(who, "PUT", `/orgs/${org.id}/setup`, { status: "done", step: "review" });
  cell(R, "PUT setup", setup, lib ? setup.status === 200 : refused(setup), lib ? "200" : "403 required");
}

try {
  for (const [role, who] of Object.entries(roles)) await orgCalls(role, who);
  // the member on P-auth as viewer, then estimator; then as lead of a project of their own (already, from the create)
  await qa.must(a.owner, "POST", `/projects/${a.project.id}/members`, { userId: a.member.id, role: "viewer" });
  await orgCalls("member", a.member, " (P-auth viewer)");
  await qa.must(a.owner, "PATCH", `/projects/${a.project.id}/members/${a.member.id}`, { role: "estimator" });
  await orgCalls("member", a.member, " (P-auth estimator)");
  // the library editor on P-auth as viewer: draft-dictionary names and preview by their org role
  await qa.must(a.owner, "POST", `/projects/${a.project.id}/members`, { userId: a.libed.id, role: "viewer" });
  await orgCalls("libed", a.libed, " (P-auth viewer)");
} finally {
  await qa.call(a.owner, "DELETE", `/projects/${a.project.id}/members/${a.member.id}`);
  await qa.call(a.owner, "DELETE", `/projects/${a.project.id}/members/${a.libed.id}`);
  for (const id of memberProjectIds) await qa.call(a.owner, "POST", `/projects/${id}/archive`);
}
t.ok(qa.sql(`SELECT count(*) FROM project_members WHERE project_id = ${qa.quote(a.project.id)} AND user_id = ${qa.quote(a.member.id)}`) === "0", "clean-up: the member is off P-auth again");
await qa.evidence("QA-S-021-org-matrix-library", matrix);
process.exit(t.done() === "pass" ? 0 : 1);
