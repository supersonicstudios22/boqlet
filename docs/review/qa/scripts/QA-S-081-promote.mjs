// QA-S-081 · Promote a name answer to the company dictionary (library editor not on the project, estimator; UI + API).
// S01 gives the name answers, S05 a contradiction answer. `libraryApproval` off.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-081");
const { owner, org, project, people } = await run.runOrg("s081", ["est", "libed"]);
const { est, libed } = people;
const s01 = await run.modelWith(est, project.id, "S01", "Wall");
const s05 = await run.modelWith(est, project.id, "S05", "Duplex");
const r1 = await run.generateAndWait(est, (await qa.createBoq(est, project.id, "Wall", { models: [{ modelId: s01.model.id, modelVersionId: s01.version.id, discipline: "architecture" }] })).currentRevision.id);
const r5 = await run.generateAndWait(est, (await qa.createBoq(est, project.id, "Duplex", { models: [{ modelId: s05.model.id, modelVersionId: s05.version.id, discipline: "architecture" }] })).currentRevision.id);
const names = (await run.questions(est, r1.id));
const contra = (await run.questions(est, r5.id)).find((q) => q.kind === "contradiction");
await qa.must(est, "POST", `/projects/${project.id}/decisions`, { decisions: [
  { questionId: names[0].id, kind: names[0].kind, answer: "concrete" },
  { questionId: names[1].id, kind: names[1].kind, answer: "concrete" },
  { questionId: contra.id, kind: contra.kind, answer: run.answerFor(contra) },
] });
const decisions = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
const nameDecision = decisions.find((d) => d.questionId === names[0].id);
const contraDecision = decisions.find((d) => d.questionId === contra.id);
// A company dictionary to promote into.
const dict = await qa.must(owner, "POST", `/orgs/${org.id}/presets`, { kind: "dictionary", name: "Firm terms", start: { mode: "empty" } });
const published = await qa.call(owner, "POST", `/presets/${dict.id}/publish`, { changeNote: "First version" });
const browser = await chromium.launch();
try {
  t.ok(published.status === 200, "an empty company dictionary is published", `${published.status} ${published.body?.code ?? ""}`);
  const v1 = (await qa.must(owner, "GET", `/presets/${dict.id}`)).latestPublishedVersion?.number;
  // The library editor isn't on the project: the project itself is 404.
  const proj = await qa.call(libed, "GET", `/projects/${project.id}`);
  const projDecisions = await qa.call(libed, "GET", `/projects/${project.id}/decisions`);
  t.ok(proj.status === 404 && projDecisions.status === 404, "the library editor can't open the project (404, review D-26)", [proj.status, projDecisions.status]);
  // 1. The library editor promotes the name answer from the Library's answers page.
  const ctx = await qa.signedInContext(browser, libed);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${org.slug}/library/answers`);
  await page.getByTestId("answers-across-projects").waitFor({ timeout: 30_000 });
  t.ok(await page.getByTestId("answers-conflicts-only").isChecked(), "the page opens on conflicts only");
  await page.getByTestId("answers-conflicts-only").uncheck();
  const group = page.locator(`[data-testid="answer-group"][data-question-id="${names[0].id.replace(/"/g, '\\"')}"]`);
  await group.waitFor({ timeout: 30_000 });
  t.ok(await page.getByTestId("answer-group").count() >= 3, "the page lists the project's answers by question", await page.getByTestId("answer-group").count());
  await qa.shot(page, "QA-S-081-answers");
  await group.getByTestId("group-promote").click();
  await page.getByTestId("promote-dialog").waitFor();
  const targets = await page.getByTestId("promote-target").locator("option").allInnerTexts().catch(async () => [await page.getByTestId("promote-target").innerText()]);
  t.ok(targets.some((x) => x.includes("Firm terms")), "the dialog offers the company dictionary", targets);
  await page.getByTestId("promote-confirm").click();
  await page.getByTestId("promote-dialog").waitFor({ state: "detached", timeout: 15_000 });
  const after = await qa.must(owner, "GET", `/presets/${dict.id}`);
  const ver = await qa.must(owner, "GET", `/preset-versions/${after.latestPublishedVersion.id}`);
  t.ok(after.latestPublishedVersion.number === v1 + 1 && JSON.stringify(ver.doc).includes(names[0].raw), "a new published version of the company dictionary has the entry", { before: v1, after: after.latestPublishedVersion.number });
  const still = (await qa.must(est, "GET", `/projects/${project.id}/decisions`)).find((d) => d.id === nameDecision.id);
  t.ok(still && still.answer === "concrete" && still.promotedToPresetVersionId === after.latestPublishedVersion.id, "the project decision stays, marked promoted (BR-05)", still?.promotedToPresetVersionId);
  const audit = qa.sql(`SELECT string_agg(action, ',') FROM audit_events WHERE org_id = ${qa.quote(org.id)} AND action ILIKE '%promot%'`);
  t.ok(/promot/.test(audit), "the promotion is audited", audit);
  // 2. A contradiction answer isn't promotable.
  const np = await qa.call(libed, "POST", `/decisions/${contraDecision.id}/promote`, { dictionaryPresetId: dict.id });
  t.ok(np.status === 409 && np.body?.code === "not_promotable", "a non-name answer answers 409 not_promotable", `${np.status} ${np.body?.code}`);
  t.ok(await page.locator(`[data-testid="answer-group"][data-question-id="${contra.id}"] [data-testid="group-promote"]`).count() === 0, "the page offers no Promote on a contradiction answer");
  // 3. The estimator can't promote.
  const ep = await qa.call(est, "POST", `/decisions/${decisions.find((d) => d.questionId === names[1].id).id}/promote`, { dictionaryPresetId: dict.id });
  t.ok(ep.status === 403, "the estimator's promotion is refused (403)", `${ep.status} ${ep.body?.code}`);
  const eAnswers = await qa.call(est, "GET", `/orgs/${org.id}/answers`);
  t.ok(eAnswers.status === 403, "the estimator can't list the answers across projects (403)", eAnswers.status);
  const ectx = await qa.signedInContext(browser, est);
  const epage = await ectx.newPage();
  await epage.goto(`${qa.APP}/${org.slug}/projects/${project.id}/decisions`);
  await epage.getByTestId("decision-row").first().waitFor({ timeout: 30_000 });
  t.ok(await epage.getByTestId("decision-promote").count() === 0, "the estimator sees no Promote on the Decisions page");
  // Promoting into a system dictionary is refused.
  const seed = await run.presetVersionId(owner, org.id, "dictionary", "global-seed");
  const sysDict = (await qa.must(owner, "GET", `/preset-versions/${seed}`)).presetId;
  const sp = await qa.call(libed, "POST", `/decisions/${decisions.find((d) => d.questionId === names[1].id).id}/promote`, { dictionaryPresetId: sysDict });
  t.ok(sp.status >= 400 && sp.status < 500, "promoting into a system dictionary is refused", `${sp.status} ${sp.body?.code}`);
  for (const c of [ctx, ectx]) t.ok(c.qa.problems().length === 0, "no console errors, failed requests or 5xx", c.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-081", { versions: [v1, after.latestPublishedVersion.number], notPromotable: np.body, estimator: ep.status, audit, systemDictionary: `${sp.status} ${sp.body?.code}` });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
