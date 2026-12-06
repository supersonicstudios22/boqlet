// QA-S-057 · Duplicate upload: same file again reuses the parse.
// S03 (not the org's sample Duplex, so the first parse is a real one) is parsed once; the same bytes again as the
// next version of the same model, and into another project of the org, are new versions (BR-08) that go straight to
// ready without a parse job, reusing the artifacts (same sha256 in the org); the upload is still recorded (audit);
// numbers are not reused; quantities of a BoQ on the copy equal the original's. Also the S05 case: the org's sample
// Duplex is S05, so an S05 upload in the org is ready at once.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-057");
const { owner, org } = await prj.teamOrg("qa-prj-057");
const est = await prj.member(owner, org.id, "qa-prj-057-est", "member");
const p1 = await qa.createProject(owner, org.id, `QA-S-057 A ${qa.RUN}`);
const p2 = await qa.createProject(owner, org.id, `QA-S-057 B ${qa.RUN}`);
for (const p of [p1, p2]) await prj.toProject(owner, p.id, est, "estimator");
const first = await prj.modelWith(est, p1.id, "S03", "Simple scene");
t.ok(first.version.status === "ready" && !!first.version.parseJobId, "S03 v1 parsed by a job", first.version.parseJobId);
const r1 = await prj.boqRun(est, p1.id, "A on v1");

// same model, same bytes
const tA = Date.now();
const again = await qa.uploadVersion(est, first.model.id, qa.samplePath("S03"), qa.SAMPLE.S03);
t.ok(again.complete.status === 200 && again.complete.body.status === "ready", "v2 (same bytes) is ready at complete", `${again.complete.body.status} in ${Date.now() - tA} ms`);
const v2 = await qa.must(est, "GET", `/model-versions/${again.version.id}`);
t.ok(v2.number === 2 && v2.identicalToVersion === 1, "v2 is a new version, identical to v1", { number: v2.number, identical: v2.identicalToVersion });
t.ok(!v2.parseJobId, "no parse job for v2", v2.parseJobId);
t.ok(JSON.stringify(v2.summary) === JSON.stringify(first.version.summary), "v2 has v1's summary");
const art = qa.rows(`SELECT id, artifacts::text FROM model_versions WHERE id IN (${qa.quote(first.version.id)}, ${qa.quote(v2.id)})`);
t.ok(art.length === 2 && art[0][1] === art[1][1], "v2 reuses v1's parse artifacts");

// another project of the org
const m2 = await qa.createModel(est, p2.id, "Copy elsewhere");
const other = await qa.uploadVersion(est, m2.id, qa.samplePath("S03"), "copy-of-S03.ifc");
t.ok(other.complete.body.status === "ready", "the same file in another project is ready at complete", other.complete.body.status);
const ov = await qa.must(est, "GET", `/model-versions/${other.version.id}`);
t.ok(ov.number === 1 && !ov.identicalToVersion, "it is v1 of its own model (no 'identical to' across models)", { number: ov.number, identical: ov.identicalToVersion });
const r2 = await prj.boqRun(est, p2.id, "B on the copy");
const d = prj.diffLines(r1.lines, r2.lines);
t.ok(d.length === 0 && r1.lines.length > 0, "the copy's BoQ equals the original's quantities", d.slice(0, 5));
t.ok(r2.run.id !== r1.run.id, "a fresh run (numbers are computed, not reused)");

// the upload is still recorded
const ev = qa.rows(`SELECT action, entity_id FROM audit_events WHERE entity_id IN (${qa.quote(v2.id)}, ${qa.quote(ov.id)}) ORDER BY created_at`);
t.ok(ev.filter((e) => e[1] === v2.id).length >= 1 && ev.filter((e) => e[1] === ov.id).length >= 1, "each duplicate upload is audited", ev);
const usage = qa.rows(`SELECT kind, duration_ms FROM usage_events WHERE project_id IN (${qa.quote(p1.id)}, ${qa.quote(p2.id)}) AND kind = 'parse'`);
t.ok(usage.length === 1, "only the real parse wrote a parse usage event (duplicates cost no minutes)", usage);

// deleting v1 and uploading again: v3, artifacts still available from v2
await qa.call(est, "DELETE", `/model-versions/${first.version.id}`).then((r) => t.ok([204, 409].includes(r.status), "v1 deleted (or kept in use)", r.status));
const third = await qa.uploadVersion(est, first.model.id, qa.samplePath("S03"), qa.SAMPLE.S03);
const v3 = await qa.must(est, "GET", `/model-versions/${third.version.id}`);
t.ok(v3.number === 3 && v3.status === "ready", "the next is v3 (numbers not reused), ready from the org's parse", { number: v3.number, status: v3.status, identical: v3.identicalToVersion });

// S05: the org's sample is the Duplex, so S05 is ready at once in this org
const m5 = await qa.createModel(est, p1.id, "Duplex");
const s05 = await qa.uploadVersion(est, m5.id, qa.samplePath("S05"), qa.SAMPLE.S05);
t.ok(s05.complete.body.status === "ready", "S05 is ready at once (the org's sample Duplex parsed the same bytes)", s05.complete.body.status);

// UI: the model page shows "identical to v1"
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
const text = await prj.open(page, `${qa.APP}/${org.slug}/projects/${p1.id}/models/${first.model.id}`, /v2/);
t.ok(/identical|same file|same as v1/i.test(text), "the model page says v2 is the same file as v1", (text.match(/[^.]*(identical|same)[^.]*/i) ?? [])[0]);
await qa.shot(page, "QA-S-057-identical", { fullPage: true });
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-057-duplicate", { v2: { number: v2.number, identical: v2.identicalToVersion, job: v2.parseJobId }, other: { number: ov.number }, audit: ev, usage, v3: { number: v3.number, identical: v3.identicalToVersion } });
process.exit(t.done() === "pass" ? 0 : 1);
