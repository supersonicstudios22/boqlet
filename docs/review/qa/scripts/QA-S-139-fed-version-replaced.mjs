// QA-S-139 · A model version replaced under a working federated BoQ (estimator; UI Playwright + API).
// "Fed F01" answered and saved as A. 1. S08 uploaded again as the structure model's v2 (same content: reuses the parse);
// "Use v2" in the header; Generate; the Changes tab against A: every answer still applies (deterministic question ids,
// BR-04), no line changes, the report shows no differences. 2. The realistic revision S07 → S17 (642 of 826 rooted
// GlobalIds kept) as the architecture model's v2: answers of kept GlobalIds still apply, the report agrees with the lines.
import * as fed from "./QA-S-133-139-fed-lib.mjs";
import { readFile } from "node:fs/promises";
const { qa } = fed;

const t = qa.checks("QA-S-139");
const { chromium } = fed.pw();
const f = await fed.fedOrg();
await fed.seed(f);
const { est } = f;
const P = await fed.fedProject(f, "Fed F01 versions", [["S07", "architecture", "S07 ARC"], ["S08", "structure", "S08 STR"]]);
const s07 = P.models.S07, s08 = P.models.S08;
const boq = await qa.createBoq(est, P.project.id, "Fed F01");
const R1 = boq.currentRevision.id;

// ---------------------------------------------------------------- "Fed F01" answered (every blocking question) and saved
const pick = (q) => q.kind === "duplicate_conflict" || q.kind === "overlap" ? "structure" : q.kind === "alignment" ? "align"
  : q.suggestion ?? q.answer?.options?.find((o) => o.recommended)?.value ?? q.candidates?.[0] ?? "unspecified";
let run = await fed.generate(est, R1);
for (let i = 0; i < 4 && run.status === "needs_input"; i++) {
  const qs = await fed.questions(est, run.id);
  const open = qs.filter((q) => !q.decision && (q.blocking || q.kind === "duplicate_conflict"));
  if (!open.length) break;
  await fed.decide(est, P.project.id, qs, Object.fromEntries(open.map((q) => [q.id, pick(q)])));
  run = await fed.generate(est, R1);
}
t.ok(run.status === "complete", "Fed F01 answered: complete", run.status);
const runA = run;
const qA = await fed.questions(est, runA.id);
const decidedA = qA.filter((q) => q.decision).map((q) => q.id);
const issue = await qa.call(est, "POST", `/revisions/${R1}/issue`, { notModelledConfirmed: true, note: "A: Fed F01 answered" });
t.ok(issue.status === 200 && issue.body.label === "A", "saved as A", `${issue.status} ${fed.code(issue)} ${issue.body?.label}`);
const A = issue.body;
let b = await fed.getBoq(est, boq.id);
const R2 = b.currentRevision.id;
t.ok(R2 !== R1, "a new working version follows A", b.currentRevision.label);

// ------------------------------------------------------------------------ 1. S08 again as v2 (same content)
const bytes = new Uint8Array(await readFile(qa.samplePath("S08")));
const created = await qa.must(est, "POST", `/models/${s08.model.id}/versions`, { fileName: qa.SAMPLE.S08, sizeBytes: bytes.byteLength, note: "re-exported, same content" });
await fetch(created.upload.url, { method: created.upload.method, headers: created.upload.headers, body: new Blob([bytes]) });
const t0 = Date.now();
await qa.must(est, "POST", `/model-versions/${created.version.id}/complete`, {});
const v2 = await qa.waitVersion(est, created.version.id, fed.PARSE_TIMEOUT);
t.ok(v2.status === "ready" && v2.number === 2, "S08 v2 is ready (same content, the parse reused)", { status: v2.status, number: v2.number, seconds: (Date.now() - t0) / 1000 });
b = await fed.getBoq(est, boq.id);
t.ok(b.newModelVersionsAvailable === true && b.currentRevision.inputs.models.find((m) => m.modelId === s08.model.id)?.newerVersionAvailable === 2, "the BoQ says a newer version (2) is available; the working version still uses v1");

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
page.setDefaultTimeout(60_000);
const url = (q = "") => `${qa.APP}/${f.org.slug}/projects/${P.project.id}/boqs/${boq.id}${q}`;
await page.goto(url(), { waitUntil: "domcontentloaded" });
await page.getByTestId("new-model-version").waitFor();
await qa.shot(page, "QA-S-139-new-version-notice");
await page.getByTestId("use-newer-version-S08 STR").click();
await page.getByTestId("new-model-version").waitFor({ state: "detached" }).catch(() => null);
b = await fed.getBoq(est, boq.id);
t.ok(b.currentRevision.inputs.models.find((m) => m.modelId === s08.model.id)?.modelVersionId === v2.id, "1: 'Use v2' switches structure to v2 in the working version");
async function generateUi(before) {
  await page.goto(url(), { waitUntil: "domcontentloaded" });
  await page.getByTestId("generate").click();
  for (const until = Date.now() + fed.RUN_TIMEOUT; ;) {
    const r = (await fed.getBoq(est, boq.id)).currentRevision.currentRun;
    if (r && r.id !== before && !["queued", "running"].includes(r.status)) return r;
    if (Date.now() > until) throw new Error("run did not finish");
    await qa.sleep(2000);
  }
}
const run2 = await generateUi(runA.id);
const q2 = await fed.questions(est, run2.id);
const ids = (qs) => new Set(qs.map((q) => q.id));
const sameIds = [...ids(qA)].every((i) => ids(q2).has(i)) && [...ids(q2)].every((i) => ids(qA).has(i));
t.ok(sameIds, "1: the same question ids are asked on v2 (deterministic, BR-04)", { onlyA: [...ids(qA)].filter((i) => !ids(q2).has(i)).slice(0, 3), only2: [...ids(q2)].filter((i) => !ids(qA).has(i)).slice(0, 3) });
const lost = decidedA.filter((id) => !q2.find((q) => q.id === id)?.decision);
t.ok(run2.status === "complete" && lost.length === 0, `1: every one of the ${decidedA.length} answers still applies; the run is complete`, { status: run2.status, lost: lost.slice(0, 5) });
const dl = fed.diffLines(fed.lineMap(await fed.runLines(est, runA.id)), fed.lineMap(await fed.runLines(est, run2.id)));
t.ok(dl.added.length + dl.removed.length + dl.changed.length === 0, "1: no line changes (same content)", dl);

async function compare(to, from) {
  const r = await qa.call(est, "POST", `/runs/${to}/compare`, { againstRunId: from });
  if (r.status !== 200 && r.status !== 202) throw new Error(`compare ${r.status} ${JSON.stringify(r.body)}`);
  const id = r.status === 200 ? r.body.id : r.body.subjectId;
  for (const until = Date.now() + 900_000; ;) {
    const d = await qa.call(est, "GET", `/diffs/${id}`);
    if (d.status === 200) return d.body;
    if (Date.now() > until) throw new Error(`diff ${id} not ready`);
    await qa.sleep(1500);
  }
}
const frozenA = (await qa.must(est, "GET", `/boqs/${boq.id}/revisions`)).find((r) => r.id === R1)?.frozen?.runId ?? A.frozen?.runId;
const diff1 = await compare(run2.id, frozenA);
const sm = diff1.summary;
t.ok(sm.linesAdded === 0 && sm.linesRemoved === 0 && sm.linesChanged === 0, "1: the change report against A shows no line difference", sm);
console.log(`INFO report vs A (S08 v2): ${JSON.stringify(sm)}; inputs: ${JSON.stringify(diff1.inputs ?? diff1.inputChanges ?? "").slice(0, 300)}`);
await page.goto(url(`?tab=changes&from=${frozenA}`), { waitUntil: "domcontentloaded" });
await page.getByTestId("changes-summary").waitFor({ timeout: 300_000 });
const summaryVals = await page.locator("[data-testid^=summary-]").evaluateAll((es) => es.map((e) => [e.getAttribute("data-testid"), e.getAttribute("data-value")]));
const inputsText = await page.getByTestId("changes-inputs").innerText().catch(() => "");
const noLines = await page.getByTestId("changes-no-lines").count();
await qa.shot(page, "QA-S-139-changes-vs-A-same");
t.ok(summaryVals.filter(([k]) => /added|removed|changed/i.test(k) && !/unchanged/i.test(k)).every(([, v]) => Number(v) === 0) && noLines === 1, "1: the Changes tab against A shows no differences", { summaryVals, noLines, inputsText: inputsText.slice(0, 200) });
console.log(`INFO Changes tab inputs line: ${inputsText.replace(/\s+/g, " ").slice(0, 300)}`);

// --------------------------------------------------------- 2. The realistic revision: S17 as the architecture's v2
const up17 = await qa.uploadVersion(est, s07.model.id, qa.samplePath("S17"), qa.SAMPLE.S17);
const t1 = Date.now();
const v17 = await qa.waitVersion(est, up17.version.id, fed.PARSE_TIMEOUT);
t.ok(v17.status === "ready", "2: S17 (S07 re-exported with fire ratings) is ready as architecture v2", { status: v17.status, seconds: (Date.now() - t1) / 1000 });
await page.goto(url(), { waitUntil: "domcontentloaded" });
await page.getByTestId("use-newer-version-S07 ARC").click();
await page.getByTestId("new-model-version").waitFor({ state: "detached" }).catch(() => null);
const run3 = await generateUi(run2.id);
const q3 = await fed.questions(est, run3.id);
const kept = decidedA.filter((id) => q3.some((q) => q.id === id));
const keptAnswered = kept.filter((id) => q3.find((q) => q.id === id)?.decision);
const gone = decidedA.filter((id) => !q3.some((q) => q.id === id));
const fresh = q3.filter((q) => !ids(qA).has(q.id));
const freshBlocking = fresh.filter((q) => q.blocking && !q.decision);
console.log(`INFO S17 run: ${run3.status}; answers asked again ${kept.length} (answered ${keptAnswered.length}), not asked any more ${gone.length}, new questions ${fresh.length} (blocking ${freshBlocking.length}: ${freshBlocking.map((q) => q.id).slice(0, 6).join(", ")})`);
// A decision is listed with the stored answer when it no longer applies (asked again only if its id comes back)
t.ok(keptAnswered.length === kept.length, "2: every earlier answer whose question comes back is still applied (ids from content)", { kept: kept.length, answered: keptAnswered.length });
const dupKept = q3.filter((q) => q.kind === "duplicate_conflict");
console.log(`INFO duplicates on S17+S08: ${dupKept.length} (${dupKept.filter((q) => q.decision).length} answered)`);
const diff2 = await compare(run3.id, frozenA);
const from = new Map((await qa.allLines(est, frozenA)).map((l) => [l.key, l]));
const to = new Map((await qa.allLines(est, run3.id)).map((l) => [l.key, l]));
const added = [...to.keys()].filter((k) => !from.has(k)), removed = [...from.keys()].filter((k) => !to.has(k));
const close = (a, c) => (a == null && c == null) || (a != null && c != null && Math.abs(a - c) < 1e-6);
const changed = [...to.keys()].filter((k) => from.has(k) && !close(from.get(k).quantity, to.get(k).quantity));
const s2 = diff2.summary;
console.log(`INFO report vs A (S17): ${JSON.stringify(s2)}; mine: +${added.length} -${removed.length} ~${changed.length} (quantity)`);
t.ok(s2.linesAdded === added.length && s2.linesRemoved === removed.length && s2.linesChanged >= changed.length, "2: the change report against A agrees with the two runs' lines", { report: s2, mine: { added: added.length, removed: removed.length, changedQty: changed.length } });
const L = [];
for (let cursor; ;) { const pg = await qa.must(est, "GET", `/diffs/${diff2.id}/lines?limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`); L.push(...pg.items); cursor = pg.nextCursor; if (!cursor) break; }
const bad = L.filter((c) => c.change === "changed" && (!close(c.before?.quantity, from.get(c.lineKey)?.quantity) || !close(c.after?.quantity, to.get(c.lineKey)?.quantity)));
t.ok(bad.length === 0, "2: every changed line's before and after match the runs", bad.slice(0, 3).map((c) => c.lineKey));
for (const k of changed.slice(0, 12)) console.log(`INFO   ~ ${k}: ${from.get(k).quantity} → ${to.get(k).quantity}`);
await page.goto(url(`?tab=changes&from=${frozenA}`), { waitUntil: "domcontentloaded" });
await page.getByTestId("changes-summary").waitFor({ timeout: 300_000 });
const byModel = await page.getByTestId("changes-by-model").allInnerTexts().catch(() => []);
await qa.shot(page, "QA-S-139-changes-vs-A-s17");
console.log(`INFO Changes tab by model: ${byModel.join(" | ").slice(0, 400)}`);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, page errors, failed requests or 5xx", problems.slice(0, 5));
await qa.evidence("QA-S-139-version-replaced", {
  sameContent: { status: run2.status, answers: decidedA.length, lost, summary: sm },
  s17: { status: run3.status, kept: kept.length, keptAnswered: keptAnswered.length, gone: gone.length, fresh: fresh.map((q) => ({ id: q.id, blocking: q.blocking })).slice(0, 40), summary: s2, changed: changed.map((k) => [k, from.get(k).quantity, to.get(k).quantity]) },
});
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
