// QA-S-157 · File size limit before upload (Free: 50 MB decimal; S10 is 65,078,748 bytes = 65.1 MB).
// Also: the exact boundary over the API, a size declared smaller than the bytes sent, and the client check
// when the org's own limit differs from its plan's (an override).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { member, open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-157");
const owner = await qa.person("qa-plan-size-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Free Size ${qa.RUN}`, "qa-plan-free");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);
const project = await qa.createProject(owner, org.id, "Size project");
// An estimator (Free has one seat: a seat override for this person only).
await qa.setOverrides(org.id, { seats: 2 });
const est = await member(owner, org.id, "qa-plan-size-est", "member", [{ projectId: project.id, role: "estimator" }]);
await qa.setOverrides(org.id, { seats: null });

const S10 = qa.samplePath("S10");
const versionsOf = () => qa.rows(`SELECT v.status, v.size_bytes FROM model_versions v JOIN models m ON m.id = v.model_id WHERE m.project_id = ${qa.quote(project.id)}`);

// UI: drop S10 on Models
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const sent = [];
ctx.on("request", (r) => { if (/:8333\//.test(r.url()) || (/\/models\/[^/]+\/versions$/.test(r.url()) && r.method() === "POST") || (/\/projects\/[^/]+\/models$/.test(r.url()) && r.method() === "POST")) sent.push(`${r.method()} ${r.url().replace(qa.APP, "")}`); });
const page = await open(ctx, `/${org.slug}/projects/${project.id}/models`);
await page.getByTestId("model-drop-input").waitFor({ state: "attached", timeout: 15_000 });
await page.getByTestId("model-drop-input").setInputFiles(S10);
await page.waitForTimeout(3000);
const list = (await page.getByTestId("model-drop-files").innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(/This file is 65\.1 MB; your plan allows files up to 50 MB\./.test(list), "the drop is refused in words: 65.1 MB, up to 50 MB", list);
t.ok(sent.length === 0, "no request went out: no model made, no version registered, no bytes sent", sent);
t.ok(versionsOf().length === 0 && qa.sql(`SELECT count(*) FROM models WHERE project_id = ${qa.quote(project.id)}`) === "0", "no model and no version left awaiting_upload");
await qa.shot(page, "QA-S-157-refused");

// API boundary: exactly 50,000,000 bytes accepted for registration, 50,000,001 refused.
const model = await qa.createModel(owner, project.id, "Boundary");
const at = await qa.call(owner, "POST", `/models/${model.id}/versions`, { fileName: "at-limit.ifc", sizeBytes: 50_000_000 });
t.ok(at.status === 201, "exactly 50,000,000 bytes: the version is registered", at.status);
const over = await qa.call(owner, "POST", `/models/${model.id}/versions`, { fileName: "over.ifc", sizeBytes: 50_000_001 });
t.ok(over.status === 402 && over.body?.details?.limit === "maxModelVersionMb", "50,000,001 bytes: 402 maxModelVersionMb", over.body);
await qa.evidence("QA-S-157-boundary", { at: { status: at.status }, over: over.body });
if (at.status === 201) await qa.call(owner, "DELETE", `/model-versions/${at.body.version.id}`);

// A size declared small, the 65 MB sent anyway: completion must not accept a file over the plan.
const lie = await qa.call(owner, "POST", `/models/${model.id}/versions`, { fileName: "S10.ifc", sizeBytes: 1_000_000 });
let lieOutcome = { registered: lie.status };
if (lie.status === 201) {
  const { readFile } = await import("node:fs/promises");
  const bytes = await readFile(S10);
  const put = await fetch(lie.body.upload.url, { method: lie.body.upload.method, headers: lie.body.upload.headers, body: bytes }).catch((e) => ({ status: String(e) }));
  lieOutcome.put = put.status;
  const done = await qa.call(owner, "POST", `/model-versions/${lie.body.version.id}/complete`, {});
  lieOutcome.complete = { status: done.status, code: done.body?.code, details: done.body?.details };
  const job = qa.rows(`SELECT id, status FROM jobs WHERE subject_id = ${qa.quote(lie.body.version.id)}`);
  lieOutcome.jobs = job;
  for (const [id, st] of job) if (["queued", "running"].includes(st)) await qa.call(owner, "POST", `/jobs/${id}/cancel`);
  lieOutcome.version = qa.sql(`SELECT status || ' ' || coalesce(size_bytes::text,'') FROM model_versions WHERE id = ${qa.quote(lie.body.version.id)}`);
}
await qa.evidence("QA-S-157-declared-small", lieOutcome);
t.ok(typeof lieOutcome.put === "number" && lieOutcome.put >= 400 || (lieOutcome.complete && lieOutcome.complete.status >= 400), "65 MB sent under a 1 MB declaration is refused (by the storage or at complete)", lieOutcome);

// The org's own limit raised by an override: the client should follow the org's entitlements, not the plan's.
await qa.setOverrides(org.id, { maxModelVersionMb: 100 });
const ent = await qa.must(owner, "GET", `/orgs/${org.id}/entitlements`);
const regBig = await qa.call(owner, "POST", `/models/${model.id}/versions`, { fileName: "S10.ifc", sizeBytes: 65_078_748 });
t.ok(ent.limits.maxModelVersionMb === 100 && regBig.status === 201, "with an override of 100 MB the API accepts 65 MB", { limit: ent.limits.maxModelVersionMb, status: regBig.status });
if (regBig.status === 201) await qa.call(owner, "DELETE", `/model-versions/${regBig.body.version.id}`);
sent.length = 0;
await page.reload({ waitUntil: "load" });
await page.getByTestId("model-drop-input").waitFor({ state: "attached", timeout: 15_000 });
// Block the bytes: we only want to see whether the client lets the file through its own check.
await ctx.route(/:8333\//, (route) => route.abort());
await page.getByTestId("model-drop-input").setInputFiles(S10);
await page.waitForTimeout(3000);
const list2 = (await page.getByTestId("model-drop-files").innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(!/your plan allows files up to 50 MB/.test(list2), "with the org's limit raised to 100 MB the browser doesn't refuse 65 MB by the plan's 50", list2);
await qa.shot(page, "QA-S-157-override");
await qa.setOverrides(org.id, { maxModelVersionMb: null });
// clean the model the second drop may have made
for (const [id] of qa.rows(`SELECT v.id FROM model_versions v JOIN models m ON m.id = v.model_id WHERE m.project_id = ${qa.quote(project.id)} AND v.status = 'awaiting_upload'`)) await qa.call(owner, "DELETE", `/model-versions/${id}`);

const probs = problems(ctx).filter((p) => !/8333|ERR_FAILED/.test(p));
t.ok(probs.length === 0, "no console errors", probs);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
