// QA-S-117 · The "not in the models" notice: it says plainly what the sheet cannot see (BR-12); its collapse is a
// per-user server preference (TF-109): collapsed in one browser, collapsed in another; another user unaffected.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, sheetUrl, addMember } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-117");
const f = await sheetFixture();
// a person of their own (preferences are per user; the fixture's people are shared by other scripts)
const who = await addMember(f.owner, f.org, f.project, "qa-sheet-notice", "Notice Reader", "estimator");

const browser = await chromium.launch();
const open = async (person) => {
  const ctx = await qa.signedInContext(browser, person);
  const page = await ctx.newPage();
  await page.goto(sheetUrl(f));
  await page.getByTestId("not-in-models").waitFor({ timeout: 60_000 });
  await page.waitForTimeout(800);
  return { ctx, page };
};
const a = await open(who);
const notice = a.page.getByTestId("not-in-models");
t.ok((await notice.getAttribute("data-collapsed")) === "false", "the notice is open for a new person");
const text = (await a.page.getByTestId("not-in-models-text").innerText()).replace(/\s+/g, " ");
t.ok(/what the models contain/i.test(text) && /not modelled|in it only if/i.test(text), "it says plainly the BoQ holds only what the models contain (BR-12)", text.slice(0, 200));
const counts = a.page.getByTestId("source-counts");
const c = { measured: await counts.getAttribute("data-measured"), derived: await counts.getAttribute("data-derived"), manual: await counts.getAttribute("data-manual"), flagged: await counts.getAttribute("data-flagged") };
const lines = await qa.allLines(who, f.run.id);
const stats = (await qa.must(who, "GET", `/runs/${f.run.id}`)).stats;
const derived = lines.filter((l) => l.source === "derived").length;
const sum = ["measured", "derived", "manual", "flagged"].reduce((s, k) => s + Number(c[k]), 0);
t.ok(Number(c.flagged) === stats.flaggedLines && Number(c.derived) === derived && sum === lines.length, "its counts (measured · derived · manual · to confirm) add up to the run's lines and its to-confirm count", { shown: c, flaggedLines: stats.flaggedLines, lines: lines.length });
await qa.shot(a.page, "QA-S-117-open");
await a.page.getByTestId("not-in-models-hide").click();
await a.page.waitForTimeout(1500);
t.ok((await notice.getAttribute("data-collapsed")) === "true", "it collapses to the counts");
t.ok(await counts.isVisible(), "collapsed, the counts stay");
const prefs = (await qa.must(who, "GET", "/me")).preferences ?? {};
const prefKey = Object.entries(prefs).find(([k]) => /notInModels|notice|collapsed/i.test(k));
t.ok(!!prefKey, "the collapse is saved in the person's server preferences", prefs);
// another device
const b = await open(who);
t.ok((await b.page.getByTestId("not-in-models").getAttribute("data-collapsed")) === "true", "another browser (device) opens it collapsed");
await qa.shot(b.page, "QA-S-117-other-device");
// another user unaffected
const other = await addMember(f.owner, f.org, f.project, "qa-sheet-notice2", "Other Reader", "viewer");
const o = await open(other);
t.ok((await o.page.getByTestId("not-in-models").getAttribute("data-collapsed")) === "false", "another person still sees it open");
// open it again
await b.page.getByTestId("not-in-models-toggle").click();
await b.page.waitForTimeout(1500);
t.ok((await b.page.getByTestId("not-in-models").getAttribute("data-collapsed")) === "false", "the toggle opens it again");
const problems = [...a.ctx.qa.problems(), ...b.ctx.qa.problems(), ...o.ctx.qa.problems()];
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
