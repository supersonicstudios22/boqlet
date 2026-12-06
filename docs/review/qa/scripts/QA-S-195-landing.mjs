// QA-S-195 · The landing page: signed out with sign-up closed and open, without JavaScript, signed in; the facts
// it quotes match landing.json. Three browsers. Changes the platform setting `publicSignUp` and puts it back.
import { chromium, firefox, webkit } from "playwright";
import { readFile } from "node:fs/promises";
import path from "node:path";
import * as qa from "./lib/qa.mjs";

const t = qa.checks("QA-S-195");
const landing = JSON.parse(await readFile(path.join(qa.ROOT, "apps/app/messages/en/landing.json"), "utf8"));
const before = (await qa.adminCall("GET", "/admin/settings")).body;
const setSignUp = async (open) => {
  const r = await qa.adminCall("PUT", "/admin/settings", { publicSignUp: open, reason: "QA run UI landing" });
  if (r.status !== 200) throw new Error(`settings answered ${r.status}`);
};
const who = await qa.person("qa-ui-landing", "Lena Landing");
const org = await qa.createOrg(who, "QA UI Landing", "qa-ui-landing");
await qa.cancelSampleParse(who, org.id);
await qa.finishSetup(who, org.id);
const fill = (s) => s.replaceAll("{appName}", "boqlet");
const ignore = (p) => /sessions\/current/.test(p.url) || (p.kind === "console" && /401 \(Unauthorized\)/.test(p.text)); // ORG-1

async function readAccess(page) {
  await page.getByTestId("landing-access").first().waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500); // "a moment after load" (known-limitations "Landing page")
  return {
    action: (await page.getByTestId("landing-access").first().innerText()).trim(),
    href: await page.getByTestId("landing-access").first().getAttribute("href"),
    body: (await page.getByTestId("landing-access-body").first().innerText().catch(() => "")).trim(),
  };
}

try {
  for (const [name, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
    const browser = await type.launch();
    // Closed
    await setSignUp(false);
    let ctx = await qa.signedInContext(browser, null);
    let page = await ctx.newPage();
    await page.goto(qa.APP + "/", { waitUntil: "load" });
    const closed = await readAccess(page);
    t.ok(closed.action === landing.access.closedAction && closed.href === "/sign-in", `${name} closed: "Sign in" to /sign-in`, closed);
    t.ok(closed.body === fill(landing.access.closedBody), `${name} closed: "accounts are made by invitation"`, closed.body.slice(0, 80));
    const text = await page.locator("body").innerText();
    t.ok(text.includes(landing.hero.area) && text.includes(landing.hero.elements) && text.includes(landing.hero.area), `${name}: the facts quoted (${landing.hero.area}, ${landing.hero.elements}) match landing.json`);
    t.ok(!/\b41 lines\b|\b309 files\b|\b30 tools\b/i.test(text), `${name}: no file counts (31d75d2c)`);
    const navSignIn = page.getByTestId("landing-sign-in").first();
    t.ok((await navSignIn.count()) === 1 && (await navSignIn.getAttribute("href")) === "/sign-in", `${name}: the header's Sign in link`);
    if (name === "chromium") await qa.shot(page, "QA-S-195-closed");
    const p1 = ctx.qa.problems().filter((p) => !ignore(p));
    t.ok(p1.length === 0, `${name} closed: no console errors (ORG-1 aside)`, p1.slice(0, 3));
    await ctx.close();
    // Open
    await setSignUp(true);
    ctx = await qa.signedInContext(browser, null);
    page = await ctx.newPage();
    await page.goto(qa.APP + "/", { waitUntil: "load" });
    const open = await readAccess(page);
    t.ok(open.action === landing.access.openAction && open.href === "/sign-up", `${name} open: "Create an account" to /sign-up`, open);
    t.ok(open.body === fill(landing.access.openBody), `${name} open: the open wording`, open.body.slice(0, 80));
    if (name === "chromium") await qa.shot(page, "QA-S-195-open");
    await ctx.close();
    // Without JavaScript (sign-up open): the closed wording, a working Sign in link
    ctx = await browser.newContext({ javaScriptEnabled: false });
    page = await ctx.newPage();
    await page.goto(qa.APP + "/", { waitUntil: "load" });
    const nojs = { action: (await page.getByTestId("landing-access").first().innerText()).trim(), href: await page.getByTestId("landing-access").first().getAttribute("href") };
    t.ok(nojs.action === landing.access.closedAction && nojs.href === "/sign-in", `${name} without JavaScript: the closed wording and Sign in`, nojs);
    const hidden = await page.evaluate(() => [...document.querySelectorAll("h1, h2, p")].filter((e) => getComputedStyle(e).opacity === "0" || getComputedStyle(e).visibility === "hidden").length);
    t.ok(hidden === 0, `${name} without JavaScript: no heading or paragraph left invisible (waiting for a script to reveal it)`, hidden);
    if (name === "chromium") await qa.shot(page, "QA-S-195-nojs", { fullPage: true });
    await ctx.close();
    // Signed in through the form: "/" goes to the app
    ctx = await qa.signedInContext(browser, null);
    page = await ctx.newPage();
    await page.goto(qa.APP + "/sign-in", { waitUntil: "domcontentloaded" });
    await page.getByTestId("sign-in-email").fill(who.email);
    await page.locator('input[name="password"]').fill(qa.PASSWORD);
    await page.getByTestId("auth-submit").click();
    // The person's API session from qa.person is open: the form asks the takeover question (BR-54) first.
    await page.getByTestId("takeover-question").waitFor({ timeout: 8_000 }).then(() => page.getByTestId("auth-submit").click()).catch(() => {});
    await page.waitForURL((u) => u.pathname === `/${org.slug}`, { timeout: 30_000 }).catch(() => {});
    const res = await page.goto(qa.APP + "/", { waitUntil: "domcontentloaded" });
    await page.waitForURL((u) => u.pathname !== "/", { timeout: 15_000 }).catch(() => {});
    const landed = new URL(page.url()).pathname;
    t.ok(landed === `/${org.slug}` || landed === "/app", `${name} signed in: / goes to the app`, `${landed} (first answer ${res?.status()})`);
    t.ok((await page.getByTestId("landing-access").count()) === 0, `${name} signed in: nothing of the landing page drawn`);
    // A stale hint (signed out on the server, the hint cookie still there): / must not loop
    await qa.call({ cookie: (await ctx.cookies()).filter((c) => c.name === "boqlet_session").map((c) => `${c.name}=${c.value}`)[0] }, "POST", "/auth/sign-out");
    await ctx.clearCookies({ name: "boqlet_session" }).catch(async () => { const keep = (await ctx.cookies()).filter((c) => c.name !== "boqlet_session"); await ctx.clearCookies(); await ctx.addCookies(keep); });
    await page.goto(qa.APP + "/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const stale = new URL(page.url()).pathname;
    t.ok(["/", "/sign-in"].includes(stale), `${name} hint cookie without a session: / ends on the landing or sign-in page, no loop`, stale);
    await ctx.close();
    await browser.close();
  }
} finally {
  await setSignUp(before.publicSignUp);
  const now = (await qa.adminCall("GET", "/admin/settings")).body.publicSignUp;
  console.log(`restored publicSignUp=${now} (was ${before.publicSignUp})`);
}
process.exit(t.done() === "pass" ? 0 : 1);
