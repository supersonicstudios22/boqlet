// QA-S-075 · Re-running unchanged inputs is deterministic (estimator; API). S07 with answered questions: two runs on the
// same inputs and decisions must have identical lines (key, quantity, unit, description, codes, elements), identical
// question ids and every decision re-applied.
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-075");
const { org, project, people } = await run.runOrg("s075", ["est"]);
const { est } = people;
const arc = await run.modelWith(est, project.id, "S07", "ARC");
const acme = await run.presetVersionId(est, org.id, "classification", "acme-cost-codes");
const boq = await qa.createBoq(est, project.id, "Determinism", { models: [{ modelId: arc.model.id, modelVersionId: arc.version.id, discipline: "architecture" }], classificationVersionIds: [acme] });
const rev = boq.currentRevision.id;

const snapshot = async (runId) => {
  const lines = (await qa.allLines(est, runId)).map((l) => ({ key: l.key, quantity: l.quantity, unit: l.unit, description: l.description, codes: l.codes, source: l.source, elements: (l.trace?.elements ?? []).map((e) => `${e.guid}:${e.quantity}`).sort() }));
  const questions = (await run.questions(est, runId)).map((q) => ({ id: q.id, kind: q.kind, blocking: q.blocking, decision: q.decision?.answer ?? null }));
  return { lines: lines.sort((a, b) => a.key.localeCompare(b.key)), questions: questions.sort((a, b) => a.id.localeCompare(b.id)) };
};

try {
  const r0 = await run.generateAndWait(est, rev);
  t.ok(r0.status === "needs_input", "the first S07 run needs input", `${r0.status} ${JSON.stringify(r0.stats)}`);
  const q0 = await run.questions(est, r0.id);
  // Answer every blocking question and a few of each other kind.
  const pick = [...q0.filter((q) => q.blocking), ...["contradiction", "unknown_name", "unmatched"].flatMap((k) => q0.filter((q) => q.kind === k && !q.blocking).slice(0, 3))];
  const saved = await run.answer(est, project.id, pick);
  t.ok(saved.decisions.length === pick.length, `${pick.length} answers stored`, saved.decisions.length);

  const r1 = await run.generateAndWait(est, rev);
  // Change an input and revert it, then Generate again on identical inputs.
  await qa.must(est, "PATCH", `/revisions/${rev}`, { inputs: { classificationVersionIds: [] } });
  const mid = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.pendingChanges;
  await qa.must(est, "PATCH", `/revisions/${rev}`, { inputs: { classificationVersionIds: [acme] } });
  const after = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.pendingChanges;
  t.ok(mid.length > 0 && after.length === 0, "a changed and reverted input leaves no pending change", { mid, after });
  const r2 = await run.generateAndWait(est, rev);
  t.ok(r1.id !== r2.id, "a new run was made on the same inputs");
  t.ok(r1.status === r2.status, "same status", [r1.status, r2.status]);
  const s1 = await snapshot(r1.id), s2 = await snapshot(r2.id);
  const lineDiffs = [];
  const m2 = new Map(s2.lines.map((l) => [l.key, l]));
  for (const l of s1.lines) { const o = m2.get(l.key); if (JSON.stringify(o) !== JSON.stringify(l)) lineDiffs.push({ key: l.key, r1: l.quantity, r2: o?.quantity }); }
  t.ok(s1.lines.length === s2.lines.length && lineDiffs.length === 0, "identical lines and quantities (key, quantity, unit, description, codes, source, element quantities)", { n: [s1.lines.length, s2.lines.length], diffs: lineDiffs.slice(0, 5) });
  t.ok(JSON.stringify(s1.questions.map((q) => q.id)) === JSON.stringify(s2.questions.map((q) => q.id)), "identical question ids (BR-04, rule 9)", { n: [s1.questions.length, s2.questions.length] });
  t.ok(JSON.stringify(s1.questions) === JSON.stringify(s2.questions), "identical questions with the same decisions");
  t.ok(r1.stats.decisionsApplied === r2.stats.decisionsApplied && r2.stats.decisionsApplied >= pick.length, "every decision re-applied", [r1.stats.decisionsApplied, r2.stats.decisionsApplied, pick.length]);
  // Ids also equal the unanswered first run's (an answer doesn't rename a question).
  const ids0 = new Set(q0.map((q) => q.id));
  t.ok(pick.every((q) => s2.questions.some((x) => x.id === q.id && x.decision !== null)), "each answered question keeps its id and its answer in the later runs");
  const newIds = s2.questions.filter((q) => !ids0.has(q.id)).map((q) => q.id);
  t.ok(newIds.length === 0 || newIds.every((id) => !id.includes("undefined")), "questions that appear after answering are derived ones, not renamed ones", newIds.slice(0, 5));
  const r3 = await run.generateAndWait(est, rev);
  const s3 = await snapshot(r3.id);
  t.ok(JSON.stringify(s3) === JSON.stringify(s2), "a third run on the same inputs is identical too");
  // compareRuns: no differences.
  let cmp = await qa.call(est, "POST", `/runs/${r2.id}/compare`, { againstRunId: r1.id });
  for (let i = 0; i < 120 && cmp.status === 202; i++) { await qa.sleep(1000); cmp = await qa.call(est, "POST", `/runs/${r2.id}/compare`, { againstRunId: r1.id }); }
  const summary = cmp.body?.summary ?? {};
  const moved = ["linesAdded", "linesRemoved", "linesChanged", "elementsAdded", "elementsRemoved", "elementsChanged", "questionsNew", "questionsResolved"].filter((k) => summary[k]);
  t.ok(cmp.status === 200 && moved.length === 0 && !(summary.inputsChanged ?? []).length, "compareRuns finds no change between the two runs", { status: cmp.status, summary });
  await qa.evidence("QA-S-075", { runs: [r0.id, r1.id, r2.id, r3.id], answered: pick.length, lines: s1.lines.length, questions: s1.questions.length, decisionsApplied: [r1.stats.decisionsApplied, r2.stats.decisionsApplied], lineDiffs, compare: { status: cmp.status, summary } });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
}
process.exit(t.done() === "pass" ? 0 : 1);
