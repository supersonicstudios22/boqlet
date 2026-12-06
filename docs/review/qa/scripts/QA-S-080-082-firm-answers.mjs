// QA-S-080 · Other projects' answers and "Use the firm's answer" (estimator on P-run2; member not on P-run; UI + API).
// QA-S-082 · Propose a project's answer for the firm; accept and decline (estimator, library editor, owner; UI + API).
// One org on Team: P-run (lead, estA), P-run2 (lead, est2, who isn't on P-run), P-run3 archived later; S05's two
// contradiction questions (party wall thickness and volume) asked in each project.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t080 = qa.checks("QA-S-080");
const t082 = qa.checks("QA-S-082");
const { owner, org, project: p1, people } = await run.runOrg("s080", ["lead", "est", "libed"]);
const { lead, est: estA, libed } = people;
const p2 = await qa.createProject(owner, org.id, "P-run2");
const p3 = await qa.createProject(owner, org.id, "P-run3");
const est2 = await qa.person("qa-run-est2-s080", "Run est2");
await run.join(owner, org.id, est2, "member", [{ projectId: p2.id, role: "estimator" }]);
await qa.must(owner, "POST", `/projects/${p2.id}/members`, { userId: lead.id, role: "lead" });
await qa.must(owner, "POST", `/projects/${p3.id}/members`, { userId: lead.id, role: "lead" });
const duplex = async (who, project) => {
  const m = await run.modelWith(who, project.id, "S05", "Duplex");
  const b = await qa.createBoq(who, project.id, "Duplex", { models: [{ modelId: m.model.id, modelVersionId: m.version.id, discipline: "architecture" }] });
  const r = await run.generateAndWait(who, b.currentRevision.id);
  return { boq: b, run: r, questions: await run.questions(who, r.id) };
};
const d1 = await duplex(estA, p1);
const d2 = await duplex(est2, p2);
const d3 = await duplex(lead, p3);
const [cA, cB] = d1.questions.filter((q) => q.kind === "contradiction");
const opt = (q, i) => q.answer.options[i].value;
const browser = await chromium.launch();
try {
  // P-run answers both contradictions with the non-recommended option; P-run3 answers cA the other way, then is archived.
  await qa.must(estA, "POST", `/projects/${p1.id}/decisions`, { decisions: [cA, cB].map((q) => ({ questionId: q.id, kind: q.kind, answer: q.answer.options.find((o) => !o.recommended).value })) });
  await qa.must(lead, "POST", `/projects/${p3.id}/decisions`, { decisions: [{ questionId: cA.id, kind: cA.kind, answer: cA.answer.options.find((o) => o.recommended).value }] });
  const p1Answer = cA.answer.options.find((o) => !o.recommended).value;
  // ---- QA-S-080 ----
  let q2 = (await run.questions(est2, d2.run.id)).find((q) => q.id === cA.id);
  t080.ok(q2, "P-run2 is asked the same question (same id)", cA.id);
  const others2 = q2?.otherAnswers ?? [];
  t080.ok(others2.some((o) => o.answer === p1Answer), "otherAnswers lists P-run's answer", others2);
  t080.ok(others2.every((o) => !o.projectName && !o.projectId && !o.decidedBy), "for someone who can't see P-run it isn't named (review D-24)", others2);
  const qLead = (await run.questions(lead, d2.run.id)).find((q) => q.id === cA.id);
  t080.ok((qLead?.otherAnswers ?? []).some((o) => o.projectName === "P-run" && o.decidedBy?.name === "Run est"), "for the lead (on both projects) it names P-run and who answered", qLead?.otherAnswers);
  t080.ok((qLead?.otherAnswers ?? []).some((o) => o.projectName === "P-run3"), "P-run3 (active) counts before it is archived", (qLead?.otherAnswers ?? []).map((o) => o.projectName));
  await qa.must(owner, "POST", `/projects/${p3.id}/archive`, {});
  const qLead2 = (await run.questions(lead, d2.run.id)).find((q) => q.id === cA.id);
  t080.ok(!(qLead2?.otherAnswers ?? []).some((o) => o.projectName === "P-run3"), "an archived project's answer doesn't count", (qLead2?.otherAnswers ?? []).map((o) => o.projectName));
  // UI: est2 sees "another project".
  const ctx2 = await qa.signedInContext(browser, est2);
  const page2 = await ctx2.newPage();
  const tab2 = `${qa.APP}/${org.slug}/projects/${p2.id}/boqs/${d2.boq.id}?tab=questions`;
  await page2.goto(tab2);
  await page2.locator('[data-testid="questions-info"] > summary').click({ timeout: 30_000 }).catch(() => {});
  const row2 = page2.locator(`[data-question-id="${cA.id}"]`);
  await row2.getByTestId("other-answers").waitFor({ timeout: 30_000 });
  const otherText = await row2.getByTestId("other-answers").innerText();
  t080.ok(/another project/i.test(otherText) && !/P-run/.test(otherText), "the tab says \"another project\" to est2", otherText);
  await qa.shot(page2, "QA-S-080-other-answers");

  // ---- QA-S-082 ----
  const ds1 = await qa.must(estA, "GET", `/projects/${p1.id}/decisions`);
  const dA = ds1.find((d) => d.questionId === cA.id), dB = ds1.find((d) => d.questionId === cB.id);
  const propA = await qa.call(estA, "POST", `/decisions/${dA.id}/propose`, { note: "Measured on site ✓" });
  await qa.sleep(50);
  const propB = await qa.call(estA, "POST", `/decisions/${dB.id}/propose`, {});
  t082.ok(propA.status === 201 && propB.status === 201, "the estimator proposes both answers", [propA.status, propB.status]);
  const dup = await qa.call(estA, "POST", `/decisions/${dA.id}/propose`, {});
  t082.ok(dup.status === 409 && dup.body?.code === "already_proposed", "a second proposal of one decision answers 409 already_proposed", `${dup.status} ${dup.body?.code}`);
  const est2Propose = await qa.call(est2, "POST", `/decisions/${dA.id}/propose`, {});
  t082.ok(est2Propose.status === 404, "someone not on P-run can't propose its answer (404)", est2Propose.status);
  const list = await qa.must(libed, "GET", `/orgs/${org.id}/decision-proposals?status=open`);
  t082.ok(list.length === 2 && list[0].id === propB.body.id && list[1].id === propA.body.id, "proposals listed newest first", list.map((p) => p.id));
  const estList = await qa.call(estA, "GET", `/orgs/${org.id}/decision-proposals`);
  t082.ok(estList.status === 403, "an estimator can't list the org's proposals (403)", estList.status);
  // UI: the library editor accepts A and declines B with a reason.
  const lctx = await qa.signedInContext(browser, libed);
  const lpage = await lctx.newPage();
  await lpage.goto(`${qa.APP}/${org.slug}/library/answers`);
  await lpage.getByTestId("proposal-row").first().waitFor({ timeout: 30_000 });
  await qa.shot(lpage, "QA-S-082-proposals");
  await lpage.locator(`[data-testid="proposal-row"][data-question-id="${cA.id}"] [data-testid="proposal-accept"]`).click();
  await lpage.getByTestId("proposal-dialog").waitFor();
  await lpage.getByTestId("proposal-confirm").click();
  await lpage.getByTestId("proposal-dialog").waitFor({ state: "detached", timeout: 15_000 });
  await lpage.locator(`[data-testid="proposal-row"][data-question-id="${cB.id}"] [data-testid="proposal-decline"]`).click();
  await lpage.getByTestId("proposal-dialog").waitFor();
  await lpage.getByTestId("proposal-reason").fill("We measure party walls from the geometry — see note 1,5");
  await lpage.getByTestId("proposal-confirm").click();
  await lpage.getByTestId("proposal-dialog").waitFor({ state: "detached", timeout: 15_000 });
  const decided = await qa.must(libed, "GET", `/orgs/${org.id}/decision-proposals`);
  const pa = decided.find((p) => p.id === propA.body.id), pb = decided.find((p) => p.id === propB.body.id);
  t082.ok(pa.status === "accepted" && pa.decidedBy?.id === libed.id, "A accepted", pa.status);
  t082.ok(pb.status === "declined" && pb.reason === "We measure party walls from the geometry — see note 1,5", "B declined with the reason", [pb.status, pb.reason]);
  const closed = await qa.call(libed, "POST", `/decision-proposals/${pa.id}/accept`, {});
  t082.ok(closed.status === 409 && closed.body?.code === "proposal_closed", "deciding a decided proposal answers 409 proposal_closed", `${closed.status} ${closed.body?.code}`);
  await qa.sleep(1500);
  const notes = (await qa.must(estA, "GET", `/notifications`)); const items = notes.items ?? notes;
  const declineNote = items.find((n) => /declin/.test(n.kind));
  t082.ok(declineNote && JSON.stringify(declineNote.params).includes("We measure party walls"), "the decline reason reaches the proposer", items.slice(0, 4).map((n) => n.kind));
  t082.ok(items.some((n) => /accept/.test(n.kind)), "the proposer is told of the acceptance", items.slice(0, 4).map((n) => n.kind));
  const audit = qa.sql(`SELECT string_agg(DISTINCT action, ',') FROM audit_events WHERE org_id = ${qa.quote(org.id)} AND action LIKE '%proposal%'`);
  t082.ok(/accepted/.test(audit) && /declined/.test(audit), "proposals are audited", audit);

  // ---- QA-S-080 cont.: the firm's answer offered in P-run2, used with one click ----
  q2 = (await run.questions(est2, d2.run.id)).find((q) => q.id === cA.id);
  t080.ok(q2.firmAnswer?.answer === p1Answer, "P-run2's question carries the firm's answer", q2.firmAnswer);
  const qB2 = (await run.questions(est2, d2.run.id)).find((q) => q.id === cB.id);
  t080.ok(!qB2.firmAnswer, "the declined one isn't the firm's answer");
  await page2.reload();
  await page2.locator('[data-testid="questions-info"] > summary').click({ timeout: 30_000 }).catch(() => {});
  await row2.getByTestId("use-firm-answer").waitFor({ timeout: 30_000 });
  await qa.shot(page2, "QA-S-080-firm-answer");
  await row2.getByTestId("use-firm-answer").click();
  let used;
  for (let i = 0; i < 20 && !used; i++) { used = (await qa.must(est2, "GET", `/projects/${p2.id}/decisions`)).find((d) => d.questionId === cA.id); if (!used) await qa.sleep(500); }
  t080.ok(used?.answer === p1Answer, "\"Use the firm's answer\" answers P-run2's question with it", used?.answer);
  t080.ok(ctx2.qa.problems().length === 0, "est2: no console errors, failed requests or 5xx", ctx2.qa.problems().slice(0, 5));

  // ---- QA-S-082 cont.: libraryApproval on; proposer may not accept their own (four eyes); promotion becomes a proposal ----
  const orgNow = await qa.must(owner, "GET", `/orgs/${org.id}`);
  // A published company dictionary, before approval is switched on.
  const dict = await qa.must(owner, "POST", `/orgs/${org.id}/presets`, { kind: "dictionary", name: "Firm terms", start: { mode: "empty" } });
  const pub = await qa.call(owner, "POST", `/presets/${dict.id}/publish`, { changeNote: "v1" });
  const on = await qa.call(owner, "PATCH", `/orgs/${org.id}`, { settings: { ...orgNow.settings, libraryApproval: true } });
  t082.ok(on.status === 200 && on.body.settings.libraryApproval === true, "libraryApproval switched on", on.status);
  // the library editor proposes P-run's cB answer (re-propose after decline) and tries to accept it
  const own = await qa.call(libed, "POST", `/decisions/${dB.id}/propose`, { note: "again" });
  t082.ok(own.status === 201, "the library editor proposes (a declined decision may be proposed again)", `${own.status} ${own.body?.code}`);
  const ownAccept = own.status === 201 ? await qa.call(libed, "POST", `/decision-proposals/${own.body.id}/accept`, {}) : { status: 0 };
  t082.ok(ownAccept.status === 403 && ownAccept.body?.code === "four_eyes", "accepting one's own proposal answers 403 four_eyes", `${ownAccept.status} ${ownAccept.body?.code}`);
  const byOwner = own.status === 201 ? await qa.call(owner, "POST", `/decision-proposals/${own.body.id}/accept`, {}) : { status: 0 };
  t082.ok(byOwner.status === 200, "another person (the owner) accepts it", byOwner.status);
  // a name answer promoted with approval on becomes a proposal
  const nameQ = d1.questions.find((q) => q.kind === "unknown_name");
  await qa.must(estA, "POST", `/projects/${p1.id}/decisions`, { decisions: [{ questionId: nameQ.id, kind: nameQ.kind, answer: "unspecified" }] });
  const nameD = (await qa.must(estA, "GET", `/projects/${p1.id}/decisions`)).find((d) => d.questionId === nameQ.id);
  const before = (await qa.must(owner, "GET", `/presets/${dict.id}`)).latestPublishedVersion?.number;
  const promo = await qa.call(libed, "POST", `/decisions/${nameD.id}/promote`, { dictionaryPresetId: dict.id });
  const afterV = (await qa.must(owner, "GET", `/presets/${dict.id}`)).latestPublishedVersion?.number;
  const openNow = await qa.must(owner, "GET", `/orgs/${org.id}/decision-proposals?status=open`);
  t082.ok(pub.status === 200 && afterV === before && (promo.status < 300 || promo.body?.code === "library_approval_required"), "with libraryApproval on a promotion publishes nothing (API: 409 library_approval_required, propose instead)", { promote: `${promo.status} ${promo.body?.code ?? ""}`, versions: [before, afterV] });
  // The app, for the owner on P-run's Decisions page: the name answer offers Promote (which now fails) and must offer Propose.
  const octx = await qa.signedInContext(browser, owner);
  const opage = await octx.newPage();
  await opage.goto(`${qa.APP}/${org.slug}/projects/${p1.id}/decisions`);
  const nrow = opage.locator(`[data-testid="decision-row"][data-question-id="${nameQ.id}"]`);
  await nrow.waitFor({ timeout: 30_000 });
  const ui = { promote: await nrow.getByTestId("decision-promote").count(), propose: await nrow.getByTestId("decision-propose").count() };
  let shownError = "";
  if (ui.promote) {
    await nrow.getByTestId("decision-promote").click();
    await opage.getByTestId("promote-dialog").waitFor();
    await opage.getByTestId("promote-confirm").click().catch(() => {});
    await qa.sleep(1500);
    shownError = (await opage.getByTestId("promote-dialog").innerText().catch(() => "")).replace(/\s+/g, " ");
    await qa.shot(opage, "QA-S-082-promote-with-approval");
  }
  const openAfter = await qa.must(owner, "GET", `/orgs/${org.id}/decision-proposals?status=open`);
  t082.ok(openAfter.some((p) => p.decisionId === nameD.id) || ui.propose === 1, "with libraryApproval on the app lets an owner turn a name answer into a proposal (promotion becomes a proposal)", { ui, shownError: shownError.slice(0, 200), open: openAfter.length });
  await octx.close();
  await qa.must(owner, "PATCH", `/orgs/${org.id}`, { settings: { ...orgNow.settings, libraryApproval: false } });
  t082.ok(lctx.qa.problems().length === 0, "library editor: no console errors, failed requests or 5xx", lctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-080-082", { others2, lead: qLead?.otherAnswers, firm: q2.firmAnswer, proposals: decided.map((p) => ({ status: p.status, reason: p.reason })), fourEyes: ownAccept.body, promoteWithApproval: { status: promo.status, body: promo.body, versions: [before, afterV] } });
} catch (e) {
  t080.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
  t082.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
const r080 = t080.done(), r082 = t082.done();
process.exit(r080 === "pass" && r082 === "pass" ? 0 : 1);
