// QA-S-177: the console's module sections without the pricing module (this run's build): /admin/vendors and
// /admin/unknown show the not-found page; the console's nav has no module or pricing entries; the pricing admin API
// is absent. The with-module half is blocked (PRC not executed in this run, the owner's decision).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { dropAdmin, open, ownAdmin } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-177");
const admin = await ownAdmin("177");
try {
  const browser = await chromium.launch();
  try {
    const ctx = await qa.signedInContext(browser, admin);
    const page = await ctx.newPage();
    for (const section of ["vendors", "unknown", "pricing", "pricebooks"]) {
      const text = await open(page, `/admin/${section}`);
      await page.waitForTimeout(500);
      const body = await page.locator("main").innerText().catch(() => text);
      t.ok(/not found|404|doesn't exist/i.test(body) && !/vendor/i.test(body.replace(/not found/i, "")), `/admin/${section} shows the not-found page`, body.slice(0, 100).replace(/\s+/g, " "));
      if (section === "vendors") await qa.shot(page, "QA-S-177-vendors-not-found");
    }
    await open(page, "/admin");
    const nav = await page.locator('[data-testid^="admin-nav-"]').evaluateAll((els) => els.map((e) => e.dataset.testid));
    t.ok(nav.length > 0 && !nav.some((n) => /module:|vendor|pricing/i.test(n)), "the console's nav has no module sections", nav);
    const shell = await page.getByTestId("admin-shell").innerText();
    t.ok(!/vendor|pricebook|pricing/i.test(shell), "no vendor or pricing words in the console's shell");
    const overview = await qa.call(admin, "GET", "/admin/overview");
    t.ok(!Object.keys(overview.body?.tiles ?? {}).some((k) => /vendor|pricebook|offer/i.test(k)), "the overview has no pricing tiles", Object.keys(overview.body?.tiles ?? {}).filter((k) => /vendor|price|offer/i.test(k)));
    await ctx.close();
  } finally {
    await browser.close();
  }
  const api = await qa.call(admin, "GET", "/pricing/admin/vendors");
  t.ok(api.status === 404, "GET /pricing/admin/vendors → 404 without the module", `${api.status} ${api.body?.code ?? ""}`);
} finally {
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
