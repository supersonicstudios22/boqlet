// SHEET area fixture (QA-PLAN Area 6): an org on Team, a project, S05 (Duplex) uploaded and a BoQ "Sheet A" with
// a finished run. Imported by the QA-S-105…119/218 scripts. Self-contained: every call makes its own data, unless
// QA_SHEET_REUSE=1 is set, which reuses the fixture the last call wrote (in the OS temp folder, qa-sheet-fixtures/)
// while its owner can still sign in (saves a Duplex parse and run on the shared worker queue).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";

// Kept outside the repository: it holds session cookies.
const FIXTURE_DIR = path.join(os.tmpdir(), "qa-sheet-fixtures");
const save = async (key, f) => { await mkdir(FIXTURE_DIR, { recursive: true }); await writeFile(path.join(FIXTURE_DIR, `${key}.json`), JSON.stringify(f)); };

let made = 0;

/** Signs a fixture's person in again (their cookie from an earlier process is stale after another sign-in). */
export async function resign(p) { return { ...p, ...(await qa.signIn(p.email)) }; }

/** Keeps a reused fixture person's session while it still works (parallel scripts then share it); signs in again on 401. */
async function keepOrResign(p) {
  const me = await qa.call(p, "GET", "/me");
  return me.status === 200 ? p : resign(p);
}

/**
 * { owner, est, est2, viewer, org, project, model, version, boq, revision, run } — the people signed in.
 * opts.sample (default S05), opts.name (default "Sheet A"), opts.reuse (default from QA_SHEET_REUSE),
 * opts.key (the fixture file's name, default "QA-SHEET-fixture"), opts.orgName, opts.settings (an org settings patch,
 * e.g. { numberFormat: { decimal: ",", thousands: "." }, defaultLanguage: "sr" }), opts.classification (default
 * the example code list acme-cost-codes; null for none).
 */
export async function sheetFixture(opts = {}) {
  const reuse = opts.reuse ?? process.env.QA_SHEET_REUSE === "1";
  if (reuse) {
    try {
      const f = JSON.parse(await readFile(path.join(FIXTURE_DIR, `${opts.key ?? "QA-SHEET-fixture"}.json`), "utf8"));
      let changed = false;
      for (const k of ["owner", "est", "est2", "viewer"]) { const p = await keepOrResign(f[k]); changed ||= p !== f[k]; f[k] = p; }
      f.boq = await qa.must(f.owner, "GET", `/boqs/${f.boq.id}`);
      if (changed) await save(opts.key ?? "QA-SHEET-fixture", f);
      return f;
    } catch (e) { console.log(`(fixture reuse failed: ${e.message}; making a new one)`); }
  }
  // A second fixture made by the same process needs its own addresses and org slug (qa.person and qa.createOrg build them from the prefix and the run).
  const n = made++ ? `-${made}` : "";
  const owner = await qa.person(`qa-sheet-lead${n}`, "Sheet Lead");
  const org = await qa.createOrg(owner, opts.orgName ?? "QA Sheet Firm", `qa-sheet${n}`);
  await qa.finishSetup(owner, org.id);
  await qa.setPlan(org.id, "team");
  // The plan's `qa-sheet` writes numbers as 1,234.56 (a new org's default thousands mark is U+202F).
  await qa.must(owner, "PATCH", `/orgs/${org.id}`, { settings: opts.settings ?? { numberFormat: { decimal: ".", thousands: "," } } });
  const project = await qa.createProject(owner, org.id, `P-sheet ${qa.RUN}`);
  const est = await addMember(owner, org, project, `qa-sheet-est${n}`, "Estimator One", "estimator");
  const est2 = await addMember(owner, org, project, `qa-sheet-est2${n}`, "Estimator Two", "estimator");
  const viewer = await addMember(owner, org, project, `qa-sheet-viewer${n}`, "Sheet Viewer", "viewer");
  const { model, version } = await qa.modelWith(owner, project.id, opts.sample ?? "S05", "Duplex A");
  if (version.status !== "ready") throw new Error(`S05 version ended ${version.status}`);
  const cls = opts.classification === null ? null : await qa.presetVersion(owner, org.id, "classification", opts.classification ?? "acme-cost-codes");
  const boq = await qa.createBoq(owner, project.id, opts.name ?? "Sheet A", {
    models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }],
    ...(cls ? { classificationVersionIds: [cls] } : {}),
  });
  const revision = boq.currentRevision ?? boq.workingRevision ?? (await qa.must(owner, "GET", `/boqs/${boq.id}/revisions`))[0];
  const start = await qa.generateRun(owner, revision.id);
  const run = await qa.waitRun(owner, (start.run ?? start).id);
  const f = { owner, est, est2, viewer, org, project, model, version, boq: await qa.must(owner, "GET", `/boqs/${boq.id}`), revision, run };
  await save(opts.key ?? "QA-SHEET-fixture", f);
  return f;
}

/** Makes an account and puts it on the org and project through an accepted invitation. */
export async function addMember(owner, org, project, prefix, name, projectRole, orgRole = "member") {
  const p = await qa.person(prefix, name);
  const inv = await qa.invite(owner, org.id, p.email, { role: orgRole, projects: [{ projectId: project.id, role: projectRole }] });
  if (inv.status >= 300) throw new Error(`invite ${p.email}: ${inv.status} ${JSON.stringify(inv.body)}`);
  const token = inv.body?.token ?? null;
  if (token) await qa.must(p, "POST", `/invitations/${token}/accept`, {});
  else {
    const mail = await qa.waitMail(p.email, /invit/i);
    const link = qa.linkIn(mail);
    const t = new URL(link).searchParams.get("token") ?? link.split("/").pop();
    const r = await qa.call(p, "POST", `/invitations/${encodeURIComponent(t)}/accept`, {});
    if (r.status >= 300) throw new Error(`accept ${p.email}: ${r.status} ${JSON.stringify(r.body)}`);
  }
  return p;
}

/** The sheet's URL of a BoQ. */
export const sheetUrl = (f, boq = f.boq) => `${qa.APP}/${f.org.slug}/projects/${boq.projectId ?? f.project.id}/boqs/${boq.id}`;

/** The latest run of a BoQ's working revision. */
export async function latestRun(who, boqId) {
  const boq = await qa.must(who, "GET", `/boqs/${boqId}`);
  const revs = await qa.must(who, "GET", `/boqs/${boqId}/revisions`);
  const rev = revs.find((r) => r.status === "draft") ?? revs[0];
  const runs = await qa.must(who, "GET", `/revisions/${rev.id}/runs`);
  return { boq, rev, run: runs[0] };
}

/** Generates on the BoQ's working revision and waits for the run. */
export async function regenerate(who, boqId) {
  const { rev } = await latestRun(who, boqId);
  const start = await qa.generateRun(who, rev.id);
  return qa.waitRun(who, (start.run ?? start).id);
}

/** A further BoQ in the fixture's project with the same inputs as "Sheet A", generated (the parse is reused). */
export async function newBoq(f, name, who = f.owner) {
  const inputs = { ...(f.boq.currentRevision?.inputs ?? {}) };
  const boq = await qa.createBoq(who, f.project.id, `${name} ${qa.RUN}`, {
    models: inputs.models.map(({ modelId, modelVersionId, discipline }) => ({ modelId, modelVersionId, discipline })),
    classificationVersionIds: inputs.classificationVersionIds,
  });
  const rev = boq.currentRevision ?? (await qa.must(who, "GET", `/boqs/${boq.id}/revisions`))[0];
  const start = await qa.generateRun(who, rev.id);
  const run = await qa.waitRun(who, (start.run ?? start).id);
  return { boq: await qa.must(who, "GET", `/boqs/${boq.id}`), revision: rev, run };
}

/**
 * A further project in the fixture's org (for decisions, which are project-wide): S05 uploaded again, the same people
 * on it (est, est2 estimators, viewer), a BoQ generated. Answers { project, model, version, boq, revision, run }.
 */
export async function newProject(f, name, sample = "S05") {
  const project = await qa.createProject(f.owner, f.org.id, `${name} ${qa.RUN}`);
  for (const [p, role] of [[f.est, "estimator"], [f.est2, "estimator"], [f.viewer, "viewer"]]) {
    await qa.must(f.owner, "POST", `/projects/${project.id}/members`, { userId: p.id, role });
  }
  const { model, version } = await qa.modelWith(f.owner, project.id, sample, `${sample} model`);
  const cls = await qa.presetVersion(f.owner, f.org.id, "classification", "acme-cost-codes");
  const boq = await qa.createBoq(f.owner, project.id, name, { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }], classificationVersionIds: [cls] });
  const revision = boq.currentRevision;
  const start = await qa.generateRun(f.owner, revision.id);
  const run = await qa.waitRun(f.owner, (start.run ?? start).id);
  return { project, model, version, boq: await qa.must(f.owner, "GET", `/boqs/${boq.id}`), revision, run };
}

/**
 * A large run the way the e2e harness makes one (`/_test/runs/{id}/inflate`, SuiteSupport.java; review B-07), done
 * from outside because the harness isn't on the local stack: the run's stored result is read from the object storage,
 * its lines repeated to `lines` (each copy's key gets `#n`), stored under a new key; the run's index rows are
 * deleted and `indexed_at` cleared, so the API indexes it again on the first read (RunIndex.ensure). Only on a run
 * of the QA's own org. Answers the run's new line count.
 */
export async function inflateRun(runId, lines) {
  const key = qa.sql(`SELECT result_key FROM runs WHERE id = ${qa.quote(runId)}`);
  if (!key) throw new Error(`run ${runId} has no result`);
  const target = `${key}.inflated-${lines}`;
  const { spawnSync } = await import("node:child_process");
  const py = spawnSync(path.join(qa.ROOT, "engine", ".venv", "Scripts", "python.exe"), ["-I", "-c", `
import gzip, json, sys, boto3
src, dst, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
s3 = boto3.client("s3", endpoint_url="http://localhost:8333", aws_access_key_id="boqlet-local", aws_secret_access_key="boqlet-local-only-secret", region_name="us-east-1")
result = json.loads(gzip.decompress(s3.get_object(Bucket="boqlet-local", Key=src)["Body"].read()))
source = result["lines"]
out = []
i = 0
while len(out) < n:
    line = json.loads(json.dumps(source[i % len(source)]))
    if i >= len(source): line["key"] = line["key"] + "#" + str(i)
    out.append(line); i += 1
result["lines"] = out
if isinstance(result.get("stats"), dict): result["stats"]["lines"] = len(out)
s3.put_object(Bucket="boqlet-local", Key=dst, Body=gzip.compress(json.dumps(result).encode()), ContentType="application/gzip")
print(len(out))
`, key, target, String(lines)], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (py.status !== 0) throw new Error(`inflate: ${py.stderr.slice(-400)}`);
  qa.sql(`BEGIN;
    DELETE FROM run_line_elements WHERE run_id = ${qa.quote(runId)};
    DELETE FROM run_lines WHERE run_id = ${qa.quote(runId)};
    DELETE FROM run_questions WHERE run_id = ${qa.quote(runId)};
    DELETE FROM run_warnings WHERE run_id = ${qa.quote(runId)};
    DELETE FROM run_log_entries WHERE run_id = ${qa.quote(runId)};
    UPDATE runs SET result_key = ${qa.quote(target)}, indexed_at = NULL,
      stats = jsonb_set(coalesce(stats, '{}'::jsonb), '{lines}', to_jsonb(${Number(lines)}::int)) WHERE id = ${qa.quote(runId)};
    COMMIT;`);
  return Number(py.stdout.trim());
}
