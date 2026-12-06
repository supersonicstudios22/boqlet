// QA-S-025: project permission matrix with approval on (org approvalRequired; restored after): submit (lead,
// estimator); approve / request changes / save the approved version (lead, approver); confirm (lead, approver, footnote ²);
// every other role 403 naming `required`. On a BoQ "B-auth-25" of P-auth (shared qa-auth-a) with its own run.
import * as qa from "./lib/qa.mjs";
import { shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-025");
const { a } = await shared();
const P = a.project.id;
const roles = { lead: a.lead, est: a.est, appr: a.appr, viewer: a.viewer };
const approvalWas = (await qa.must(a.owner, "GET", `/orgs/${a.org.id}`)).settings?.approvalRequired === true;
const matrix = [];
function cell(role, op, yes, r) {
  const pass = yes ? r.status >= 200 && r.status < 300 : r.status === 403 && !!r.body?.details?.required;
  matrix.push({ role, op, may: yes, status: r.status, code: r.body?.code, required: r.body?.details?.required });
  t.ok(pass, `${role} ${op} → ${yes ? "2xx" : "403 with required"}`, `${r.status} ${r.body?.code ?? ""} ${r.body?.details?.required ?? ""}`.trim());
  return r;
}
const b25 = await qa.must(a.lead, "POST", `/projects/${P}/boqs`, { name: `B-auth-25 ${qa.RUN}`, inputs: { models: [{ modelId: a.model.id, modelVersionId: a.version.id, discipline: "architecture" }] } });
const curRev = async () => (await qa.must(a.lead, "GET", `/boqs/${b25.id}`)).currentRevision;
const fresh = async () => {
  const rev = await curRev();
  if (rev.status !== "draft") return rev;
  const st = await qa.must(a.lead, "POST", `/revisions/${rev.id}/runs`);
  await qa.waitRun(a.lead, st.run.id, 30 * 60_000);
  return curRev();
};
const submit = (who, rev) => qa.call(who, "POST", `/revisions/${rev.id}/submit`, { reviewerIds: [a.appr.id], notModelledConfirmed: true, message: "QA-S-025" });
try {
  await qa.must(a.owner, "PATCH", `/orgs/${a.org.id}`, { settings: { approvalRequired: true } });
  const perms = {};
  for (const [role, who] of Object.entries(roles)) perms[role] = (await qa.must(who, "GET", `/projects/${P}`)).permissions;
  const want = { lead: { saveVersion: true, approve: true, confirm: true }, est: { saveVersion: true, approve: false, confirm: false }, appr: { saveVersion: false, approve: true, confirm: true }, viewer: { saveVersion: false, approve: false, confirm: false } };
  for (const role of Object.keys(roles)) {
    const wrong = Object.entries(want[role]).filter(([k, v]) => perms[role]?.[k] !== v).map(([k]) => `${k}=${perms[role]?.[k]}`);
    t.ok(wrong.length === 0, `${role}: permissions saveVersion/approve/confirm match approval on`, wrong);
  }
  // submit: refused for approver and viewer; estimator submits, approver sends back; lead submits
  let rev = await fresh();
  for (const role of ["appr", "viewer"]) cell(role, "POST submit", false, await submit(roles[role], rev));
  cell("est", "POST submit", true, await submit(a.est, rev));
  for (const role of ["est", "viewer"]) {
    cell(role, "POST approve", false, await qa.call(roles[role], "POST", `/revisions/${rev.id}/approve`, { comment: "QA" }));
    cell(role, "POST request-changes", false, await qa.call(roles[role], "POST", `/revisions/${rev.id}/request-changes`, { comment: "QA" }));
  }
  cell("appr", "POST request-changes", true, await qa.call(a.appr, "POST", `/revisions/${rev.id}/request-changes`, { comment: "QA-S-025: please check" }));
  rev = await fresh();
  cell("lead", "POST submit", true, await submit(a.lead, rev));
  cell("lead", "POST request-changes", true, await qa.call(a.lead, "POST", `/revisions/${rev.id}/request-changes`, { comment: "QA-S-025 by the lead" }));
  rev = await fresh();
  await qa.must(a.est, "POST", `/revisions/${rev.id}/submit`, { reviewerIds: [a.appr.id], notModelledConfirmed: true });
  cell("appr", "POST approve", true, await qa.call(a.appr, "POST", `/revisions/${rev.id}/approve`, { comment: "QA" }));
  for (const role of ["est", "viewer"]) cell(role, "POST issue (save the approved version)", false, await qa.call(roles[role], "POST", `/revisions/${rev.id}/issue`, { label: "QA" }));
  cell("lead", "POST issue (save the approved version)", true, await qa.call(a.lead, "POST", `/revisions/${rev.id}/issue`, { label: "QA-S-025 lead" }));
  // the lead approves, the approver saves
  rev = await fresh();
  await qa.must(a.est, "POST", `/revisions/${rev.id}/submit`, { reviewerIds: [a.appr.id], notModelledConfirmed: true });
  cell("lead", "POST approve", true, await qa.call(a.lead, "POST", `/revisions/${rev.id}/approve`, { comment: "QA" }));
  cell("appr", "POST issue (save the approved version)", true, await qa.call(a.appr, "POST", `/revisions/${rev.id}/issue`, { label: "QA-S-025 approver" }));
  // confirm: lead and approver (approval on); estimator and viewer refused. The working version still holds the saved
  // version's run, so nothing new needs approving first (a new run would answer 409 not_saved).
  for (const role of ["est", "viewer"]) cell(role, "POST confirm", false, await qa.call(roles[role], "POST", `/boqs/${b25.id}/confirm`, {}));
  cell("appr", "POST confirm", true, await qa.call(a.appr, "POST", `/boqs/${b25.id}/confirm`, {}));
  await qa.must(a.lead, "POST", `/boqs/${b25.id}/reopen`, { reason: "QA-S-025" });
  cell("lead", "POST confirm", true, await qa.call(a.lead, "POST", `/boqs/${b25.id}/confirm`, {}));
} finally {
  await qa.call(a.owner, "PATCH", `/orgs/${a.org.id}`, { settings: { approvalRequired: approvalWas } });
}
t.ok(((await qa.must(a.owner, "GET", `/orgs/${a.org.id}`)).settings?.approvalRequired === true) === approvalWas, "approvalRequired restored", approvalWas);
await qa.evidence("QA-S-025-project-matrix-approval", matrix);
process.exit(t.done() === "pass" ? 0 : 1);
