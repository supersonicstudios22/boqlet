// QA-S-109 · Manual lines: number, formula (building.*, line("key"), LINES("rule","m2")), from a code's item text and
// unit; edit and remove (PATCH/DELETE /manual-items); a formula with a syntax error, one that refers to itself.
// Formulas are checked and evaluated by the engine only (BR-01): the dialog asks the API, never evaluates.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl, regenerate } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-109");
const f = await sheetFixture();
const who = f.est;
const { boq, run } = await newBoq(f, "Manual", who);
const lines = await qa.allLines(who, run.id);
const wall = lines.find((l) => l.ruleId === "walls" && l.source === "measured");
const wallsM2 = lines.filter((l) => l.ruleId === "walls" && l.unit === "m2" && typeof l.quantity === "number").reduce((s, l) => s + l.quantity, 0);
const sel = (k) => `[data-testid="sheet-line"][data-key="${k.replaceAll('"', '\\"')}"]`;

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const page = await ctx.newPage();
const checks = [];
page.on("request", (r) => { if (r.method() === "POST" && /check|validate|preview/.test(r.url())) checks.push(r.url().replace(qa.APP, "")); });
await page.goto(sheetUrl(f, boq));
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.locator("[data-testid=sheet-line]").first().waitFor();

let listStaysOpen = false;
async function addLine({ description, unit, quantity, formula, code }) {
  await page.getByTestId("add-line").click();
  const dlg = page.getByTestId("manual-line-dialog");
  await dlg.waitFor();
  if (code) {
    const picker = dlg.locator('[data-testid^="manual-code-"]').first();
    await picker.fill(code);
    await page.locator('[data-testid^="manual-code-"][data-testid$="-list"] [role=option]').first().click();
    await page.waitForTimeout(400);
    listStaysOpen = await page.locator('[data-testid^="manual-code-"][data-testid$="-list"]:visible').count() > 0;
    if (listStaysOpen) { await qa.shot(page, "QA-S-109-code-list-open"); await page.getByTestId("manual-description").click(); }
  }
  if (description !== undefined) await page.getByTestId("manual-description").fill(description);
  if (unit) await page.getByTestId("manual-unit").selectOption(unit);
  if (formula !== undefined) {
    await dlg.getByRole("radio").nth(1).check();
    await page.getByTestId("manual-formula").fill(formula);
  } else if (quantity !== undefined) await page.getByTestId("manual-quantity").fill(quantity);
  const before = checks.length;
  await page.getByTestId("manual-save").click();
  await page.waitForTimeout(2500);
  const open = await dlg.isVisible();
  const problems = open ? await dlg.locator('[data-testid="manual-problems"], [role=alert]').allInnerTexts() : [];
  const desc = open ? null : null;
  if (open) await page.keyboard.press("Escape");
  return { open, problems, checked: checks.length > before, desc };
}
const items = async () => qa.must(who, "GET", `/boqs/${boq.id}/manual-items`);

// 1. a number
const a = await addLine({ description: "Preliminaries", unit: "item", quantity: "1" });
t.ok(!a.open, "a manual line with a number saves", a);
// 2. formulas
const b = await addLine({ description: "QA contingency on volume", unit: "m3", formula: "building.gross_volume / 100" });
t.ok(!b.open && b.checked, "a formula over building.* is checked by the engine (a request) and saves", b);
const c = await addLine({ description: "QA 10 % of a wall line", unit: "m2", formula: `line("${wall.key}") * 0.1` });
t.ok(!c.open, "a formula over line(\"key\") saves", c);
const d = await addLine({ description: "QA all walls", unit: "m2", formula: 'LINES("walls", "m2")' });
t.ok(!d.open, "a formula with LINES(\"walls\", \"m2\") saves", d);
// 3. from a code's item text and unit
const e = await addLine({ code: "B.01" });
t.ok(!listStaysOpen, "after picking a code, its list closes (doesn't cover Save)");
const list1 = await items();
const fromCode = list1.find((m) => Object.values(m.codes ?? {}).includes("B.01") || Object.values(m.item?.codes ?? {}).includes("B.01"));
t.ok(!e.open && !!fromCode && String(fromCode.item.description ?? "").length > 0, "a line from a code takes its item text and unit", { open: e.open, problems: e.problems, item: fromCode?.item });
// 5. errors
const g = await addLine({ description: "QA broken", unit: "m2", formula: "building.gross_volume / (" });
t.ok(g.open && g.problems.join(" ").length > 0, "a formula with a syntax error is refused with the engine's message", g.problems);
const evil = await addLine({ description: "QA not python", unit: "m2", formula: '__import__("os").system("echo")' });
t.ok(evil.open && evil.problems.join(" ").length > 0, "an expression outside the formula language is refused", evil.problems);
const list = await items();
t.ok(list.length === 5, "five manual lines are stored", list.map((m) => m.item.description));

// self reference: the key of a manual line in the run, then a formula reading it
let run2 = await regenerate(who, boq.id);
let l2 = await qa.allLines(who, run2.id);
const manual = l2.filter((l) => l.ruleKind === "manual");
const byDesc = (s) => manual.find((l) => String(l.description).startsWith(s));
t.ok(byDesc("Preliminaries")?.quantity === 1, "Preliminaries = 1 item after Generate", byDesc("Preliminaries")?.quantity);
const vol = byDesc("QA contingency on volume");
t.ok(typeof vol?.quantity === "number" && vol.quantity > 0, "building.gross_volume / 100 evaluated by the engine", vol?.quantity);
const ten = byDesc("QA 10 % of a wall line");
t.ok(ten && Math.abs(ten.quantity - wall.quantity * 0.1) < 0.01, "line(key) * 0.1 is 10 % of the wall line", { got: ten?.quantity, want: wall.quantity * 0.1 });
const all = byDesc("QA all walls");
t.ok(all && Math.abs(all.quantity - wallsM2) < 0.05, "LINES(\"walls\", \"m2\") is the sum of the wall lines", { got: all?.quantity, want: +wallsM2.toFixed(2) });
const prelimRec = list.find((m) => m.item.description === "Preliminaries");
const selfFormula = `line("${byDesc("Preliminaries").key}") + 1`;
const selfRef = await qa.call(who, "PATCH", `/manual-items/${prelimRec.id}`, { item: { ...prelimRec.item, quantity: undefined, formula: selfFormula } });
t.ok(selfRef.status === 200, "PATCH /manual-items/{id} changes a line (to a formula reading itself)", { status: selfRef.status, body: selfRef.body?.code });
run2 = await regenerate(who, boq.id);
l2 = await qa.allLines(who, run2.id);
const cyc = l2.find((l) => l.key === byDesc("Preliminaries").key);
t.ok(run2.status !== "failed" && cyc && cyc.quantity === null && cyc.source === "flagged", "a formula that reads itself flags the line (a cycle), no crash, no guessed value", { status: run2.status, q: cyc?.quantity, src: cyc?.source, note: cyc?.note ?? cyc?.notes ?? cyc?.flag });
// API: a manual line's syntax error stored through the API is flagged by the engine, never a crash
const bad = await qa.call(who, "POST", `/boqs/${boq.id}/manual-items`, { item: { id: "qa-bad-formula", kind: "other", description: "QA api bad formula", unit: "m2", formula: "1 +* 2" } });
t.ok(bad.status === 400 || bad.status === 201, "a bad formula over the API is refused or stored to be flagged", { status: bad.status, code: bad.body?.code });
if (bad.status === 201) {
  const run3 = await regenerate(who, boq.id);
  const badLine = run3.status === "complete" ? (await qa.allLines(who, run3.id)).find((l) => l.description === "QA api bad formula") : null;
  t.ok(run3.status !== "failed" && badLine?.quantity === null, "a stored bad formula flags its line; the run still completes", { status: run3.status, error: run3.error, q: badLine?.quantity });
  if (run3.status === "failed") {
    await page.reload();
    await page.getByTestId("boq-header").waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await qa.shot(page, "QA-S-109-run-failed-bad-formula");
    const header = (await page.getByTestId("boq-workspace").innerText()).replace(/\s+/g, " ");
    t.ok(/QA api bad formula/.test(header), "the failed run names the manual line whose formula is wrong", header.slice(0, 300));
  }
  await qa.must(who, "DELETE", `/manual-items/${bad.body.id}`);
  const run4 = await regenerate(who, boq.id);
  t.ok(run4.status === "complete", "after removing it Generate works again", run4.status);
}

// 4. edit and remove in the UI; gutter mark; positions
await page.reload();
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.getByTestId("sheet-search").fill("QA ");
await page.waitForTimeout(800);
const volRow = page.locator(sel(vol.key));
await volRow.waitFor({ timeout: 30_000 });
const mark = `${await volRow.getAttribute("data-source")} ${await volRow.locator('[data-testid="status-mark"], [data-testid="source-tag"]').allInnerTexts().catch(() => [])}`;
t.ok(/manual/.test(mark), "a manual line is marked as such (C-02)", mark);
await qa.shot(page, "QA-S-109-manual-lines");
const posBefore = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="sheet-line"]')].map((r) => [r.getAttribute("data-key"), r.querySelector('[data-testid="position-no"]')?.textContent?.trim()])));
await volRow.locator('[data-column="description"]').click();
await page.getByTestId("line-detail").waitFor();
await page.getByTestId("edit-manual").click();
await page.getByTestId("manual-description").fill("QA contingency on volume (edited)");
await page.getByTestId("manual-save").click();
await page.waitForTimeout(2500);
t.ok((await items()).some((m) => m.item.description === "QA contingency on volume (edited)"), "editing a manual line in the dialog saves (PATCH)");
const allRow = page.locator(sel(all.key));
await page.keyboard.press("Escape").catch(() => {});
await allRow.locator('[data-column="description"]').click();
await page.getByTestId("line-detail").filter({ hasText: "QA all walls" }).waitFor({ timeout: 10_000 }).catch(() => {});
await qa.shot(page, "QA-S-109-before-remove");
await page.getByTestId("remove-manual").click();
await page.waitForTimeout(2500);
t.ok(!(await items()).some((m) => m.item.description === "QA all walls"), "removing a manual line deletes it (DELETE)");
const posAfter = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="sheet-line"]')].map((r) => [r.getAttribute("data-key"), r.querySelector('[data-testid="position-no"]')?.textContent?.trim()])));
await qa.evidence("QA-S-109-positions", { removed: all.key, before: posBefore[all.key], sameSection: Object.entries(posAfter).filter(([, v]) => v && posBefore[all.key] && v.startsWith(posBefore[all.key].split(".").slice(0, -1).join("."))).map(([, v]) => v) });
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
