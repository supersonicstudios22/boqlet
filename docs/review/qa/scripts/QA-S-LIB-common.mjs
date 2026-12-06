// Helpers of the LIB area's scripts (QA-S-086 … QA-S-104). Builds on lib/qa.mjs; never edits it.
//   import * as qa from "./lib/qa.mjs";  import * as lib from "./QA-S-LIB-common.mjs";
import * as qa from "./lib/qa.mjs";
import { createRequire } from "node:module";
import path from "node:path";

export const require = createRequire(path.join(qa.ROOT, "package.json"));
/** Playwright resolved from the repository root. */
export const pw = () => require("playwright");

/** The token of the newest invitation mail to `address` (link …/invite/<token>). */
export async function inviteToken(address) {
  const mail = await qa.waitMail(address, /invite/i);
  const m = mail.body.match(/\/invite\/([A-Za-z0-9_\-]+)/);
  if (!m) throw new Error(`no invite link in the mail to ${address}`);
  return m[1];
}

/** Adds an existing person to the org with an org role (invite → mail → accept); optional project roles. */
export async function addToOrg(inviter, orgId, who, role, projects) {
  const r = await qa.call(inviter, "POST", `/orgs/${orgId}/invitations`, { email: who.email, role, ...(projects ? { projects } : {}) });
  if (r.status !== 201) throw new Error(`invite ${who.email} answered ${r.status}: ${JSON.stringify(r.body)}`);
  const token = await inviteToken(who.email);
  await qa.must(who, "POST", `/invitations/${token}/accept`, {});
}

/** Adds an org member to a project with a project role. */
export const addToProject = (lead, projectId, who, role) => qa.must(lead, "POST", `/projects/${projectId}/members`, { userId: who.id, role });

/** A preset by slug (system or org) in an org. */
export async function presetBySlug(who, orgId, slug, kind) {
  const list = await qa.must(who, "GET", `/orgs/${orgId}/presets${kind ? `?kind=${kind}` : ""}`);
  return list.find((p) => p.slug === slug);
}

/** The draft of a preset (GET preset → draft id → full version). */
export async function draftOf(who, presetId) {
  const p = await qa.must(who, "GET", `/presets/${presetId}`);
  if (!p.draft) return null;
  return qa.must(who, "GET", `/preset-versions/${p.draft.id}`);
}

/** Saves a draft doc with the draft's ETag (If-Match) when given. Answers the raw call result. */
export function saveDraft(who, presetId, doc, etag) {
  return qa.call(who, "PUT", `/presets/${presetId}/draft`, { doc }, etag ? { headers: { "If-Match": etag } } : {});
}

/** Creates a preset; answers { preset, draft }. */
export async function createPreset(who, orgId, body) {
  const preset = await qa.must(who, "POST", `/orgs/${orgId}/presets`, body);
  const draft = await draftOf(who, preset.id);
  return { preset, draft };
}

/** Publishes the draft with a change note; answers the call result. */
export const publish = (who, presetId, changeNote = "QA publish") => qa.call(who, "POST", `/presets/${presetId}/publish`, { changeNote });

/** Polls a job until it is finished; answers the job. */
export async function waitJob(who, jobId, timeoutMs = 3 * 3600_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const res = await qa.call(who, "GET", `/jobs/${jobId}`);
    const j = res.body;
    if (res.status >= 500) { transient5xx.push({ at: new Date().toISOString(), url: `/jobs/${jobId}`, status: res.status }); await qa.sleep(5000); continue; }
    if (j && !["queued", "running", "pending"].includes(j.status)) return j;
    if (Date.now() > until) throw new Error(`job ${jobId} still ${j?.status}`);
    await qa.sleep(1500);
  }
}

/**
 * A Team org with the LIB area's people: owner, admin, libed, libed2, member (+ project roles later).
 * Answers { owner, admin, libed, libed2, member, org }.
 */
export async function libOrg(prefix, name, { people = ["admin", "libed", "libed2", "member"], plan = "team", finish = true, keepSample = false } = {}) {
  const owner = await qa.person(`${prefix}-owner`, `QA ${prefix} owner`);
  const org = await qa.createOrg(owner, name, prefix);
  // The API makes a sample Duplex (and queues its parse) with every org; the engine queue is shared by every QA
  // agent, so a script that doesn't use the sample cancels that parse.
  if (!keepSample) await cancelSampleParse(owner, org.id);
  if (plan) await qa.setPlan(org.id, plan);
  if (finish) await qa.finishSetup(owner, org.id);
  const out = { owner, org };
  const roles = { admin: "admin", libed: "library_editor", libed2: "library_editor", member: "member", lead: "member", est: "member", viewer: "member", approver: "member" };
  for (const p of people) {
    out[p] = await qa.person(`${prefix}-${p}`, `QA ${prefix} ${p}`);
    await addToOrg(owner, org.id, out[p], roles[p]);
  }
  return out;
}

/** Cancels the queued parse of the org's sample project (made with the org). */
export async function cancelSampleParse(owner, orgId) {
  for (let i = 0; i < 10; i++) {
    const ids = qa.rows(`SELECT j.id FROM jobs j JOIN projects p ON p.id = j.project_id WHERE j.org_id = ${qa.quote(orgId)} AND p.sample AND j.type = 'parse' AND j.status = 'queued'`).map((r) => r[0]);
    if (ids.length) { for (const id of ids) await qa.call(owner, "POST", `/jobs/${id}/cancel`); return; }
    await qa.sleep(300);
  }
}

/** A project with one ready model of `sample`. Answers { project, model, version }. */
export async function projectWith(who, orgId, name, sample = "S01") {
  const project = await qa.createProject(who, orgId, name);
  const { model, version } = await qa.modelWith(who, project.id, sample);
  return { project, model, version };
}

/** A BoQ on one model version with given inputs; generates it and answers { boq, run, lines }. */
export async function boqRun(who, project, model, version, name, inputs = {}) {
  const boq = await qa.createBoq(who, project.id, name, {
    models: [{ modelId: model.id, modelVersionId: version.id, discipline: model.discipline ?? "architecture" }], ...inputs,
  });
  const start = await qa.generateRun(who, boq.currentRevision.id);
  const runId = start.run?.id ?? start.id;
  const until = Date.now() + 3 * 3600_000;
  let run;
  for (;;) {
    const res = await qa.call(who, "GET", `/runs/${runId}`);
    run = res.body;
    if (res.status >= 500) { transient5xx.push({ at: new Date().toISOString(), url: `/runs/${runId}`, status: res.status }); await qa.sleep(5000); continue; }
    if (!run?.status || !["queued", "running"].includes(run.status)) break;
    if (Date.now() > until) throw new Error(`run ${runId} still ${run.status}`);
    await qa.sleep(2000);
  }
  if (!run?.status) throw new Error(`run ${runId}: no status ${JSON.stringify(run)}`);
  const lines = run.status === "failed" ? [] : await qa.allLines(who, runId);
  return { boq, run, lines };
}

/** Times an async call; answers [result, ms]. */
export async function timed(fn) {
  const t0 = Date.now();
  const r = await fn();
  return [r, Date.now() - t0];
}

/** Error code of an API answer ({ code } or { error: { code } }). */
export const code = (r) => r?.body?.code ?? r?.body?.error?.code ?? r?.body?.error ?? null;

/**
 * Writes the made-up code list files into `dir` (CLAUDE.md rule 8: plain invented rows, no standard's content):
 * codes.csv, codes.xlsx (header; QA.2.9 listed before QA.2.10; QA.03's description over two rows; a unit column)
 * and codes.xlsm (the same as a macro-enabled workbook). QA.0 is listed last, so "As listed" differs from code order. Answers { csv, xlsx, xlsm } paths. Uses openpyxl from
 * engine/.venv.
 */
export async function makeCodeListFiles(dir) {
  const { mkdir } = await import("node:fs/promises");
  const { spawnSync } = await import("node:child_process");
  await mkdir(dir, { recursive: true });
  const py = process.platform === "win32" ? path.join(qa.ROOT, "engine", ".venv", "Scripts", "python.exe") : path.join(qa.ROOT, "engine", ".venv", "bin", "python");
  const script = String.raw`
import csv, sys, os, openpyxl
d = sys.argv[1]
rows = [
  ["Code", "Title", "Item text", "Unit"],
  ["QA", "QA made-up item list", "", ""],
  ["QA.1", "Walls", "Wall {type_name}, {thickness*1000} mm thick", "m2"],
  ["QA.2", "Slabs", "Slab {type_name}", "m2"],
  ["QA.2.9", "Slab edges", "Edge of slab", "m"],
  ["QA.2.10", "Slab toppings", "Topping to slab", "m2"],
  ["QA.3", "Doors and windows", "Opening item: first row of the text", "nr"],
  ["", "", "second row of the same description", ""],
  ["QA.4", "Roofs", "Roof covering {type_name}", "m2"],
  ["QA.5", "Columns and beams", "Frame member {type_name}", "m"],
  ["QA.6", "Stairs and railings", "Stair or railing", "nr"],
  ["QA.7", "Other elements", "Other element {type_name}", ""],
  ["QA.0", "Preliminaries", "Preliminaries item", "item"],
]
with open(os.path.join(d, "codes.csv"), "w", newline="", encoding="utf-8") as f:
    csv.writer(f).writerows(rows)
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Codes"
for r in rows: ws.append(r)
wb.save(os.path.join(d, "codes.xlsx"))
wb2 = openpyxl.Workbook(); ws2 = wb2.active; ws2.title = "Codes"
for r in rows: ws2.append(r)
wb2.save(os.path.join(d, "codes.xlsm"))
`;
  const res = spawnSync(py, ["-I", "-c", script, dir], { encoding: "utf8" });
  if (res.status !== 0) throw new Error(`code list generator failed: ${res.stderr}`);
  return { csv: path.join(dir, "codes.csv"), xlsx: path.join(dir, "codes.xlsx"), xlsm: path.join(dir, "codes.xlsm") };
}

/** POST /codelists/read with a file (multipart); answers the call result. */
export async function readCodeListFile(who, filePath) {
  const { readFile } = await import("node:fs/promises");
  const form = new FormData();
  form.append("file", new Blob([await readFile(filePath)]), path.basename(filePath));
  const res = await fetch(`${qa.API}/codelists/read`, { method: "POST", headers: { Origin: qa.APP, Cookie: who.cookie }, body: form });
  const text = await res.text();
  let body = text; try { body = JSON.parse(text); } catch { /* */ }
  return { status: res.status, body };
}

/** Plain made-up code list rows (CLAUDE.md rule 8: no licensed standard content). */
export function madeUpCodes() {
  return [
    ["QA", "QA made-up item list", ""],
    ["QA.01", "Walls", "m2"],
    ["QA.02", "Slabs", "m2"],
    ["QA.02.9", "Slab edges", "m"],
    ["QA.02.10", "Slab toppings", "m2"],
    ["QA.03", "Doors and windows", "pcs"],
    ["QA.04", "Roofs", "m2"],
    ["QA.05", "Columns and beams", "m"],
    ["QA.06", "Stairs and railings", "pcs"],
    ["QA.07", "Other elements", ""],
  ];
}

/**
 * qa.modelWith with a long wait: the engine queue is shared by every QA agent and every new org queues its sample's
 * parse, so a parse may wait far longer than qa.mjs's 10 minutes. Answers { model, version }.
 */
/** 5xx answers met while polling (the shared stack under load); scripts may report them. */
export const transient5xx = [];

export async function modelWith(who, projectId, sample, name = sample, discipline = "architecture", timeoutMs = 3 * 3600_000) {
  const model = await qa.createModel(who, projectId, name, discipline);
  const up = await qa.uploadVersion(who, model.id, qa.samplePath(sample), qa.SAMPLE[sample] ?? sample);
  if (!up.version) throw new Error(`upload of ${sample} failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  // Polls like qa.waitVersion, but a 5xx while the shared stack is loaded (connection pool exhausted) is retried, not
  // taken as the answer; a 401/403 still ends it (session lost).
  const until = Date.now() + timeoutMs;
  let version;
  for (;;) {
    const res = await qa.call(who, "GET", `/model-versions/${up.version.id}`);
    version = res.body;
    if (res.status >= 500) { transient5xx.push({ at: new Date().toISOString(), url: `/model-versions/${up.version.id}`, status: res.status }); await qa.sleep(5000); continue; }
    if (!version?.status || !["queued", "processing", "awaiting_upload"].includes(version.status)) break;
    if (Date.now() > until) throw new Error(`version ${up.version.id} still ${version.status}`);
    await qa.sleep(2000);
  }
  if (!version?.status) throw new Error(`version ${up.version.id}: no status (session lost?) ${JSON.stringify(version)}`);
  return { model, version };
}
