// QA BUG-115 · A paste longer than a field's limit is cut, and the app says so (a toast), in the shared input and
// the shared text area: the help contact form's subject (200) and message (5000), and the new organisation's name
// (200). A paste that fits says nothing. Owner of the qa-ui fixture; QA_UI_REUSE=1 reuses it.
import { chromium } from "playwright";
import { uiFixture, openScreen, qa } from "./QA-S-UI-fixture.mjs";

const t = qa.checks("QA-S-BUG-115");
const f = await uiFixture();
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.owner, { permissions: ["clipboard-read", "clipboard-write"] });
const page = await ctx.newPage();
const toast = page.locator("[data-sonner-toast]").filter({ hasText: /longer than/ });

async function paste(field, text) {
  await page.evaluate((v) => navigator.clipboard.writeText(v), text);
  await field.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Control+V");
  await page.waitForTimeout(400);
  return (await field.inputValue()).length;
}

await openScreen(page, "/help/contact");
const subject = page.getByTestId("help-contact-subject");
t.ok((await paste(subject, "s".repeat(120))) === 120 && (await toast.count()) === 0, "a paste that fits says nothing");
t.ok((await paste(subject, "s".repeat(260))) === 200, "the subject keeps 200 characters of a 260-character paste");
t.ok(await toast.first().isVisible().catch(() => false), "and the app says the end was left out", (await toast.first().innerText().catch(() => "")).slice(0, 120));
await page.reload();
await page.locator("textarea").first().waitFor();
const message = page.locator("textarea").first();
t.ok((await paste(message, "line\n".repeat(1100))) === 5000, "the message keeps 5000 characters of a 5500-character paste");
t.ok(await toast.first().isVisible().catch(() => false), "and the app says so for a text area too");

await openScreen(page, "/onboarding");
const name = page.locator("#org-name");
t.ok((await paste(name, "n".repeat(230))) === 200, "the new organisation's name keeps 200 characters of 230");
t.ok(await toast.first().isVisible().catch(() => false), "and the app says so there");
t.ok(ctx.qa.problems().length === 0, "no console error or failed request", ctx.qa.problems().slice(0, 3));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
