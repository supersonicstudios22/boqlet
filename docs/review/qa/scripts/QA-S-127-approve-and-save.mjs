// QA-S-127 · Approve, edit after approval (an answer reopens it, the UI warns and lists the versions), save the
// approved version. Org with approvalRequired on, fourEyes off. "Ver A" and a second BoQ "Ver B" on the same model.
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-127");
const s = await v.setup({ prefix: "qa-ver-ap", approval: true, sample: "S01", people: ["lead", "est", "appr", "appr2", "viewer"] });
const { owner, people: P, boq, project, model, version } = s;
const R = boq.currentRevision.id;
const status = async () => (await v.getBoq(owner, boq.id)).currentRevision.status;
// Ver B on the same model: its questions are the same project-wide questions
const boqB = await qa.createBoq(P.est, project.id, "Ver B", { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
const runB = await v.runOn(P.est, boqB.currentRevision.id);
t.ok(["complete", "needs_input"].includes(runB.status), "pre: Ver B has a run");

// 1. Submit, approve (UI as the approver)
t.ok((await v.submit(P.est, R, [P.appr.id, P.appr2.id], "ready")).status === 200, "estimator submits to appr and appr2");
for (const role of ["est", "viewer"]) {
  const r = await qa.call(P[role], "POST", `/revisions/${R}/approve`, {});
  t.ok(r.status === 403, `${role} cannot approve`, `${r.status} ${v.code(r)}`);
}
const browser = await chromium.launch();
const ctxA = await qa.signedInContext(browser, P.appr);
const pa = await ctxA.newPage(); pa.setDefaultTimeout(60_000);
await pa.goto(v.boqUrl(s, "?tab=review"), { waitUntil: "domcontentloaded" });
await pa.getByTestId("approve").click();
await pa.locator('[data-testid="review-strip"][data-status="approved"]').waitFor();
let rev = (await v.getBoq(owner, boq.id)).currentRevision;
t.ok(rev.status === "approved" && rev.approvedBy?.id === P.appr.id && rev.approvedAt, "approved by appr", { status: rev.status, by: rev.approvedBy?.name });
t.ok(v.audit(project.id, "revision.approved").length === 1, "revision.approved audited");
t.ok((await v.notifications(P.est)).some((n) => n.kind === "revision.approved"), "the submitter is told in the app");
const mail = await qa.waitMail(P.est.email, /was approved/i, 240_000).catch(() => null);
t.ok(mail && v.subject(mail.subject).includes("Ver A") && v.subject(mail.subject).includes(project.name), "the submitter gets an email naming BoQ and project", v.subject(mail?.subject));
t.ok((await v.notifications(P.appr2)).some((n) => n.kind === "revision.approved"), "the other chosen reviewer is told");
const twice = await qa.call(P.appr2, "POST", `/revisions/${R}/approve`, {});
t.ok(twice.status === 409 && v.code(twice) === "invalid_transition", "approving an approved version: 409 invalid_transition", `${twice.status} ${v.code(twice)}`);
const reqAfter = await qa.call(P.appr2, "POST", `/revisions/${R}/request-changes`, { comment: "late" });
t.ok(reqAfter.status === 409, "request changes on an approved version: 409", `${reqAfter.status} ${v.code(reqAfter)}`);
// Generate on approved: refused
const gen = await qa.call(P.est, "POST", `/revisions/${R}/runs`);
t.ok(gen.status === 409 && v.code(gen) === "revision_in_review", "Generate on an approved version: 409 revision_in_review", `${gen.status} ${v.code(gen)}`);
// estimator and viewer cannot save the approved version
for (const role of ["est", "viewer"]) {
  const r = await qa.call(P[role], "POST", `/revisions/${R}/issue`, {});
  t.ok(r.status === 403, `${role} cannot save the approved version`, `${r.status} ${v.code(r)}`);
}

// 2. The estimator answers, in Ver B's Questions tab, a question Ver A's run uses: the UI warns and lists Ver A
const qs = await v.questions(P.est, runB.id);
const q = qs.find((x) => x.blocking) ?? qs[0];
const dry = await qa.call(P.est, "POST", `/projects/${project.id}/decisions?dryRun=true`, { decisions: [{ questionId: q.id, kind: q.kind, answer: v.answerFor(q) }] });
t.ok(dry.status === 200 && (dry.body.reopenedRevisions ?? []).some((r) => r.boqId === boq.id && r.status === "approved"), "dry run lists Ver A's approved version as reopened", dry.body?.reopenedRevisions);
t.ok((await status()) === "approved", "the dry run changes nothing");
const ctxE = await qa.signedInContext(browser, P.est);
const pe = await ctxE.newPage(); pe.setDefaultTimeout(60_000);
await pe.goto(`${qa.APP}/${s.org.slug}/projects/${project.id}/boqs/${boqB.id}?tab=questions`, { waitUntil: "domcontentloaded" });
await pe.getByTestId("question-row").first().waitFor();
const row = pe.getByTestId("question-row").filter({ hasText: q.raw ?? q.params?.raw ?? "" }).first();
const control = row.getByTestId("answer-control").first();
let warned = false;
try {
  await control.click();
  await pe.keyboard.type("concrete");
  await qa.sleep(800);
  await pe.keyboard.press("Enter");
  await pe.getByTestId("reopen-warning").waitFor({ timeout: 20_000 });
  warned = true;
} catch { /* recorded below */ }
t.ok(warned, "UI: answering asks first (reopen warning)");
if (warned) {
  const text = await pe.getByTestId("reopen-warning").textContent();
  t.ok(text.includes("Ver A"), "UI: the warning lists Ver A", text.replace(/\s+/g, " ").slice(0, 200));
  await qa.shot(pe, "QA-S-127-reopen-warning");
  t.ok((await status()) === "approved", "nothing changes before confirming the warning");
  await pe.getByTestId("reopen-confirm").click();
  await qa.sleep(2000);
} else {
  await qa.shot(pe, "QA-S-127-answer-ui");
  await v.answer(P.est, project.id, [q]);
}
t.ok((await status()) === "draft", "the answer sent Ver A back to draft (BR-23)", await status());
const w = v.audit(project.id, "revision.review_withdrawn");
t.ok(w.some((x) => x[3].includes("decision_changed")), "revision.review_withdrawn audited (decision_changed)");
t.ok((await v.notifications(P.appr)).some((n) => n.kind === "revision.review_withdrawn"), "the reviewers are told");
rev = (await v.getBoq(owner, boq.id)).currentRevision;
t.ok((rev.pendingChanges ?? []).length > 0, "Ver A now has a pending change (the answer)", rev.pendingChanges);

// 3. Generate, submit, approve again (this time the lead approves)
await v.runOn(P.est, R);
t.ok((await v.submit(P.est, R, [P.lead.id], "again")).status === 200, "resubmitted to the lead");
const la = await qa.call(P.lead, "POST", `/revisions/${R}/approve`, { comment: "ok" });
t.ok(la.status === 200 && la.body.status === "approved", "the lead approves", `${la.status} ${v.code(la)}`);
// 4. The lead saves the approved version (as the approver: allowed without strict four-eyes); UI button
const ctxL = await qa.signedInContext(browser, P.lead);
const pl = await ctxL.newPage(); pl.setDefaultTimeout(60_000);
await pl.goto(v.boqUrl(s), { waitUntil: "domcontentloaded" });
await pl.getByTestId("save-approved").click();
const dlg = pl.getByTestId("save-version-dialog");
await dlg.waitFor();
t.ok((await dlg.getAttribute("data-mode")) === "saveApproved", "the save dialog is in saveApproved mode");
t.ok((await dlg.getByTestId("save-not-modelled-tick").count()) === 0, "no second tick (given at submit)");
await dlg.getByTestId("version-note").fill("Approved issue");
await dlg.getByTestId("save-version-submit").click();
await dlg.waitFor({ state: "hidden" });
const revs = await v.revisions(owner, boq.id);
const saved = revs.find((r) => r.id === R);
t.ok(saved.status === "issued" && saved.label === "A" && saved.approvedBy?.id === P.lead.id && saved.issuedBy?.id === P.lead.id, "A is issued, approved and saved by the lead", { status: saved.status, label: saved.label });
const next = revs.find((r) => r.status === "draft");
t.ok(next && next.label === "B" && next.basedOnRevisionId === R, "a new working version B opens", next?.label);
t.ok(saved.openQuestionsAtSave !== null && saved.openQuestionsAtSave !== undefined, "A records its open questions", saved.openQuestionsAtSave);
// a write to the saved approved version
const locked = await qa.call(P.lead, "POST", `/revisions/${R}/reopen`);
t.ok(locked.status === 409 && v.code(locked) === "revision_locked", "withdraw on the saved version: 409 revision_locked", `${locked.status} ${v.code(locked)}`);
const problems = [...ctxA.qa.problems(), ...ctxE.qa.problems(), ...ctxL.qa.problems()];
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 5));
await browser.close();
const r = t.done();
console.log(`QA-S-127: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
