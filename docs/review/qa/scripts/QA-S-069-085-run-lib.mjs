// Helpers of the RUN area's scripts (QA-S-069 … QA-S-085): the `qa-run` org on Team with its people and the
// project `P-run`. Built on lib/qa.mjs (never edited here). Each script calls `runOrg()` and gets its own org.
import * as qa from "./lib/qa.mjs";

/** The token of the newest invitation mail to `address` (link `/invite/{token}`). */
export async function inviteToken(address) {
  const mail = await qa.waitMail(address, /invite/i);
  const link = (mail.body.match(/https?:\/\/[^\s"'<>)\]]+\/invite\/[A-Za-z0-9_\-.%]+/) ?? [])[0];
  if (!link) throw new Error(`no invitation link in the mail to ${address}`);
  return decodeURIComponent(link.split("/invite/")[1]);
}

/** Puts an existing person into the org with an org role and project roles, through an accepted invitation. */
export async function join(owner, orgId, who, orgRole = "member", projects = []) {
  const r = await qa.call(owner, "POST", `/orgs/${orgId}/invitations`, { email: who.email, role: orgRole, projects });
  if (r.status !== 201) throw new Error(`invite ${who.email} answered ${r.status}: ${JSON.stringify(r.body)}`);
  const token = await inviteToken(who.email);
  const a = await qa.call(who, "POST", `/invitations/${encodeURIComponent(token)}/accept`, {});
  if (a.status !== 200) throw new Error(`accept for ${who.email} answered ${a.status}: ${JSON.stringify(a.body)}`);
  return a.body;
}

/** The newest published version id of a preset by slug and kind, as listed for the org. */
export async function presetVersionId(who, orgId, kind, slug) {
  const list = await qa.must(who, "GET", `/orgs/${orgId}/presets?kind=${kind}`);
  const items = list.items ?? list;
  const p = items.find((x) => x.slug === slug);
  return p?.latestPublishedVersion?.id ?? p?.latestVersion?.id ?? p?.currentVersionId ?? null;
}

/**
 * The area's org: owner, Team plan, setup finished, project `P-run`, and the people the scenario asks for
 * (any of lead, est, appr, viewer, libed (org library editor, not on the project), member (org member, not on
 * the project)). Answers { owner, org, project, people: { lead, est, … } }.
 */
export async function runOrg(prefix, roles = ["lead", "est", "appr", "viewer"], projectName = "P-run") {
  const owner = await qa.person(`qa-run-owner-${prefix}`, "Run Owner");
  const org = await qa.createOrg(owner, `QA Run Firm ${prefix}`, "qa-run");
  await qa.setPlan(org.id, "team");
  await qa.finishSetup(owner, org.id);
  // The onboarding's sample project parses the Duplex: not needed here, and the shared queue is long. Cancel it.
  for (const [job] of qa.rows(`SELECT j.id FROM jobs j JOIN projects p ON p.id = j.project_id WHERE j.org_id = ${qa.quote(org.id)} AND p.sample AND j.status = 'queued'`)) await qa.call(owner, "POST", `/jobs/${job}/cancel`);
  const project = await qa.createProject(owner, org.id, projectName);
  const projectRole = { lead: "lead", est: "estimator", appr: "approver", viewer: "viewer" };
  const people = {};
  for (const r of roles) {
    const p = await qa.person(`qa-run-${r}-${prefix}`, `Run ${r}`);
    if (projectRole[r]) await join(owner, org.id, p, "member", [{ projectId: project.id, role: projectRole[r] }]);
    else if (r === "libed") await join(owner, org.id, p, "library_editor", []);
    else await join(owner, org.id, p, "member", []);
    people[r] = p;
  }
  return { owner, org, project, people };
}

/** The BoQ's working revision. */
export const working = async (who, boqId) => (await qa.must(who, "GET", `/boqs/${boqId}`)).currentRevision;

/** A run's questions. */
export const questions = (who, runId) => qa.must(who, "GET", `/runs/${runId}/questions`);

/** Generate on a revision and wait for the run to finish; answers the finished run. */
export async function generateAndWait(who, revisionId) {
  const start = await qa.generateRun(who, revisionId);
  return qa.waitRun(who, start.run.id);
}

/** Polls a run until its status is one of `states` (or it finishes); answers the run body. */
export async function waitStatus(who, runId, states, timeoutMs = 900_000, everyMs = 150) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const r = (await qa.call(who, "GET", `/runs/${runId}`)).body;
    if (r && (states.includes(r.status) || !["queued", "running"].includes(r.status))) return r;
    if (Date.now() > until) throw new Error(`run ${runId} still ${r?.status}`);
    await qa.sleep(everyMs);
  }
}

/** Lines by key: { key: { quantity, unit, description, elements } }. */
export async function lineMap(who, runId) {
  const out = {};
  for (const l of await qa.allLines(who, runId)) out[l.key] = { quantity: l.quantity, unit: l.unit, description: l.description, elements: (l.trace?.elements ?? []).length };
  return out;
}

/** A plausible answer for a question: the recommended choice, a candidate term, `exclude` for an unmatched element. */
export function answerFor(q) {
  const a = q.answer ?? {};
  if (a.kind === "choice") return (a.options.find((o) => o.recommended) ?? a.options[0]).value;
  if (a.kind === "term") return q.candidates?.[0] ?? (typeof q.suggestion === "string" ? q.suggestion : "unspecified");
  if (a.kind === "rule") return "exclude";
  if (a.kind === "number") return typeof q.suggestion === "number" ? q.suggestion : 1;
  return q.suggestion ?? null;
}

/** Answers the questions (as the project's decisions); answers the upsert body. */
export const answer = (who, projectId, qs, extra = {}) =>
  qa.must(who, "POST", `/projects/${projectId}/decisions`, { decisions: qs.map((q) => ({ questionId: q.id, kind: q.kind, answer: answerFor(q) })), ...extra });

/** A copy of a sample with one more trailing newline (other bytes, so the org parses it again: a busy worker). */
export async function freshCopy(sample) {
  const { readFile, writeFile, mkdtemp } = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await mkdtemp(path.join(os.tmpdir(), "qa-run-"));
  const file = path.join(dir, `${sample}-copy-${qa.RUN}.ifc`);
  const bytes = await readFile(qa.samplePath(sample));
  const at = bytes.indexOf("ISO-10303-21;") + "ISO-10303-21;".length;
  await writeFile(file, Buffer.concat([bytes.subarray(0, at), Buffer.from(`\n/* qa ${qa.RUN} */`), bytes.subarray(at)]));
  return file;
}

/** The project dictionary's newest published document (as JSON text) and its version number. */
export async function projectDictionary(who, projectId) {
  const project = await qa.must(who, "GET", `/projects/${projectId}`);
  const preset = await qa.must(who, "GET", `/presets/${project.projectDictionaryId}`);
  const v = preset.latestPublishedVersion?.id;
  if (!v) return { number: 0, text: "" };
  const version = await qa.must(who, "GET", `/preset-versions/${v}`);
  return { number: version.number, text: JSON.stringify(version.doc), doc: version.doc };
}

/** The number of jobs queued or running on the shared worker (all agents). */
export const queueDepth = () => Number(qa.sql("SELECT count(*) FROM jobs WHERE status IN ('queued','running')"));

/** As qa.modelWith, but waits up to 40 minutes for the parse (the shared worker's queue can be long). */
export async function modelWith(who, projectId, sample, name = sample, discipline = "architecture", file = qa.samplePath(sample)) {
  const model = await qa.createModel(who, projectId, name, discipline);
  const up = await qa.uploadVersion(who, model.id, file, qa.SAMPLE[sample] ?? sample);
  if (!up.version) throw new Error(`upload of ${sample} failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  const version = await qa.waitVersion(who, up.version.id, 2_400_000);
  return { model, version };
}
