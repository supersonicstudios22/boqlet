// QA-S-035 · Team view for owners and leads. QA-S-036 · Dashboard and "Needs you".
// Fixture (S01 runs, tiny): project A led by member L, with BoQ A1 whose run needs answers (blocking questions open)
// and a newer model version than A1 uses, plus a failed parse (S13); project B (owner only) with BoQ B1 in review
// (reviewer: the admin) and BoQ B2 confirmed. N is an estimator on A who leads nothing.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-035-036");
const { owner, org: o } = await org.orgOn("qa-org-tv", "team");
const admin = await org.member(owner, o.id, "qa-org-tv-admin", "admin");
const pa = await qa.createProject(owner, o.id, "Projekt A – Čačak");
const pb = await qa.createProject(owner, o.id, "Projekt B");
const L = await org.member(owner, o.id, "qa-org-tv-lead", "member", [{ projectId: pa.id, role: "lead" }]);
const N = await org.member(owner, o.id, "qa-org-tv-est", "member", [{ projectId: pa.id, role: "estimator" }]);
await qa.must(owner, "POST", `/projects/${pb.id}/members`, { userId: admin.id, role: "approver" }).catch(() => {});

const runOn = org.runOn;
const answerAll = async (who, projectId, runId) => {
  const qs = await qa.must(who, "GET", `/runs/${runId}/questions`);
  const pick = (q) => { const c = q.answer ?? {}; if (c.kind === "number") return 1; if (c.kind === "choice") return c.options?.[0]?.value; return q.candidates?.[0] ?? "wall"; };
  if (qs.length) await qa.must(who, "POST", `/projects/${projectId}/decisions`, { decisions: qs.filter((q) => !q.decision).map((q) => ({ questionId: q.id, kind: q.kind, answer: pick(q) })) });
};

// Project A: L uploads (so the newer version and the failed parse are theirs), L makes A1 and runs it.
const { model: ma, version: va1 } = await org.modelWith(L, pa.id, "S01", "Arch A");
const a1 = await qa.createBoq(L, pa.id, "A1 needs answers", { models: [{ modelId: ma.id, modelVersionId: va1.id, discipline: "architecture" }] });
const runA1 = await runOn(L, a1.currentRevision.id);
t.ok(runA1.status === "needs_input", "fixture: A1's run needs input (S01)", runA1.status);
const up2 = await qa.uploadVersion(L, ma.id, qa.samplePath("S01"), "S01-v2.ifc");
await qa.waitVersion(L, up2.version.id, 2_700_000);
const bad = await qa.createModel(L, pa.id, "Broken");
const upBad = await qa.uploadVersion(L, bad.id, qa.samplePath("S13"), "S13.ifc");
const vBad = await qa.waitVersion(L, upBad.version.id, 2_700_000);
t.ok(vBad.status === "failed", "fixture: S13's parse failed", vBad.status);

// Project B: B1 answered, run again, submitted to the admin; B2 confirmed.
const { model: mb, version: vb } = await org.modelWith(owner, pb.id, "S01", "Arch B");
const b1 = await qa.createBoq(owner, pb.id, "B1 in review", { models: [{ modelId: mb.id, modelVersionId: vb.id, discipline: "architecture" }] });
let rb1 = await runOn(owner, b1.currentRevision.id);
await answerAll(owner, pb.id, rb1.id);
rb1 = await runOn(owner, b1.currentRevision.id);
// B2 is confirmed first, while approval is off (with it on, confirming needs a saved version: 409 not_saved).
const b2 = await qa.createBoq(owner, pb.id, "B2 confirmed", { models: [{ modelId: mb.id, modelVersionId: vb.id, discipline: "architecture" }] });
await runOn(owner, b2.currentRevision.id);
const conf = await qa.call(owner, "POST", `/boqs/${b2.id}/confirm`, { notModelledConfirmed: true, label: "Final" });
t.ok(conf.status === 200, "fixture: B2 confirmed", { status: conf.status, code: conf.body?.code });
// Reviews need the org's approval switch on (409 approval_off otherwise).
await qa.must(owner, "PATCH", `/orgs/${o.id}`, { settings: { approvalRequired: true } });
const sub = await qa.call(owner, "POST", `/revisions/${b1.currentRevision.id}/submit`, { reviewerIds: [admin.id], notModelledConfirmed: true });
t.ok(sub.status === 200 && sub.body.status === "in_review", "fixture: B1 submitted for review", { status: sub.status, body: sub.body?.code ?? sub.body?.status });

// ------------------------------------------------------------------ QA-S-035 team view
const tvOwner = await qa.must(owner, "GET", `/orgs/${o.id}/team`);
const names = (xs) => xs.map((x) => x.boqName);
t.ok(tvOwner.scope === "org" && tvOwner.projects.length === 2, "owner: scope org, both active projects (sample left out)", { scope: tvOwner.scope, projects: tvOwner.projects.map((p) => p.name) });
t.ok(names(tvOwner.reviews).includes("B1 in review"), "owner: B1's review listed", names(tvOwner.reviews));
t.ok(names(tvOwner.questions).includes("A1 needs answers"), "owner: A1's blocking questions listed", tvOwner.questions.map((q) => [q.boqName, q.blocking ?? q.count]));
t.ok(names(tvOwner.outdated).includes("A1 needs answers"), "owner: A1 behind a model version listed", names(tvOwner.outdated));
t.ok(names(tvOwner.confirmations).includes("B2 confirmed"), "owner: B2's confirmation listed", names(tvOwner.confirmations));
await qa.evidence("QA-S-035-team-owner", tvOwner);
const tvLead = await qa.must(L, "GET", `/orgs/${o.id}/team`);
t.ok(tvLead.scope === "led_projects" && tvLead.projects.length === 1 && tvLead.projects[0].id === pa.id, "lead: only project A", tvLead.projects);
t.ok(![...tvLead.reviews, ...tvLead.confirmations, ...tvLead.questions, ...tvLead.outdated].some((x) => x.projectId === pb.id), "lead: nothing of project B");
const tvN = await qa.call(N, "GET", `/orgs/${o.id}/team`);
t.ok(tvN.status === 403 && tvN.body?.code === "forbidden", "non-lead member: 403", { status: tvN.status, body: tvN.body });

const browser = await chromium.launch();
const octx = await qa.signedInContext(browser, owner);
const tp = await org.open(octx, `/${o.slug}/team`);
await tp.waitForTimeout(1500);
const tpText = await tp.locator("main").innerText();
t.ok(["B1 in review", "A1 needs answers", "B2 confirmed"].every((n) => tpText.includes(n)), "owner's /team shows reviews, questions, outdated and confirmations");
await qa.shot(tp, "QA-S-035-team-owner");
// Filters: by project and by person (UI controls).
const selects = await tp.locator("main select").count();
let filtered = "";
if (selects > 0) {
  await tp.locator("main select").first().selectOption({ label: "Projekt B" }).catch(() => {});
  await tp.waitForTimeout(800);
  filtered = await tp.locator("main").innerText();
}
t.ok(selects > 0 && filtered.includes("B1 in review") && !filtered.includes("A1 needs answers"), "filter by project leaves only that project's rows", { selects });
if (selects > 1) {
  await tp.locator("main select").first().selectOption({ index: 0 });
  const opts = await tp.locator("main select").nth(1).locator("option").allInnerTexts();
  const lead = opts.find((x) => x.includes("qa-org-tv-lead"));
  if (lead) await tp.locator("main select").nth(1).selectOption({ label: lead });
  await tp.waitForTimeout(800);
  const byPerson = await tp.locator("main").innerText();
  t.ok(lead && byPerson.includes("A1 needs answers") && !byPerson.includes("B1 in review"), "filter by person leaves only that person's rows", { opts });
} else t.ok(false, "a person filter exists on /team", { selects });
await qa.shot(tp, "QA-S-035-team-filtered");
const lctx = await qa.signedInContext(browser, L);
const lp = await org.open(lctx, `/${o.slug}/team`);
await lp.waitForTimeout(1500);
const lpText = await lp.locator("main").innerText();
t.ok(lpText.includes("A1 needs answers") && !lpText.includes("B1 in review"), "lead's /team shows only their project");
const nctx = await qa.signedInContext(browser, N);
const np = await org.open(nctx, `/${o.slug}/team`);
await np.waitForTimeout(1500);
const npText = await np.locator("main").innerText();
t.ok(/lead|owner|admin|permission|access/i.test(npText) && !npText.includes("A1 needs answers"), "non-lead's /team shows the forbidden state", npText.replace(/\s+/g, " ").slice(0, 160));
await qa.shot(np, "QA-S-035-team-forbidden");

// ------------------------------------------------------------------ QA-S-036 dashboard and Needs you
const attL = await qa.must(L, "GET", `/orgs/${o.id}/attention`);
const kinds = (xs) => xs.map((x) => x.kind);
t.ok(kinds(attL).includes("needs_input") && kinds(attL).includes("new_model_version") && kinds(attL).includes("job_failed"), "L's Needs you: needs_input, new_model_version, job_failed", kinds(attL));
const failed = attL.find((x) => x.kind === "job_failed");
t.ok(failed?.params?.file === "S13.ifc" && failed?.params?.model === "Broken", "the failed parse names model and file", failed?.params);
const attAdmin = await qa.must(admin, "GET", `/orgs/${o.id}/attention`);
t.ok(kinds(attAdmin).includes("review_requested"), "the reviewer's Needs you: review_requested", kinds(attAdmin));
const lctxPage = await org.open(lctx, `/${o.slug}`);
await lctxPage.getByTestId("needs-you").waitFor();
const items = lctxPage.getByTestId("needs-you-item");
const n = await items.count();
t.ok(n >= 3, "the dashboard lists L's Needs-you rows", n);
await qa.shot(lctxPage, "QA-S-036-dashboard-lead");
const hrefs = await items.evaluateAll((as) => as.map((a) => [a.getAttribute("data-kind"), a.getAttribute("href"), a.textContent]));
await qa.evidence("QA-S-036-needs-you", hrefs);
for (const [kind, href, text] of hrefs) {
  const p = await lctx.newPage();
  await p.goto(`${qa.APP}${href}`, { waitUntil: "load" });
  await p.waitForTimeout(1500);
  const body = await p.locator("body").innerText();
  t.ok(!/not found|404|something went wrong/i.test(body.slice(0, 600)), `row ${kind} ("${text.trim().slice(0, 60)}") opens its subject`, href);
  await p.close();
}
// Project cards: BoQs, confirmed, open and blocking questions, reviews.
const octxPage = await org.open(octx, `/${o.slug}`);
await octxPage.getByTestId("project-cards").waitFor();
const cardA = await octxPage.getByTestId(`project-card-${pa.name}`).innerText();
const cardB = await octxPage.getByTestId(`project-card-${pb.name}`).innerText();
const projects = await qa.must(owner, "GET", `/orgs/${o.id}/projects`);
const countsA = (projects.items ?? projects).find((p) => p.id === pa.id).counts;
const countsB = (projects.items ?? projects).find((p) => p.id === pb.id).counts;
t.ok(countsA.openQuestions > 0 && countsA.blockingQuestions > 0 && cardA.includes(String(countsA.openQuestions)), "card A shows open and blocking questions", { countsA, cardA: cardA.replace(/\s+/g, " ") });
t.ok(countsB.boqs === 2 && countsB.confirmedBoqs === 1 && (countsB.revisionsInReview ?? 0) === 1, "card B counts 2 BoQs, 1 confirmed, 1 in review", countsB);
t.ok(/2/.test(cardB) && /1/.test(cardB) && /review/i.test(cardB), "card B shows them", cardB.replace(/\s+/g, " "));
await qa.shot(octxPage, "QA-S-036-dashboard-owner");
// Project-wide opt-in (owner: every project): N's needs_input on A shows for the owner after opting in.
const before = kinds(await qa.must(owner, "GET", `/orgs/${o.id}/attention`));
await octxPage.getByTestId("needs-you-project-wide").check();
await octxPage.waitForTimeout(1500);
const after = await qa.must(owner, "GET", `/orgs/${o.id}/attention`);
t.ok(after.some((x) => x.kind === "needs_input" && x.projectId === pa.id) && !before.includes("needs_input"), "the project-wide opt-in adds A's run that needs answers for the owner", { before, after: kinds(after) });
// B1 was submitted by the owner, and Attention.java leaves out one's own submissions (r.submitted_by <> :user).
t.ok(!after.some((x) => x.kind === "review_requested" && x.projectId === pb.id), "the owner's own submission isn't listed as waiting on them", kinds(after));
t.ok((await qa.must(owner, "GET", "/me")).preferences.needsYouProjectWide === true, "the opt-in is saved on the person");
// Welcome while the firm has no project of its own.
const fresh = await org.orgOn("qa-org-tv-fresh", "free");
const fctx = await qa.signedInContext(browser, fresh.owner);
const fp = await org.open(fctx, `/${fresh.org.slug}`);
const welcome = await fp.getByTestId("empty-dashboard").waitFor({ timeout: 10_000 }).then(() => true, () => false);
const wtext = welcome ? await fp.getByTestId("empty-dashboard").innerText() : "";
t.ok(welcome && /first project/i.test(wtext) && /sample/i.test(wtext), "a firm with only the sample sees the welcome with Create your first project / Explore the sample", wtext.replace(/\s+/g, " ").slice(0, 200));
await qa.shot(fp, "QA-S-036-welcome");
const probs = [...org.problems(octx), ...org.problems(lctx), ...org.problems(nctx), ...org.problems(fctx)];
t.ok(probs.filter((p) => !p.includes("/team") || !p.includes("403")).length === 0, "no console errors (the non-lead's 403 on /team aside)", probs);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
