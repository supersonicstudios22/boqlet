// Area VER (QA-S-120 … QA-S-132): shared setup for the versions, review and approval scripts.
// Not a scenario on its own; each QA-S-12x/13x script imports it and makes its own org, people and BoQ.
import * as qa from "./lib/qa.mjs";

export { qa };

/** Org settings PATCH that keeps the other settings (a partial settings object may reset unset keys, TF-191). */
export async function setSettings(owner, orgId, patch) {
  const org = await qa.must(owner, "GET", `/orgs/${orgId}`);
  return qa.call(owner, "PATCH", `/orgs/${orgId}`, { settings: { ...(org.settings ?? {}), ...patch } });
}

/** Invites an existing signed-in person into the org (with project roles) and accepts through the mailed link. */
export async function join(owner, orgId, who, orgRole, projects = []) {
  const r = await qa.call(owner, "POST", `/orgs/${orgId}/invitations`, { email: who.email, role: orgRole, projects });
  if (r.status !== 201) throw new Error(`invite ${who.email} answered ${r.status}: ${JSON.stringify(r.body)}`);
  const mail = await qa.waitMail(who.email, /invit/i, 400_000);
  const link = (mail.body.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []).find((u) => /invit/i.test(u));
  const token = decodeURIComponent(link.split(/[/=]/).pop());
  await qa.must(who, "POST", `/invitations/${token}/accept`);
}

/**
 * One area org with a project, the seven people of the plan and a BoQ "Ver A" on `sample` with a finished run.
 * opts: { prefix, approval, plan, sample, people: [...] , run: true }
 * Answers { owner, org, project, model, version, boq, run, people: { lead, lead2, est, appr, appr2, viewer } }.
 */
export async function setup(opts = {}) {
  const prefix = opts.prefix ?? "qa-ver";
  const owner = await qa.person(`${prefix}-owner`, "Ver Owner");
  const org = await qa.createOrg(owner, `QA Ver ${opts.approval ? "On" : "Off"} ${qa.RUN}`, prefix);
  await qa.finishSetup(owner, org.id);
  await qa.setPlan(org.id, opts.plan ?? "team");
  if (opts.approval) {
    const s = await setSettings(owner, org.id, { approvalRequired: true });
    if (s.status !== 200) throw new Error(`approvalRequired answered ${s.status}: ${JSON.stringify(s.body)}`);
  }
  const project = await qa.createProject(owner, org.id, `P-ver ${qa.RUN}`);
  await cancelSample(owner, org.id);
  const roles = { lead: "lead", lead2: "lead", est: "estimator", appr: "approver", appr2: "approver", viewer: "viewer" };
  const wanted = opts.people ?? Object.keys(roles);
  const people = {};
  // The invitations go out through the email outbox: invite everyone first, then wait for the mails together.
  const made = await Promise.all(wanted.map((key) => qa.person(`${prefix}-${key}`, `Ver ${key}`)));
  const sample = opts.sample ?? "S03";
  const modelPromise = modelWith(owner, project.id, sample, opts.modelName ?? "Architecture");
  await Promise.all(made.map((p, i) => join(owner, org.id, p, "member", [{ projectId: project.id, role: roles[wanted[i]] }])));
  wanted.forEach((key, i) => { people[key] = made[i]; });
  const { model, version } = await modelPromise;
  if (version.status !== "ready") throw new Error(`version ${version.status}`);
  const boq = await qa.createBoq(owner, project.id, opts.boqName ?? "Ver A", {
    models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }],
  });
  let run;
  if (opts.run !== false) run = await runOn(owner, boq.currentRevision.id);
  return { owner, org, project, model, version, boq, run, people };
}

/** Generate on a revision and wait for the run to finish. */
export async function runOn(who, revisionId) {
  const started = await qa.must(who, "POST", `/revisions/${revisionId}/runs`);
  return qa.waitRun(who, started.run.id, 3_600_000);
}

export const getBoq = (who, boqId) => qa.must(who, "GET", `/boqs/${boqId}`);
export const revisions = (who, boqId) => qa.must(who, "GET", `/boqs/${boqId}/revisions`);

/** The first line key of a run (an engine line) and the line. */
export async function firstLine(who, runId) {
  const page = await qa.must(who, "GET", `/runs/${runId}/lines?limit=50`);
  return (page.items ?? []).find((l) => (l.key ?? l.lineKey) && typeof l.quantity === "number") ?? page.items?.[0];
}

/** Waits until an export's job reaches a final state; answers the export with `status` = its job's status. */
export async function waitExport(who, exportId, timeoutMs = 900_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const e = (await qa.call(who, "GET", `/exports/${exportId}`)).body;
    const job = e?.jobId ? qa.sql(`SELECT status FROM jobs WHERE id = ${qa.quote(e.jobId)}`) : "succeeded";
    if (e && ["succeeded", "failed", "cancelled"].includes(job)) return { ...e, status: job };
    if (Date.now() > until) throw new Error(`export ${exportId} still ${job}`);
    await qa.sleep(1500);
  }
}

/** Downloads an export's bytes (follows the signed-URL redirect). Answers a Buffer or null. */
export async function downloadBytes(who, exportId) {
  const r = await fetch(`${qa.API}/exports/${exportId}/download`, { headers: { Cookie: who.cookie, Origin: qa.APP }, redirect: "manual" });
  if (r.status >= 300 && r.status < 400) {
    const loc = r.headers.get("location");
    const f = await fetch(loc);
    return f.ok ? Buffer.from(await f.arrayBuffer()) : null;
  }
  if (r.ok) return Buffer.from(await r.arrayBuffer());
  return null;
}

/** The audit rows of a project with an action (newest first). */
export const audit = (projectId, action) =>
  qa.rows(`SELECT action, actor_id, entity_id, data::text FROM audit_events WHERE project_id = ${qa.quote(projectId)} AND action = ${qa.quote(action)} ORDER BY created_at DESC`);

/** Notifications of a person (kind list). */
export async function notifications(who) {
  const r = await qa.must(who, "GET", "/notifications");
  return r.items ?? r;
}

export const code = (r) => r?.body?.code ?? r?.body?.error?.code ?? r?.body?.error;

/** A valid answer for a question (its answer control): a number, the first option, else a candidate or a term. */
export function answerFor(q) {
  const control = q.answer ?? {};
  if (control.kind === "number") return 1;
  if (control.kind === "choice") return control.options?.[0]?.value;
  return q.candidates?.[0] ?? (control.category === "material" ? "concrete" : "wall");
}

/** Answers questions (all, or those given) of a run as `who`; answers the upsert body. */
export async function answer(who, projectId, questions, extra = {}) {
  return qa.call(who, "POST", `/projects/${projectId}/decisions`, {
    decisions: questions.map((q) => ({ questionId: q.id, kind: q.kind, answer: answerFor(q) })), ...extra,
  });
}

export async function questions(who, runId) {
  const r = await qa.must(who, "GET", `/runs/${runId}/questions`);
  return r.items ?? r;
}

/** The BoQ page's URL in the app. */
export const boqUrl = (s, query = "") => `${qa.APP}/${s.org.slug}/projects/${s.project.id}/boqs/${s.boq.id}${query}`;

/** A line edit on the BoQ's first engine line (quantity + reason). */
export async function editLine(who, boqId, runId, quantity = 7.77) {
  const line = await firstLine(who, runId);
  return qa.call(who, "POST", `/boqs/${boqId}/overrides/batch`, { overrides: [{ lineKey: line.key ?? line.lineKey, quantity, reason: "QA edit" }] });
}

/** Exports a run as xlsx and answers its bytes (the export row is found by its job). */
export async function runXlsx(who, runId) {
  const job = await qa.must(who, "POST", `/runs/${runId}/exports`, { format: "xlsx" });
  const until = Date.now() + 600_000;
  for (;;) {
    const id = qa.sql(`SELECT e.id FROM exports e JOIN jobs j ON j.id = e.job_id WHERE j.id = ${qa.quote(job.id)} AND j.status = 'succeeded'`);
    if (id) return downloadBytes(who, id);
    if (Date.now() > until) throw new Error("run export did not finish");
    await qa.sleep(1500);
  }
}

/** POST /revisions/{r}/edits-import with a workbook; answers { status, body }. */
export async function importEdits(who, revisionId, bytes) {
  const form = new FormData();
  form.append("file", new Blob([bytes]), "edits.xlsx");
  const r = await fetch(`${qa.API}/revisions/${revisionId}/edits-import`, { method: "POST", headers: { Cookie: who.cookie, Origin: qa.APP }, body: form });
  const text = await r.text();
  let body = text; try { body = JSON.parse(text); } catch { /* */ }
  return { status: r.status, body };
}

/** Submit for review by API. */
export const submit = (who, revisionId, reviewerIds, message) =>
  qa.call(who, "POST", `/revisions/${revisionId}/submit`, { reviewerIds, notModelledConfirmed: true, ...(message ? { message } : {}) });

/** An RFC 2047 encoded subject ("=?UTF-8?Q?…?=", "=?UTF-8?B?…?=") in plain text. */
export function subject(raw) {
  return String(raw ?? "").replace(/\?=\s+=\?/g, "?==?").replace(/=\?([^?]+)\?([QqBb])\?([^?]*)\?=/g, (_, cs, enc, text) =>
    enc.toUpperCase() === "B" ? Buffer.from(text, "base64").toString("utf8")
      : Buffer.from(text.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8"));
}

/** Cancels the queued parse of the org's sample Duplex (made with every org): the VER scripts don't use it, and the
 *  engine queue is shared by every QA agent. */
export async function cancelSample(owner, orgId) {
  const jobs = qa.rows(`SELECT id FROM jobs WHERE org_id = ${qa.quote(orgId)} AND type = 'parse' AND status = 'queued'`);
  for (const [id] of jobs) await qa.call(owner, "POST", `/jobs/${id}/cancel`);
}

/** As qa.modelWith, with a long wait: the engine queue is shared by every QA agent (parses wait their turn). */
export async function modelWith(who, projectId, sample, name) {
  const model = await qa.createModel(who, projectId, name, "architecture");
  const up = await qa.uploadVersion(who, model.id, qa.samplePath(sample), qa.SAMPLE[sample] ?? sample);
  if (!up.version) throw new Error(`upload of ${sample} failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  const version = await qa.waitVersion(who, up.version.id, 3_600_000);
  return { model, version };
}
