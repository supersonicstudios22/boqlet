// QA-S-132 · New model version under a working BoQ (FL-3), then QA-S-131 · Change report: runs, versions, BoQs.
// The model pair is S18 → S19 (fetch-samples.sh: ArchiCAD rev 1 and rev 2 of one model; rev 2 keeps every GlobalId
// and adds a door), the realistic revision pair the plan asked for (it replaces the S03 → S09 stand-in).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-132");
const s = await v.setup({ prefix: "qa-ver-fl3", sample: "S18", people: ["lead", "est", "appr", "viewer"] });
const { owner, people: P, boq, project, model } = s;
const est = P.est;
const R1 = boq.currentRevision.id;
// Answer every question of v1 so that the v2 run shows only the new ones; Generate; save A
const q1 = await v.questions(est, s.run.id);
if (q1.length) await qa.must(est, "POST", `/projects/${project.id}/decisions`, { decisions: q1.map((q) => ({ questionId: q.id, kind: q.kind, answer: v.answerFor(q) })) });
const run1 = await v.runOn(est, R1);
const open1 = (await v.questions(est, run1.id)).filter((q) => !q.answeredAfterRun);
await qa.must(est, "POST", `/revisions/${R1}/issue`, { notModelledConfirmed: true, note: "A on rev 1" });
const A = (await v.revisions(est, boq.id)).find((r) => r.id === R1);
// The working version B: a quantity edit on a wall line and a manual line, generated on v1 (an earlier run)
const lines1 = await qa.allLines(est, run1.id);
const wall = lines1.find((l) => /wall/i.test(l.description) && typeof l.quantity === "number") ?? lines1.find((l) => typeof l.quantity === "number");
let b = await v.getBoq(est, boq.id);
const B = b.currentRevision.id;
await qa.must(est, "POST", `/boqs/${boq.id}/overrides/batch`, {
  overrides: [{ lineKey: wall.key, quantity: Math.round(wall.quantity * 1.1 * 100) / 100, reason: "QA: measured on site" }],
  manualItems: [{ item: { id: "qa-fence", description: "Temporary fence", unit: "m", quantity: 40, kind: "preliminary" } }],
});
const runB1 = await v.runOn(est, B);

// 1. Upload v2 with a note
const bytes = readFileSync(qa.samplePath("S19"));
const created = await qa.must(est, "POST", `/models/${model.id}/versions`, { fileName: qa.SAMPLE.S19, sizeBytes: bytes.byteLength, note: "rev 2: door added — dveře" });
const put = await fetch(created.upload.url, { method: created.upload.method, headers: created.upload.headers, body: new Blob([bytes]) });
t.ok(put.ok, "v2's bytes uploaded", put.status);
await qa.must(est, "POST", `/model-versions/${created.version.id}/complete`, {});
let v2 = await qa.waitVersion(est, created.version.id);
t.ok(v2.status === "ready" && v2.number === 2, "v2 is ready", { status: v2.status, number: v2.number });
t.ok(v2.note === "rev 2: door added — dveře", "v2 carries its note", v2.note);

// 2. The badge and the notification; nothing changes until "Use v2" (BR-07, BR-08)
b = await v.getBoq(est, boq.id);
t.ok(b.newModelVersionsAvailable === true, "the BoQ is marked 'new version available'");
t.ok(b.currentRevision.inputs.models[0].modelVersionId === s.version.id, "the working version still uses v1 (BR-07)");
t.ok(b.currentRevision.inputs.models[0].newerVersionAvailable === 2, "newerVersionAvailable = 2", b.currentRevision.inputs.models[0].newerVersionAvailable);
t.ok((b.currentRevision.pendingChanges ?? []).length === 0 && b.currentRevision.currentRun.id === runB1.id, "no pending change and the run is unchanged (BR-08)");
for (const role of ["lead", "est"]) {
  const n = (await v.notifications(P[role])).filter((x) => x.kind === "boq.new_version_available");
  // the uploader (est) may or may not be told; the lead must be
  if (role === "lead") t.ok(n.length === 1 && n[0].params?.version === 2 && n[0].params?.boq === "Ver A", "the lead is told (boq.new_version_available)", n[0]?.params);
  else console.log(`INFO the uploader got ${n.length} boq.new_version_available notice(s)`);
}
const savedA = (await v.revisions(est, boq.id)).find((r) => r.id === R1);
t.ok(savedA.inputs.models[0].modelVersionId === s.version.id && savedA.inputs.models[0].newerVersionAvailable == null, "saved A keeps v1 and carries no 'newer' hint");
// UI: the header's notice and "Use v2"
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage(); page.setDefaultTimeout(60_000);
await page.goto(v.boqUrl(s), { waitUntil: "domcontentloaded" });
await page.getByTestId("new-model-version").waitFor();
await qa.shot(page, "QA-S-132-new-version-notice");
await page.getByTestId("use-newer-version-Architecture").click();
await page.getByTestId("new-model-version").waitFor({ state: "detached" });
b = await v.getBoq(est, boq.id);
t.ok(b.currentRevision.inputs.models[0].modelVersionId === v2.id, "'Use v2' switches the working version to v2");
t.ok((b.currentRevision.pendingChanges ?? []).some((p) => /model/i.test(p)), "the switch is a pending change until Generate", b.currentRevision.pendingChanges);
// 3. Generate
const run2 = await v.runOn(est, B);
t.ok(["complete", "needs_input"].includes(run2.status), "Generate on v2 finishes", run2.status);
const q2 = await v.questions(est, run2.id);
const unanswered = q2.filter((q) => !q.answer?.current && !q.decision);
const decided = new Set((await qa.must(est, "GET", `/projects/${project.id}/decisions`)).map?.((d) => d.questionId) ?? []);
const newQs = q2.filter((q) => !q1.some((o) => o.id === q.id));
const openNow = q2.filter((q) => !decided.has(q.id));
t.ok(openNow.every((q) => newQs.some((n) => n.id === q.id)), "only new questions are open after v2 (the v1 answers carry over)", { open: openNow.map((q) => q.id), new: newQs.map((q) => q.id), unanswered: unanswered.length });
t.ok(run2.stats.lines >= run1.stats.lines, "v2's run has the door's line(s)", { v1: run1.stats.lines, v2: run2.stats.lines });

// 4. The Changes tab against A (UI default: the last saved version)
await page.goto(v.boqUrl(s, "?tab=changes"), { waitUntil: "domcontentloaded" });
await page.getByTestId("changes-summary").waitFor({ timeout: 300_000 });
const fromSel = await page.getByTestId("changes-from").inputValue();
t.ok(fromSel === A.frozen.runId, "the Changes tab compares with saved A by default", fromSel);
await qa.shot(page, "QA-S-132-changes-vs-A");
// 5. Save B
const sb = await qa.call(est, "POST", `/revisions/${B}/issue`, { notModelledConfirmed: true, note: "B on rev 2" });
t.ok(sb.status === 200 && sb.body.label === "B", "B saved", `${sb.status} ${v.code(sb)} ${sb.body?.label}`);
b = await v.getBoq(est, boq.id);
t.ok(b.newModelVersionsAvailable === false, "no 'new version' mark once the working version uses v2");
const mails = await qa.mailsTo(P.lead.email);
console.log(`INFO emails to the lead about the new version: ${mails.filter((m) => /version/i.test(m.subject)).map((m) => m.subject).join(" | ") || "none (the notice is in-app only)"}`);
const r132 = t.done();
ctx.qa.clear();

// =========================================================================================== QA-S-131
const u = qa.checks("QA-S-131");
async function compare(who, to, from) {
  const r = await qa.call(who, "POST", `/runs/${to}/compare`, { againstRunId: from });
  if (r.status !== 200 && r.status !== 202) throw new Error(`compare ${r.status} ${JSON.stringify(r.body)}`);
  const id = r.status === 200 ? r.body.id : r.body.subjectId;
  const until = Date.now() + 900_000;
  for (;;) {
    const d = await qa.call(who, "GET", `/diffs/${id}`);
    if (d.status === 200) return { diff: d.body, status: r.status };
    if (Date.now() > until) throw new Error(`diff ${id} not ready: ${d.status}`);
    await qa.sleep(1500);
  }
}
async function diffLines(who, id, query = "") {
  const out = []; let cursor;
  for (;;) {
    const p = await qa.must(who, "GET", `/diffs/${id}/lines?limit=500${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    out.push(...p.items); cursor = p.nextCursor; if (!cursor) return out;
  }
}
const close = (a, b2) => (a == null && b2 == null) || (a != null && b2 != null && Math.abs(a - b2) < 1e-6);
/** Checks a report against the two runs' lines, computed here. */
async function verify(name, who, toRun, fromRun) {
  const { diff } = await compare(who, toRun, fromRun);
  const L = await diffLines(who, diff.id);
  const from = new Map((await qa.allLines(who, fromRun)).map((l) => [l.key, l]));
  const to = new Map((await qa.allLines(who, toRun)).map((l) => [l.key, l]));
  const added = [...to.keys()].filter((k) => !from.has(k));
  const removed = [...from.keys()].filter((k) => !to.has(k));
  const sm = diff.summary;
  u.ok(sm.linesAdded === added.length && sm.linesRemoved === removed.length, `${name}: added/removed counts match the runs' lines`, { summary: [sm.linesAdded, sm.linesRemoved], mine: [added.length, removed.length] });
  u.ok(sm.linesAdded + sm.linesRemoved + sm.linesChanged + sm.linesUnchanged === new Set([...from.keys(), ...to.keys()]).size, `${name}: every line is counted once`, sm);
  const bad = [];
  for (const c of L) {
    const f = from.get(c.lineKey), g = to.get(c.lineKey);
    if (c.change === "added" && (f || !g || !close(c.after?.quantity, g.quantity))) bad.push(["added", c.lineKey]);
    if (c.change === "removed" && (!f || g || !close(c.before?.quantity, f.quantity))) bad.push(["removed", c.lineKey]);
    if (c.change === "changed") {
      if (!f || !g || !close(c.before?.quantity, f.quantity) || !close(c.after?.quantity, g.quantity)) bad.push(["changed q", c.lineKey, c.before?.quantity, f?.quantity, c.after?.quantity, g?.quantity]);
      if (c.before?.quantity != null && c.after?.quantity != null && !close(c.delta, c.after.quantity - c.before.quantity)) bad.push(["delta", c.lineKey, c.delta]);
      if (c.before?.quantity && c.after?.quantity != null && c.deltaPct != null && Math.abs(c.deltaPct - (100 * (c.after.quantity - c.before.quantity)) / c.before.quantity) > 0.01) bad.push(["pct", c.lineKey, c.deltaPct]);
    }
    if ((c.change === "added" || c.change === "removed") && !(c.causes ?? []).length) bad.push(["no cause", c.change, c.lineKey]);
  }
  const unchangedButListed = L.filter((c) => c.change === "changed" && close(c.before?.quantity, c.after?.quantity) && c.before?.description === c.after?.description && c.before?.unit === c.after?.unit && JSON.stringify(c.before?.codes) === JSON.stringify(c.after?.codes) && c.before?.engineQuantity === c.after?.engineQuantity);
  u.ok(bad.length === 0, `${name}: every listed line's before, after, delta and Δ% match the runs (and added/removed carry causes, E-12)`, bad.slice(0, 5));
  u.ok(unchangedButListed.length === 0, `${name}: no line is listed as changed without a change`, unchangedButListed.slice(0, 3).map((c) => c.lineKey));
  // lines that changed but are not listed
  const listed = new Set(L.map((c) => c.lineKey));
  const missed = [...to.keys()].filter((k) => from.has(k) && !listed.has(k) && !close(from.get(k).quantity, to.get(k).quantity));
  u.ok(missed.length === 0, `${name}: no changed quantity is missing from the report`, missed.slice(0, 3));
  return { diff, lines: L };
}
// Against A (the saved version), against the earlier run on v1, and against another BoQ
const vsA = await verify("vs saved A", est, run2.id, A.frozen.runId);
u.ok(vsA.diff.summary.elementsAdded >= 1, "vs A: the door is an added element", vsA.diff.summary);
u.ok((vsA.diff.summary.inputsChanged ?? []).length > 0, "vs A: the summary names what changed in the inputs", vsA.diff.summary.inputsChanged);
const engineLine = vsA.lines.find((c) => c.lineKey === wall.key);
console.log(`INFO the edited wall line in the report: ${JSON.stringify(engineLine)}`);
const vsRun = await verify("vs earlier run", est, run2.id, runB1.id);
const edited = vsRun.lines.find((c) => c.lineKey === wall.key);
if (edited) u.ok(edited.after?.engineQuantity !== undefined, "an edited line shows the engine value under the edit (TF-093)", edited);
const boqC = await qa.createBoq(est, project.id, "Ver C", { models: [{ modelId: model.id, modelVersionId: s.version.id, discipline: "architecture" }] });
const runC = await v.runOn(est, boqC.currentRevision.id);
await verify("vs another BoQ", est, run2.id, runC.id);
// Elements: a changed element lists its lines with before, after and delta (TF-102)
const els = (await qa.must(est, "GET", `/diffs/${vsA.diff.id}/elements?limit=500`)).items;
const door = els.find((e) => e.change === "added");
u.ok(door && door.lineKeys.length > 0, "the added door lists its lines", door);
if (door) {
  const q = door.lineKeys.map((k) => `&lineKey=${encodeURIComponent(k)}`).join("");
  const dl = await diffLines(est, vsA.diff.id, q);
  u.ok(dl.length > 0 && dl.every((c) => door.lineKeys.includes(c.lineKey) && ("delta" in c)), "the element's lines come with before/after/delta", dl.map((c) => [c.lineKey, c.change, c.delta]).slice(0, 3));
}
// Threshold: the summary counts what the threshold hides (C-12)
const changed = vsA.lines.filter((c) => c.change === "changed");
const smallest = changed.map((c) => Math.abs(c.deltaPct ?? 0)).sort((x, y) => x - y)[0];
if (smallest !== undefined) {
  const th = smallest + 0.0001;
  const filtered = await qa.must(est, "GET", `/diffs/${vsA.diff.id}/lines?limit=500&minDeltaPct=${th}`);
  const hiddenMine = changed.filter((c) => Math.abs(c.deltaPct ?? 0) < th && c.before?.description === c.after?.description && c.before?.unit === c.after?.unit).length;
  u.ok(vsA.lines.length - filtered.total === hiddenMine, "minDeltaPct leaves out exactly the changed lines under the threshold", { all: vsA.lines.length, shown: filtered.total, mine: hiddenMine });
}

// UI: the Changes tab vs A, the threshold and "Show", the export (as the estimator), then the viewer
async function uiChanges(who, role) {
  const c = await qa.signedInContext(browser, who);
  const p = await c.newPage(); p.setDefaultTimeout(60_000);
  await p.goto(v.boqUrl(s, `?tab=changes&from=${A.frozen.runId}`), { waitUntil: "domcontentloaded" });
  await p.getByTestId("changes-summary").waitFor({ timeout: 300_000 });
  const summaryText = (await p.getByTestId("changes-summary").textContent()).replace(/\s+/g, " ");
  u.ok(summaryText.includes(String(vsA.diff.summary.linesChanged)) && summaryText.includes(String(vsA.diff.summary.linesAdded)), `${role}: the summary shows the API's counts`, summaryText.slice(0, 200));
  // the tab opens with a 1 % threshold (DEFAULT_THRESHOLD): count every row at 0 % first
  await p.getByTestId("changes-filter-threshold").fill("0");
  await p.getByTestId("changes-filter-threshold").press("Tab");
  await qa.sleep(800);
  const rowsAll = await p.getByTestId("change-line").count();
  await p.getByTestId("changes-filter-threshold").fill("50");
  await p.getByTestId("changes-filter-threshold").press("Tab");
  await qa.sleep(800);
  const hidden = await p.getByTestId("summary-hidden").getAttribute("data-value").catch(() => null);
  const rowsTh = await p.getByTestId("change-line").count();
  u.ok(hidden !== null && Number(hidden) === rowsAll - rowsTh, `${role}: the summary counts what the 50 % threshold hides`, { rowsAll, rowsTh, hidden });
  if (Number(hidden) > 0) {
    await p.getByTestId("summary-show-hidden").click();
    await qa.sleep(800);
    u.ok((await p.getByTestId("change-line").count()) === rowsAll, `${role}: "Show" brings the hidden lines back`);
  }
  u.ok((await p.getByTestId("change-element").count()) > 0, `${role}: the elements are listed`);
  await qa.shot(p, `QA-S-131-${role}-changes`);
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 600_000 }).catch(() => null), p.getByTestId("changes-export").click()]);
  u.ok(dl && /_changes_run/.test(dl.suggestedFilename()) && dl.suggestedFilename().endsWith(".xlsx"), `${role}: the report's Excel names both runs (_changes_run<from>-<to>)`, dl?.suggestedFilename());
  if (dl) {
    const bytes = readFileSync(await dl.path());
    u.ok(bytes.subarray(0, 2).toString() === "PK", `${role}: the report is an xlsx`, createHash("sha256").update(bytes).digest("hex").slice(0, 12));
  }
  const problems = c.qa.problems();
  u.ok(problems.length === 0, `${role}: no console errors or failed requests`, problems.slice(0, 5));
  await c.close();
}
await uiChanges(est, "est");
await uiChanges(P.viewer, "viewer");
// The viewer may compare and export by API too (C-14)
const vc = await qa.call(P.viewer, "POST", `/runs/${run2.id}/compare`, { againstRunId: runC.id });
u.ok(vc.status === 200 || vc.status === 202, "the viewer may compare runs", vc.status);
const ve = await qa.call(P.viewer, "POST", `/diffs/${vsA.diff.id}/export`);
u.ok(ve.status === 202, "the viewer may export the change report", `${ve.status} ${v.code(ve)}`);
// Another org's run: refused
const strangerRun = qa.sql(`SELECT r.id FROM runs r JOIN boq_revisions br ON br.id = r.revision_id JOIN boqs b ON b.id = br.boq_id WHERE b.project_id <> ${qa.quote(project.id)} AND r.result_key IS NOT NULL LIMIT 1`).split("\n")[0];
if (strangerRun) {
  const x = await qa.call(est, "POST", `/runs/${run2.id}/compare`, { againstRunId: strangerRun });
  u.ok(x.status === 404 || x.status === 400, "comparing with a run of another project or org is refused", `${x.status} ${v.code(x)}`);
}
await browser.close();
const r131 = u.done();
console.log(`QA-S-132: ${r132.toUpperCase()}`);
console.log(`QA-S-131: ${r131.toUpperCase()}`);
process.exit(r131 === "pass" && r132 === "pass" ? 0 : 1);
