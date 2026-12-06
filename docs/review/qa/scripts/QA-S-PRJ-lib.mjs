// Helpers of the PRJ area's scripts (QA-S-050 … QA-S-068), on top of the shared lib/qa.mjs.
import * as qa from "./lib/qa.mjs";
import { gunzipSync } from "node:zlib";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

/** An owner with a fresh org on `plan` (default team), setup finished; its sample-project parse is cancelled
 *  (the shared engine queue) unless `keepSample`. Answers { owner, org }. */
export async function teamOrg(prefix = "qa-prj", plan = "team", orgName = "QA PRJ Firm", keepSample = false) {
  const owner = await qa.person(`${prefix}-owner`, "PRJ Owner");
  const org = await qa.createOrg(owner, `${orgName} ${qa.RUN}`, prefix);
  if (!keepSample) await qa.cancelSampleParse(owner, org.id);
  await qa.finishSetup(owner, org.id);
  if (plan && plan !== "free") await qa.setPlan(org.id, plan);
  return { owner, org };
}

/** Makes a person and brings them into the org through an invitation they accept (org role, optional projects). */
export async function member(owner, orgId, prefix, orgRole = "member", projects = undefined, name = prefix) {
  const who = await qa.person(prefix, name);
  const inv = await qa.call(owner, "POST", `/orgs/${orgId}/invitations`, { email: who.email, role: orgRole, ...(projects ? { projects } : {}) });
  if (inv.status !== 201) throw new Error(`invite ${who.email} answered ${inv.status}: ${JSON.stringify(inv.body)}`);
  const mail = await qa.waitMail(who.email, /invit/i);
  const link = (mail.body.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []).find((u) => /invit/i.test(u));
  const token = decodeURIComponent(link.split(/[/?=]/).filter(Boolean).pop());
  await qa.must(who, "POST", `/invitations/${token}/accept`);
  return who;
}

/** Adds an org member to a project with a role (as someone with manageMembers). */
export const toProject = (lead, projectId, who, role) => qa.must(lead, "POST", `/projects/${projectId}/members`, { userId: who.id, role });

/** Every line of a run with its trace (as compare_baseline's stack layer reads them). */
export async function linesWithTrace(who, runId) {
  const out = [];
  let cursor;
  for (;;) {
    const page = await qa.must(who, "GET", `/runs/${runId}/lines?include=trace&limit=5000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (Array.isArray(page)) return page;
    out.push(...(page.items ?? []));
    cursor = page.nextCursor;
    if (!cursor) return out;
  }
}

/** key -> [quantity, unit, element count], as compare_baseline.line_rows. */
export function lineRows(lines) {
  const rows = new Map();
  lines.forEach((l, i) => {
    const key = l.key ?? `#${i}`;
    let k = key, n = 1;
    while (rows.has(k)) { n += 1; k = `${key} #${n}`; }
    const elements = Number.isInteger(l.elements) ? l.elements : (l.trace?.elements ?? []).length;
    rows.set(k, [l.quantity, l.unit, elements]);
  });
  return rows;
}

/** The stack (or engine) baseline's lines of a run id (S05-default…). */
export function baselineLines(runId, layer = "stack") {
  const dir = path.join(qa.ROOT, "docs", "review", "baseline", layer, runId);
  const gz = path.join(dir, "lines.json.gz");
  if (existsSync(gz)) return JSON.parse(gunzipSync(readFileSync(gz)).toString("utf8"));
  const plain = path.join(dir, "lines.json");
  if (existsSync(plain)) { const j = JSON.parse(readFileSync(plain, "utf8")); return Array.isArray(j) ? j : j.lines ?? j.items ?? []; }
  return null;
}
export const baselineMeta = (runId, layer = "stack") => JSON.parse(readFileSync(path.join(qa.ROOT, "docs", "review", "baseline", layer, runId, "meta.json"), "utf8"));

/** Differences between a run's lines and a baseline's: [] when equal (tolerance as compare_baseline). */
export function diffLines(baseLines, newLines, rel = 1e-6, abs = 1e-6) {
  const a = lineRows(baseLines), b = lineRows(newLines), out = [];
  const same = (x, y) => (typeof x === "number" && typeof y === "number") ? Math.abs(x - y) <= abs + rel * Math.max(Math.abs(x), Math.abs(y)) : x === y;
  for (const [k, [q1, u1, e1]] of a) {
    if (!b.has(k)) { out.push(`removed ${k} (${q1} ${u1}, ${e1} el.)`); continue; }
    const [q2, u2, e2] = b.get(k);
    const parts = [];
    if (!same(q1, q2)) parts.push(`quantity ${q1} -> ${q2}`);
    if (u1 !== u2) parts.push(`unit ${u1} -> ${u2}`);
    if (e1 !== e2) parts.push(`elements ${e1} -> ${e2}`);
    if (parts.length) out.push(`${k}: ${parts.join(", ")}`);
  }
  for (const [k, [q, u, e]] of b) if (!a.has(k)) out.push(`added ${k} (${q} ${u}, ${e} el.)`);
  return out;
}

/** A BoQ on the project's models (defaults), optional inputs patch, one run to the end. Answers { boq, run, lines, ms }. */
export async function boqRun(who, projectId, name, inputsPatch) {
  const boq = await qa.must(who, "POST", `/projects/${projectId}/boqs`, { name });
  const revId = boq.currentRevision.id;
  if (inputsPatch) await qa.must(who, "PATCH", `/revisions/${revId}`, { inputs: inputsPatch });
  const t0 = Date.now();
  const started = await qa.must(who, "POST", `/revisions/${revId}/runs`);
  const run = await qa.waitRun(who, started.run.id, 2_700_000);
  const ms = Date.now() - t0;
  const lines = run.status === "failed" ? [] : await linesWithTrace(who, run.id);
  return { boq, revId, run, lines, ms };
}

/** Upload + wait, with timings. Answers { version, created, complete, uploadMs, parseMs }. */
export async function timedUpload(who, modelId, filePath, fileName) {
  const t0 = Date.now();
  const up = await qa.uploadVersion(who, modelId, filePath, fileName);
  const t1 = Date.now();
  if (!up.version) return { ...up, uploadMs: t1 - t0 };
  const version = await qa.waitVersion(who, up.version.id, LONG);
  return { ...up, version, uploadMs: t1 - t0, parseMs: Date.now() - t1 };
}

/** Org's preset version id by slug and kind (presets list may be an array). */
export async function presetVid(who, orgId, kind, slug) {
  const list = await qa.must(who, "GET", `/orgs/${orgId}/presets?kind=${kind}`);
  const p = (list.items ?? list).find((x) => x.slug === slug);
  if (!p) return undefined;
  if (p.latestPublishedVersion?.id) return p.latestPublishedVersion.id;
  const vs = await qa.must(who, "GET", `/presets/${p.id}/versions`);
  return (vs.items ?? vs)[0]?.id;
}

/** Opens a page and waits until <main> has rendered content (the app keeps an event stream open: no networkidle). */
export async function open(page, url, re = /\S/, timeout = 30_000) {
  await page.goto(url, { waitUntil: "load" });
  const until = Date.now() + timeout;
  let text = "";
  while (Date.now() < until) {
    text = await page.locator("main").first().innerText().catch(() => "");
    if (re.test(text) && !/^\s*$/.test(text) && !/Loading…?\s*$/.test(text)) break;
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(800);
  return (await page.locator("main").first().innerText().catch(() => text)).replace(/\s+/g, " ");
}

/** The shared engine queue can hold ~100 jobs (every new org's sample parse): waits up to 45 minutes. */
export const LONG = 2_700_000;
export async function modelWith(who, projectId, sample, name = sample, discipline = "architecture") {
  const model = await qa.createModel(who, projectId, name, discipline);
  const up = await qa.uploadVersion(who, model.id, qa.samplePath(sample), qa.SAMPLE[sample] ?? sample);
  if (!up.version) throw new Error(`upload of ${sample} failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  const version = await qa.waitVersion(who, up.version.id, LONG);
  return { model, version };
}

/** Exports a run (xlsx by default) and answers { fileName, path, strings } (every string cell, via openpyxl). */
export async function exportRun(who, runId, body = {}, outName = `run-${runId}`) {
  const { spawnSync } = await import("node:child_process");
  const { writeFile, mkdir } = await import("node:fs/promises");
  const started = await qa.must(who, "POST", `/runs/${runId}/exports`, body);
  const jobId = started.id ?? started.job?.id;
  let job;
  for (const until = Date.now() + LONG; Date.now() < until;) {
    job = (await qa.call(who, "GET", `/jobs/${jobId}`)).body;
    if (job && !["queued", "running"].includes(job.status)) break;
    await qa.sleep(1500);
  }
  const exportId = job?.output?.exportId;
  if (!exportId) throw new Error(`export job ${jobId} ended ${job?.status}: ${JSON.stringify(job?.error)}`);
  const dl = await qa.call(who, "GET", `/exports/${exportId}/download`);
  const loc = dl.headers.get("location");
  const res = await fetch(loc);
  const cd = res.headers.get("content-disposition") ?? decodeURIComponent(new URL(loc).searchParams.get("response-content-disposition") ?? "");
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i) ?? cd.match(/filename="?([^";]+)/i);
  const fileName = m ? decodeURIComponent(m[1]) : null;
  const dir = path.join(qa.ROOT, "docs", "review", "_scratch", "qa-prj");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${outName}${fileName?.match(/\.\w+$/)?.[0] ?? ".xlsx"}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  let strings = [];
  if (file.endsWith(".xlsx")) {
    const py = path.join(qa.ROOT, "engine", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
    const code = "import sys,json,openpyxl\nwb=openpyxl.load_workbook(sys.argv[1],read_only=True)\nout=[]\nfor ws in wb.worksheets:\n  for row in ws.iter_rows(values_only=True):\n    for v in row:\n      if isinstance(v,str): out.append(v)\nsys.stdout.buffer.write(json.dumps(out,ensure_ascii=False).encode('utf-8'))";
    const r = spawnSync(py, ["-I", "-c", code, file], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    strings = r.status === 0 ? JSON.parse(r.stdout) : [`openpyxl failed: ${r.stderr}`];
  }
  return { fileName, file, strings, exportId };
}
