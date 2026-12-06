// Helpers of the FED area's scripts (QA-S-133 … QA-S-139): the `qa-fed` org on Team with an estimator, a lead and a
// viewer, and projects holding the federation samples. Built on lib/qa.mjs (never edited here).
//
// The samples are big (S06 17.9 MB, S07 13.6 MB, S08 11.3 MB) and the engine runs one job at a time for every QA agent,
// so the org is made once and remembered in a state file (QA_FED_STATE, default <tmp>/qa-fed-state.json): a later
// script reuses it while it still exists, and every project uploads the samples again, which the org's same-sha256
// reuse makes ready without a new parse (QA-S-057). Delete the state file to start from a new org.
//
//   node docs/review/qa/scripts/QA-S-133-139-fed-lib.mjs seed    parses every FED sample once in the project P-fed
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import * as qa from "./lib/qa.mjs";

export { qa };
export const require = createRequire(path.join(qa.ROOT, "package.json"));
export const pw = () => require("playwright");
export const STATE = process.env.QA_FED_STATE ?? path.join(os.tmpdir(), "qa-fed-state.json");
export const PARSE_TIMEOUT = 30 * 60_000;
export const RUN_TIMEOUT = 30 * 60_000;
export const code = (r) => r?.body?.code ?? r?.body?.error?.code ?? r?.body?.error ?? null;

/** The samples of the area, with the discipline the plan gives them. */
export const FED_SAMPLES = { S07: "architecture", S08: "structure", S05: "architecture", S06: "mep", S03: "architecture", S09: "architecture" };

async function inviteToken(address) {
  const mail = await qa.waitMail(address, /invite/i);
  const link = (mail.body.match(/https?:\/\/[^\s"'<>)\]]+\/invite\/[A-Za-z0-9_\-.%]+/) ?? [])[0];
  if (!link) throw new Error(`no invitation link in the mail to ${address}`);
  return decodeURIComponent(link.split("/invite/")[1]);
}

async function join(owner, orgId, who, orgRole = "member") {
  const r = await qa.call(owner, "POST", `/orgs/${orgId}/invitations`, { email: who.email, role: orgRole, projects: [] });
  if (r.status !== 201) throw new Error(`invite ${who.email} answered ${r.status}: ${JSON.stringify(r.body)}`);
  const token = await inviteToken(who.email);
  const a = await qa.call(who, "POST", `/invitations/${encodeURIComponent(token)}/accept`, {});
  if (a.status !== 200) throw new Error(`accept for ${who.email} answered ${a.status}: ${JSON.stringify(a.body)}`);
}

const resign = async (p) => ({ ...p, ...(await qa.signIn(p.email)) });

/** The area's org (made once, then reused from the state file): { owner, org, est, lead, viewer, state }. */
export async function fedOrg() {
  if (existsSync(STATE)) {
    try {
      const s = JSON.parse(readFileSync(STATE, "utf8"));
      const owner = await resign(s.owner);
      const org = await qa.call(owner, "GET", `/orgs/${s.org.id}`);
      if (org.status === 200) {
        const people = { owner };
        for (const k of ["est", "lead", "viewer"]) people[k] = await resign(s[k]);
        return { ...people, org: s.org, state: s };
      }
    } catch (e) { console.log(`(the FED state file could not be reused: ${e.message}; making a new org)`); }
  }
  const owner = await qa.person("qa-fed-owner", "Fed Owner");
  const org = await qa.createOrg(owner, "QA Fed Firm", "qa-fed");
  await qa.cancelSampleParse(owner, org.id);
  await qa.setPlan(org.id, "team");
  await qa.finishSetup(owner, org.id);
  const est = await qa.person("qa-fed-est", "Fed Estimator");
  const lead = await qa.person("qa-fed-lead", "Fed Lead");
  const viewer = await qa.person("qa-fed-viewer", "Fed Viewer");
  for (const p of [est, lead, viewer]) await join(owner, org.id, p);
  const state = { owner, org, est, lead, viewer, projects: {} };
  writeFileSync(STATE, JSON.stringify(state, null, 1));
  return { owner, org, est, lead, viewer, state };
}

function saveState(patch) {
  const s = JSON.parse(readFileSync(STATE, "utf8"));
  writeFileSync(STATE, JSON.stringify({ ...s, ...patch }, null, 1));
}

/** The org's library editor (made on first use and remembered). */
export async function libEditor(f) {
  const s = JSON.parse(readFileSync(STATE, "utf8"));
  if (s.libed) return resign(s.libed);
  const libed = await qa.person("qa-fed-libed", "Fed Library Editor");
  await join(f.owner, f.org.id, libed, "library_editor");
  saveState({ libed });
  return libed;
}

/** Adds the estimator, lead and viewer to a project. */
export async function staff(f, projectId) {
  for (const [k, role] of [["est", "estimator"], ["lead", "lead"], ["viewer", "viewer"]]) {
    const r = await qa.call(f.owner, "POST", `/projects/${projectId}/members`, { userId: f[k].id, role });
    if (r.status >= 300 && r.status !== 409) throw new Error(`add ${k} answered ${r.status}: ${JSON.stringify(r.body)}`);
  }
}

/** Uploads one sample as a new model of a project and waits for it to be ready. Answers { model, version, seconds }. */
export async function modelWith(who, projectId, sample, name, discipline) {
  const model = await qa.createModel(who, projectId, name, discipline);
  const t0 = Date.now();
  const up = await qa.uploadVersion(who, model.id, qa.samplePath(sample), qa.SAMPLE[sample]);
  if (!up.version) throw new Error(`upload of ${sample} failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  const version = await qa.waitVersion(who, up.version.id, PARSE_TIMEOUT);
  if (version.status !== "ready") throw new Error(`${sample} ended ${version.status}: ${JSON.stringify(version.error ?? version)}`);
  return { model, version, seconds: (Date.now() - t0) / 1000 };
}

/** A new project with the given samples [[sample, discipline, modelName?], …] and the people staffed. */
export async function fedProject(f, name, samples) {
  const project = await qa.createProject(f.owner, f.org.id, `${name} ${qa.RUN}`);
  await staff(f, project.id);
  const models = {};
  for (const [sample, discipline, modelName] of samples) models[sample] = await modelWith(f.owner, project.id, sample, modelName ?? `${sample} ${discipline}`, discipline);
  return { project, models };
}

/** Parses every FED sample once in the project P-fed (the plan's project), so later uploads reuse the parses. */
export async function seed(f) {
  if (f.state.seed) return f.state.seed;
  const project = await qa.createProject(f.owner, f.org.id, "P-fed");
  await staff(f, project.id);
  const models = {};
  for (const [sample, discipline] of Object.entries(FED_SAMPLES)) {
    const m = await modelWith(f.owner, project.id, sample, `${sample} ${discipline}`, discipline);
    models[sample] = { modelId: m.model.id, versionId: m.version.id, seconds: m.seconds };
    console.log(`seed: ${sample} ready after ${m.seconds.toFixed(1)} s`);
  }
  const seedState = { projectId: project.id, models };
  saveState({ seed: seedState });
  return seedState;
}

// ------------------------------------------------------------------------------------------------- BoQs and runs

export const getBoq = (who, boqId) => qa.must(who, "GET", `/boqs/${boqId}`);

/** Starts a run on the BoQ's working version and waits for it; answers the finished run. */
export async function generate(who, revisionId) {
  const start = await qa.generateRun(who, revisionId);
  return qa.waitRun(who, start.run.id, RUN_TIMEOUT);
}

/** Every item of a paged list (questions, warnings, lines). */
export async function allPages(who, route) {
  const out = [];
  let cursor;
  for (;;) {
    const sep = route.includes("?") ? "&" : "?";
    const page = await qa.must(who, "GET", `${route}${cursor ? `${sep}cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (Array.isArray(page)) return page;
    out.push(...(page.items ?? []));
    cursor = page.nextCursor;
    if (!cursor) return out;
  }
}
export const questions = (who, runId) => allPages(who, `/runs/${runId}/questions`);
export const warnings = (who, runId) => allPages(who, `/runs/${runId}/warnings`);

/** Upserts project decisions { questionId: answer } given the questions (for their kinds). */
export async function decide(who, projectId, qs, answers) {
  const decisions = Object.entries(answers).map(([id, answer]) => ({ questionId: id, kind: qs.find((q) => q.id === id)?.kind ?? id.split(":")[0], answer }));
  return qa.call(who, "POST", `/projects/${projectId}/decisions`, { decisions });
}

// ------------------------------------------------------------------------------------------------------ baselines

const BASE = path.join(qa.ROOT, "docs", "review", "baseline");
const readMaybeGz = (file) => JSON.parse(file.endsWith(".gz") ? gunzipSync(readFileSync(file)).toString("utf8") : readFileSync(file, "utf8"));
export function baseline(layer, run, what) {
  const dir = path.join(BASE, layer, run);
  const gz = path.join(dir, `${what}.json.gz`);
  return readMaybeGz(existsSync(gz) ? gz : path.join(dir, `${what}.json`));
}

/** Lines by key { quantity, unit, elements, description }: baseline lines carry `elements` as a count or a toConfirm. */
export function lineMap(lines) {
  const out = {};
  for (const l of lines) {
    const elements = typeof l.elements === "number" ? l.elements : l.toConfirm?.elements ?? l.elementCount ?? (Array.isArray(l.elements) ? l.elements.length : null);
    out[l.key] = { quantity: l.quantity ?? null, unit: l.unit, elements, description: l.description, source: l.source };
  }
  return out;
}

/** Differences of two line maps: added, removed, changed (quantity beyond tolerance, unit or element count). */
export function diffLines(base, now, rel = 1e-6, abs = 1e-6) {
  const added = Object.keys(now).filter((k) => !(k in base));
  const removed = Object.keys(base).filter((k) => !(k in now));
  const changed = [];
  for (const k of Object.keys(base)) {
    if (!(k in now)) continue;
    const a = base[k], b = now[k];
    const qa_ = a.quantity, qb = b.quantity;
    const qDiff = (qa_ === null) !== (qb === null) || (qa_ !== null && Math.abs(qa_ - qb) > abs + rel * Math.max(Math.abs(qa_), Math.abs(qb)));
    if (qDiff || a.unit !== b.unit || (a.elements !== null && b.elements !== null && a.elements !== b.elements)) changed.push({ key: k, base: a, now: b });
  }
  return { added, removed, changed };
}

/** Lines of a run with the element count (the list's summary; `include=trace` is not needed). */
export async function runLines(who, runId) {
  return allPages(who, `/runs/${runId}/lines?limit=5000`);
}

// ------------------------------------------------------------------------------------------------------------ CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === "seed") {
  const f = await fedOrg();
  const s = await seed(f);
  console.log(JSON.stringify({ org: f.org.slug, seed: s }, null, 1));
}
