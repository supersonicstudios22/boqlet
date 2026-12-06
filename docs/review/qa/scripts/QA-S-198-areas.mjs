// QA-S-198 · Module areas and unknown areas, on a build without the pricing module (the QA run's app): every one of
// /areas/vendor, /areas/unknown, /vendor, /{org}/settings/pricing, /{org}/settings/unknown is the not-found page.
// The with-module half is blocked (PRC not executed in this run, the owner's decision of 2026-12-06).
// Member (and owner) of an org; three browsers. QA_UI_REUSE=1 reuses the qa-ui fixture.
import { chromium, firefox, webkit } from "playwright";
import { uiFixture, qa } from "./QA-S-UI-fixture.mjs";

const t = qa.checks("QA-S-198");
const f = await uiFixture();
const me = await qa.must(f.viewer, "GET", "/me");
t.ok(!me.modules?.pricing?.orgs?.length, "GET /me lists no pricing org (module off)", me.modules ?? null);
const urls = ["/areas/vendor", "/areas/unknown", "/areas/vendor/invite/x", "/vendor", `/${f.org.slug}/settings/pricing`, `/${f.org.slug}/settings/unknown`];
for (const [name, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
  const browser = await type.launch();
  for (const who of ["viewer", "owner"]) {
    const ctx = await qa.signedInContext(browser, f[who]);
    const page = await ctx.newPage();
    for (const u of urls) {
      ctx.qa.clear();
      const res = await page.goto(qa.APP + u, { waitUntil: "domcontentloaded" });
      const nf = await page.getByTestId("not-found").first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
      const text = nf ? (await page.getByTestId("not-found").first().innerText()).slice(0, 60).replace(/\s+/g, " ") : (await page.locator("main, body").first().innerText()).slice(0, 80).replace(/\s+/g, " ");
      t.ok(nf, `${name} ${who} ${u}: the not-found page`, `HTTP ${res?.status()} "${text}"`);
      const problems = ctx.qa.problems();
      t.ok(problems.length === 0, `${name} ${who} ${u}: no console error`, problems.slice(0, 2).map((p) => p.text.slice(0, 120)));
      if (name === "chromium" && who === "viewer" && u.includes("settings/pricing")) await qa.shot(page, "QA-S-198-settings-pricing");
    }
    await ctx.close();
  }
  await browser.close();
}
console.log("QA-S-198 with the pricing module: blocked (PRC not executed in this run, the owner's decision 2026-12-06)");
process.exit(t.done() === "pass" ? 0 : 1);
