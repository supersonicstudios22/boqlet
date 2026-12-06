// ROB area helpers (QA-PLAN Area 12): the org `qa-rob` on Enterprise with its lead and two estimators, a project,
// S05 uploaded and a BoQ with a finished run. Built on lib/qa.mjs (never edited). With QA_ROB_REUSE=1 the fixture
// the last call wrote (OS temp folder, qa-rob-fixtures/) is reused while its people can still sign in.
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import { addMember } from "./QA-S-sheet-fixture.mjs";

const DIR = path.join(os.tmpdir(), "qa-rob-fixtures");
const COMPOSE = path.join(qa.ROOT, "ops", "local", "compose.yaml");

async function keep(p) {
  const me = await qa.call(p, "GET", "/me");
  return me.status === 200 ? p : { ...p, ...(await qa.signIn(p.email)) };
}

/** { lead, est, est2, org, project, model, version, boq, revision, run }. opts.key names the cached fixture. */
export async function robFixture(opts = {}) {
  const key = opts.key ?? "rob";
  const file = path.join(DIR, `${key}.json`);
  if (opts.reuse ?? process.env.QA_ROB_REUSE === "1") {
    try {
      const f = JSON.parse(await readFile(file, "utf8"));
      for (const k of ["lead", "lead2", "est", "est2"]) f[k] = await keep(f[k]);
      f.boq = await qa.must(f.lead, "GET", `/boqs/${f.boq.id}`);
      await writeFile(file, JSON.stringify(f));
      return f;
    } catch (e) { console.log(`(fixture reuse failed: ${e.message}; making a new one)`); }
  }
  const lead = await qa.person("qa-rob-lead", "Rob Lead");
  const org = await qa.createOrg(lead, opts.orgName ?? "QA Rob Firm", "qa-rob");
  await qa.cancelSampleParse(lead, org.id);
  await qa.finishSetup(lead, org.id);
  await qa.setPlan(org.id, opts.plan ?? "enterprise");
  await qa.must(lead, "PATCH", `/orgs/${org.id}`, { settings: { numberFormat: { decimal: ".", thousands: "," } } });
  const project = await qa.createProject(lead, org.id, `P-rob ${qa.RUN}`);
  const est = await addMember(lead, org, project, "qa-rob-est", "Rob Est One", "estimator");
  const est2 = await addMember(lead, org, project, "qa-rob-est2", "Rob Est Two", "estimator");
  const lead2 = await addMember(lead, org, project, "qa-rob-lead2", "Rob Lead Two", "lead", "library_editor");
  const f = { lead, lead2, est, est2, org, project };
  if (opts.sample !== null) {
    const { model, version } = await qa.modelWith(lead, project.id, opts.sample ?? "S05", "Duplex A");
    if (version.status !== "ready") throw new Error(`the sample's version ended ${version.status}`);
    Object.assign(f, { model, version }, await boqWithRun(f, { model, version }, opts.name ?? "Rob A"));
  }
  await mkdir(DIR, { recursive: true });
  await writeFile(file, JSON.stringify(f));
  return f;
}

/** A further BoQ on the fixture's model (the parse is reused), generated unless `generate` is false. */
export async function boqWithRun(f, mv = f, name = `Rob ${qa.RUN}`, who = f.lead, generate = true) {
  const boq = await qa.createBoq(who, f.project.id, name, { models: [{ modelId: mv.model.id, modelVersionId: mv.version.id, discipline: "architecture" }] });
  const revision = boq.currentRevision ?? (await qa.must(who, "GET", `/boqs/${boq.id}/revisions`))[0];
  if (!generate) return { boq, revision, run: null };
  const start = await qa.generateRun(who, revision.id);
  const run = await qa.waitRun(who, (start.run ?? start).id);
  return { boq: await qa.must(who, "GET", `/boqs/${boq.id}`), revision, run };
}

/** The ROB fixture's org with a second project holding S07 (architecture) and S08 (structure), both ready. */
export async function fedFixture() {
  const base = await robFixture({ reuse: true, key: "rob-fed", sample: null, orgName: "QA Rob Fed Firm" });
  if (base.models) return base;
  const models = {};
  for (const [s, d] of [["S07", "architecture"], ["S08", "structure"]]) models[s] = await qa.modelWith(base.lead, base.project.id, s, `${s} ${d}`, d);
  for (const s of Object.keys(models)) if (models[s].version.status !== "ready") throw new Error(`${s} ended ${models[s].version.status}`);
  base.models = models;
  await writeFile(path.join(DIR, "rob-fed.json"), JSON.stringify(base));
  return base;
}
export async function fedBoq(f, name, who = f.lead) {
  const boq = await qa.createBoq(who, f.project.id, name, { models: [
    { modelId: f.models.S07.model.id, modelVersionId: f.models.S07.version.id, discipline: "architecture" },
    { modelId: f.models.S08.model.id, modelVersionId: f.models.S08.version.id, discipline: "structure" },
  ] });
  return { boq, revision: boq.currentRevision };
}


export const boqUrl = (f, boq = f.boq, query = "") => `${qa.APP}/${f.org.slug}/projects/${f.project.id}/boqs/${boq.id}${query}`;

/** A copy of a sample with other bytes (a STEP comment after the first line), so its parse is not reused (BR-08). */
export async function freshCopy(sample, note = qa.RUN) {
  const src = qa.samplePath(sample);
  const dst = path.join(os.tmpdir(), `qa-rob-${sample}-${note}.ifc`);
  const text = await readFile(src);
  const nl = text.indexOf(10);
  await writeFile(dst, Buffer.concat([text.subarray(0, nl + 1), Buffer.from(`/* qa-rob ${note} */\n`), text.subarray(nl + 1)]));
  return dst;
}

/** docker compose on the local stack; answers { status, out }. */
export function compose(args, env = {}) {
  const r = spawnSync("docker", ["compose", "-f", COMPOSE, ...args], { encoding: "utf8", cwd: qa.ROOT, env: { ...process.env, ...env }, maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

/** Waits until the API's readiness answers UP; answers the milliseconds it took. */
export async function apiReady(timeoutMs = 180_000) {
  const t0 = Date.now();
  for (;;) {
    try { const r = await fetch("http://localhost:8080/actuator/health/readiness", { signal: AbortSignal.timeout(3000) }); if (r.ok && (await r.json()).status === "UP") return Date.now() - t0; } catch { /* down */ }
    if (Date.now() - t0 > timeoutMs) throw new Error("the API did not become ready");
    await qa.sleep(1000);
  }
}

/** Waits until `fn()` answers truthy; answers it (or throws `what` after the timeout). */
export async function until(fn, what, timeoutMs = 120_000, everyMs = 500) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await qa.sleep(everyMs);
  }
}

/** Finishes a script: prints the verdict and exits 1 on a failure. */
export function finish(t) { const r = t.done(); process.exit(r === "pass" ? 0 : 1); }

/** Adds a ready model of `sample` to the federated fixture (kept in its file); answers { model, version }. */
export async function ensureModel(f, sample, discipline = "architecture") {
  if (f.models?.[sample]) return f.models[sample];
  const m = await qa.modelWith(f.lead, f.project.id, sample, `${sample} ${discipline}`, discipline);
  if (m.version.status !== "ready") throw new Error(`${sample} ended ${m.version.status}`);
  f.models = { ...(f.models ?? {}), [sample]: m };
  await writeFile(path.join(DIR, "rob-fed.json"), JSON.stringify(f));
  return m;
}

/** A BoQ whose run takes long enough to interrupt: S10 (65 MB) alone. Answers { boq, revision }. */
export async function longBoq(f, name, who = f.lead) {
  const m = await ensureModel(f, "S10");
  const boq = await qa.createBoq(who, f.project.id, name, { models: [{ modelId: m.model.id, modelVersionId: m.version.id, discipline: "architecture" }] });
  return { boq, revision: boq.currentRevision };
}
