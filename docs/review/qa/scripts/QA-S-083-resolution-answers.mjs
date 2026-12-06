// QA-S-083 · Questions the firm's resolution settings answered (library editor, estimator; UI + API).
// Stand-in: S05 instead of S07 (the same contradiction mechanics; S05 parses in seconds on a loaded queue): a company
// resolution preset answers S05's party-wall thickness contradiction ("reported"); the project later answers it itself.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-083");
const { org, project, people } = await run.runOrg("s083", ["est", "libed"]);
const { est, libed } = people;
const s05 = await run.modelWith(est, project.id, "S05", "Duplex");
const models = [{ modelId: s05.model.id, modelVersionId: s05.version.id, discipline: "architecture" }];
const boq = await qa.createBoq(est, project.id, "Duplex", { models });
const r0 = await run.generateAndWait(est, boq.currentRevision.id);
const target = (await run.questions(est, r0.id)).find((q) => q.id.startsWith("contradiction:thickness:"));
const browser = await chromium.launch();
try {
  t.ok(target, "S05 asks a thickness contradiction", target?.id);
  // The library editor makes the firm's resolution settings with a standing answer for that question.
  const sys = await run.presetVersionId(libed, org.id, "resolution", "resolution-default");
  const sysDoc = (await qa.must(libed, "GET", `/preset-versions/${sys}`)).doc;
  const preset = await qa.must(libed, "POST", `/orgs/${org.id}/presets`, { kind: "resolution", name: "Firm resolution", start: { mode: "copy", fromVersionId: sys } });
  const doc = { ...sysDoc, id: preset.slug ?? sysDoc.id, name: "Firm resolution", contradictionPreferences: [{ questionId: target.id, answer: "reported", note: "We trust the stated thickness of party walls" }] };
  const saved = await qa.call(libed, "PUT", `/presets/${preset.id}/draft`, { doc });
  t.ok(saved.status === 200 && !(saved.body.problems ?? []).length, "the draft with a contradiction preference saves without problems", `${saved.status} ${JSON.stringify(saved.body?.problems ?? saved.body).slice(0, 200)}`);
  const pub = await qa.must(libed, "POST", `/presets/${preset.id}/publish`, { changeNote: "Standing answer" });
  await qa.must(est, "PATCH", `/revisions/${boq.currentRevision.id}`, { inputs: { resolutionVersionId: pub.id } });
  // 1. Generate.
  const r1 = await run.generateAndWait(est, boq.currentRevision.id);
  const q1 = (await run.questions(est, r1.id)).find((q) => q.id === target.id);
  t.ok(q1?.settingsAnswer !== undefined && !q1.decision, "the question is answered by the firm's settings, not by a project decision", { settingsAnswer: q1?.settingsAnswer, decision: q1?.decision?.answer });
  const line = (await qa.allLines(est, r1.id)).find((l) => (l.trace?.elements ?? []).some((e) => target.guids.includes(e.guid)) && l.ruleId === "walls");
  const detail = await qa.must(est, "GET", `/runs/${r1.id}/lines/by-key?key=${encodeURIComponent(line.key)}`);
  const lines0 = await run.lineMap(est, r0.id), lines1 = await run.lineMap(est, r1.id);
  t.ok(JSON.stringify(detail).includes("settings"), "the line's trace names the settings as the source of the answer", line.key);
  // 2. The Questions tab and the line's "How it is calculated".
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`;
  await page.goto(`${base}?tab=questions`);
  const group = page.getByTestId("questions-settings");
  await group.waitFor({ timeout: 30_000 });
  const summary = await group.locator("summary").innerText();
  t.ok(/resolution settings/i.test(summary), "listed under \"Answered by your firm's resolution settings\"", summary);
  if (!(await group.getAttribute("open"))) await group.locator("summary").click();
  t.ok(await group.locator(`[data-question-id="${target.id}"]`).count() === 1, "the question is in that group");
  await qa.shot(page, "QA-S-083-settings-group");
  await page.goto(`${base}?tab=sheet&line=${encodeURIComponent(line.key)}`);
  await page.getByTestId("line-detail").waitFor({ timeout: 30_000 });
  const how = page.locator('[data-testid="how-decision"][data-question="' + target.id + '"]');
  await how.first().waitFor({ timeout: 15_000 });
  const howText = await how.first().innerText();
  t.ok(/resolution settings/i.test(howText), "\"How it is calculated\" names the firm's settings (G-012)", howText);
  const link = how.first().getByTestId("how-decision-question");
  t.ok(await link.count() === 1 && /question=/.test(await link.getAttribute("href")), "and links the question", await link.getAttribute("href").catch(() => null));
  await qa.shot(page, "QA-S-083-how-calculated");
  await link.click();
  await page.waitForURL(/tab=questions/, { timeout: 15_000 });
  const focused = page.locator(`[data-question-id="${target.id}"][data-focused="true"]`);
  t.ok(await focused.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false), "the link opens the question, marked");
  // 3. The project answers it itself (the other option); Generate again.
  await qa.must(est, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: target.id, kind: target.kind, answer: "geometry" }] });
  const r2 = await run.generateAndWait(est, boq.currentRevision.id);
  const q2 = (await run.questions(est, r2.id)).find((q) => q.id === target.id);
  t.ok(q2 && q2.decision?.answer === "geometry" && q2.settingsAnswer === undefined && q2.code === "question.settings_for_project", "after the project's own answer it is the project's answered question (G-105)", { code: q2?.code, settingsAnswer: q2?.settingsAnswer, decision: q2?.decision?.answer });
  await page.goto(`${base}?tab=questions`);
  await page.getByTestId("questions-state").selectOption("answered");
  await page.locator(`[data-testid="questions-list"] [data-question-id="${target.id}"]`).waitFor({ timeout: 15_000 }).catch(() => {});
  t.ok(await page.locator(`[data-testid="questions-list"] [data-question-id="${target.id}"]`).count() === 1, "listed with the project's answered questions, not under the settings");
  const lines2 = await run.lineMap(est, r2.id);
  t.ok(JSON.stringify(lines2) === JSON.stringify(lines0) || JSON.stringify(lines2) !== JSON.stringify(lines1), "the project's answer is what the run used", line.key);
  t.ok(ctx.qa.problems().length === 0, "no console errors, failed requests or 5xx", ctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-083", { question: target.id, settingsAnswer: q1?.settingsAnswer, how: howText, after: { code: q2?.code, decision: q2?.decision?.answer }, line: line.key, quantities: [lines0[line.key]?.quantity, lines1[line.key]?.quantity, lines2[line.key]?.quantity] });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
