// QA-S-158 · Processing minutes exhausted (BR-61): parse, run and preview refused 402 before the job (and the parse
// before the upload, TF-076); reading, exporting, answering and the share page keep working.
// No real engine time is burnt for the limit: the used minutes are set by an override and one usage row.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { open, problems } from "./QA-S-ORG-lib.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-158");
const q = qa.quote;
const owner = await qa.person("qa-plan-min-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Team Minutes ${qa.RUN}`, "qa-plan-team");
await qa.cancelSampleParse(owner, org.id);
await qa.setPlan(org.id, "team");
await qa.finishSetup(owner, org.id);
const project = await qa.createProject(owner, org.id, "Minutes project");
const est = await qa.person("qa-plan-min-est", "QA Plan Estimator");
await run.join(owner, org.id, est, "member", [{ projectId: project.id, role: "estimator" }]);

// Before the wall: one S01 parse and one run (small; the shared engine queue).
const { model, version } = await run.modelWith(est, project.id, "S01", "Wall");
const boq = await qa.createBoq(est, project.id, "Minutes BoQ", { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
const r1 = await run.generateAndWait(est, boq.currentRevision.id);
t.ok(["complete", "needs_input"].includes(r1.status), "before the wall: S01 parsed and a run finished", r1.status);
const qs = await run.questions(est, r1.id);
const share = await qa.must(owner, "POST", `/boqs/${boq.id}/share-links`, { mode: "pinned", revisionId: boq.currentRevision.id, include: { lineDetail: true, excel: true } });
share.token = share.url.split("/s/")[1];
// A second version registered and its bytes sent while there was room (completed after the wall).
const model2 = await qa.createModel(est, project.id, "Late");
const pre = await qa.uploadVersion(est, model2.id, qa.samplePath("S01"), "late.ifc").catch((e) => ({ error: String(e) }));
// uploadVersion completes too; register a third one without completing, for the after-the-wall complete.
const { readFile } = await import("node:fs/promises");
// Other bytes than S01 (a same-hash file is ready at once without a parse).
const bytes = new Uint8Array(await readFile(await run.freshCopy("S01")));
const reg = await qa.must(est, "POST", `/models/${model2.id}/versions`, { fileName: "pending.ifc", sizeBytes: bytes.byteLength });
await fetch(reg.upload.url, { method: reg.upload.method, headers: reg.upload.headers, body: new Blob([bytes]) });
if (pre.version) await qa.waitVersion(est, pre.version.id, 1_800_000);

const used = Number(qa.sql(`SELECT coalesce(sum(duration_ms),0) FROM usage_events WHERE org_id = ${q(org.id)} AND at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`));
// The org's used minutes are set by moving the duration of its first usage event (job_id is unique per event).
const firstEvent = qa.sql(`SELECT id FROM usage_events WHERE org_id = ${q(org.id)} ORDER BY at LIMIT 1`);
const pad = (ms) => qa.sql(`UPDATE usage_events SET duration_ms = duration_ms + ${ms} WHERE id = ${q(firstEvent)}`);

// Boundary with a 1-minute override: just under → allowed; exactly 1 of 1 → refused.
await qa.setOverrides(org.id, { processingMinutesPerMonth: 1 });
pad(59_999 - used);
const under = await qa.call(est, "POST", `/models/${model2.id}/versions`, { fileName: "under.ifc", sizeBytes: bytes.byteLength });
t.ok(under.status === 201, "59,999 ms used of 1 minute: an upload is still registered", { used: 59_999, status: under.status, body: under.body?.code });
pad(1);
const at = await qa.call(est, "POST", `/models/${model2.id}/versions`, { fileName: "at.ifc", sizeBytes: bytes.byteLength });
t.ok(at.status === 402 && at.body?.details?.limit === "processingMinutesPerMonth" && Number(at.body?.details?.current) === 1 && Number(at.body?.details?.max) === 1,
  "exactly 1 of 1 minute used: the upload is refused before the bytes (402 processingMinutesPerMonth, 1 of 1)", at.body);

// The scenario's override: 0 minutes.
await qa.setOverrides(org.id, { processingMinutesPerMonth: 0 });
const ent = await qa.must(owner, "GET", `/orgs/${org.id}/entitlements`);
t.ok(ent.limits.processingMinutesPerMonth === 0, "the override reads 0 in the entitlements", ent.limits.processingMinutesPerMonth);
const jobsBefore = Number(qa.sql(`SELECT count(*) FROM jobs WHERE org_id = ${q(org.id)}`));
const up = await qa.call(est, "POST", `/models/${model2.id}/versions`, { fileName: "zero.ifc", sizeBytes: bytes.byteLength });
t.ok(up.status === 402 && up.body?.details?.limit === "processingMinutesPerMonth", "upload: 402 before any bytes (TF-076)", up.body);
const comp = await qa.call(est, "POST", `/model-versions/${reg.version.id}/complete`, {});
const regState = qa.sql(`SELECT status FROM model_versions WHERE id = ${q(reg.version.id)}`);
const regJobs = qa.rows(`SELECT status FROM jobs WHERE subject_id = ${q(reg.version.id)}`);
t.ok(comp.status === 402 && regJobs.length === 0, "completing an upload (new bytes) sent before the wall: 402, no parse queued", { status: comp.status, code: comp.body?.code, version: regState, jobs: regJobs });
t.ok(comp.status !== 402 || ["awaiting_upload", "failed"].includes(regState), "the refused version is left in a state the person can act on (retry later)", regState);
const gen = await qa.call(est, "POST", `/revisions/${boq.currentRevision.id}/runs`);
t.ok(gen.status === 402 && gen.body?.details?.limit === "processingMinutesPerMonth", "Generate: 402", gen.body);
const rules = await qa.must(owner, "GET", `/orgs/${org.id}/presets?kind=rule_set`);
const rs = (rules.items ?? rules)[0];
const prev = await qa.call(owner, "POST", `/presets/${rs.id}/preview`, { draft: false, presetVersionId: rs.latestPublishedVersion?.id, modelVersionIds: [version.id] });
t.ok(prev.status === 402 && prev.body?.details?.limit === "processingMinutesPerMonth", "preview a preset: 402", { status: prev.status, body: prev.body });
const retry = await qa.call(est, "POST", `/model-versions/${version.id}/retry`);
t.ok(retry.status === 402 || retry.status === 409, "retrying a parse is refused too (402, or 409 for a version that didn't fail)", { status: retry.status, code: retry.body?.code });
const jobsAfter = Number(qa.sql(`SELECT count(*) FROM jobs WHERE org_id = ${q(org.id)}`));
t.ok(jobsAfter === jobsBefore, "no job was queued by the refused actions", { jobsBefore, jobsAfter });

// What keeps working
const lines = await qa.call(est, "GET", `/runs/${r1.id}/lines`);
t.ok(lines.status === 200 && (lines.body.items ?? []).length > 0, "reading lines works", { status: lines.status, n: lines.body?.items?.length });
const exp = await qa.call(est, "POST", `/runs/${r1.id}/exports`, { format: "xlsx" });
let expJob = null;
if (exp.status === 202) {
  const jobId = exp.body.jobId ?? exp.body.job?.id ?? exp.body.id;
  for (let i = 0; i < 600; i++) { expJob = (await qa.call(est, "GET", `/jobs/${jobId}`)).body; if (!["queued", "running"].includes(expJob?.status)) break; await qa.sleep(1000); }
}
t.ok(exp.status === 202 && expJob?.status === "succeeded", "exporting Excel works (not metered)", { status: exp.status, job: expJob?.status });
let ans = { status: "no questions" };
if (qs.length) {
  ans = await qa.call(est, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: qs[0].id, kind: qs[0].kind, answer: run.answerFor(qs[0]) }] });
}
t.ok(ans.status === 200, "answering a question works", { status: ans.status, code: ans.body?.code, questions: qs.length });
const pub = await qa.call(null, "GET", `/public/shares/${share.token}`);
t.ok(pub.status === 200, "the share page's data loads", pub.status);

// UI: Generate shows the limit dialog; the share page opens.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await open(ctx, `/${org.slug}/projects/${project.id}/boqs/${boq.id}`);
const genBtn = page.getByRole("button", { name: /^generate|regenerate|run again/i }).first();
let dialogText = "";
if (await genBtn.count()) {
  await genBtn.click().catch(() => {});
  const d = page.getByTestId("limit-dialog");
  if (await d.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)) dialogText = (await d.innerText()).replace(/\s+/g, " ");
}
t.ok(/Processing minutes this month/.test(dialogText) && /Ask your organisation's owner/.test(dialogText), "Generate in the UI: the limit dialog names processing minutes and tells the estimator to ask the owner", dialogText || "(no Generate button or no dialog)");
await qa.shot(page, "QA-S-158-generate-dialog");
const pctx = await browser.newContext();
const ppage = await pctx.newPage();
await ppage.goto(`${qa.APP}/s/${share.token}`, { waitUntil: "load" });
await ppage.waitForTimeout(2000);
const ptext = (await ppage.locator("body").innerText()).slice(0, 300).replace(/\s+/g, " ");
t.ok(/Minutes BoQ|Minutes project/.test(ptext), "the public share page opens", ptext);
await qa.shot(ppage, "QA-S-158-share");
const probs = problems(ctx).filter((p) => !/402/.test(p));
t.ok(probs.length === 0, "no console errors other than the deliberate 402", probs);
await browser.close();
await qa.setOverrides(org.id, { processingMinutesPerMonth: null });
await qa.evidence("QA-S-158", { upload: up.body, complete: { status: comp.status, body: comp.body, version: regState }, generate: gen.body, preview: prev.body, retry: { status: retry.status, body: retry.body } });
process.exit(t.done() === "pass" ? 0 : 1);
