// QA-S-086 · Setup wizard: the suggested setup in one click (owner of a new org, UI Playwright).
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-086");
const { chromium } = lib.pw();
const owner = await qa.person("lib-086-owner", "QA LIB 086 owner");
const org = await qa.createOrg(owner, "QA LIB 086 Firm");
await qa.setPlan(org.id, "team");
// The API makes the sample Duplex project with the org (review C-34), as onboarding leaves it.
const projects = await qa.must(owner, "GET", `/orgs/${org.id}/projects`);
t.ok(projects.some((p) => p.sample), "the new org has its sample project", projects.map((p) => p.name));
await lib.cancelSampleParse(owner, org.id); // not needed here; the engine queue is shared

const before = await qa.call(owner, "GET", `/orgs/${org.id}/setup`);
t.ok(before.status === 204, "setup not started: GET setup answers 204", before.status);

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await ctx.newPage();
// The dashboard of an unfinished org sends an owner to the wizard.
await page.goto(`${qa.APP}/${org.slug}`);
await page.waitForURL(new RegExp(`/${org.slug}/setup`), { timeout: 30_000 }).catch(() => {});
t.ok(page.url().includes(`/${org.slug}/setup`), "the dashboard of an unfinished org opens the wizard", page.url());
await page.goto(`${qa.APP}/${org.slug}/setup`);
const go = page.getByTestId("setup-suggested-go");
await go.waitFor({ timeout: 30_000 });
t.ok(await page.getByTestId("setup-choice-ours").isVisible(), "both choices shown (suggested and Make it ours)");
await qa.shot(page, "QA-S-086-start");
const t0 = Date.now();
await go.click();
await page.waitForURL((u) => u.pathname.replace(/\/$/, "") === `/${org.slug}`, { timeout: 30_000 }).catch(() => {});
t.ok(new URL(page.url()).pathname.replace(/\/$/, "") === `/${org.slug}`, "one click opens the dashboard", { url: page.url(), ms: Date.now() - t0 });
await page.waitForLoadState("networkidle").catch(() => {});
await qa.shot(page, "QA-S-086-dashboard");

const after = await qa.call(owner, "GET", `/orgs/${org.id}/setup`);
t.ok(after.status === 200 && after.body?.status === "done", "progress stored: status done", after.body);
const own = await qa.must(owner, "GET", `/orgs/${org.id}/presets?layer=org`);
t.ok(own.length === 0, "nothing copied into the library (no org presets)", own.map((p) => p.slug));
const defaults = await qa.must(owner, "GET", `/orgs/${org.id}/project-defaults`);
await qa.evidence("QA-S-086-project-defaults", defaults);
const asModelled = await lib.presetBySlug(owner, org.id, "as-modelled", "rule_set");
const seed = await lib.presetBySlug(owner, org.id, "global-seed", "dictionary");
const dStr = JSON.stringify(defaults);
t.ok(dStr.includes(asModelled.latestPublishedVersion.id), "new projects default to As modelled's latest version");
t.ok(dStr.includes(seed.latestPublishedVersion.id), "new projects default to the global seed dictionary");

// A project made now keeps those defaults.
const p = await qa.createProject(owner, org.id, "After suggested setup");
const pStr = JSON.stringify(p);
t.ok(pStr.includes(asModelled.latestPublishedVersion.id) && pStr.includes(seed.latestPublishedVersion.id), "a new project gets As modelled and the global seed");

// The Library shows no company presets of the org.
await page.goto(`${qa.APP}/${org.slug}/library`);
await page.waitForLoadState("networkidle").catch(() => {});
await qa.shot(page, "QA-S-086-library");
const bodyText = await page.locator("main").innerText();
t.ok(!/QA LIB 086 Firm (rules|items|names)/.test(bodyText), "the Library lists none of the wizard's draft names");

// Opening the wizard again says it is finished (and offers to run it again).
await page.goto(`${qa.APP}/${org.slug}/setup`);
const done = await page.getByTestId("setup-done").waitFor({ timeout: 20_000 }).then(() => true, () => false);
t.ok(done, "the wizard reopens as finished, with Run it again");

const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
