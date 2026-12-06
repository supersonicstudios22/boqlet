// QA-S-042 · Account page: name (120 max), language (Serbian, kept after reload), theme, a bad locale, the `jobs`
// email category off (no "processing failed" email after a failed parse), leaving an org. A throwaway account.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-042");
const x = await qa.person("qa-org-acct", "QA Account");
const own = await qa.createOrg(x, `QA acct own ${qa.RUN}`, "qa-org-acct-a");
await qa.setPlan(own.id, "team");
await qa.finishSetup(x, own.id);
const b = await org.orgOn("qa-org-acct-b", "team");
await org.join(b.owner, b.org.id, x, "member");

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, x);
const page = await org.open(ctx, "/account");
await page.getByTestId("account-name").waitFor();
// 1. Name: 121 characters, then 120.
const n121 = "Đ".repeat(121);
await page.getByTestId("account-name").fill(n121);
const typed = await page.getByTestId("account-name").inputValue();
await page.getByTestId("account-save").click();
await page.waitForTimeout(1500);
const alert = (await page.locator("[role=alert]").allInnerTexts()).join(" ");
const stored = (await qa.must(x, "GET", "/me")).user.name;
t.ok(typed.length === 121 ? /120|long/i.test(alert) : false, "121 characters are refused with an inline message", { typedLength: typed.length, storedLength: stored.length, alert });
const api121 = await qa.call(x, "PATCH", "/me", { name: "x".repeat(121) });
t.ok(api121.status === 400, "the API refuses a 121-character name (400)", { status: api121.status, code: api121.body?.code });
const api120 = await qa.call(x, "PATCH", "/me", { name: "Ž".repeat(120) });
t.ok(api120.status === 200 && api120.body.name.length === 120, "120 characters are accepted", api120.status);
const blank = await qa.call(x, "PATCH", "/me", { name: "   " });
t.ok(blank.status === 400, "a blank name is refused", { status: blank.status, code: blank.body?.code });
// 2. A non-BCP-47 locale.
const bad = await qa.call(x, "PATCH", "/me", { locale: "xx_bad" });
t.ok(bad.status === 400, "PATCH /me locale xx_bad answers 400 (TF-121)", { status: bad.status, code: bad.body?.code });
const unknownPref = await qa.call(x, "PATCH", "/me", { preferences: { colour: "red" } });
t.ok(unknownPref.status === 400, "an unknown preference answers 400", unknownPref.status);

// Language: Serbian, kept after a reload.
await page.reload({ waitUntil: "load" });
await page.getByTestId("account-name").fill("QA Račun Đorđević");
await page.getByTestId("account-locale").selectOption("sr");
await page.getByTestId("account-save").click();
await page.waitForTimeout(2500);
const saveLabel = await page.getByTestId("account-save").innerText();
t.ok(saveLabel === "Sačuvaj", "the UI switches to Serbian at once", saveLabel);
await page.reload({ waitUntil: "load" });
await page.getByTestId("account-save").waitFor();
t.ok((await page.getByTestId("account-save").innerText()) === "Sačuvaj" && (await page.locator("html").getAttribute("lang"))?.startsWith("sr"), "and stays Serbian after a reload", await page.locator("html").getAttribute("lang"));
const joined = await page.getByTestId(`account-org-${b.org.slug}`).innerText().catch(() => "");
await qa.shot(page, "QA-S-042-serbian");
const me = await qa.must(x, "GET", "/me");
t.ok(me.user.locale === "sr" && me.user.name === "QA Račun Đorđević", "name and locale stored", { locale: me.user.locale, name: me.user.name });
// A new browser (another device): the cookie comes from the account.
const ctx2 = await qa.signedInContext(browser, x);
const p2 = await org.open(ctx2, "/account");
await p2.getByTestId("account-save").waitFor();
t.ok((await p2.getByTestId("account-save").innerText()) === "Sačuvaj", "another browser opens in Serbian too (LocaleSync)", await p2.getByTestId("account-save").innerText());
await ctx2.close();

// Theme: dark, kept after reload (this device).
await page.getByTestId("theme-switch").click();
await page.getByTestId("theme-dark").click();
await page.waitForTimeout(500);
const dark = await page.locator("html").getAttribute("class");
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(800);
const darkAfter = await page.locator("html").getAttribute("class");
t.ok(/dark/.test(dark ?? "") && /dark/.test(darkAfter ?? ""), "the theme switches to dark and stays after a reload", { dark, darkAfter });

// 3. Email category `jobs` off (UI).
const jobs = page.getByTestId("email-jobs");
await jobs.waitFor();
if (await jobs.isChecked()) await jobs.click();
await page.waitForTimeout(1500);
const prefs = await qa.must(x, "GET", "/me/notification-preferences");
t.ok(prefs.email?.jobs === false, "the jobs email category is saved off", prefs.email);
const badCat = await qa.call(x, "PUT", "/me/notification-preferences", { email: { nonsense: true } });
t.ok(badCat.status === 400, "an unknown email category answers 400", badCat.status);

// 4. Leave org B (UI); leaving the org they solely own is refused.
await page.getByTestId(`leave-${b.org.slug}`).click();
await page.waitForTimeout(2000);
const afterLeave = await qa.must(x, "GET", "/me");
t.ok(!afterLeave.memberships.some((m) => m.org.id === b.org.id), "leaving removes the membership");
t.ok(org.auditActions(b.org.id).includes("member.removed"), "audited member.removed (left)");
await page.getByTestId(`leave-${own.slug}`).click();
await page.waitForTimeout(1500);
const lastOwnerMsg = (await page.locator("[role=alert]").allInnerTexts()).join(" ");
t.ok(lastOwnerMsg.length > 0 && (await qa.must(x, "GET", "/me")).memberships.some((m) => m.org.id === own.id), "leaving the org they solely own is refused with a message", lastOwnerMsg);
await qa.shot(page, "QA-S-042-leave");
t.ok(org.problems(ctx).filter((p) => !p.includes("409")).length === 0, "no console errors on /account (the refused leave's 409 aside)", org.problems(ctx));

// Honoured: a failed parse (S13) by x sends no "processing failed" email, while the bell still gets it.
const project = await qa.createProject(x, own.id, "P-acct");
const model = await qa.createModel(x, project.id, "Broken");
const up = await qa.uploadVersion(x, model.id, qa.samplePath("S13"), "S13.ifc");
const v = await qa.waitVersion(x, up.version.id, 2_700_000);
t.ok(v.status === "failed", "fixture: S13's parse failed", v.status);
await qa.sleep(20_000);
const mails = (await qa.mailsTo(x.email)).filter((m) => /fail|neuspe|obrada/i.test(m.subject));
t.ok(mails.length === 0, "no jobs email arrives after jobs is off", mails.map((m) => m.subject));
const outbox = qa.sql(`SELECT count(*) FROM email_outbox WHERE recipient = ${qa.quote(x.email)} AND kind LIKE '%fail%'`);
t.ok(outbox === "0", "nothing is queued in the outbox for it", outbox);
const bell = await qa.must(x, "GET", "/notifications");
t.ok((bell.items ?? bell).some((n) => /fail/i.test(n.kind ?? n.type ?? "")), "the bell still has the failure", (bell.items ?? bell).map((n) => n.kind ?? n.type));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
