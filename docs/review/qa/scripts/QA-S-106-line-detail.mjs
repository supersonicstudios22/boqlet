// QA-S-106 · Line detail: "How it is calculated" (viewer role). A line fed by a decision (a contradiction answered
// "use the geometry") and a line marked "To confirm". Formula, values rounded with units (C-11), each element's measured
// inputs and source (C-10), the decisions it rests on with who and when (A-06), its elements light up in 3D; "To
// confirm" lines carry their reason (A-05) and the filter finds them; flagged lines are not hidden by default (BR-03).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newProject, sheetUrl } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-106");
const f = await sheetFixture();
// Decisions are project-wide: a project of its own.
const p = await newProject(f, "Detail");
const qs = await qa.must(f.est, "GET", `/runs/${p.run.id}/questions`);
const thick = qs.find((q) => q.kind === "contradiction" && q.params?.quantity === "volume") ?? qs.find((q) => q.kind === "contradiction");
const geomValue = thick.answer.options.find((o) => o.value !== "reported")?.value;
await qa.must(f.est, "POST", `/projects/${p.project.id}/decisions`, { decisions: [{ questionId: thick.id, kind: thick.kind, answer: geomValue, note: "QA: trust the geometry" }] });
const rev = (await qa.must(f.est, "GET", `/boqs/${p.boq.id}/revisions`))[0];
const run = await qa.waitRun(f.est, (await qa.generateRun(f.est, rev.id)).run.id);
const lines = await qa.allLines(f.est, run.id);
// the line resting on the decision: its detail lists the decision
let decided = null;
for (const l of lines.filter((x) => (x.description ?? "").includes(thick.params.typeName))) {
  const d = await qa.must(f.est, "GET", `/runs/${run.id}/lines/by-key?key=${encodeURIComponent(l.key)}`);
  if (JSON.stringify(d).includes(thick.id)) { decided = d; break; }
}
t.ok(!!decided, "a line's detail rests on the decision (API)", decided?.key);
const flagged = lines.filter((l) => l.source === "flagged" || l.quantity === null);
t.ok(flagged.length > 0, "the run has lines to confirm", flagged.length);

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.viewer);
const page = await ctx.newPage();
await page.goto(sheetUrl(f, p.boq));
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.locator("[data-testid=sheet-line]").first().waitFor();
t.ok((await page.getByTestId("sheet").getAttribute("data-editable")) === "false", "the viewer's sheet is read-only");
const grid = page.getByTestId("sheet-grid");
t.ok(Number(await grid.getAttribute("data-lines")) === lines.length, "flagged lines are shown by default (BR-03): the grid has every line", { grid: await grid.getAttribute("data-lines"), lines: lines.length });

// open the decided line
await page.getByTestId("sheet-search").fill(thick.params.typeName.slice(0, 20));
await page.waitForTimeout(800);
const row = page.locator(`[data-testid="sheet-line"][data-key="${decided.key.replaceAll('"', '\\"')}"]`);
await row.locator('[data-column="description"]').click();
const detail = page.getByTestId("line-detail");
await detail.waitFor({ timeout: 30_000 });
await page.waitForTimeout(1000);
const text = (await detail.innerText()).replace(/\s+/g, " ");
const formula = await page.getByTestId("detail-formula").innerText().catch(() => "");
t.ok(formula.length > 0, "the drawer shows the formula", formula.slice(0, 120));
const qtyText = await page.getByTestId("detail-quantity").innerText().catch(() => "");
t.ok(/\d/.test(qtyText) && /m[²³23]|m3|m2/.test(qtyText), "the quantity is shown with its unit", qtyText);
const longDecimals = [...text.matchAll(/\d+\.\d{4,}/g)].map((m) => text.slice(Math.max(0, m.index - 80), m.index + 30)).filter((c) => !/Rounded as the rule set says -?$/.test(c.slice(0, 80).trim() + (c.slice(0, 80).endsWith("-") ? "" : "")) && !/Rounded as the rule set says/.test(c.slice(40, 80)));
t.ok(longDecimals.length === 0, "values are rounded (no raw 4+ decimal floats, C-11; the rounding step's own difference aside)", longDecimals.slice(0, 5));
const elements = await page.getByTestId("detail-element").count();
t.ok(elements === decided.trace.elements.length, "each element is listed", { shown: elements, api: decided.trace.elements.length });
const inputs = await page.getByTestId("detail-input").allInnerTexts().catch(() => []);
t.ok(inputs.length > 0 || /geometry|file|stated|measured/i.test(text), "the elements' measured inputs and their source are shown (C-10)", inputs.slice(0, 3));
const how = page.getByTestId("how-decision");
const decisionText = (await how.count()) ? (await how.first().innerText()).replace(/\s+/g, " ") : "";
t.ok(decisionText.length > 0, "the decision the line rests on is shown", decisionText.slice(0, 200));
t.ok(/Estimator One/.test(decisionText) || /Estimator One/.test(text), "the decision names who made it (A-06)", decisionText.slice(0, 200));
const now = new Date();
const dateHints = [now.getFullYear().toString(), now.toLocaleDateString("en-GB", { month: "short" }), "today", "ago", String(now.getDate())];
t.ok(dateHints.some((h) => decisionText.includes(h)), "the decision says when", decisionText.slice(0, 200));
await qa.shot(page, "QA-S-106-decided-line");
// 3D: "Show in 3D" lights its elements up
const show = page.getByTestId("show-in-3d");
if (await show.count()) {
  await show.first().click();
  await page.waitForTimeout(2000);
}
const hl = await page.evaluate(() => {
  const v = document.querySelector("[data-testid=viewer]");
  return v ? { selected: v.getAttribute("data-selected") ?? v.getAttribute("data-highlighted") ?? null, attrs: [...v.attributes].map((a) => `${a.name}=${a.value.slice(0, 40)}`).join(" ") } : null;
});
const focus = Number((hl?.attrs.match(/data-focus=(\d+)/) ?? [])[1] ?? 0);
t.ok(focus === decided.trace.elements.length, "its elements light up in the 3D view (data-focus = the line's elements)", hl?.attrs.match(/data-(focus|scope|picked)=\d+/g));
await qa.shot(page, "QA-S-106-show-in-3d");

// the "To confirm" filter
if (!(await page.getByTestId("sheet-search").isVisible().catch(() => false))) await page.getByTestId("tab-sheet").click();
await page.getByTestId("sheet-search").fill("");
await page.getByTestId("sheet-filters").click();
await page.getByTestId("filter-source").selectOption("flagged");
await page.waitForTimeout(800);
const shownFlagged = await page.locator("[data-testid=sheet-line]").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-key")));
const toConfirm = (await qa.must(f.est, "GET", `/runs/${run.id}`)).stats.flaggedLines;
t.ok(shownFlagged.length === toConfirm && flagged.every((l) => shownFlagged.includes(l.key)), "the To confirm filter finds the run's lines to confirm (stats.flaggedLines), the flagged ones among them", { shown: shownFlagged.length, toConfirm, flaggedSource: flagged.length });
await page.keyboard.press("Escape").catch(() => {});
const f0 = flagged[0];
await page.locator(`[data-testid="sheet-line"][data-key="${f0.key.replaceAll('"', '\\"')}"] [data-column="description"]`).click();
await detail.waitFor();
await page.waitForTimeout(800);
const ftext = (await detail.innerText()).replace(/\s+/g, " ");
const note = f0.note ?? f0.notes ?? f0.flagReason ?? "";
t.ok(/confirm|measured|missing|no quantity|not measured|of \d+ elements|empty/i.test(ftext), "a To confirm line says why (A-05)", { api: note, drawer: ftext.slice(0, 240) });
await qa.shot(page, "QA-S-106-to-confirm");
await qa.evidence("QA-S-106-detail", { decision: thick.id, decidedLine: decided.key, decisionText, flagged: flagged.map((l) => ({ key: l.key, note: l.note ?? l.notes ?? null })) });
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
