// QA-S-056 · Every public sample through the stack (IFC2x3, IFC4, IFC4.3).
// Each sample: a fresh project in a Team org, a model, upload, parse, version summary, a BoQ with the org's
// defaults, one run; the run's lines compared with docs/review/baseline/stack/<S>-default (quantity, unit,
// element count per line key, as compare_baseline.py), and the run status with the baseline's.
// Then UI spot checks of the version page of S01, S02, S03, S04, S09, S11, S12.
//   node docs/review/qa/scripts/QA-S-056-public-samples.mjs [S01,S02,...]   (default S01…S12; big ones last)
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-056");
const wanted = (process.argv[2] ?? "S01,S02,S03,S04,S05,S09,S11,S12,S06,S07,S08,S10").split(",");
const UI = ["S01", "S02", "S03", "S04", "S09", "S11", "S12"];
const SCHEMA = { S01: "IFC4", S02: "IFC4", S03: "IFC2X3", S04: "IFC4X3_ADD2", S05: "IFC2X3", S06: "IFC2X3", S07: "IFC4", S08: "IFC4", S09: "IFC4", S10: "IFC2X3", S11: "IFC2X3", S12: "IFC2X3" };

const { owner, org } = await prj.teamOrg("qa-prj-056");
const est = await prj.member(owner, org.id, "qa-prj-056-est", "member");
const results = {};
const pages = [];

for (const sid of wanted) {
  const base = prj.baselineMeta(`${sid}-default`);
  const project = await qa.createProject(owner, org.id, `QA-S-056 ${sid}`);
  await prj.toProject(owner, project.id, est, "estimator");
  const model = await qa.must(est, "POST", `/projects/${project.id}/models`, { name: sid, discipline: "detect" });
  const up = await prj.timedUpload(est, model.id, qa.samplePath(sid), qa.SAMPLE[sid]);
  const v = up.version;
  const r = { parseSeconds: up.parseMs ? Math.round(up.parseMs / 100) / 10 : null, uploadSeconds: Math.round(up.uploadMs / 100) / 10, versionStatus: v?.status, error: v?.error?.code };
  results[sid] = r;
  if (!t.ok(v?.status === "ready", `${sid} parses to ready`, `${v?.status} ${v?.error?.code ?? ""} in ${r.parseSeconds}s`)) continue;
  // IFC4X3_ADD2 is reported as its schema family IFC4X3 (ifcopenshell's identifier): accepted
  t.ok(SCHEMA[sid].startsWith(v.summary?.ifcSchema ?? "?"), `${sid} schema ${SCHEMA[sid]}`, v.summary?.ifcSchema);
  t.ok(!!v.summary?.authoringApp, `${sid} names its authoring tool`, v.summary?.authoringApp);
  r.schema = v.summary?.ifcSchema; r.authoringApp = v.summary?.authoringApp; r.elements = v.summary?.elementCount; r.checks = v.summary?.checks;
  const run = await prj.boqRun(est, project.id, `QA-S-056 ${sid}`);
  r.runStatus = run.run.status; r.runSeconds = Math.round(run.ms / 100) / 10; r.lines = run.lines.length;
  t.ok(run.run.status === base.status, `${sid} run status as baseline (${base.status})`, run.run.status);
  const diffs = prj.diffLines(prj.baselineLines(`${sid}-default`), run.lines);
  r.lineDiffs = diffs.slice(0, 40); r.lineDiffCount = diffs.length;
  t.ok(diffs.length === 0, `${sid} lines equal baseline stack/${sid}-default (${run.lines.length} lines)`, diffs.slice(0, 6).join("; ") || undefined);
  if (UI.includes(sid)) pages.push({ sid, url: `${qa.APP}/${org.slug}/projects/${project.id}/models/${model.id}/versions/${v.id}`, schema: v.summary?.ifcSchema, app: v.summary?.authoringApp });
}

if (pages.length) {
  const browser = await chromium.launch();
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  for (const p of pages) {
    const shown = await prj.open(page, p.url, /IFC/);
    t.ok(/IFC\s?2x3|IFC2X3|IFC\s?4(\.3)?|IFC4X3|IFC4/i.test(shown) && shown.toLowerCase().includes(p.schema.toLowerCase().replace("_add2", "").slice(0, 4)), `${p.sid} version page shows the schema`, p.schema);
    const appShort = (p.app ?? "").split(/[\s(]/)[0];
    t.ok(appShort && shown.includes(appShort), `${p.sid} version page shows the authoring tool`, p.app);
    t.ok(!/something went wrong|application error/i.test(shown), `${p.sid} version page renders without an error state`);
    await qa.shot(page, `QA-S-056-${p.sid}-version`);
    if (p.sid === "S12") results.S12.pageChecks = (shown.match(/check[^.]{0,80}/gi) ?? []).slice(0, 5);
  }
  const problems = ctx.qa.problems();
  t.ok(problems.length === 0, "version pages: no console errors, failed requests or 5xx", problems.slice(0, 5));
  await browser.close();
}
await qa.evidence(`QA-S-056-samples-${wanted.join("-")}`, results);
process.exit(t.done() === "pass" ? 0 : 1);
