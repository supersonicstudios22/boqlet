// QA-S-128 · Four-eyes, only the chosen reviewers, strict four-eyes (approver ≠ saver).
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-128");
const s = await v.setup({ prefix: "qa-ver-4e", approval: true, sample: "S01" });
const { owner, people: P, boq, org, project } = s;
const R0 = boq.currentRevision.id;
const cur = async () => (await v.getBoq(owner, boq.id)).currentRevision;
const permsOf = async (who) => (await v.getBoq(who, boq.id)).currentRevision.permissions;
const setOpt = async (patch) => { const r = await v.setSettings(owner, org.id, patch); if (r.status !== 200) throw new Error(`settings ${r.status} ${JSON.stringify(r.body)}`); };
// who may change the settings: a lead (org member) may not
const leadSet = await qa.call(P.lead, "PATCH", `/orgs/${org.id}`, { settings: { fourEyes: true } });
t.ok(leadSet.status === 403 || leadSet.status === 404, "a project lead (org member) cannot switch four-eyes on", `${leadSet.status} ${v.code(leadSet)}`);
await setOpt({ fourEyes: true });

// 1. The lead submits, then tries to approve and to save
let R = R0;
t.ok((await v.submit(P.lead, R, [P.appr.id, P.lead2.id], "four-eyes")).status === 200, "the lead submits");
let p = await permsOf(P.lead);
t.ok(p.approve === false, "the submitter's approve permission is false", p.approve);
const la = await qa.call(P.lead, "POST", `/revisions/${R}/approve`, {});
t.ok(la.status === 403 && v.code(la) === "four_eyes", "the submitting lead approving: 403 four_eyes", `${la.status} ${v.code(la)}`);
const lrc = await qa.call(P.lead, "POST", `/revisions/${R}/request-changes`, { comment: "self" });
console.log(`INFO the submitting lead requesting changes on their own submission: ${lrc.status} ${v.code(lrc)}`);
if (lrc.status === 200) await v.submit(P.lead, R, [P.appr.id, P.lead2.id], "again");
const ok1 = await qa.call(P.appr, "POST", `/revisions/${R}/approve`, {});
t.ok(ok1.status === 200, "another approver approves", `${ok1.status} ${v.code(ok1)}`);
p = await permsOf(P.lead);
t.ok(p.saveApproved === false, "the submitter's saveApproved is false", p.saveApproved);
const ls = await qa.call(P.lead, "POST", `/revisions/${R}/issue`, {});
t.ok(ls.status === 403 && v.code(ls) === "four_eyes", "the submitting lead saving: 403 four_eyes", `${ls.status} ${v.code(ls)}`);
const os = await qa.call(owner, "POST", `/revisions/${R}/issue`, {});
t.ok(os.status === 200 && os.body.status === "issued", "the owner (not the submitter) saves", `${os.status} ${v.code(os)}`);

// 2. Only the chosen reviewers
await setOpt({ onlyChosenReviewers: true });
R = (await cur()).id;
t.ok((await v.submit(P.est, R, [P.appr.id, P.lead2.id], "chosen")).status === 200, "the estimator submits to appr and lead2");
for (const role of ["owner", "appr2", "lead"]) {
  const who = role === "owner" ? owner : P[role];
  const pp = await permsOf(who);
  t.ok(pp.approve === false, `${role} (not chosen): approve permission false`, pp.approve);
  const r = await qa.call(who, "POST", `/revisions/${R}/approve`, {});
  t.ok(r.status === 403 && v.code(r) === "not_chosen_reviewer", `${role} approving: 403 not_chosen_reviewer`, `${r.status} ${v.code(r)}`);
  const rc = await qa.call(who, "POST", `/revisions/${R}/request-changes`, { comment: "x" });
  t.ok(rc.status === 403 && v.code(rc) === "not_chosen_reviewer", `${role} requesting changes: 403 not_chosen_reviewer`, `${rc.status} ${v.code(rc)}`);
}
t.ok((await permsOf(P.appr)).approve === true, "appr (chosen) may approve");
// Withdraw (POST /revisions/{r}/reopen) by an approver who was not chosen: it ends the review without a comment
const p2 = await permsOf(P.appr2);
const wd = await qa.call(P.appr2, "POST", `/revisions/${R}/reopen`);
t.ok(wd.status === 403 && p2.withdraw === false, "appr2 (not chosen) cannot end the review by Withdraw either", `${wd.status} ${v.code(wd)} withdraw=${p2.withdraw}`);
if (wd.status === 200) await v.submit(P.est, R, [P.appr.id, P.lead2.id], "chosen again");
// UI: the owner sees no Approve button
const browser = await chromium.launch();
const ctxO = await qa.signedInContext(browser, owner);
const po = await ctxO.newPage(); po.setDefaultTimeout(60_000);
await po.goto(v.boqUrl(s, "?tab=review"), { waitUntil: "domcontentloaded" });
await po.getByTestId("review-strip").waitFor();
t.ok((await po.getByTestId("approve").count()) === 0, "UI: the owner (not chosen) has no Approve button");
await qa.shot(po, "QA-S-128-not-chosen-owner");
const before = (await v.notifications(P.lead2)).filter((n) => n.kind === "revision.approved").length;
const ap = await qa.call(P.appr, "POST", `/revisions/${R}/approve`, {});
t.ok(ap.status === 200, "appr (chosen) approves", `${ap.status} ${v.code(ap)}`);
const lead2Told = (await v.notifications(P.lead2)).filter((n) => n.kind === "revision.approved");
t.ok(lead2Told.length === before + 1 && lead2Told[0].params?.by === "Ver appr", "the other chosen reviewer is told who approved", lead2Told[0]?.params);

// 3. Strict four-eyes: the approver does not save
await setOpt({ approverNotSaver: true });
p = await permsOf(P.appr);
t.ok(p.saveApproved === false, "appr's saveApproved is false under strict four-eyes", p.saveApproved);
t.ok((await permsOf(P.appr2)).saveApproved === true, "appr2's saveApproved is true");
const ctxA = await qa.signedInContext(browser, P.appr);
const pa = await ctxA.newPage(); pa.setDefaultTimeout(60_000);
await pa.goto(v.boqUrl(s), { waitUntil: "domcontentloaded" });
await pa.getByTestId("review-strip").waitFor();
t.ok((await pa.getByTestId("save-approved").count()) === 0 && (await pa.getByTestId("other-saves").count()) === 1, "UI: no Save for the approver, and the 'someone else saves' hint");
await qa.shot(pa, "QA-S-128-approver-not-saver");
const as = await qa.call(P.appr, "POST", `/revisions/${R}/issue`, {});
t.ok(as.status === 403 && v.code(as) === "approver_not_saver", "the approver saving: 403 approver_not_saver", `${as.status} ${v.code(as)}`);
const a2 = await qa.call(P.appr2, "POST", `/revisions/${R}/issue`, { note: "saved by appr2" });
t.ok(a2.status === 200 && a2.body.status === "issued" && a2.body.issuedBy?.id === P.appr2.id, "appr2 saves", `${a2.status} ${v.code(a2)}`);

// 4. All three on: the submitter (lead) is also refused when chosen as reviewer of their own submission
R = (await cur()).id;
const self = await v.submit(P.lead, R, [P.lead.id, P.appr.id], "self chosen");
t.ok(self.status === 200, "the lead submits choosing themself and appr", `${self.status} ${v.code(self)}`);
const selfA = await qa.call(P.lead, "POST", `/revisions/${R}/approve`, {});
t.ok(selfA.status === 403 && v.code(selfA) === "four_eyes", "the lead (submitter, chosen) approving: 403 four_eyes", `${selfA.status} ${v.code(selfA)}`);
// Switching the options off restores the default: any approver or lead approves
await setOpt({ fourEyes: false, onlyChosenReviewers: false, approverNotSaver: false });
t.ok((await permsOf(P.appr2)).approve === true, "with the options off appr2 (not chosen) may approve again");
const problems = [...ctxO.qa.problems(), ...ctxA.qa.problems()];
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 5));
await qa.evidence("QA-S-128-codes", { la: v.code(la), ls: v.code(ls), lrc: `${lrc.status} ${v.code(lrc)}`, as: v.code(as) });
await browser.close();
const r = t.done();
console.log(`QA-S-128: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
