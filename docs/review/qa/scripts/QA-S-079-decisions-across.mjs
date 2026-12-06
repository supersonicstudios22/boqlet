// QA-S-079 · Decisions apply to every BoQ of the project and across model versions (estimator; API). S07.
// v2 is S07 uploaded again (identical bytes: the org's parse is reused, BR-08); v3 is S07 with one comment added to
// its header (other bytes, parsed afresh; the same elements and GlobalIds).
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-079");
const { project, people } = await run.runOrg("s079", ["est"]);
const { est } = people;
const arc = await run.modelWith(est, project.id, "S07", "ARC");
const input = (versionId) => ({ models: [{ modelId: arc.model.id, modelVersionId: versionId, discipline: "architecture" }] });
const ids = (qs) => qs.map((q) => q.id).sort();
try {
  const a = await qa.createBoq(est, project.id, "Tender A", input(arc.version.id));
  const a0 = await run.generateAndWait(est, a.currentRevision.id);
  const q0 = await run.questions(est, a0.id);
  // Answer every blocking question and every contradiction and a few names.
  const pick = q0.filter((q) => q.blocking || q.kind === "contradiction").concat(q0.filter((q) => q.kind === "unknown_name" && !q.blocking).slice(0, 4));
  await run.answer(est, project.id, pick);
  const a1 = await run.generateAndWait(est, a.currentRevision.id);
  t.ok(a1.status === "complete", "Tender A is complete once its blocking questions are answered", `${a1.status} ${a1.stats.blockingQuestions}`);
  const qa1 = await run.questions(est, a1.id);

  // 1. A second BoQ on the same model: the answers already apply (BR-05).
  const b = await qa.createBoq(est, project.id, "Cost check", input(arc.version.id));
  const b0 = await run.generateAndWait(est, b.currentRevision.id);
  const qb = await run.questions(est, b0.id);
  t.ok(b0.status === "complete" && b0.stats.decisionsApplied === a1.stats.decisionsApplied, "the second BoQ's first run is complete, with every decision applied", { status: b0.status, applied: [b0.stats.decisionsApplied, a1.stats.decisionsApplied] });
  t.ok(pick.every((p) => qb.some((q) => q.id === p.id && q.decision)), "every answered question shows as answered in the second BoQ");
  t.ok(JSON.stringify(ids(qb)) === JSON.stringify(ids(qa1)), "both BoQs list the same question ids");

  // 2. v2: the same file uploaded again; use it and Generate.
  const up2 = await qa.uploadVersion(est, arc.model.id, qa.samplePath("S07"), "S07-revit-arc-ifc4-v2.ifc");
  const v2 = await qa.waitVersion(est, up2.version.id, 2_400_000);
  t.ok(v2.status === "ready" && v2.number === 2, "v2 is ready", `${v2.status} ${v2.number} identical=${v2.identicalToNumber ?? v2.identical_to_number ?? "?"}`);
  const boqA = await qa.must(est, "GET", `/boqs/${a.id}`);
  t.ok(boqA.newModelVersionsAvailable === true, "the BoQ says a newer model version exists");
  await qa.must(est, "PATCH", `/revisions/${a.currentRevision.id}`, { inputs: input(v2.id) });
  const a2 = await run.generateAndWait(est, a.currentRevision.id);
  const q2 = await run.questions(est, a2.id);
  t.ok(a2.status === "complete" && a2.stats.decisionsApplied === a1.stats.decisionsApplied, "on v2 the earlier answers still apply (same status and decisions applied)", { status: a2.status, applied: a2.stats.decisionsApplied });
  t.ok(JSON.stringify(ids(q2)) === JSON.stringify(ids(qa1)), "v2: the same question ids, no new questions (FL-3 step 4)", { v1: q2.length, new: q2.filter((q) => !qa1.some((x) => x.id === q.id)).map((q) => q.id).slice(0, 3) });

  // 3. v3: the file parsed afresh.
  const up3 = await qa.uploadVersion(est, arc.model.id, await run.freshCopy("S07"), "S07-revit-arc-ifc4-v3.ifc");
  const v3 = await qa.waitVersion(est, up3.version.id, 2_400_000);
  t.ok(v3.status === "ready", "v3 (other bytes) is parsed and ready", v3.status);
  await qa.must(est, "PATCH", `/revisions/${a.currentRevision.id}`, { inputs: input(v3.id) });
  const a3 = await run.generateAndWait(est, a.currentRevision.id);
  const q3 = await run.questions(est, a3.id);
  const fresh = q3.filter((q) => !qa1.some((x) => x.id === q.id)).map((q) => q.id);
  t.ok(a3.status === "complete" && a3.stats.decisionsApplied === a1.stats.decisionsApplied, "on a re-parsed version the answers still apply (deterministic ids)", { status: a3.status, applied: a3.stats.decisionsApplied });
  t.ok(fresh.length === 0 && q3.length === qa1.length, "a re-parsed version asks no new question", { n: [qa1.length, q3.length], fresh: fresh.slice(0, 3) });
  const l1 = await run.lineMap(est, a1.id), l3 = await run.lineMap(est, a3.id);
  t.ok(JSON.stringify(l1) === JSON.stringify(l3), "the re-parsed version gives the same lines and quantities");
  await qa.evidence("QA-S-079", { answered: pick.length, a1: a1.stats, b0: b0.stats, a2: a2.stats, a3: a3.stats, fresh });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
}
process.exit(t.done() === "pass" ? 0 : 1);
