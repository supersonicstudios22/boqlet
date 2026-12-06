// QA-S-065 · Names preview on the version page, and QA-S-066 · Large file S10 (65.1 MB).
// A Team org (Free's limit is 50 MB: a Free org is refused first). An estimator uploads S10 with the Models page's
// file chooser; upload, queue, processing and version-page times are recorded (under load: the engine queue is
// shared). The names preview counts S10's names with the project's dictionaries and changes when the Dutch seed is
// added (never "0 names"). BoQs on S10: the org's defaults (= baseline stack/S10-default) and with the Dutch seed
// (= baseline engine/S10-nl); every line's quantity, unit and element count compared.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-065-066");
const timing = {};
// Free refuses 65 MB
{
  const free = await prj.teamOrg("qa-prj-066free", "free");
  const p = await qa.createProject(free.owner, free.org.id, "Free S10");
  const m = await qa.createModel(free.owner, p.id, "S10");
  const r = await qa.call(free.owner, "POST", `/models/${m.id}/versions`, { fileName: qa.SAMPLE.S10, sizeBytes: 65078748 });
  t.ok(r.status === 402 && /limit|maxModelVersionMb/i.test(JSON.stringify(r.body)), "Free org: a 65 MB version is refused 402 (50 MB limit)", `${r.status} ${r.body?.code} ${r.body?.message ?? ""}`);
}
const { owner, org } = await prj.teamOrg("qa-prj-066");
const est = await prj.member(owner, org.id, "qa-prj-066-est", "member");
const project = await qa.createProject(owner, org.id, `QA-S-066 Schependomlaan ${qa.RUN}`);
await prj.toProject(owner, project.id, est, "estimator");

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
const base = `${qa.APP}/${org.slug}/projects/${project.id}`;
await prj.open(page, `${base}/models`, /\S/);
const t0 = Date.now();
await page.setInputFiles('[data-testid="model-drop-input"]', qa.samplePath("S10"));
const progress = new Set();
let uploaded = false;
for (const until = Date.now() + 600_000; Date.now() < until;) {
  const txt = (await page.locator('[data-testid="model-drop-files"]').innerText().catch(() => "")).replace(/\s+/g, " ");
  const pct = txt.match(/Uploading (\d+) %/);
  if (pct) progress.add(Number(pct[1]));
  if (/Uploaded; processing starts/.test(txt)) { uploaded = true; break; }
  if (/stopped|error/i.test(txt)) break;
  await page.waitForTimeout(150);
}
timing.uploadSeconds = Math.round((Date.now() - t0) / 100) / 10;
t.ok(uploaded, "the 65 MB upload completes from the Models page", `${timing.uploadSeconds} s`);
t.ok(progress.size >= 1, "the upload shows its progress in %", [...progress].slice(0, 12));
await qa.shot(page, "QA-S-066-uploaded");
let model, version;
for (const until = Date.now() + prj.LONG; Date.now() < until;) {
  model = (await qa.must(est, "GET", `/projects/${project.id}/models`))[0];
  version = model && (await qa.must(est, "GET", `/models/${model.id}/versions`))[0];
  if (version && ["ready", "failed"].includes(version.status)) break;
  await qa.sleep(2000);
}
timing.uploadToReadySeconds = Math.round((Date.now() - t0) / 1000);
const job = qa.rows(`SELECT extract(epoch from started_at - created_at)::int, extract(epoch from finished_at - started_at)::int, status FROM jobs WHERE id = ${qa.quote(version.parseJobId)}`)[0];
timing.queueSeconds = Number(job?.[0]); timing.processingSeconds = Number(job?.[1]);
t.ok(version.status === "ready", "S10 parses to ready", `${version.status} ${version.error?.code ?? ""}`);
t.ok(timing.processingSeconds <= 300, "S10's processing within the NFR medium budget (≤ 5 min)", `${timing.processingSeconds} s processing, ${timing.queueSeconds} s queued (under load)`);
t.ok(version.sizeBytes === 65078748, "size stored exactly", version.sizeBytes);
const tv = Date.now();
const vtext = await prj.open(page, `${base}/models/${model.id}/versions/${version.id}`, /IFC2X3|IFC 2x3/i);
timing.versionPageSeconds = Math.round((Date.now() - tv) / 100) / 10;
t.ok(/65(\.1)? MB/.test(vtext), "the version page says the size plainly (65.1 MB)", (vtext.match(/[\d.,]+ ?[MG]B/) ?? [])[0]);
t.ok(/IFC2X3/i.test(vtext), "the version page shows the schema");
await qa.shot(page, "QA-S-066-version", { fullPage: true });

// QA-S-065: names preview with the project's dictionaries, then with the Dutch seed
const sel = async () => {
  await prj.open(page, `${base}/models/${model.id}/versions/${version.id}`, /IFC2X3/i);
  await page.click('[data-testid="load-names"]');
  await page.locator('[data-testid="names-summary"]').waitFor({ timeout: 120_000 });
  return (await page.locator('[data-testid="names-summary"]').innerText()).trim();
};
const before = await sel();
await qa.shot(page, "QA-S-065-names-global", { fullPage: false });
const proj = await qa.must(owner, "GET", `/projects/${project.id}`);
const nl = await prj.presetVid(owner, org.id, "dictionary", "seed-nl");
const globalSeed = await prj.presetVid(owner, org.id, "dictionary", "global-seed");
t.ok(!!nl && !!globalSeed, "the Dutch and global seeds are in the Library", { nl, globalSeed });
const dicts = [...(proj.defaults.dictionaryVersionIds ?? [])];
t.ok(!dicts.includes(nl), "the English org's project doesn't start with the Dutch seed", dicts.length);
await qa.must(owner, "PATCH", `/projects/${project.id}`, { defaults: { ...proj.defaults, dictionaryVersionIds: [...dicts, nl] } });
const after = await sel();
await qa.shot(page, "QA-S-065-names-nl", { fullPage: false });
const num = (s) => (s.match(/(\d[\d,.]*) names, (\d[\d,.]*) not resolved/) ?? []).slice(1).map((x) => Number(x.replace(/[,.]/g, "")));
const [n0, u0] = num(before), [n1, u1] = num(after);
t.ok(n0 > 0 && n1 > 0, "never '0 names' for S10 (A-33)", { before, after });
t.ok(u1 < u0, "adding the Dutch seed resolves more names (D-06)", { before, after });
const apiG = await qa.must(est, "POST", `/model-versions/${version.id}/names`, { dictionaryVersionIds: [globalSeed] });
const apiN = await qa.must(est, "POST", `/model-versions/${version.id}/names`, { dictionaryVersionIds: [globalSeed, nl] });
const unres = (r) => (r.names ?? []).filter((n) => !n.term).length;
t.ok((apiN.names ?? []).length === (apiG.names ?? []).length && unres(apiN) < unres(apiG), "namesInModel: same names, fewer unresolved with the Dutch seed", { names: (apiG.names ?? []).length, global: unres(apiG), nl: unres(apiN) });
const dutch = (apiN.names ?? []).filter((n) => n.term).map((n) => `${n.raw} → ${n.term}`).slice(0, 6);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));

// QA-S-066: BoQs vs baselines (the project's defaults are back to the org's for the first)
await qa.must(owner, "PATCH", `/projects/${project.id}`, { defaults: proj.defaults });
const rd = await prj.boqRun(est, project.id, "S10 default");
timing.runDefaultSeconds = Math.round(rd.ms / 1000);
const bm = prj.baselineMeta("S10-default");
t.ok(rd.run.status === bm.status, "S10 default run status as baseline", `${rd.run.status} vs ${bm.status}`);
const dd = prj.diffLines(prj.baselineLines("S10-default"), rd.lines);
t.ok(dd.length === 0, `S10 default lines equal baseline stack/S10-default (${rd.lines.length} lines)`, dd.slice(0, 10));
const classes = (await qa.must(est, "GET", `/revisions/${rd.revId}`)).inputs.classificationVersionIds;
const rn = await prj.boqRun(est, project.id, "S10 nl", { dictionaryVersionIds: [globalSeed, nl], classificationVersionIds: classes });
timing.runNlSeconds = Math.round(rn.ms / 1000);
const dn = prj.diffLines(prj.baselineLines("S10-nl", "engine"), rn.lines);
t.ok(dn.length === 0, `S10 with the Dutch seed equals baseline engine/S10-nl (${rn.lines.length} lines)`, dn.slice(0, 10));
const qd = (await qa.must(est, "GET", `/runs/${rd.run.id}/questions`)), qn = (await qa.must(est, "GET", `/runs/${rn.run.id}/questions`));
const nq = (x) => (x.items ?? x).length;
t.ok(nq(qn) < nq(qd), "the Dutch seed leaves fewer questions", { default: nq(qd), nl: nq(qn), baselineNl: prj.baselineMeta("S10-nl", "engine").counts.questions });
const warns = await qa.must(est, "GET", `/runs/${rd.run.id}/warnings`);
const w = JSON.stringify(warns);
t.ok(/implausible|storey/i.test(w), "storey/implausible warnings say so (N-104 known limitation)", (warns.items ?? warns).map((x) => x.code ?? x.kind).slice(0, 8));
await browser.close();
await qa.evidence("QA-S-065-066-s10", { timing, uploadProgress: [...progress], names: { before, after, apiGlobal: unres(apiG), apiNl: unres(apiN), total: (apiG.names ?? []).length, dutch }, diffsDefault: dd, diffsNl: dn, questions: { default: nq(qd), nl: nq(qn) } });
console.log("timing", JSON.stringify(timing));
process.exit(t.done() === "pass" ? 0 : 1);
