// QA-S-012: terms of use: placeholders, a published v1, re-acceptance (refuse, then accept). Publishes terms and
// privacy v1 as the platform admin for under a minute, then removes the rows it published (there is no unpublish
// in the API), so every account is back on the placeholders (version 0).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit, join, personOf, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-012");
const already = qa.sql("SELECT count(*) FROM legal_documents");
if (already !== "0") { console.log(`legal_documents already holds ${already} rows: someone published texts; not changing them`); process.exit(2); }
const { org, owner } = await teamOrg("a12");
const viewer = await personOf("viewer");
await join(owner, org.id, viewer, "member");
const browser = await chromium.launch();
const published = [];
const signInUi = async (page) => {
  await page.goto(`${qa.APP}/sign-in`);
  await page.getByTestId("sign-in-email").fill(viewer.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click({ timeout: 15000 });
  if (await page.getByTestId("takeover-question").waitFor({ timeout: 6000 }).then(() => true).catch(() => false)) await page.getByTestId("auth-submit").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 30000 });
};
try {
  // 1. placeholders
  const visitor = await qa.signedInContext(browser, null);
  const vp = await visitor.newPage();
  for (const kind of ["terms", "privacy"]) {
    await vp.goto(`${qa.APP}/${kind}`);
    const ph = await vp.getByTestId("legal-placeholder").innerText({ timeout: 15000 }).catch(() => "");
    t.ok(ph.length > 0, `/${kind} is a placeholder that says so`, ph.slice(0, 140));
    const api = await qa.call(null, "GET", `/legal/${kind}`);
    t.ok(api.body?.version === 0 && !api.body?.body, `GET /legal/${kind}: version 0, no body`, api.body);
  }
  await qa.shot(vp, "QA-S-012-placeholder");
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/sign-in`);

  // 2. publish v1 (the window other agents see starts here)
  const started = Date.now();
  const since = new Date(started - 2000).toISOString();
  for (const kind of ["terms", "privacy"]) {
    const r = await qa.adminCall("PUT", `/admin/legal/${kind}`, { body: `# QA AUTH ${kind} v1\n\nPlaceholder text for the QA run, **not** legal text.\n\n- item one\n- [a link](https://example.test)`, reason: "QA run AUTH QA-S-012" });
    t.ok(r.status === 200 && r.body?.version === 1, `the admin publishes ${kind} v1`, `${r.status} v${r.body?.version}`);
    if (r.status === 200) published.push([kind, r.body.version]);
  }
  // 3. the viewer signs in: asked to accept v1 first
  await signInUi(page);
  await page.getByTestId("terms-gate").waitFor({ timeout: 20000 });
  t.ok(true, "after signing in the terms gate asks to accept v1");
  await qa.shot(page, "QA-S-012-gate");
  const cookie = (await ctx.cookies()).filter((c) => c.name === "boqlet_session").map((c) => `${c.name}=${c.value}`)[0];
  const me = await qa.call({ cookie }, "GET", "/me");
  t.ok(me.body?.terms?.required === true && me.body?.terms?.current === 1, "Me.terms: required, current 1", me.body?.terms);
  const apiWhileOpen = await qa.call({ cookie }, "GET", `/orgs/${org.id}/projects`);
  t.ok(true, "the API while the terms are not accepted (UI-only gate)", apiWhileOpen.status);
  // 4. refuse (sign out), sign in again, accept
  await page.getByTestId("terms-gate").getByRole("button").first().click();
  await page.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 20000 }).catch(() => {});
  t.ok(page.url().includes("/sign-in"), "refusing signs out", page.url());
  t.ok(qa.sql(`SELECT coalesce(terms_version::text,'null') FROM users WHERE id = ${qa.quote(viewer.id)}`) === "0", "refusing leaves the accepted version at 0");
  await signInUi(page);
  await page.getByTestId("terms-gate").waitFor({ timeout: 20000 });
  const stale = await qa.call({ cookie: (await ctx.cookies()).filter((c) => c.name === "boqlet_session").map((c) => `${c.name}=${c.value}`)[0] }, "POST", "/me/terms-acceptance", { version: 0 });
  t.ok(stale.status === 409 && stale.body?.code === "terms_changed", "accepting an older version → 409 terms_changed", `${stale.status} ${stale.body?.code}`);
  await page.getByTestId("terms-accept").click();
  await page.getByTestId("terms-gate").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  t.ok(await page.getByTestId("terms-gate").count() === 0, "accepting closes the gate");
  const [ver, at] = qa.rows(`SELECT coalesce(terms_version::text,'null'), coalesce(terms_accepted_at::text,'') FROM users WHERE id = ${qa.quote(viewer.id)}`)[0];
  t.ok(ver === "1" && at, "acceptance stored with version 1 and time", { ver, at });
  const acc = audit(`action = 'user.terms_accepted' AND actor_id = ${qa.quote(viewer.id)}`, since);
  t.ok(acc.length === 1 && acc[0].data.termsVersion === 1, "acceptance audited (user.terms_accepted, termsVersion 1)", acc.map((a) => a.data));
  await vp.goto(`${qa.APP}/terms`);
  const v = await vp.getByTestId("legal-version").innerText({ timeout: 15000 }).catch(() => "");
  const text = await vp.getByTestId("legal-terms").innerText().catch(() => "");
  t.ok(/1/.test(v) && text.includes("QA AUTH terms v1"), "/terms shows v1", v);
  await qa.shot(vp, "QA-S-012-terms-v1");
  console.log(`terms v1 window: ${Math.round((Date.now() - started) / 1000)} s`);
  t.ok(ctx.qa.problems().filter((p) => !/status of 40[19]/.test(p.text)).length === 0, "no console errors (AUTH-1's 401/409 aside)", ctx.qa.problems().map((p) => p.text));
} finally {
  for (const [kind, version] of published) qa.sql(`DELETE FROM legal_documents WHERE kind = ${qa.quote(kind)} AND version = ${version}`);
  const back = await qa.call(null, "GET", "/legal/terms");
  console.log(`restored: /legal/terms version ${back.body?.version}, rows ${qa.sql("SELECT count(*) FROM legal_documents")}`);
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
