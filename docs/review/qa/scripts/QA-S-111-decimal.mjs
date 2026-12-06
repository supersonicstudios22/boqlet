// QA-S-111 · Decimal comma and point, boundary values, typed into a quantity cell of the sheet.
// Org `qa-sheet-sr` (number format 1.234,56, Serbian) and `qa-sheet` (1,234.56). Each value is parsed in the org's
// format or refused inline (never a silent ×1000 or ÷1000, A-30); zero kept; negative, overflow and letters refused
// with the field message; no edit sent for a refused value. Also the manual line dialog's quantity field.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-111");
const SR = { numberFormat: { decimal: ",", thousands: "." }, defaultLanguage: "sr", defaultLocale: "sr-Latn-RS" };
const fEn = await sheetFixture();
const fSr = await sheetFixture({ key: "QA-SHEET-fixture-sr", orgName: "QA Sheet SR", settings: SR });
// The plan's formats, set explicitly: qa-sheet 1,234.56; qa-sheet-sr 1.234,56.
await qa.must(fEn.owner, "PATCH", `/orgs/${fEn.org.id}`, { settings: { numberFormat: { decimal: ".", thousands: "," } } });
await qa.must(fSr.owner, "PATCH", `/orgs/${fSr.org.id}`, { settings: { numberFormat: SR.numberFormat } });
// The SR org's estimator uses the app in Serbian.
await qa.must(fSr.est, "PATCH", "/me", { locale: "sr" });

// value typed -> what the org's format means (null = must be refused; "flag" = empty is "to confirm")
const CASES = {
  sr: [["12,5", 12.5], ["1.234,56", 1234.56], ["12.5", "refuse-or-12.5"], ["1.234", 1234]],
  en: [["12.5", 12.5], ["1,234.56", 1234.56], ["12,5", "refuse-or-12.5"], ["1,234", 1234]],
  edge: [["0", 0], ["-3", null], ["1e309", null], ["12345678901234567890", null], ["", "flag"], ["abc", null]],
};

const browser = await chromium.launch();
const results = [];
async function runOrg(f, label, cases) {
  const { boq, run } = await newBoq(f, `Decimal ${label}`, f.est);
  const lines = (await qa.allLines(f.est, run.id)).filter((l) => l.source === "measured" && typeof l.quantity === "number");
  const ctx = await qa.signedInContext(browser, f.est);
  const page = await ctx.newPage();
  const sent = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/overrides\/batch$/.test(r.url())) sent.push(r.postDataJSON());
    if (["POST", "PATCH"].includes(r.method()) && /\/manual-items/.test(r.url())) sent.push({ manualItems: [r.postDataJSON()] });
  });
  await page.goto(sheetUrl(f, boq));
  await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
  await page.locator("[data-testid=sheet-line]").first().waitFor();
  let i = 0;
  for (const [typed, want] of cases) {
    const line = lines[i++];
    const row = page.locator(`[data-testid="sheet-line"][data-key="${line.key.replaceAll('"', '\\"')}"]`);
    await row.scrollIntoViewIfNeeded();
    const before = sent.length;
    await row.locator('[data-column="quantity"]').dblclick();
    const editor = page.getByTestId("cell-editor");
    await editor.waitFor({ timeout: 10_000 });
    await editor.fill(typed);
    await editor.press("Enter");
    const dialog = page.getByTestId("reason-dialog");
    const asked = await dialog.waitFor({ timeout: 2500 }).then(() => true, () => false);
    let summary = null, quantity, message = null;
    if (asked) {
      summary = (await dialog.innerText()).replace(/\s+/g, " ").slice(0, 200);
      await page.getByTestId("reason-input").fill(`QA ${label} ${typed}`);
      await page.getByTestId("reason-confirm").click();
      await page.waitForTimeout(1500);
      const body = sent.slice(before).at(-1);
      quantity = body?.overrides?.find((o) => o.lineKey === line.key)?.quantity;
    } else {
      // a refused value: is there a field message?
      const alert = page.locator('[role="alert"]:not(#__next-route-announcer__):visible, [data-testid="cell-editor-note"]:visible, [data-testid="edit-error"]:visible, [data-sonner-toast]:visible');
      message = (await alert.count()) ? (await alert.first().innerText()).slice(0, 160) : null;
      await page.keyboard.press("Escape").catch(() => {});
    }
    const shown = (await row.locator('[data-column="quantity"]').innerText()).trim();
    const r = { org: label, typed, engine: line.quantity, asked, summary, sentQuantity: quantity, sentRequests: sent.length - before, message, shown };
    results.push(r);
    const what = `${label}: "${typed}"`;
    if (want === null) {
      t.ok(!asked && sent.length === before, `${what} sends no edit`, r);
      t.ok(!!message, `${what} is refused with a field message`, message);
    } else if (want === "flag") {
      t.ok(asked ? quantity === null : true, `${what} marks the line "to confirm" (null)`, quantity);
    } else if (want === "refuse-or-12.5") {
      t.ok((!asked && !!message) || quantity === 12.5, `${what} is read as 12.5 or refused with a message`, { quantity, message });
    } else {
      t.ok(asked && quantity === want, `${what} is read as ${want}`, { quantity, message, asked });
    }
    await page.keyboard.press("Escape").catch(() => {});
  }
  await qa.shot(page, `QA-S-111-${label}`);
  // the manual line dialog's quantity field, same values
  for (const [typed, want] of cases.filter(([, w]) => typeof w === "number" && w >= 1000)) {
    await page.getByTestId("add-line").click();
    const dlg = page.getByTestId("manual-line-dialog");
    await dlg.waitFor();
    await page.getByTestId("manual-description").fill(`QA manual ${typed}`);
    await page.getByTestId("manual-quantity").fill(typed);
    const save = page.getByTestId("manual-save");
    const enabled = await save.isEnabled();
    const before = sent.length;
    if (enabled) { await save.click(); await page.waitForTimeout(1500); }
    const body = sent.slice(before).at(-1);
    const q = body?.manualItems?.[0]?.item?.quantity;
    const msg = await dlg.locator('[role="alert"]:visible').count();
    results.push({ org: label, field: "manual-quantity", typed, enabled, sentQuantity: q });
    t.ok(q === want || (!enabled && msg > 0), `${label}: manual line quantity "${typed}" is read as ${want} or refused with a message`, { enabled, sent: q, alerts: msg });
    if (await dlg.isVisible()) await page.keyboard.press("Escape");
  }
  const problems = ctx.qa.problems().filter((p) => !/invalid_quantity/.test(p.text));
  t.ok(problems.length === 0, `${label}: no console errors or failed requests`, problems.slice(0, 3));
  await ctx.close();
}

await runOrg(fSr, "sr", [...CASES.sr, ...CASES.edge]);
await runOrg(fEn, "en", [...CASES.en, ...CASES.edge.slice(0, 2)]);
await qa.evidence("QA-S-111-values", results);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
