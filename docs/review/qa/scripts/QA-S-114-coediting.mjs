// QA-S-114 · Co-editing: presence, live edits, same-line conflicts. Two estimators (A, B) in two browser contexts on
// one BoQ, the lead (C) viewing too. Avatars tell people apart (C-59); each sees the other's edit live (SSE
// boq.line_edited); on the same line the later edit wins and the earlier editor is told (BR-29); no merge across lines;
// B's presence ends when B closes the tab (DELETE /boqs/{b}/presence).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-114");
const f = await sheetFixture();
const { boq, run } = await newBoq(f, "Co-edit", f.owner);
const lines = (await qa.allLines(f.est, run.id)).filter((l) => l.source === "measured" && typeof l.quantity === "number");
const [L1, L2, L3] = lines;
const sel = (k) => `[data-testid="sheet-line"][data-key="${k.replaceAll('"', '\\"')}"]`;
const browser = await chromium.launch();
async function open(person) {
  const ctx = await qa.signedInContext(browser, person);
  const page = await ctx.newPage();
  await page.goto(sheetUrl(f, boq));
  await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
  await page.locator(sel(L1.key)).waitFor();
  return { ctx, page };
}
const A = await open(f.est);
const B = await open(f.est2);
const C = await open(f.owner);
const names = async (p) => p.locator('[data-testid="presence-user"]').evaluateAll((ls) => ls.map((l) => ({ name: l.getAttribute("data-name"), initials: l.textContent.trim(), colour: l.querySelector("button")?.style.backgroundColor })));
await A.page.locator('[data-testid="presence-user"]').nth(1).waitFor({ timeout: 30_000 }).catch(() => {});
const seenByA = await names(A.page);
t.ok(seenByA.some((u) => u.name === "Estimator Two") && seenByA.some((u) => u.name === "Sheet Lead") && !seenByA.some((u) => u.name === "Estimator One"), "A sees B and C (not themself) as avatars", seenByA);
t.ok(new Set(seenByA.map((u) => u.initials)).size === seenByA.length, "the avatars' initials tell people apart (C-59)", seenByA.map((u) => u.initials));
const aria = await A.page.locator('[data-testid="presence-user"] button').evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
t.ok(aria.every((a) => /Estimator Two|Sheet Lead/.test(a)), "each avatar names the person (label / tooltip)", aria);
await qa.shot(A.page, "QA-S-114-presence");

async function editCell(p, key, column, value, reason) {
  const row = p.locator(sel(key));
  await row.scrollIntoViewIfNeeded();
  await row.locator(`[data-column="${column}"]`).dblclick();
  const ed = p.getByTestId("cell-editor");
  await ed.waitFor();
  await ed.fill(value);
  await ed.press("Enter");
  if (reason) { await p.getByTestId("reason-input").fill(reason); await p.getByTestId("reason-confirm").click(); }
}
// B starts editing L2: A sees a marker on that line
await B.page.locator(sel(L2.key)).locator('[data-column="description"]').dblclick();
await B.page.getByTestId("cell-editor").waitFor();
await A.page.waitForTimeout(2500);
const marker = await A.page.locator(sel(L2.key)).evaluate((r) => r.outerHTML.includes("Estimator Two"));
t.ok(marker, "A sees that B is editing line 2 (marker)");
await B.page.getByTestId("cell-editor").fill("QA from B, line 2");
await B.page.getByTestId("cell-editor").press("Enter");
// A edits line 1
let t0 = Date.now();
await editCell(A.page, L1.key, "quantity", "123.5", "QA A on line 1");
const bSees = await B.page.locator(sel(L1.key)).locator('[data-column="quantity"]').filter({ hasText: "123.5" }).waitFor({ timeout: 10_000 }).then(() => Date.now() - t0, () => null);
t.ok(bSees !== null && bSees < 5000, "B sees A's quantity on line 1 live (< 5 s)", bSees);
const aSees = await A.page.locator(sel(L2.key)).locator('[data-column="description"]').filter({ hasText: "QA from B, line 2" }).waitFor({ timeout: 10_000 }).then(() => true, () => false);
t.ok(aSees, "A sees B's description on line 2 live");
const cSees = await C.page.locator(sel(L2.key)).locator('[data-column="description"]').filter({ hasText: "QA from B, line 2" }).waitFor({ timeout: 10_000 }).then(() => true, () => false);
t.ok(cSees, "the lead viewing sees it too");
// same line, within a second
await A.page.locator(sel(L3.key)).locator('[data-column="description"]').dblclick();
await B.page.locator(sel(L3.key)).locator('[data-column="description"]').dblclick();
await A.page.getByTestId("cell-editor").fill("QA from A, line 3");
await B.page.getByTestId("cell-editor").fill("QA from B, line 3");
await A.page.getByTestId("cell-editor").press("Enter");
await A.page.waitForTimeout(Number(process.env.QA_GAP_MS ?? 400));
await B.page.getByTestId("cell-editor").press("Enter");
const toast = await A.page.locator("[data-sonner-toast]").filter({ hasText: "Estimator Two" }).first().waitFor({ timeout: 10_000 }).then(async () => (await A.page.locator("[data-sonner-toast]").filter({ hasText: "Estimator Two" }).first().innerText()).replace(/\s+/g, " "), () => null);
t.ok(!!toast, "A (the earlier editor) is told B changed line 3, with B's value", toast);
t.ok(!!toast && /QA from B, line 3/.test(toast) && /keep mine/i.test(toast), "the notice shows B's value and offers to keep A's", toast);
await qa.shot(A.page, "QA-S-114-conflict-toast");
await A.page.waitForTimeout(1500);
const ovs = await qa.must(f.est, "GET", `/boqs/${boq.id}/overrides`);
const o3 = ovs.find((o) => o.lineKey === L3.key);
t.ok(o3?.description === "QA from B, line 3", "the later edit wins on the server", o3?.description);
const aShows = await A.page.locator(sel(L3.key)).locator('[data-column="description"]').innerText();
t.ok(aShows.includes("QA from B, line 3"), "A's sheet shows the winning edit", aShows.slice(0, 60));
t.ok(ovs.find((o) => o.lineKey === L1.key)?.quantity === 123.5 && ovs.find((o) => o.lineKey === L2.key)?.description === "QA from B, line 2", "no merge across lines: lines 1 and 2 keep their own edits");
// B closes the tab
const left = B.page.waitForRequest((r) => r.method() === "DELETE" && /\/presence$/.test(r.url()), { timeout: 5000 }).then(() => true, () => false);
await B.page.close({ runBeforeUnload: true });
const deleteSent = await left;
t0 = Date.now();
const gone = await A.page.locator('[data-testid="presence-user"][data-name="Estimator Two"]').waitFor({ state: "detached", timeout: 60_000 }).then(() => Date.now() - t0, () => null);
t.ok(deleteSent || (gone !== null && gone < 15_000), "closing the tab ends B's presence at once (DELETE /presence)", { deleteSent, goneAfterMs: gone });
t.ok(gone !== null, "A no longer sees B's avatar", gone);
const problems = [...A.ctx.qa.problems(), ...B.ctx.qa.problems(), ...C.ctx.qa.problems()];
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await qa.evidence("QA-S-114-coedit", { seenByA, aria, bSeesMs: bSees, toast, deleteSent, goneAfterMs: gone });
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
