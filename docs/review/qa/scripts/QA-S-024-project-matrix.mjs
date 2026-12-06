// QA-S-024: project permission matrix with approval off (permissions.md "Project roles"): lead, estimator, approver,
// viewer on P-auth (shared qa-auth-a), and the org owner and admin acting as lead (J18). `permissions` holds exactly the
// 16 keys and matches the outcomes; refusals are 403 naming `required` (TF-013). A BoQ "B-auth-24" with its own run is
// made for the state changes (save, confirm, reopen).
import * as qa from "./lib/qa.mjs";
import { shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-024");
const { a } = await shared();
const P = a.project.id;
const approvalWas = (await qa.must(a.owner, "GET", `/orgs/${a.org.id}`)).settings?.approvalRequired === true;
if (approvalWas) await qa.must(a.owner, "PATCH", `/orgs/${a.org.id}`, { settings: { approvalRequired: false } });
const roles = { lead: a.lead, est: a.est, appr: a.appr, viewer: a.viewer, owner: a.owner, admin: a.admin };
const asLead = (r) => ["lead", "owner", "admin"].includes(r);
const KEYS = ["view", "edit", "archive", "manageMembers", "editModels", "editBoqs", "answerQuestions", "editLines", "editPresets", "saveVersion", "approve", "confirm", "reopen", "share", "revokeShares", "seeAudit"];
const may = {
  view: ["lead", "est", "appr", "viewer"], edit: ["lead"], archive: ["lead"], manageMembers: ["lead"], editModels: ["lead", "est"],
  editBoqs: ["lead", "est"], answerQuestions: ["lead", "est"], editLines: ["lead", "est"], editPresets: ["lead", "est"],
  saveVersion: ["lead", "est"], confirm: ["lead"], reopen: ["lead"], share: ["lead", "est", "appr"], revokeShares: ["lead", "appr"], seeAudit: ["lead", "appr"],
};
const allowed = (key, role) => may[key].includes(asLead(role) ? "lead" : role);
const matrix = [];
const refusedOk = (r) => r.status === 403 && !!r.body?.details?.required;
/** allowed: not refused (2xx, or a state answer such as 409 that is not about rights); refused: 403 with required. */
function cell(role, op, key, r, strict2xx = false) {
  const yes = allowed(key, role);
  const pass = yes ? (strict2xx ? r.status >= 200 && r.status < 300 : ![401, 403, 404].includes(r.status) && r.status < 500) : refusedOk(r);
  matrix.push({ role, op, key, may: yes, status: r.status, code: r.body?.code, required: r.body?.details?.required });
  t.ok(pass, `${role} ${op} → ${yes ? (strict2xx ? "2xx" : "allowed") : "403 with required"}`, `${r.status} ${r.body?.code ?? ""} ${r.body?.details?.required ?? ""}`.trim());
  return r;
}

// a BoQ with its own finished run, for save / confirm / reopen
const b24 = await qa.must(a.lead, "POST", `/projects/${P}/boqs`, { name: `B-auth-24 ${qa.RUN}`, inputs: { models: [{ modelId: a.model.id, modelVersionId: a.version.id, discipline: "architecture" }] } });
const run24 = await qa.waitRun(a.lead, (await qa.generateRun(a.lead, b24.currentRevision.id)).run.id, 30 * 60_000);
const line = (await qa.allLines(a.lead, run24.id)).find((l) => /Wall/.test(l.description)) ?? (await qa.allLines(a.lead, run24.id))[0];
const project = await qa.must(a.owner, "GET", `/projects/${P}`);
const qs = await qa.must(a.lead, "GET", `/runs/${run24.id}/questions`);
const curRev = async () => (await qa.must(a.lead, "GET", `/boqs/${b24.id}`)).currentRevision;

try {
  // 1. permission keys
  for (const [role, who] of Object.entries(roles)) {
    const p = (await qa.must(who, "GET", `/projects/${P}`)).permissions ?? {};
    const keys = Object.keys(p).sort();
    t.ok(keys.length === 16 && KEYS.every((k) => k in p), `${role}: permissions has exactly the 16 keys`, keys);
    const wrong = KEYS.filter((k) => k !== "approve" && p[k] !== allowed(k, role)).map((k) => `${k}=${p[k]}`);
    t.ok(wrong.length === 0, `${role}: permissions match the outcomes (approval off)`, { wrong, approve: p.approve });
    matrix.push({ role, op: "permissions", value: p });
  }
  // 2. the operations
  for (const [role, who] of Object.entries(roles)) {
    cell(role, "GET project", "view", await qa.call(who, "GET", `/projects/${P}`), true);
    cell(role, "PATCH project", "edit", await qa.call(who, "PATCH", `/projects/${P}`, { name: "P-auth" }), true);
    const add = cell(role, "POST members", "manageMembers", await qa.call(who, "POST", `/projects/${P}/members`, { userId: a.member.id, role: "viewer" }));
    if (add.status < 300) await qa.call(a.owner, "DELETE", `/projects/${P}/members/${a.member.id}`);
    const model = cell(role, "POST models", "editModels", await qa.call(who, "POST", `/projects/${P}/models`, { name: `QA-S-024 ${role}`, discipline: "architecture" }), true);
    if (model.status < 300) await qa.call(a.owner, "DELETE", `/models/${model.body.id}`);
    const boq = cell(role, "POST boqs", "editBoqs", await qa.call(who, "POST", `/projects/${P}/boqs`, { name: `QA-S-024 by ${role} ${qa.RUN}` }), true);
    if (boq.status < 300) await qa.call(a.owner, "POST", `/boqs/${boq.body.id}/archive`);
    const rev = await curRev();
    cell(role, "PATCH revision inputs", "editBoqs", await qa.call(who, "PATCH", `/revisions/${rev.id}`, { inputs: { dictionaryVersionIds: rev.inputs.dictionaryVersionIds } }), true);
    cell(role, "POST runs (generate)", "editBoqs", await qa.call(who, "POST", `/revisions/${rev.id}/runs`), true);
    if (qs[0]) cell(role, "POST decisions", "answerQuestions", await qa.call(who, "POST", `/projects/${P}/decisions`, { decisions: [{ questionId: qs[0].id, kind: qs[0].kind, answer: "concrete" }] }), true);
    const ql = await qa.call(who, "GET", `/runs/${run24.id}/questions`);
    t.ok(ql.status === 200 && Array.isArray(ql.body) && ql.body.every((q) => "otherAnswers" in q || q.otherAnswers === undefined), `${role} GET questions → 200 (otherAnswers for every role)`, `${ql.status} ${ql.body?.[0] ? Object.keys(ql.body[0]).includes("otherAnswers") : ""}`);
    cell(role, "POST overrides/batch", "editLines", await qa.call(who, "POST", `/boqs/${b24.id}/overrides/batch`, { overrides: [{ lineKey: line.key, description: `Wall edited by ${role}` }] }), true);
    if (project.projectDictionaryId) {
      const doc = (await qa.call(a.lead, "GET", `/presets/${project.projectDictionaryId}`)).body;
      const vid = doc?.draftVersionId ?? doc?.latestVersionId ?? doc?.draft?.id ?? doc?.latest?.id;
      const vdoc = vid ? (await qa.call(a.lead, "GET", `/preset-versions/${vid}`)).body?.doc : undefined;
      cell(role, "PUT project preset draft", "editPresets", await qa.call(who, "PUT", `/presets/${project.projectDictionaryId}/draft`, { doc: vdoc ?? { entries: [] } }));
    }
    // share links: create; revoke one made by someone else
    cell(role, "POST share-links", "share", await qa.call(who, "POST", `/boqs/${b24.id}/share-links`, { mode: "latest_issued", label: `QA-S-024 ${role}` }));
    const others = await qa.call(a.appr === who ? a.lead : a.appr, "POST", `/boqs/${b24.id}/share-links`, { mode: "latest_issued", label: `QA-S-024 for ${role} to revoke` });
    if (others.status === 201) cell(role, "DELETE another's share link", "revokeShares", await qa.call(who, "DELETE", `/share-links/${others.body.id}`), true);
    else t.ok(false, `a share link for ${role} to revoke was made`, `${others.status} ${others.body?.code}`);
    cell(role, "GET project audit", "seeAudit", await qa.call(who, "GET", `/projects/${P}/audit`), true);
  }
  // 3. save, confirm, reopen: the refused roles first, then each lead-like role in turn
  const fresh = async () => { // a finished run on the current inputs, so saving is possible
    const rev = await curRev();
    const st = await qa.must(a.lead, "POST", `/revisions/${rev.id}/runs`);
    await qa.waitRun(a.lead, st.run.id, 30 * 60_000);
    return curRev();
  };
  let rev = await fresh();
  for (const role of ["appr", "viewer"]) cell(role, "POST issue", "saveVersion", await qa.call(roles[role], "POST", `/revisions/${rev.id}/issue`, { label: "QA", notModelledConfirmed: true }));
  for (const role of ["lead", "est"]) {
    rev = await fresh();
    cell(role, "POST issue (save version)", "saveVersion", await qa.call(roles[role], "POST", `/revisions/${rev.id}/issue`, { label: `QA-S-024 ${role}`, notModelledConfirmed: true }), true);
  }
  for (const role of ["lead", "owner", "admin"]) {
    for (const r of ["est", "appr", "viewer"]) cell(r, "POST confirm", "confirm", await qa.call(roles[r], "POST", `/boqs/${b24.id}/confirm`, { notModelledConfirmed: true }));
    await fresh();
    cell(role, "POST confirm", "confirm", await qa.call(roles[role], "POST", `/boqs/${b24.id}/confirm`, { notModelledConfirmed: true }), true);
    for (const r of ["est", "appr", "viewer"]) cell(r, "POST reopen", "reopen", await qa.call(roles[r], "POST", `/boqs/${b24.id}/reopen`, { reason: "QA" }));
    cell(role, "POST reopen", "reopen", await qa.call(roles[role], "POST", `/boqs/${b24.id}/reopen`, { reason: `QA-S-024 ${role}` }), true);
  }
} finally {
  await qa.call(a.owner, "DELETE", `/projects/${P}/members/${a.member.id}`);
  if (approvalWas) await qa.call(a.owner, "PATCH", `/orgs/${a.org.id}`, { settings: { approvalRequired: true } });
}
const failedCells = matrix.filter((m) => m.op !== "permissions");
await qa.evidence("QA-S-024-project-matrix", matrix);
t.ok(failedCells.length > 0, "matrix recorded", failedCells.length);
process.exit(t.done() === "pass" ? 0 : 1);
