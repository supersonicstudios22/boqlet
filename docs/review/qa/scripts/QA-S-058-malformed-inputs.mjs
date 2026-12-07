// QA-S-058 · Malformed and wrong inputs: S13, S14, E01–E05, E08, E09, E11–E16.
// Each file is uploaded over the API as a new model's version (and E01, E05 through the drop zone's file input);
// each outcome is checked: accepted and parsed, or refused/failed with a code and a reason, never a 500. Every
// failed version keeps its number, says why and what to do, offers another file or removal, is audited
// model_version.failed, shows in "Needs you"; dismissing takes it off.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-058");
const { owner, org } = await prj.teamOrg("qa-prj-058");
const est = await prj.member(owner, org.id, "qa-prj-058-est", "member");
const project = await qa.createProject(owner, org.id, `QA-S-058 ${qa.RUN}`);
await prj.toProject(owner, project.id, est, "estimator");

const INPUTS = [
  ["S13", "S13", ["failed:truncated_file"]],
  ["S14", "S14", ["failed:not_ifc", "refused"]],
  ["E01", "E01-S01.ifczip", ["ready"]],
  ["E02", "E02-empty.ifc", ["refused", "failed"]],
  ["E03", "E03-S01-as-txt.txt", ["refused", "ready", "failed"]],
  ["E04", "E04-S14-as-ifczip.ifczip", ["refused", "failed"]],
  ["E05", "E05-two-ifcs.ifczip", ["refused", "failed"]],
  ["E08", "E08-zip-renamed.ifc", ["refused", "failed", "ready"]],
  ["E09", "E09-S01-corrupted.ifc", ["failed", "ready"]],
  // BUG-121, BUG-131: a line the reader leaves out fails the version; text that only looks like one does not.
  ["E11", "E11-S01-unreferenced-line.ifc", ["failed:corrupt_file"]],
  ["E12", "E12-S01-stray-bytes.ifc", ["ready"]],
  ["E13", "E13-S01-unknown-class.ifc", ["failed:corrupt_file"]],
  ["E14", "E14-S01-unclosed-line.ifc", ["failed:corrupt_file"]],
  ["E15", "E15-S01-instance-in-text.ifc", ["ready"]],
  ["E16", "E16-S01-name-used-twice.ifc", ["failed:corrupt_file"]],
];
const out = {};
for (const [id, file, allowed] of INPUTS) {
  const model = await qa.must(est, "POST", `/projects/${project.id}/models`, { name: `QA058 ${id}`, discipline: "architecture" });
  const up = await qa.uploadVersion(est, model.id, qa.samplePath(file), qa.SAMPLE[id] ?? file);
  const r = { created: up.created.status, createdBody: up.created.status >= 300 ? up.created.body : undefined, put: up.put, complete: up.complete?.status, completeBody: up.complete?.status >= 300 ? up.complete.body : undefined };
  let v = up.version ? await qa.waitVersion(est, up.version.id, prj.LONG) : null;
  r.status = v?.status; r.error = v?.error; r.number = v?.number; r.versionId = v?.id; r.modelId = model.id; r.jobId = v?.parseJobId;
  const outcome = v?.status === "ready" ? "ready" : v?.status === "failed" ? `failed:${v.error?.code}` : (r.created >= 400 || r.complete >= 400) ? "refused" : `other:${v?.status}`;
  r.outcome = outcome;
  out[id] = r;
  const fine = allowed.some((a) => outcome === a || outcome.startsWith(`${a}:`) || (a === "failed" && outcome.startsWith("failed:")));
  t.ok(fine, `${id}: ${allowed.join(" | ")}`, `${outcome} ${r.error?.message ?? r.createdBody?.message ?? r.completeBody?.message ?? ""}`.slice(0, 240));
  t.ok(![r.created, r.complete].some((s) => s >= 500), `${id}: never a 5xx`, [r.created, r.complete]);
  if (outcome.startsWith("failed")) {
    t.ok(!!r.error?.message && r.error.message.length > 20, `${id}: the failure says why`, r.error?.message);
    t.ok(r.number === 1, `${id}: the failed version keeps its number`, r.number);
  }
  if (outcome === "refused") t.ok(!!(r.createdBody?.message ?? r.completeBody?.message), `${id}: the refusal says why`, r.createdBody ?? r.completeBody);
}
const e13 = out.E13.error ?? {};
t.ok(/#44 IFCNOSUCHCLASS \(line [\d,.]+\)/.test(e13.message ?? "") && e13.details?.leftOut === 1 && e13.details?.entity === 44 && e13.details?.entityType === "IFCNOSUCHCLASS" && e13.details?.line > 0,
  "E13 (BUG-131): the failure names the line left out, with leftOut, entity and entityType in details", e13);
t.ok(out.E14.error?.details?.leftOut === 88 && out.E16.error?.details?.entity === 43, "E14 counts the 88 lines lost, E16 names the second #43", [out.E14.error?.details, out.E16.error?.details]);
const s13 = out.S13;
t.ok(/line [\d,.]+/.test(s13.error?.message ?? "") && /byte [\d,.]+/.test(s13.error?.message ?? ""), "S13: truncated_file names its line and byte (A-32)", s13.error?.message);
if (out.E01.status === "ready") {
  const v = await qa.must(est, "GET", `/model-versions/${out.E01.versionId}`);
  t.ok(v.summary?.ifcSchema === "IFC4" && v.summary?.elementCount >= 2, "E01 (.ifczip) parses like S01", { schema: v.summary?.ifcSchema, elements: v.summary?.elementCount });
}

// audit and "Needs you"
const failed = Object.entries(out).filter(([, r]) => r.status === "failed");
const audit = await qa.must(owner, "GET", `/projects/${project.id}/audit?action=model_version.failed&limit=100`);
const auditIds = new Set((audit.items ?? audit).map((a) => a.entityId ?? a.subject?.id));
t.ok(failed.every(([, r]) => auditIds.has(r.versionId)), "every failed version audited model_version.failed", { failed: failed.length, audited: (audit.items ?? audit).length });
const att = await qa.must(est, "GET", `/orgs/${org.id}/attention`);
const attJobs = new Set(att.map((a) => a.jobId ?? a.job?.id ?? a.subjectId ?? a.id));
const attText = JSON.stringify(att);
const shown = ([, r]) => (r.jobId && attText.includes(r.jobId)) || attText.includes(r.versionId);
const withJob = failed.filter(([, r]) => r.jobId), noJob = failed.filter(([, r]) => !r.jobId);
t.ok(withJob.every(shown), "every failed parse (with a parse job) shows in Needs you", { failed: withJob.map(([k]) => k), items: att.length });
// S14, E04, E08 fail at `complete` (the header sniff), before any parse job: the plan says every failure shows there
t.ok(noJob.every(shown), "a version that failed at complete (no parse job) shows in Needs you too", { failed: noJob.map(([k]) => k), shown: noJob.filter(shown).map(([k]) => k) });
const first = withJob[0]?.[1];
if (first) {
  const d = await qa.call(est, "POST", `/jobs/${first.jobId}/dismiss`);
  t.ok(d.status === 204, "dismissing a failed parse: 204", d.status);
  const att2 = JSON.stringify(await qa.must(est, "GET", `/orgs/${org.id}/attention`));
  t.ok(!att2.includes(first.jobId), "the dismissed one leaves Needs you");
  const d2 = await qa.call(owner, "POST", `/jobs/${withJob[1][1].jobId}/dismiss`);   // fixed: failed[1] was S14, which has no job
  t.ok(d2.status === 404, "someone else dismissing it: 404", d2.status);
}

// UI: the failed version page (S13, E09) says why and what to do, offers another file or removal
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
for (const id of ["S13", "E09", "S14", "E05"]) {
  const r = out[id];
  if (r.status !== "failed") continue;
  const text = await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/models/${r.modelId}/versions/${r.versionId}`, /\S/);
  const err = (await page.locator('[data-testid="version-error"]').innerText().catch(() => "")).trim();
  const hint = (await page.locator('[data-testid="version-error-hint"]').innerText().catch(() => "")).trim();
  t.ok(err.length > 10, `${id} page: says why`, err);
  if (id === "S13") t.ok(/line [\d,.]+/.test(text) && /byte [\d,.]+/.test(text), "S13 page: names the line and byte where the file stops (A-32)", err);
  if (id === "E09") t.ok(/line [\d,.]+|#\d+/i.test(err), "E09 page: the reason names the damaged line (the plan: \"fails with a reason naming the line\")", err);
  if (id === "E05") t.ok(/one|two|several|more than|archive|zip/i.test(err), "E05 page: says the archive must hold one IFC file (not \"not an IFC file\")", err);
  t.ok(hint.length > 10 || /export|upload|again/i.test(text), `${id} page: says what to do`, hint || text.slice(0, 160));
  const actions = (await page.locator('[data-testid="failed-actions"]').innerText().catch(() => "")).replace(/\s+/g, " ");
  t.ok(/upload|another|new version/i.test(actions) && /remove|delete/i.test(actions), `${id} page: offers another file and removal`, actions);
  const raw = text.match(/\b[a-z]+_[a-z_]+\b/g) ?? [];
  t.ok(raw.length === 0, `${id} page: no raw error codes`, raw.slice(0, 4));
  await qa.shot(page, `QA-S-058-${id}-failed`, { fullPage: true });
}
// models list: failed attempts shown
await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/models`, /QA058/);
await qa.shot(page, "QA-S-058-models", { fullPage: true });
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-058-malformed", out);
process.exit(t.done() === "pass" ? 0 : 1);
