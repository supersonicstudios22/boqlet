// QA-S-022: org permission matrix rows 22–26 (usage, audit, share links, enterprise sign-in reads and writes) for
// owner, admin, library_editor and member, and the settings sections each role sees or opens by URL.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { join, personOf, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-022");
const { org, owner } = await teamOrg("a22");
const roles = { owner, admin: await personOf("admin"), libed: await personOf("libed"), member: await personOf("member") };
await join(owner, org.id, roles.admin, "admin");
await join(owner, org.id, roles.libed, "library_editor");
await join(owner, org.id, roles.member, "member");
// a project change and a library change in the audit; share links to revoke (one per role)
const project = await qa.createProject(owner, org.id, "P-auth-22");
const boq = await qa.createBoq(owner, project.id, "B-auth-22");
const preset = await qa.must(roles.libed, "POST", `/orgs/${org.id}/presets`, { kind: "dictionary", name: "QA libed dictionary", start: { mode: "empty" } });
const links = {};
for (const r of Object.keys(roles)) {
  const l = await qa.call(owner, "POST", `/boqs/${boq.id}/share-links`, { mode: "latest_issued", label: `link for ${r}` });
  links[r] = l.body?.id;
  if (!links[r]) t.ok(false, `a share link to revoke for ${r}`, `${l.status} ${JSON.stringify(l.body)}`);
}
const may = {
  usage: ["owner", "admin"], usageCsv: ["owner", "admin"], audit: ["owner", "admin", "libed"], auditCsv: ["owner", "admin", "libed"],
  shareLinks: ["owner", "admin"], revoke: ["owner", "admin"], domains: ["owner", "admin"], sso: ["owner", "admin"], scimToken: ["owner", "admin"],
  addDomain: ["owner"], createScim: ["owner"],
};
const matrix = [];
for (const [role, who] of Object.entries(roles)) {
  const ops = {
    usage: () => qa.call(who, "GET", `/orgs/${org.id}/usage`),
    usageCsv: () => qa.call(who, "GET", `/orgs/${org.id}/usage.csv`),
    audit: () => qa.call(who, "GET", `/orgs/${org.id}/audit`),
    auditCsv: () => qa.call(who, "GET", `/orgs/${org.id}/audit.csv`),
    shareLinks: () => qa.call(who, "GET", `/orgs/${org.id}/share-links`),
    revoke: () => qa.call(who, "DELETE", `/share-links/${links[role]}`),
    domains: () => qa.call(who, "GET", `/orgs/${org.id}/domains`),
    sso: () => qa.call(who, "GET", `/orgs/${org.id}/sso`),
    scimToken: () => qa.call(who, "GET", `/orgs/${org.id}/scim/token`),
    addDomain: () => qa.call(who, "POST", `/orgs/${org.id}/domains`, { domain: `${role}-${qa.RUN}.example.test` }),
    createScim: () => qa.call(who, "POST", `/orgs/${org.id}/scim/token`),
  };
  for (const [op, run] of Object.entries(ops)) {
    const r = await run();
    const allowed = may[op].includes(role);
    // GET /sso without a connection may answer 404 (none configured): allowed means "not 403"
    // a share link of a project the library editor or member is not on is unknown to them: 404 (D99), not 403
    const ok = allowed ? (r.status >= 200 && r.status < 300) || (op === "sso" && r.status === 404 && r.body?.code !== "forbidden")
      : op === "revoke" ? r.status === 404 && r.body?.code === "not_found" : r.status === 403 && !!r.body?.details?.required;
    matrix.push({ role, op, allowed, status: r.status, code: r.body?.code, required: r.body?.details?.required });
    t.ok(ok, `${role} ${op} → ${allowed ? "allowed" : op === "revoke" ? "404 (not on the link's project)" : "403 with required"}`, `${r.status} ${r.body?.code ?? ""} ${r.body?.details?.required ?? ""}`);
    if (op === "audit" && role === "libed" && r.status === 200) {
      const items = r.body.items ?? [];
      const types = [...new Set(items.map((i) => i.entityType ?? i.entity?.type ?? i.action))];
      t.ok(items.some((i) => /preset/.test(i.entityType ?? i.action)) && !items.some((i) => /^project/.test(i.entityType ?? "") || /^project\.|^member\.|^org\./.test(i.action)), "the library editor's audit holds only the Library's part", types);
    }
    if (op === "sso" && r.status === 200) t.ok(!JSON.stringify(r.body).includes("clientSecret\":\""), `${role}: the SSO read never carries the client secret`);
  }
}
await qa.evidence("QA-S-022-matrix", matrix);
// UI: settings sections per role, and a section opened by URL without the right
const browser = await chromium.launch();
const navWant = { owner: ["general", "members", "billing", "usage", "shares", "sso", "audit"], admin: ["general", "members", "usage", "shares", "sso", "audit"], libed: ["general", "members", "audit"], member: ["general", "members"] };
try {
  for (const [role, who] of Object.entries(roles)) {
    const s = await qa.signIn(who.email);
    const ctx = await qa.signedInContext(browser, s);
    const page = await ctx.newPage();
    await page.goto(`${qa.APP}/${org.slug}/settings/general`);
    await page.locator(`nav a[href="/${org.slug}/settings/general"]`).waitFor({ timeout: 20000 });
    const hrefs = await page.locator(`nav a[href^="/${org.slug}/settings/"]`).evaluateAll((as) => as.map((a) => a.getAttribute("href").split("/settings/")[1]));
    t.ok(JSON.stringify(hrefs) === JSON.stringify(navWant[role]), `${role}: the settings nav shows exactly ${navWant[role].join(", ")}`, hrefs);
    for (const sec of ["billing", "usage", "shares", "sso", "audit"].filter((x) => !navWant[role].includes(x))) {
      await page.goto(`${qa.APP}/${org.slug}/settings/${sec}`);
      await page.waitForLoadState("networkidle").catch(() => {});
      await qa.sleep(800);
      const text = (await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ");
      const leaks = /P-auth-22|link for|QA libed dictionary|project\.created|example\.test|EUR|seats?\b.*\d/i.test(text.replace(/Settings.*?(General|GENERAL)/, ""));
      t.ok(!leaks && /not found|doesn't exist|only|don't have access|owner|admin/i.test(text), `${role}: /settings/${sec} by URL shows no data, a not-found or forbidden note`, text.slice(0, 120));
      await qa.shot(page, `QA-S-022-${role}-${sec}`);
    }
    const probs = ctx.qa.problems().filter((p) => !/status of 40[134]|ApiError/.test(p.text));
    t.ok(probs.length === 0, `${role}: no console errors on the settings pages beyond 4xx`, probs.map((p) => p.text).slice(0, 3));
    await ctx.close();
  }
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
