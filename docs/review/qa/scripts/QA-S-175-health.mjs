// QA-S-175: the health page: failed jobs, job durations, refused billing webhooks, email bounces (refused at send
// time only, known limitation), refused calls, and the ops dashboard links (D-57). Makes a refused webhook, tries
// emails to addresses that cannot be ones, sets two ops links in the settings and puts the original links back.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { dropAdmin, open, ownAdmin, realProblems } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-175");
const admin = await ownAdmin("175");
const originalLinks = (await qa.must(admin, "GET", "/admin/settings")).opsLinks ?? [];
try {
  const h0 = (await qa.must(admin, "GET", "/admin/health"));
  // a refused billing webhook (bad signature / unknown provider)
  const wh1 = await qa.call(null, "POST", "/webhooks/billing/stub", { id: `evt-${qa.RUN}`, type: "subscription.updated" }, { headers: { "X-Signature": "bad" } });
  const wh2 = await qa.call(null, "POST", "/webhooks/billing/nosuchprovider", { id: `evt2-${qa.RUN}` });
  t.ok(wh1.status === 400 && wh2.status === 400, "refused webhooks answer 400", [`${wh1.status} ${wh1.body?.code}`, `${wh2.status} ${wh2.body?.code}`]);
  // emails to addresses that pass the API's check but no mail server can take (invitations)
  const owner = await qa.person("adm-175-owner");
  const org = await qa.createOrg(owner, "QA ADM 175", "qa-adm-175");
  await qa.cancelSampleParse(owner, org.id);
  await qa.setPlan(org.id, "team");
  const tried = [];
  for (const addr of [`qa,adm-${qa.RUN}@example.test`, `qa..adm-${qa.RUN}@example.test`, `"qa adm"-${qa.RUN}@example.test`, `qa-adm-${qa.RUN}@exa_mple..test`]) {
    const r = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: addr, role: "member", projects: [] });
    tried.push({ addr, status: r.status, code: r.body?.code });
  }
  // let the outbox send (it runs every few seconds)
  let bounced = "0";
  for (let i = 0; i < 30 && bounced === "0"; i++) { await qa.sleep(1000); bounced = qa.sql(`SELECT count(*) FROM email_outbox WHERE bounced_at IS NOT NULL AND created_at > now() - interval '5 minutes'`); }
  const h1 = (await qa.must(admin, "GET", "/admin/health"));
  t.ok(h1.billingWebhookFailures >= h0.billingWebhookFailures + 2, "billing webhook failures counted (+2)", { before: h0.billingWebhookFailures, after: h1.billingWebhookFailures });
  const accepted = tried.filter((x) => x.status === 201).length;
  t.ok(accepted === 0 || h1.emailBounces > h0.emailBounces, "an accepted invitation the mail library refuses counts as a bounce", { tried, bouncesBefore: h0.emailBounces, after: h1.emailBounces });
  t.ok(Array.isArray(h1.failedJobsPerDay) && typeof h1.jobDurationsMs === "object" && typeof h1.deniedAccess24h === "number", "failed jobs per day, job durations and refused calls are there", { failedDays: h1.failedJobsPerDay?.length, types: Object.keys(h1.jobDurationsMs ?? {}) });
  const failedDb = Number(qa.sql("SELECT count(*) FROM jobs WHERE status = 'failed' AND finished_at >= now() - interval '30 days'"));
  t.ok((h1.failedJobsPerDay ?? []).reduce((s, d) => s + d.count, 0) === failedDb, "failed jobs per day add up to the database's count", failedDb);

  const browser = await chromium.launch();
  try {
    const ctx = await qa.signedInContext(browser, admin);
    const page = await ctx.newPage();
    // ops links through the settings page
    await open(page, "/admin/settings");
    await page.getByTestId("ops-links").waitFor({ timeout: 20_000 });
    while (await page.getByTestId("ops-link-remove").count()) await page.getByTestId("ops-link-remove").first().click();
    for (const [label, url] of [["Logs", "https://logs.example.test/boqlet"], ["Status page — Đ", "http://status.example.test"]]) {
      await page.getByTestId("ops-link-add").click();
      await page.getByTestId("ops-link-label").last().fill(label);
      await page.getByTestId("ops-link-url").last().fill(url);
    }
    await page.getByTestId("ops-link-add").click();
    await page.getByTestId("ops-link-label").last().fill("Bad");
    await page.getByTestId("ops-link-url").last().fill("javascript:alert(1)");
    t.ok(await page.getByTestId("ops-links-save").isDisabled(), "a javascript: link is refused in the form");
    await page.getByTestId("ops-link-remove").last().click();
    await page.getByTestId("ops-links-save").click();
    await page.getByTestId("ops-links-save-reason").fill("QA ADM 175 ops links");
    await page.getByTestId("ops-links-save-submit").click();
    await page.getByTestId("ops-links-save-dialog").waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
    const saved = (await qa.must(admin, "GET", "/admin/settings")).opsLinks;
    t.ok(saved?.length === 2 && saved[0].url === "https://logs.example.test/boqlet", "two ops links saved", saved);
    // the health page
    await open(page, "/admin/health");
    await page.getByTestId("admin-health").waitFor({ timeout: 20_000 });
    await page.getByTestId("health-ops-links").waitFor({ timeout: 10_000 }).catch(() => {});
    const links = await page.getByTestId("health-ops-link").evaluateAll((els) => els.map((a) => ({ text: a.innerText.trim(), href: a.getAttribute("href"), target: a.getAttribute("target"), rel: a.getAttribute("rel") })));
    t.ok(links.length === 2 && links[0].href === "https://logs.example.test/boqlet" && /Logs/.test(links[0].text), "the health page links the ops dashboards", links);
    t.ok(links.every((l) => l.target !== "_blank" || /noopener|noreferrer/.test(l.rel ?? "")), "external links open safely (noopener)", links.map((l) => l.rel));
    const wf = await page.getByTestId("health-webhook-failures").innerText();
    const eb = await page.getByTestId("health-email-bounces").innerText();
    const da = await page.getByTestId("health-denied-access").innerText();
    t.ok(Number(wf.replace(/\D/g, "")) === h1.billingWebhookFailures || Number(wf.replace(/\D/g, "")) >= h1.billingWebhookFailures, "the page shows the webhook failures count", wf);
    t.ok(/\d/.test(eb) && /\d/.test(da), "the page shows bounces and refused calls", { eb, da });
    t.ok((await page.getByTestId("health-durations").innerText()).length > 0, "the page shows job durations");
    await qa.shot(page, "QA-S-175-health", { fullPage: true });
    // the API refuses bad links too
    for (const [links_, what] of [[[{ label: "x", url: "javascript:alert(1)" }], "a javascript: link"], [[{ label: "", url: "https://a.test" }], "an empty label"], [Array.from({ length: 11 }, (_, i) => ({ label: `L${i}`, url: "https://a.test" })), "11 links"], [[{ label: "x".repeat(61), url: "https://a.test" }], "a 61-character label"], [[{ label: "rel", url: "/admin" }], "a relative address"]]) {
      const r = await qa.call(admin, "PUT", "/admin/settings", { opsLinks: links_, reason: "QA" });
      t.ok(r.status === 400, `ops links with ${what} → 400`, r.status);
    }
    const problems = realProblems(ctx);
    t.ok(problems.length === 0, "no console errors or 5xx", problems.slice(0, 3));
    await ctx.close();
  } finally {
    await browser.close();
  }
  await qa.evidence("QA-S-175-health", { before: h0, after: { ...h1, opsLinks: undefined }, invitations: tried, webhooks: [wh1.body, wh2.body] });
} finally {
  const r = await qa.call(admin, "PUT", "/admin/settings", { opsLinks: originalLinks, reason: "QA ADM 175: restore the ops links" });
  console.log(`ops links restored: ${r.status} ${JSON.stringify(r.body?.opsLinks)}`);
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
