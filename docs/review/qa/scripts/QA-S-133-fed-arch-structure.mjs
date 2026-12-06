// QA-S-133 · Architecture + structure (S07 + S08): duplicates, alignment, overlaps (estimator; UI Playwright + API).
// A BoQ "Fed F01" with S07 as architecture and S08 as structure, default presets. Generate; questions filtered by kind
// and by model; the two blocking duplicate_conflict questions answered "structure"; alignment "align"; the overlaps
// "structure"; regenerate. The first run is compared with the stack baseline F01-default line by line, and every later
// change of a quantity is traced to the answer that caused it.
import * as fed from "./QA-S-133-139-fed-lib.mjs";
const { qa } = fed;

const t = qa.checks("QA-S-133");
const { chromium } = fed.pw();
const f = await fed.fedOrg();
await fed.seed(f);
const { est } = f;
const P = await fed.fedProject(f, "Fed F01", [["S07", "architecture", "S07 ARC"], ["S08", "structure", "S08 STR"]]);
const boq = await qa.createBoq(est, P.project.id, "Fed F01");
const rev = boq.currentRevision;
t.ok(rev.inputs.models.length === 2 && rev.inputs.models.map((m) => m.discipline).sort().join() === "architecture,structure",
  "the new BoQ takes both models with their disciplines", rev.inputs.models.map((m) => m.discipline));
// Questions and the filter name a model by its version (modelIds are version ids): "discipline · file name".
const modelName = { [P.models.S07.version.id]: "architecture · S07-revit-arc-ifc4.ifc", [P.models.S08.version.id]: "structure · S08-revit-str-ifc4.ifc" };
const url = (q = "") => `${qa.APP}/${f.org.slug}/projects/${P.project.id}/boqs/${boq.id}${q}`;

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
page.setDefaultTimeout(60_000);

/** Clicks Generate in the header and waits for the new run to finish; answers the run. */
async function generateUi(before) {
  await page.goto(url(), { waitUntil: "domcontentloaded" });
  await page.getByTestId("generate").click();
  const until = Date.now() + fed.RUN_TIMEOUT;
  for (;;) {
    const b = await fed.getBoq(est, boq.id);
    const run = b.currentRevision.currentRun;
    if (run && run.id !== before && !["queued", "running"].includes(run.status)) return run;
    if (Date.now() > until) throw new Error(`run still ${run?.status}`);
    await qa.sleep(2000);
  }
}

// ---------------------------------------------------------------------------------------------------- 1. Generate
const t0 = Date.now();
const run1 = await generateUi(null);
const runSeconds1 = (Date.now() - t0) / 1000;
t.ok(run1.status === "needs_input", "1: the first run needs input", run1.status);
await page.goto(url(), { waitUntil: "domcontentloaded" });
await page.getByTestId("current-run").waitFor();
const headerState = await page.getByTestId("current-run").getAttribute("data-status");
const needs = await page.getByTestId("needs-input").textContent().catch(() => null);
t.ok(headerState === "needs_input" && /\d/.test(needs ?? ""), "1: the header says the run needs input and links to the questions", { headerState, needs });
await qa.shot(page, "QA-S-133-run1-header");

const q1 = await fed.questions(est, run1.id);
const baseQ = fed.baseline("stack", "F01-default", "questions");
const ids1 = new Set(q1.map((q) => q.id)), baseIds = new Set(baseQ.map((q) => q.id));
const qMissing = [...baseIds].filter((i) => !ids1.has(i)), qExtra = [...ids1].filter((i) => !baseIds.has(i));
t.ok(qMissing.length === 0 && qExtra.length === 0, `1: the questions are the baseline's (${baseQ.length} ids)`, { missing: qMissing.slice(0, 5), extra: qExtra.slice(0, 5), mine: q1.length });
const blockingDiff = q1.filter((q) => { const b = baseQ.find((x) => x.id === q.id); return b && b.blocking !== q.blocking; }).map((q) => q.id);
t.ok(blockingDiff.length === 0, "1: every question blocks as in the baseline", blockingDiff);
const dups = q1.filter((q) => q.kind === "duplicate_conflict");
const dupBlocking = dups.filter((q) => q.blocking);
t.ok(dups.length === 15 && dupBlocking.length === 2, "1: 15 duplicate_conflict questions, 2 blocking (A-18)", { dups: dups.length, blocking: dupBlocking.length });
t.ok(dupBlocking.every((q) => q.suggestion === "structure"), "1: the blocking duplicates suggest the structure copy", dupBlocking.map((q) => q.suggestion));
t.ok(dups.every((q) => q.modelIds?.length === 2 && (q.answer?.options ?? []).map((o) => o.value).sort().join() === "architecture,structure"),
  "1: every duplicate names both models and offers the two copies (never a silent pick, BR-31)");
const align = q1.find((q) => q.id === "alignment:architecture|structure");
t.ok(align && align.blocking && align.kind === "alignment", "1: one blocking alignment:architecture|structure question (D-52)", align && { blocking: align.blocking, params: align.params });
t.ok(!q1.some((q) => q.kind === "overlap"), "1: no overlap question before alignment (the models are apart as modelled)");

// Lines against the stack baseline
const lines1 = await fed.runLines(est, run1.id);
const base = fed.lineMap(fed.baseline("stack", "F01-default", "lines"));
const now1 = fed.lineMap(lines1);
const d1 = fed.diffLines(base, now1);
t.ok(d1.added.length + d1.removed.length + d1.changed.length === 0, `1: the ${Object.keys(base).length} lines equal baseline stack/F01-default (quantity, unit, elements)`,
  { added: d1.added.slice(0, 5), removed: d1.removed.slice(0, 5), changed: d1.changed.slice(0, 5) });
const clw1 = now1["walls | CL_W1 | True |  | m2"];
t.ok(clw1 && Math.abs(clw1.quantity - 455.49) < 0.005, "1: CL_W1 455.49 m2 (the structure copy, A-18)", clw1);
const baseW = fed.baseline("stack", "F01-default", "warnings");
const w1 = await fed.warnings(est, run1.id);
const wc = (ws) => ws.reduce((a, w) => ({ ...a, [w.code]: (a[w.code] ?? 0) + 1 }), {});
t.ok(JSON.stringify(wc(w1)) === JSON.stringify(wc(baseW)), "1: the warnings are the baseline's", { now: wc(w1), base: wc(baseW) });

// ---------------------------------------------------------------------------- 2. Questions filtered by kind and model
await page.goto(url("?tab=questions"), { waitUntil: "domcontentloaded" });
await page.getByTestId("questions-tab").waitFor();
await page.getByTestId("question-row").first().waitFor();
const kinds = await page.getByTestId("questions-kind").locator("option").evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
t.ok(["duplicate_conflict", "alignment", "contradiction", "unknown_name", "unmatched"].every((k) => kinds.includes(k)), "2: the kind filter lists the run's kinds", kinds);
const modelsOpt = await page.getByTestId("questions-model").locator("option").evaluateAll((os) => os.map((o) => ({ v: o.value, l: o.textContent })).filter((o) => o.v));
t.ok(modelsOpt.length === 2 && modelsOpt.every((o) => modelName[o.v] === o.l?.trim()), "2: the model filter lists the two models (discipline · file)", modelsOpt);
// rows shown: rows plus grouped rows (a group carries data-count)
async function shown() {
  await page.waitForTimeout(600);
  const rows = await page.locator("[data-testid=question-row]").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-question-id")));
  return new Set(rows);
}
await page.getByTestId("questions-kind").selectOption("duplicate_conflict");
const dupRows = await shown();
await qa.shot(page, "QA-S-133-filter-duplicates");
t.ok(dupRows.size === 15 && [...dupRows].every((id) => id.startsWith("duplicate_conflict:")), "2: kind = duplicate_conflict shows the 15 duplicates only", dupRows.size);
await page.getByTestId("questions-kind").selectOption("");
const s08 = P.models.S08.version.id;
await page.getByTestId("questions-model").selectOption(s08);
const s08Rows = await shown();
const expectS08 = q1.filter((q) => !q.decision && (q.modelIds ?? []).includes(s08)).map((q) => q.id);
const missingS08 = expectS08.filter((id) => !s08Rows.has(id)), wrongS08 = [...s08Rows].filter((id) => !expectS08.includes(id));
t.ok(missingS08.length === 0 && wrongS08.length === 0, `2: model = S08 STR shows the ${expectS08.length} questions about S08`, { shown: s08Rows.size, missing: missingS08.slice(0, 3), wrong: wrongS08.slice(0, 3) });
await qa.shot(page, "QA-S-133-filter-model-s08");
await page.getByTestId("questions-model").selectOption("");
await page.getByTestId("questions-by-model").check();
const groups = await page.getByTestId("questions-model-group").evaluateAll((gs) => gs.map((g) => g.getAttribute("data-model")));
t.ok(groups.length >= 2, "2: 'group by model' groups the questions per model", groups);
await page.getByTestId("questions-by-model").uncheck();

// -------------------------------------------------------------- 3–5. Answer in the UI: duplicates, alignment, overlaps
async function answerInUi(qid, value) {
  await page.getByTestId("questions-kind").selectOption("");
  await page.getByTestId("questions-state").selectOption("all");
  const row = page.locator(`[data-testid=question-row][data-question-id="${qid}"]`);
  await row.waitFor({ state: "attached" });
  // Alike questions sit collapsed under one heading (E-08): open the group (its summary) as a person would.
  if (!(await row.isVisible())) {
    const closed = row.locator("xpath=ancestor::details[not(@open)]");
    for (let i = (await closed.count()) - 1; i >= 0; i--) await closed.nth(i).locator(":scope > summary").click();
  }
  await row.waitFor();
  await row.scrollIntoViewIfNeeded();
  await row.locator(`[data-testid=answer-control] input[value="${value}"]`).click();
  await page.waitForFunction((id) => document.querySelector(`[data-testid="question-row"][data-question-id="${CSS.escape(id)}"]`)?.getAttribute("data-answered") === "true", qid, { timeout: 30_000 }).catch(() => null);
  return row.getAttribute("data-answered");
}
for (const q of dupBlocking) {
  const answered = await answerInUi(q.id, "structure");
  t.ok(answered === "true", `3: ${q.id} answered "structure" in the UI`, answered);
}
const alignAnswered = await answerInUi(align.id, "align");
t.ok(alignAnswered === "true", "4: the alignment question answered 'align' in the UI", alignAnswered);
await qa.shot(page, "QA-S-133-answered");
let decisions = await qa.must(est, "GET", `/projects/${P.project.id}/decisions`);
decisions = decisions.items ?? decisions;
const dec = Object.fromEntries(decisions.map((d) => [d.questionId, d.answer]));
t.ok(dupBlocking.every((q) => dec[q.id] === "structure") && dec[align.id] === "align", "3–4: the decisions are stored as answered", dupBlocking.map((q) => [q.id, dec[q.id]]).concat([[align.id, dec[align.id]]]));
// The other blocking questions (contradictions, names) are not this scenario's: answered with the engine's own
// suggestion (the value the run already used), by API, so the run can complete.
const others = q1.filter((q) => q.blocking && !["duplicate_conflict", "alignment"].includes(q.kind));
const otherAnswers = Object.fromEntries(others.map((q) => [q.id, q.suggestion ?? q.answer?.options?.find((o) => o.recommended)?.value ?? q.candidates?.[0] ?? "unspecified"]));
console.log(`INFO other blocking questions answered with their suggestion: ${JSON.stringify(otherAnswers)}`);
const od = await fed.decide(est, P.project.id, q1, otherAnswers);
t.ok(od.status === 200, "the other blocking questions are answered by API", od.status);

// ------------------------------------------------------------------------------------------------- 6. Regenerate
const run2 = await generateUi(run1.id);
const q2 = await fed.questions(est, run2.id);
const overlaps = q2.filter((q) => q.kind === "overlap");
const open2 = q2.filter((q) => q.blocking && !q.decision);
console.log(`INFO run 2: ${run2.status}; overlap questions ${overlaps.map((q) => `${q.id} (${q.occurrences}, blocking ${q.blocking})`).join("; ")}; open blocking ${open2.map((q) => q.id).join(", ")}`);
t.ok(!q2.some((q) => q.id === align.id && !q.decision), "6: the alignment question is answered on the next run");
const lines2 = await fed.runLines(est, run2.id);
const now2 = fed.lineMap(lines2);
const d12 = fed.diffLines(now1, now2);
console.log(`INFO run 1 → run 2 (after duplicates, alignment and the suggestions): +${d12.added.length} -${d12.removed.length} ~${d12.changed.length}`);
for (const c of d12.changed) console.log(`INFO   ~ ${c.key}: ${c.base.quantity} → ${c.now.quantity} ${c.now.unit} (elements ${c.base.elements} → ${c.now.elements})`);
for (const k of d12.added) console.log(`INFO   + ${k}: ${now2[k].quantity}`);
for (const k of d12.removed) console.log(`INFO   - ${k}: ${now1[k].quantity}`);
// Every element a line lost between run 1 and run 2 must be one the alignment left to the other model, which has
// it in its place and still counts it (the unaligned run counted both: compared as modelled, BR-32).
const byKey = async (runId, key) => qa.must(est, "GET", `/runs/${runId}/lines/by-key?key=${encodeURIComponent(key)}`);
const leftToOther = [], unexplained12 = [];
for (const c of [...d12.changed, ...d12.removed.map((k) => ({ key: k }))]) {
  const a = await byKey(run1.id, c.key);
  const b = d12.removed.includes(c.key) ? { trace: { elements: [] } } : await byKey(run2.id, c.key);
  const gb = new Set((b.trace?.elements ?? []).map((e) => e.guid));
  for (const e of (a.trace?.elements ?? []).filter((x) => !gb.has(x.guid))) {
    const el = await qa.must(est, "GET", `/runs/${run2.id}/elements/${encodeURIComponent(e.guid)}`);
    const log = (await qa.must(est, "GET", `/runs/${run2.id}/log?guid=${encodeURIComponent(e.guid)}&limit=50`)).items ?? [];
    const match = log.map((x) => x.message ?? "").find((m) => /left to .*which has it as (\S+)/.test(m));
    const other = match?.match(/which has it as (\S+)/)?.[1];
    const otherEl = other ? await qa.call(est, "GET", `/runs/${run2.id}/elements/${encodeURIComponent(other)}`) : null;
    if (el.status === "excluded" && otherEl?.body?.status === "measured" && (otherEl.body.lines ?? []).length) leftToOther.push({ line: c.key, guid: e.guid, quantity: e.quantity, keptAs: other, keptIn: otherEl.body.lines.map((l) => l.key ?? l.lineKey) });
    else if (!/paint-walls \| None/.test(c.key)) unexplained12.push({ line: c.key, guid: e.guid, status: el.status, match });
  }
}
console.log(`INFO elements the alignment left to structure (counted twice before): ${JSON.stringify(leftToOther)}`);
t.ok(unexplained12.length === 0, "6: every quantity that moved after the answers is explained: an architecture copy the alignment left to structure (which counts its own wall/column there), or the name answer's new key", unexplained12.slice(0, 5));
const renamed = d12.added.every((k) => k.startsWith("paint-walls | wall.external") && Math.abs(now2[k].quantity - now1["paint-walls | None | m2"]?.quantity) < 0.005);
t.ok(renamed, "6: the only new line is paint-walls renamed by the name answer (wall.external), with the same quantity", d12.added);
const clw1After = 455.49 - leftToOther.filter((x) => x.line === "walls | CL_W1 | True |  | m2").reduce((s, x) => s + x.quantity, 0);
t.ok(Math.abs(now2["walls | CL_W1 | True |  | m2"]?.quantity - clw1After) < 0.01, "6: CL_W1 = 455.49 m2 less the two architecture copies of structure walls (no double count once aligned)", { now: now2["walls | CL_W1 | True |  | m2"]?.quantity, expected: +clw1After.toFixed(2) });
// The alignment question said "Quantities do not change" and listed no affected line; the answer moved these lines.
const alignMoved = [...new Set(leftToOther.map((x) => x.line))];
t.ok(!(alignMoved.length && /Quantities do not change/i.test(align.message) && !(align.affectedLines ?? []).length),
  "4: the alignment question tells what its answer does to the BoQ (it says 'Quantities do not change' and lists no affected line)", { moved: alignMoved, affectedLines: align.affectedLines, message: align.message.slice(-120) });

let run3 = run2, d23 = { added: [], removed: [], changed: [] }, now3 = now2;
if (overlaps.length) {
  t.ok(overlaps.every((q) => q.blocking), "6: the overlaps found once aligned block by default (overlapBlocking, D87)", overlaps.map((q) => [q.id, q.blocking]));
  t.ok(run2.status === "needs_input", "6: an unanswered overlap keeps the run from 'complete' (BR-31)", run2.status);
  await page.goto(url("?tab=questions"), { waitUntil: "domcontentloaded" });
  await page.getByTestId("question-row").first().waitFor();
  await page.getByTestId("questions-kind").selectOption("overlap");
  await qa.shot(page, "QA-S-133-overlaps");
  for (const q of overlaps) {
    const answered = await answerInUi(q.id, "structure");
    t.ok(answered === "true", `5: ${q.id} answered "keep Structure" in the UI`, answered);
  }
  run3 = await generateUi(run2.id);
  now3 = fed.lineMap(await fed.runLines(est, run3.id));
  d23 = fed.diffLines(now2, now3);
  console.log(`INFO run 2 → run 3 (overlaps kept from structure): +${d23.added.length} -${d23.removed.length} ~${d23.changed.length}`);
  for (const c of d23.changed) console.log(`INFO   ~ ${c.key}: ${c.base.quantity} → ${c.now.quantity} ${c.now.unit} (elements ${c.base.elements} → ${c.now.elements})`);
  for (const k of d23.added) console.log(`INFO   + ${k}: ${now3[k].quantity}`);
  for (const k of d23.removed) console.log(`INFO   - ${k}: ${now2[k].quantity}`);
  // Every changed line must lose only architecture copies of the overlapping elements.
  const dropped = new Set(overlaps.flatMap((q) => q.guids ?? []));
  const linesWith = async (runId, key) => (await qa.must(est, "GET", `/runs/${runId}/lines/by-key?key=${encodeURIComponent(key)}`));
  const unexplained = [];
  for (const c of [...d23.changed, ...d23.removed.map((k) => ({ key: k }))]) {
    const a = await linesWith(run2.id, c.key);
    const b = d23.removed.includes(c.key) ? { trace: { elements: [] } } : await linesWith(run3.id, c.key);
    const ga = new Set((a.trace?.elements ?? a.line?.trace?.elements ?? []).map((e) => e.guid));
    const gb = new Set((b.trace?.elements ?? b.line?.trace?.elements ?? []).map((e) => e.guid));
    const lost = [...ga].filter((g) => !gb.has(g)), gained = [...gb].filter((g) => !ga.has(g));
    if (gained.length || lost.some((g) => !dropped.has(g))) unexplained.push({ key: c.key, lost: lost.filter((g) => !dropped.has(g)).slice(0, 3), gained: gained.slice(0, 3) });
  }
  t.ok(unexplained.length === 0, "6: every line that moved after the overlap answers lost only overlapping copies (quantities move only where the answers say)", unexplained.slice(0, 5));
}
const q3 = run3 === run2 ? q2 : await fed.questions(est, run3.id);
const open3 = q3.filter((q) => q.blocking && !q.decision);
t.ok(run3.status === "complete", "6: after the answers the run is complete", { status: run3.status, open: open3.map((q) => q.id) });
await page.goto(url(), { waitUntil: "domcontentloaded" });
await page.getByTestId("current-run").waitFor();
await qa.shot(page, "QA-S-133-final-header");
const complete = await page.getByTestId("run-complete").count();
t.ok(complete === 1, "6: the header shows 'complete'", complete);
const optionalLink = await page.getByTestId("models-to-check").getAttribute("data-optional").catch(() => null);
console.log(`INFO header: optional questions left ${optionalLink}`);

const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, page errors, failed requests or 5xx on the BoQ screens", problems.slice(0, 5));
await qa.evidence("QA-S-133-federation", {
  runSeconds1, run1: run1.status, run2: run2.status, run3: run3.status,
  questions1: q1.reduce((a, q) => ({ ...a, [q.kind + (q.blocking ? "*" : "")]: (a[q.kind + (q.blocking ? "*" : "")] ?? 0) + 1 }), {}),
  overlaps: overlaps.map((q) => ({ id: q.id, occurrences: q.occurrences, blocking: q.blocking })),
  otherAnswers,
  vsBaseline: { added: d1.added, removed: d1.removed, changed: d1.changed },
  run1to2: { added: d12.added, removed: d12.removed, changed: d12.changed.map((c) => ({ key: c.key, from: c.base.quantity, to: c.now.quantity, elements: [c.base.elements, c.now.elements] })) },
  run2to3: { added: d23.added, removed: d23.removed, changed: d23.changed.map((c) => ({ key: c.key, from: c.base.quantity, to: c.now.quantity, elements: [c.base.elements, c.now.elements] })) },
  ids: { project: P.project.id, boq: boq.id, runs: [run1.id, run2.id, run3.id] },
});
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
