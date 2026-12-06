// QA-S-124 · Submit for review with chosen reviewers (UI + MailHog); QA-S-125 · Request changes needs a comment.
// Org qa-ver-on (Team, approvalRequired on), BoQ "Ver A" on S01 (2 open blocking questions).
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-124");
const s = await v.setup({ prefix: "qa-ver-on", approval: true, sample: "S01" });
const { owner, people: P, boq, project } = s;
const R = boq.currentRevision.id;
const tabsOf = (page) => page.locator('nav [data-testid^="tab-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").slice(4)));

// Reviewer candidates come from the API: leads and approvers (owner acts as lead), not the estimator or viewer
const cand = await qa.must(P.est, "GET", `/revisions/${R}/reviewer-candidates`);
const candIds = cand.map((m) => m.user.id);
const expectIds = [owner.id, P.lead.id, P.lead2.id, P.appr.id, P.appr2.id];
t.ok(expectIds.every((id) => candIds.includes(id)), "candidates: owner, both leads, both approvers", cand.map((m) => `${m.user.name}:${m.role}`));
t.ok(!candIds.includes(P.est.id) && !candIds.includes(P.viewer.id), "candidates exclude the estimator and the viewer");

// Ineligible reviewers by API (while the version is still a draft)
for (const [what, id] of [["the viewer", P.viewer.id], ["the estimator", P.est.id], ["a stranger", "01a24a2d-0000-7000-8000-000000000001"]]) {
  const r = await qa.call(P.est, "POST", `/revisions/${R}/submit`, { reviewerIds: [id], notModelledConfirmed: true });
  t.ok(r.status === 400 && v.code(r) === "invalid_reviewer", `choosing ${what} as reviewer: 400 invalid_reviewer`, `${r.status} ${v.code(r)}`);
}
const empty = await qa.call(P.est, "POST", `/revisions/${R}/submit`, { reviewerIds: [], notModelledConfirmed: true });
t.ok(empty.status === 400, "no reviewers: 400", `${empty.status} ${v.code(empty)}`);
const noTick = await qa.call(P.est, "POST", `/revisions/${R}/submit`, { reviewerIds: [P.appr.id] });
t.ok(noTick.status === 400, "submit without the not-modelled tick: 400", `${noTick.status} ${v.code(noTick)}`);
// Roles that may not submit
for (const role of ["appr", "viewer"]) {
  const r = await qa.call(P[role], "POST", `/revisions/${R}/submit`, { reviewerIds: [P.appr.id], notModelledConfirmed: true });
  t.ok(r.status === 403, `${role} cannot submit`, `${r.status} ${v.code(r)}`);
}
// Saving directly with approval on: estimator 403; approver 409 not_approved
const est403 = await qa.call(P.est, "POST", `/revisions/${R}/issue`, { notModelledConfirmed: true });
t.ok(est403.status === 403, "estimator cannot save with approval on", `${est403.status} ${v.code(est403)}`);
const appr409 = await qa.call(P.appr, "POST", `/revisions/${R}/issue`, {});
t.ok(appr409.status === 409 && v.code(appr409) === "not_approved", "approver saving a draft: 409 not_approved", `${appr409.status} ${v.code(appr409)}`);

// UI: submit as the estimator
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, P.est);
const page = await ctx.newPage(); page.setDefaultTimeout(60_000);
await page.goto(v.boqUrl(s), { waitUntil: "domcontentloaded" });
await page.getByTestId("submit-for-review").waitFor();
t.ok(!(await tabsOf(page)).includes("review"), "no Review tab while the version is a draft");
t.ok((await page.getByTestId("save-version").count()) === 0, "no Save version with approval on (Submit instead)");
await page.getByTestId("submit-for-review").click();
const dlg = page.getByTestId("submit-dialog");
await dlg.waitFor();
await dlg.getByTestId("reviewer").first().waitFor();
const shownNames = await dlg.getByTestId("reviewer").evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));
t.ok(shownNames.length === cand.length, "the dialog lists exactly the API's candidates", shownNames);
await dlg.locator('[data-testid="reviewer"][data-name="Ver appr"]').check();
await dlg.locator('[data-testid="reviewer"][data-name="Ver appr2"]').check();
const message = "Please check the walls — díky, Đorđe";
await dlg.getByTestId("submit-message").fill(message);
t.ok(await dlg.getByTestId("submit-review").isDisabled(), "Submit stays disabled until the tick");
await dlg.getByTestId("save-not-modelled-tick").check();
await qa.shot(page, "QA-S-124-submit-dialog");
await dlg.getByTestId("submit-review").click();
await dlg.waitFor({ state: "hidden" });
await page.getByTestId("review-strip").waitFor();
const rev = (await v.getBoq(owner, boq.id)).currentRevision;
t.ok(rev.status === "in_review", "revision is in_review", rev.status);
t.ok((rev.reviewers ?? []).map((r) => r.id).sort().join() === [P.appr.id, P.appr2.id].sort().join(), "reviewers are appr and appr2");
t.ok(rev.submittedBy?.id === P.est.id, "submittedBy is the estimator");
t.ok((rev.reviewComments ?? []).some((c) => c.text === message), "the message is the first review comment");
t.ok(v.audit(project.id, "revision.submitted").length === 1, "revision.submitted audited");
t.ok((await tabsOf(page)).includes("review"), "the Review tab shows while in review");
// Reviewers told in the app and by email
for (const role of ["appr", "appr2"]) {
  const n = (await v.notifications(P[role])).find((x) => x.kind === "revision.review_requested");
  t.ok(n && n.params?.project && n.params?.message === message && n.params?.openQuestions === 2, `${role} notified in app (project, message, 2 open questions)`, n?.params);
  const mail = await qa.waitMail(P[role].email, /review/i, 240_000).catch(() => null);
  t.ok(mail, `${role} gets an email`, mail?.subject);
  if (mail) {
    t.ok(v.subject(mail.subject).includes("Ver A") && v.subject(mail.subject).includes(project.name), `${role}'s email subject names the BoQ and the project`, v.subject(mail.subject));
    t.ok(/2 questions open/.test(mail.body), `${role}'s email says 2 questions open (G-009)`, mail.body.slice(0, 300));
    t.ok(mail.body.includes(message), `${role}'s email carries the submitter's message`);
    t.ok(mail.body.includes("Ver est"), `${role}'s email names who asked for the review`, mail.body.replace(/\s+/g, " ").slice(0, 300));
  }
}
t.ok(!(await v.notifications(P.est)).some((x) => x.kind === "revision.review_requested"), "the submitter is not notified");
t.ok(!(await v.notifications(P.lead)).some((x) => x.kind === "revision.review_requested"), "a lead not chosen is not asked");
// Submitting again while in review
const again = await qa.call(P.est, "POST", `/revisions/${R}/submit`, { reviewerIds: [P.appr.id], notModelledConfirmed: true });
t.ok(again.status === 409 && v.code(again) === "invalid_transition", "submit while in review: 409 invalid_transition", `${again.status} ${v.code(again)}`);
// The reviewer opens the Review tab
const ctxA = await qa.signedInContext(browser, P.appr);
const pa = await ctxA.newPage(); pa.setDefaultTimeout(60_000);
await pa.goto(v.boqUrl(s, "?tab=review"), { waitUntil: "domcontentloaded" });
await pa.getByTestId("review-tab").waitFor();
t.ok((await pa.getByTestId("review-comment").first().textContent()).includes(message), "the reviewer reads the message on the Review tab");
t.ok(await pa.getByTestId("approve").isVisible() && await pa.getByTestId("request-changes").isVisible(), "the reviewer has Approve and Request changes");
await qa.shot(pa, "QA-S-124-review-tab-approver");
// The viewer sees the strip read-only
const ctxV = await qa.signedInContext(browser, P.viewer);
const pv = await ctxV.newPage(); pv.setDefaultTimeout(60_000);
await pv.goto(v.boqUrl(s, "?tab=review"), { waitUntil: "domcontentloaded" });
await pv.getByTestId("review-tab").waitFor();
t.ok((await pv.getByTestId("approve").count()) === 0 && (await pv.getByTestId("review-comment-text").count()) === 0, "the viewer has no Approve and no comment box");
const r124 = t.done();

// =========================================================================================== QA-S-125
const u = qa.checks("QA-S-125");
// 1. Comment on the review in the UI (approver), with a line
await pa.getByTestId("review-comment-text").fill("Wall thickness looks off — ověřte prosím");
const lineOpt = await pa.getByTestId("review-comment-line").locator("option").nth(1).getAttribute("value");
await pa.getByTestId("review-comment-line").selectOption(lineOpt);
await pa.getByTestId("review-comment-post").click();
await pa.locator('[data-testid="review-comment"][data-line]:not([data-line=""])').first().waitFor();
const comments = (await v.getBoq(owner, boq.id)).currentRevision.reviewComments ?? [];
const c1 = comments.find((c) => c.text.startsWith("Wall thickness"));
u.ok(c1 && c1.by?.id === P.appr.id && c1.at && c1.lineKey === lineOpt, "comment listed with author, time and line", c1);
const commented = v.audit(project.id, "revision.commented");
u.ok(commented.length === 1 && !commented[0][3].includes("Wall thickness"), "revision.commented audited (text not in the audit, TF-091)", commented[0]?.[3]);
// Roles: the estimator may comment, the viewer not
const ce = await qa.call(P.est, "POST", `/revisions/${R}/comments`, { text: "answering" });
u.ok(ce.status === 201, "the estimator comments", ce.status);
const cv = await qa.call(P.viewer, "POST", `/revisions/${R}/comments`, { text: "x" });
u.ok(cv.status === 403, "the viewer cannot comment", `${cv.status} ${v.code(cv)}`);
const cblank = await qa.call(P.appr, "POST", `/revisions/${R}/comments`, { text: "   " });
u.ok(cblank.status === 400, "a blank comment: 400", `${cblank.status} ${v.code(cblank)}`);
// 2. Request changes: roles, then without a comment, then with one (UI)
for (const role of ["est", "viewer"]) {
  const r = await qa.call(P[role], "POST", `/revisions/${R}/request-changes`, { comment: "x" });
  u.ok(r.status === 403, `${role} cannot request changes`, `${r.status} ${v.code(r)}`);
}
for (const body of [{ comment: "" }, { comment: "  " }, {}]) {
  const r = await qa.call(P.appr, "POST", `/revisions/${R}/request-changes`, body);
  u.ok(r.status === 400, `request changes with ${JSON.stringify(body)}: 400`, `${r.status} ${v.code(r)}`);
}
u.ok((await v.getBoq(owner, boq.id)).currentRevision.status === "in_review", "still in review after the refused requests");
await pa.getByTestId("request-changes").click();
const rd = pa.getByTestId("request-changes-dialog");
await rd.waitFor();
u.ok(await rd.getByTestId("request-changes-submit").isDisabled(), "UI: Send is disabled without a comment");
await rd.getByTestId("request-comment").fill("Please re-check the opening deduction.");
await rd.getByTestId("request-changes-submit").click();
await rd.waitFor({ state: "hidden" });
const after = (await v.getBoq(owner, boq.id)).currentRevision;
u.ok(after.status === "draft", "after Request changes the revision is draft", after.status);
u.ok((after.reviewComments ?? []).some((c) => c.outcome === "changes_requested" && c.text.includes("opening deduction")), "the comment is kept with outcome changes_requested");
u.ok(v.audit(project.id, "revision.changes_requested").length === 1, "revision.changes_requested audited");
const told = (await v.notifications(P.est)).find((x) => x.kind === "revision.changes_requested");
u.ok(told, "the submitter is told in the app", told?.params);
const mail = await qa.waitMail(P.est.email, /requested changes on a BoQ/i, 240_000).catch(() => null);
u.ok(mail, "the submitter gets an email", mail?.subject);
if (mail) u.ok(mail.body.includes("opening deduction"), "the email carries the reviewer's comment", mail.body.replace(/\s+/g, " ").slice(0, 300));
const other = (await v.notifications(P.appr2)).find((x) => x.kind === "revision.changes_requested");
u.ok(other, "the other chosen reviewer is told someone handled the review");
// Request changes once more on a draft: invalid transition
const twice = await qa.call(P.appr, "POST", `/revisions/${R}/request-changes`, { comment: "again" });
u.ok(twice.status === 409 && v.code(twice) === "invalid_transition", "request changes on a draft: 409 invalid_transition", `${twice.status} ${v.code(twice)}`);
await page.reload({ waitUntil: "domcontentloaded" });
await page.getByTestId("submit-for-review").waitFor();
u.ok(!(await tabsOf(page)).includes("review"), "the Review tab is gone once draft again");
await qa.shot(pa, "QA-S-125-after-request");
const problems = [...ctx.qa.problems(), ...ctxA.qa.problems(), ...ctxV.qa.problems()];
u.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 5));
await browser.close();
const r125 = u.done();
console.log(`QA-S-124: ${r124.toUpperCase()}`);
console.log(`QA-S-125: ${r125.toUpperCase()}`);
process.exit(r124 === "pass" && r125 === "pass" ? 0 : 1);
