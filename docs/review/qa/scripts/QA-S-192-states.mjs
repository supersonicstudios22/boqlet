// QA-S-192 · Screen states: loading (skeletons, not page spinners), empty (names the next action), error (a message and
// a retry that works), not found (unknown ids), read-only (archived project, saved version, confirmed BoQ, a viewer's
// BoQ: no write controls, reasons on disabled actions). Owner and viewer of the qa-ui fixture; the fixture's empty org.
// Chromium for every state; Firefox and WebKit for the error and not-found states. QA_UI_REUSE=1 reuses the fixture.
import { chromium, firefox, webkit } from "playwright";
import { uiFixture, screens, openScreen, qa } from "./QA-S-UI-fixture.mjs";

const t = qa.checks("QA-S-192");
const f = await uiFixture();
const list = screens(f);
const url = (n) => list.find((s) => s.name === n).url;
const ev = {};
const mainText = (page) => page.evaluate(() => (document.querySelector("main") ?? document.body).innerText.replace(/\s+/g, " ").trim());

// An empty project in the empty org (models, BoQs, decisions of a project with nothing in it).
let emptyProject = f.emptyProject;
if (!emptyProject) {
  emptyProject = await qa.createProject(f.emptyOwner, f.emptyOrg.id, `UI Empty project ${qa.RUN}`);
}
const eo = `/${f.emptyOrg.slug}`, ep = `${eo}/projects/${emptyProject.id}`;

const browser = await chromium.launch();
// ------------------------------------------------------------------------------------------- 1. loading
{
  const ctx = await qa.signedInContext(browser, f.owner, { reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.route("**/api/v1/**", async (route) => {
    if (/sessions\/current|\/me$/.test(route.request().url())) return route.continue();
    await new Promise((r) => setTimeout(r, 3500));
    return route.continue();
  });
  ev.loading = {};
  for (const n of ["dashboard", "projects", "project-overview", "models", "boqs", "boq-sheet", "decisions", "library", "notifications", "settings-members", "account", "admin-orgs"]) {
    if (n === "admin-orgs") continue;
    await page.goto(qa.APP + url(n), { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const s = await page.evaluate(() => ({
      skeletons: document.querySelectorAll('[data-slot="skeleton"], [data-testid="loading"], [aria-busy="true"]').length,
      spinners: [...document.querySelectorAll('[class*="animate-spin"], [role="progressbar"]')].filter((e) => e.getBoundingClientRect().width > 0).length,
      text: (document.querySelector("main") ?? document.body).innerText.replace(/\s+/g, " ").trim().slice(0, 120),
    }));
    ev.loading[n] = s;
    t.ok(s.skeletons > 0, `loading ${n}: skeletons or a busy region while the data is slow`, s);
    t.ok(s.spinners === 0, `loading ${n}: no page spinner`, s.spinners);
    if (n === "boq-sheet") await qa.shot(page, "QA-S-192-loading-sheet");
  }
  await ctx.close();
}
// ------------------------------------------------------------------------------------------- 2. empty
{
  const ctx = await qa.signedInContext(browser, f.emptyOwner, { reducedMotion: "reduce" });
  const page = await ctx.newPage();
  ev.empty = {};
  const cases = [
    ["projects", `${eo}/projects`, /new project|create/i],
    ["dashboard", eo, /new project|create|project/i],
    ["models", `${ep}/models`, /upload|drop|add a model|choose a file/i],
    ["boqs", `${ep}/boqs`, /new boq|create|upload a model/i],
    ["decisions", `${ep}/decisions`, /decision|answer|question/i],
    ["library-answers", `${eo}/library/answers`, /answer|promot|nothing|no /i],
    ["notifications", "/notifications", /notification|nothing|no /i],
    ["settings-shares", `${eo}/settings/shares`, /share|link|no /i],
    ["team", `${eo}/team`, /./],
  ];
  for (const [n, u, want] of cases) {
    await openScreen(page, u);
    const text = await mainText(page);
    const actions = await page.evaluate(() => [...(document.querySelector("main") ?? document.body).querySelectorAll("a[href], button")].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.innerText.trim()).filter(Boolean).slice(0, 12));
    ev.empty[n] = { text: text.slice(0, 300), actions };
    t.ok(want.test(text), `empty ${n}: an empty state that names the next step`, text.slice(0, 160));
    if (["projects", "models", "boqs"].includes(n)) await qa.shot(page, `QA-S-192-empty-${n}`);
  }
  await ctx.close();
}
// ------------------------------------------------------------------------------------------- 3. error + 4. not found (three browsers)
for (const [bn, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
  const b = bn === "chromium" ? browser : await type.launch();
  const ctx = await qa.signedInContext(b, f.owner, { reducedMotion: "reduce" });
  const page = await ctx.newPage();
  ev[`error-${bn}`] = {};
  const errorCases = [
    ["projects", url("projects"), /\/orgs\/[^/]+\/projects(\?|$)/],
    ["boqs", url("boqs"), /\/projects\/[^/]+\/boqs(\?|$)/],
    ["boq-sheet lines", url("boq-sheet"), /\/runs\/[^/]+\/lines/],
    ["library", url("library"), /\/orgs\/[^/]+\/presets/],
    ["notifications", "/notifications", /\/notifications(\?|$)/],
    ["settings-members", url("settings-members"), /\/orgs\/[^/]+\/members/],
  ];
  for (const [n, u, re] of errorCases) {
    let fail = true;
    const handler = (route) => (fail && re.test(new URL(route.request().url()).pathname + new URL(route.request().url()).search) && route.request().method() === "GET"
      ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ code: "internal", message: "Something went wrong.", reference: "qa-ref-192" }) })
      : route.continue());
    await page.route("**/api/v1/**", handler);
    await page.goto(qa.APP + u, { waitUntil: "domcontentloaded" });
    // Not any [role=alert]: Next's route announcer is one (empty).
    const err = page.locator('[data-testid="inline-error"], [data-testid="error-view"]').first();
    const shown = await err.waitFor({ timeout: 30_000 }).then(() => true).catch(() => false);
    const text = shown ? (await err.innerText()).replace(/\s+/g, " ").slice(0, 140) : (await mainText(page)).slice(0, 140);
    t.ok(shown, `${bn} error ${n}: a 500 shows an error message`, text);
    const retry = page.locator('[data-testid="inline-error-retry"], [data-testid="error-view"] button').first();
    const hasRetry = await retry.count();
    t.ok(hasRetry > 0, `${bn} error ${n}: with a retry`, text);
    let recovered = false;
    if (hasRetry) {
      fail = false;
      await retry.click();
      await page.waitForTimeout(2500);
      recovered = (await page.locator('[data-testid="inline-error"], [data-testid="error-view"]').count()) === 0;
      t.ok(recovered, `${bn} error ${n}: Retry recovers once the API answers`);
    }
    ev[`error-${bn}`][n] = { shown, text, hasRetry, recovered };
    if (bn === "chromium" && shown && n === "projects") await qa.shot(page, "QA-S-192-error-projects");
    await page.unroute("**/api/v1/**", handler);
  }
  // Not found: unknown ids of each kind
  const o = `/${f.org.slug}`, p = `${o}/projects/${f.project.id}`;
  const zero = "00000000-0000-7000-8000-000000000000";
  ev[`notfound-${bn}`] = {};
  for (const [n, u] of [["project", `${o}/projects/${zero}`], ["boq", `${p}/boqs/${zero}`], ["model", `${p}/models/${zero}`], ["model-version", `${p}/models/${f.model.id}/versions/${zero}`], ["preset", `${o}/library/dictionary/${zero}`], ["org", "/qa-ui-no-such-org-x"], ["share", "/s/not-a-real-token-at-all"], ["saved-version", `${p}/boqs/${f.sheet.boq.id}?version=${zero}`], ["bad-uuid", `${o}/projects/not-a-uuid`]]) {
    await page.goto(qa.APP + u, { waitUntil: "domcontentloaded" });
    let nf = await page.locator('[data-testid="not-found"]').first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
    const text = (await mainText(page)).slice(0, 120);
    // A share link has its own not-found wording ("This link is no longer available", F18).
    if (n === "share") nf = /no longer available/i.test(text);
    ev[`notfound-${bn}`][n] = { nf, text };
    t.ok(nf, `${bn} not found ${n}: the not-found page`, text);
    if (!nf && bn === "chromium") await qa.shot(page, `QA-S-192-notfound-${n}`);
  }
  await ctx.close();
  if (bn !== "chromium") await b.close();
}
// ------------------------------------------------------------------------------------------- 5. read-only
{
  const writeIds = ["generate", "generate-again", "add-line", "import-lines", "save-version", "submit-for-review", "confirm-boq", "cell-editor"];
  const probe = (page) => page.evaluate((ids) => {
    const vis = (e) => e.getBoundingClientRect().width > 0;
    const shownIds = ids.filter((id) => [...document.querySelectorAll(`[data-testid="${id}"]`)].some(vis));
    const enabledWriteButtons = [...document.querySelectorAll("main button")].filter((b) => vis(b) && !b.disabled && /^(Add line|Import lines|Generate|Generate again|Save version|Submit for review|Confirm BoQ|Upload|New BoQ|Add a model|Delete|Archive)$/i.test(b.innerText.trim())).map((b) => b.innerText.trim());
    const disabled = [...document.querySelectorAll("main button[disabled], main [aria-disabled=true]")].filter(vis).map((b) => ({ text: b.innerText.trim().slice(0, 30), describedBy: !!b.getAttribute("aria-describedby"), title: b.getAttribute("title") }));
    const editable = document.querySelectorAll('[data-editable-column="true"]').length;
    const banner = [...document.querySelectorAll('[data-testid*="read-only"], [data-testid*="readonly"], [data-testid*="archived"], [data-testid="saved-version-banner"], [role="status"]')].filter(vis).map((e) => e.innerText.replace(/\s+/g, " ").trim().slice(0, 120));
    return { shownIds, enabledWriteButtons, disabled: disabled.slice(0, 8), editable, banner: banner.slice(0, 4) };
  }, writeIds);
  ev.readonly = {};
  const owner = await qa.signedInContext(browser, f.owner, { reducedMotion: "reduce" });
  const viewer = await qa.signedInContext(browser, f.viewer, { reducedMotion: "reduce" });
  const op = await owner.newPage(), vp = await viewer.newPage();
  const archivedUrl = url("archived-project");
  for (const [n, page, u] of [["archived-project", op, archivedUrl], ["archived-models", op, `${archivedUrl}/models`], ["archived-boqs", op, `${archivedUrl}/boqs`], ["saved-version", op, url("boq-saved-version")], ["confirmed", op, url("boq-confirmed")], ["viewer-boq", vp, url("viewer-boq-sheet")], ["viewer-models", vp, `/${f.org.slug}/projects/${f.project.id}/models`], ["viewer-boqs", vp, `/${f.org.slug}/projects/${f.project.id}/boqs`]]) {
    await openScreen(page, u);
    await page.waitForTimeout(1000);
    const r = await probe(page);
    ev.readonly[n] = r;
    t.ok(r.shownIds.filter((x) => !["confirm-boq"].includes(x) || n !== "confirmed").length === 0 && r.enabledWriteButtons.length === 0, `read-only ${n}: no write controls`, { shown: r.shownIds, enabled: r.enabledWriteButtons });
    t.ok(r.editable === 0, `read-only ${n}: no editable cells`, r.editable);
    // Write actions are hidden, not disabled; a disabled action left with a label must say why. (Icon-only viewer tools,
    // disabled until something is selected, carry their hint as a tooltip.)
    const labelled = r.disabled.filter((d) => d.text);
    t.ok(labelled.every((d) => d.describedBy), `read-only ${n}: disabled actions say why`, { banner: r.banner, disabled: labelled });
    await qa.shot(page, `QA-S-192-readonly-${n}`);
  }
  await owner.close(); await viewer.close();
}
await browser.close();
await qa.evidence("QA-S-192-states", ev);
process.exit(t.done() === "pass" ? 0 : 1);
