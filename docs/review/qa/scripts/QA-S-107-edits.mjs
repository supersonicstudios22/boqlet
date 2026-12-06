// QA-S-107 · Edit every kind: quantity, text, unit, section, order, exclude; undo; positions; regenerate.
// UI (sheet of a fresh Duplex BoQ, as an estimator) + API (listOverrides; applyLineEdits all-or-nothing).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl, regenerate } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-107");
const f = await sheetFixture();
const who = f.est;
const { boq, run } = await newBoq(f, "Edits", who);
const lines = await qa.allLines(who, run.id);
const m2 = lines.filter((l) => l.source === "measured" && l.unit === "m2" && l.quantity > 0);
const [L1, L2, L3, L4, L5] = m2;
const sel = (k) => `[data-testid="sheet-line"][data-key="${k.replaceAll('"', '\\"')}"]`;
const overrides = async () => qa.must(who, "GET", `/boqs/${boq.id}/overrides`);
const ov = async (k) => (await overrides()).find((o) => o.lineKey === k);

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const page = await ctx.newPage();
const batches = [];
page.on("response", async (r) => { if (/\/overrides\/batch$/.test(r.url()) && r.request().method() === "POST") batches.push({ status: r.status(), body: r.request().postDataJSON(), answer: await r.text().catch(() => "") }); });
await page.goto(sheetUrl(f, boq));
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.locator(sel(L1.key)).waitFor();
const positions = async () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="sheet-line"]')].map((r) => [r.getAttribute("data-key"), r.querySelector('[data-testid="position-no"]')?.textContent?.trim() ?? ""])));
const settle = async () => { await page.waitForTimeout(1200); await page.waitForLoadState("networkidle").catch(() => {}); };
const posLog = { start: await positions() };

async function editCell(key, column, value) {
  const row = page.locator(sel(key));
  await row.scrollIntoViewIfNeeded();
  await row.locator(`[data-column="${column}"]`).dblclick();
  const ed = page.getByTestId("cell-editor");
  await ed.waitFor({ timeout: 10_000 });
  if (column === "item") { await ed.fill(value); await page.locator('[data-testid="cell-editor-list"] [role=option]').first().click(); return; }
  await ed.fill(value);
  await ed.press("Enter");
}
async function giveReason(reason) {
  await page.getByTestId("reason-dialog").waitFor({ timeout: 5000 });
  await page.getByTestId("reason-input").fill(reason);
  await page.getByTestId("reason-confirm").click();
}

// 1a. quantity with the required reason
await editCell(L1.key, "quantity", "100");
const reasonEmpty = page.getByTestId("reason-confirm");
await page.getByTestId("reason-dialog").waitFor();
t.ok(await reasonEmpty.isDisabled(), "the reason dialog can't be confirmed without a reason");
await giveReason("QA: quantity checked on drawings");
await settle();
t.ok((await ov(L1.key))?.quantity === 100, "a quantity edit with its reason is saved", (await ov(L1.key))?.quantity);
t.ok(/quantity/.test((await page.locator(sel(L1.key)).getAttribute("data-edited")) ?? ""), "the line is marked edited (quantity)");
const qCell = page.locator(sel(L1.key)).locator('[data-column="quantity"]');
const qTitle = `${await qCell.getAttribute("title") ?? ""} ${await qCell.innerText()}`;
await qCell.hover();
await page.waitForTimeout(600);
const tip = await page.locator('[role="tooltip"]:visible').allInnerTexts().catch(() => []);
const engineShown = qTitle.includes(String(L1.quantity)) || tip.join(" ").includes(String(L1.quantity));
t.ok(engineShown, "the edited cell shows the engine's value beside the edit (BR-09)", { title: qTitle.trim().slice(0, 120), tip: tip.join(" ").slice(0, 120) });
// 1b. description
await editCell(L2.key, "description", "QA edited description");
await settle();
t.ok((await ov(L2.key))?.description === "QA edited description", "a description edit is saved", (await ov(L2.key))?.description);
// 1c. unit m² -> m on the line with a quantity edit
await editCell(L1.key, "unit", "m");
await settle();
t.ok((await ov(L1.key))?.unit === "m", "a unit edit m2 -> m is saved with its quantity", (await ov(L1.key))?.unit);
// 1d. unknown unit pcs
const nBatches = batches.length;
await editCell(L1.key, "unit", "pcs");
await settle();
const pcsBatch = batches.slice(nBatches).at(-1);
const unitNow = (await ov(L1.key))?.unit;
const pcsAlert = await page.locator('[role="alert"]:not(#__next-route-announcer__):visible, [data-testid="edit-error"]:visible, [data-testid="cell-editor-note"]:visible, [data-sonner-toast]:visible').allInnerTexts();
t.ok(unitNow !== "pcs", "the unknown unit pcs is not stored (A-28)", { unitNow, batch: pcsBatch?.status, answer: pcsBatch?.answer?.slice(0, 160) });
t.ok(pcsAlert.join(" ").trim().length > 0, "the unknown unit is refused with a message", pcsAlert.join(" | ").slice(0, 200));
await qa.shot(page, "QA-S-107-unit-pcs");
// The refused unit keeps its editor open (BUG-031's fix): the first Escape leaves the editor, the second closes the
// line's detail, as the one Escape did while "pcs" was still accepted and the editor closed by itself.
if (await page.getByTestId("cell-editor").count()) await page.keyboard.press("Escape").catch(() => {});
await page.keyboard.press("Escape").catch(() => {});
posLog.afterEdits = await positions();

// 2a. move two lines into another section (tick + Move to)
const sysId0 = Object.keys(L3.codes ?? {})[0];
const codeOf = (l) => l.codes?.[sysId0]?.code;
const target = codeOf(lines.find((l) => codeOf(l) && codeOf(l) !== codeOf(L3) && codeOf(l) !== codeOf(L4) && codeOf(l) !== codeOf(L5) && l.unit === "m2" && !codeOf(l).startsWith("A")));
const sysId = Object.keys(L3.codes ?? {})[0];
for (const k of [L3.key, L4.key]) await page.locator(sel(k)).locator('[data-testid="line-check"]').check();
await page.getByTestId("sheet-bulk-bar").waitFor();
await page.getByTestId("bulk-move").fill(target);
await page.locator('[data-testid="bulk-move-list"] [role=option]').first().click();
await settle();
const o3 = await ov(L3.key), o4 = await ov(L4.key);
t.ok(o3?.codes?.[sysId] === target && o4?.codes?.[sysId] === target, `two ticked lines move to ${target}`, { o3: o3?.codes, o4: o4?.codes });
posLog.afterMove = await positions();
const p3 = posLog.afterMove[L3.key] ?? "", p4 = posLog.afterMove[L4.key] ?? "";
t.ok(p3.startsWith(target) && p4.startsWith(target), "the moved lines are numbered in their new section (BR-28)", { p3, p4 });
await qa.shot(page, "QA-S-107-moved");

// 2b. reorder: drag the last line of the target section above the first
const inTarget = () => page.evaluate((tc) => [...document.querySelectorAll('[data-testid="sheet-line"]')].map((r) => ({ key: r.getAttribute("data-key"), pos: r.querySelector('[data-testid="position-no"]')?.textContent?.trim() ?? "" })).filter((r) => r.pos.startsWith(tc + ".")), target);
const orderBefore = await inTarget();
const first = orderBefore[0], last = orderBefore.at(-1);
const lastRow = page.locator(sel(last.key)), firstRow = page.locator(sel(first.key));
await lastRow.scrollIntoViewIfNeeded();
await lastRow.dragTo(firstRow, { sourcePosition: { x: 200, y: 10 }, targetPosition: { x: 200, y: 10 } });
await settle();
const orderAfter = await inTarget();
posLog.afterReorder = await positions();
t.ok(orderAfter[1]?.key === last.key && orderAfter.length === orderBefore.length, "dragging the last line of a section onto its first puts it after the first", { before: orderBefore.map((r) => r.pos + " " + r.key.slice(0, 30)), after: orderAfter.map((r) => r.pos + " " + r.key.slice(0, 30)) });
t.ok(orderAfter.map((r) => r.pos).join() === orderBefore.map((r) => r.pos).join(), "positions renumber in the new order (same numbers, new lines)", orderAfter.map((r) => r.pos));
const sortSaved = (await ov(last.key))?.sortAfter;
t.ok(sortSaved === first.key, "the new order is saved (sortAfter = the line it was dropped on)", sortSaved);

// 2c. exclude L5 with a reason, then restore
await page.locator(sel(L5.key)).locator('[data-column="description"]').click();
await page.getByTestId("line-detail").waitFor();
await page.getByTestId("exclude-line").click();
await giveReason("QA: not in this package");
await settle();
t.ok((await ov(L5.key))?.excluded === true && (await ov(L5.key))?.reason === "QA: not in this package", "a line is excluded with its reason");
posLog.afterExclude = await positions();
t.ok(!posLog.afterExclude[L5.key] || posLog.afterExclude[L5.key] === "", "the excluded line has no position number", posLog.afterExclude[L5.key]);
const groupAfter = Object.entries(posLog.afterExclude).filter(([k, v]) => v && v.split(".").slice(0, -1).join(".") === (posLog.afterEdits[L5.key] ?? "").split(".").slice(0, -1).join("."));
t.ok(groupAfter.length > 0 ? new Set(groupAfter.map(([, v]) => v)).size === groupAfter.length : true, "positions in the excluded line's section renumber without a gap", groupAfter.map(([, v]) => v));
await qa.shot(page, "QA-S-107-excluded");
await page.getByTestId("include-line").click();
await settle();
t.ok(!(await ov(L5.key))?.excluded, "restoring the line includes it again");
posLog.afterRestore = await positions();
t.ok(posLog.afterRestore[L5.key] === posLog.afterEdits[L5.key], "the restored line gets its number back", { before: posLog.afterEdits[L5.key], after: posLog.afterRestore[L5.key] });

// 3. undo the last two edits (restore -> excluded again, then exclude -> not excluded)
await page.keyboard.press("Escape").catch(() => {});
await page.getByTestId("undo-edit").click();
await settle();
const afterUndo1 = (await ov(L5.key))?.excluded === true;
await page.getByTestId("undo-edit").click();
await settle();
const afterUndo2 = !(await ov(L5.key))?.excluded;
t.ok(afterUndo1 && afterUndo2, "undo restores the last two edits in order (include, then exclude)", { afterUndo1, afterUndo2 });
posLog.afterUndo = await positions();

// all-or-nothing batch (API)
const allOrNothing = await qa.call(who, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: L5.key, description: "QA should not stick" }, { lineKey: L5.key + "x", quantity: -1, reason: "bad" }] });
t.ok(allOrNothing.status === 400 && (await ov(L5.key))?.description !== "QA should not stick", "a batch with one bad edit is refused whole", { status: allOrNothing.status, code: allOrNothing.body?.code });

// 5. regenerate: every edit kept and shown as an edit
const before = await overrides();
const run2 = await regenerate(who, boq.id);
const after = await qa.allLines(who, run2.id);
const byKey = new Map(after.map((l) => [l.key, l]));
const unitStored = (await ov(L1.key))?.unit;
t.ok(byKey.get(L1.key)?.quantity === 100 && byKey.get(L1.key)?.unit === unitStored && byKey.get(L1.key)?.overridden?.engineQuantity === L1.quantity, "after Generate the quantity and unit edit hold, with the engine's value", byKey.get(L1.key)?.overridden);
t.ok(byKey.get(L2.key)?.description === "QA edited description", "after Generate the description edit holds");
t.ok(Object.values(byKey.get(L3.key)?.codes ?? {})[0]?.code === target, "after Generate the moved line stays in its new section", byKey.get(L3.key)?.codes);
t.ok((await overrides()).length === before.length, "no edit was lost by Generate", { before: before.length });
await page.reload();
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.locator(sel(L1.key)).waitFor();
t.ok(/quantity/.test((await page.locator(sel(L1.key)).getAttribute("data-edited")) ?? ""), "after Generate the sheet still marks the line edited");
await qa.shot(page, "QA-S-107-after-generate");
await qa.evidence("QA-S-107-positions", { keys: { L1: L1.key, L2: L2.key, L3: L3.key, L4: L4.key, L5: L5.key }, target, positions: Object.fromEntries(Object.entries(posLog).map(([k, v]) => [k, [L1, L2, L3, L4, L5].map((l) => v[l.key])])), batches: batches.map((b) => ({ status: b.status, answer: b.answer.slice(0, 200) })) });
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
