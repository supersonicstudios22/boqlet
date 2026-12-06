// QA-S-145: the Free plan's watermark on exports and share pages; none once the org is on Professional.
// Org qa-exp-free (Free). Run: node docs/review/qa/scripts/QA-S-145-watermark.mjs
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as x from "./QA-S-14x-exp-lib.mjs";

const t = qa.checks("QA-S-145");
const ev = {};
const f = await x.fixture({ area: "qa-exp-free", orgName: "QA Exp Free Firm", plan: "free", people: false, saveA: true, laterRun: true });
const { lead, org, boqId } = f;
const sub = await qa.must(lead, "GET", `/orgs/${org.id}`);
ev.plan = sub.plan ?? sub.subscription ?? sub.entitlements?.planId;
const browser = await chromium.launch();

async function round(label, expectMark) {
  const boq = await x.boqOf(lead, boqId);
  const run = boq.currentRevision.currentRun;
  const want = (cond) => (expectMark ? cond : !cond);
  for (const [name, body] of [["working.xlsx", { format: "xlsx", profile: "working" }], ["issue.xlsx", { format: "xlsx", profile: "issue", includeCalculation: true }], ["dims.xlsx", { format: "dimsheet" }]]) {
    const e = await x.exportTo(lead, run.id, body, `${label}-${name}`);
    t.ok(!!e.file, `${label}: ${name} exported`, e.error ?? e.status);
    if (!e.file) continue;
    const w = x.readXlsx(e.file);
    const visible = w.sheets.filter((s) => s.state === "visible");
    const headed = visible.filter((s) => /Made with boqlet \(Free plan\)/.test(JSON.stringify(s.headerFooter)));
    t.ok(want(headed.length === visible.length), `${label}: ${name} ${expectMark ? "has" : "has no"} "Made with boqlet (Free plan)" in every sheet's header`, { headed: headed.map((s) => s.title), visible: visible.map((s) => s.title), header: visible[0]?.headerFooter?.oddHeader });
    const inCell = visible.filter((s) => s.rows.some((r) => r.some((v) => typeof v === "string" && /Made with boqlet/i.test(v))));
    t.ok(inCell.length === 0, `${label}: ${name} never puts the watermark in a cell`, inCell.map((s) => s.title));
    ev[`${label}-${name}`] = visible[0]?.headerFooter;
  }
  const pdf = await x.exportTo(lead, run.id, { format: "pdf", profile: "issue", includeCalculation: true }, `${label}-bill.pdf`);
  const p = x.readPdf(pdf.file);
  const marked = p.pages.filter((pg) => /Made with boqlet/i.test(pg.text)).length;
  t.ok(want(marked === p.pages.length), `${label}: PDF ${expectMark ? "carries" : "carries no"} the watermark on every page`, { marked, pages: p.pages.length });
  // The saved version's frozen file (written when it was saved, on Free)
  const share = await qa.call(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: f.savedA.id, include: { lineDetail: true, excel: true } });
  t.ok(share.status === 201, `${label}: a share link can be made`, share.status === 201 ? 201 : share.body);
  if (share.status !== 201) return;
  const token = share.body.url.split("/s/")[1];
  const g = await x.pub(token);
  t.ok(g.body?.madeWithBadge === expectMark, `${label}: getPublicShare madeWithBadge is ${expectMark}`, g.body?.madeWithBadge);
  const ctx = await qa.signedInContext(browser, null, { acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/s/${token}`);
  await page.getByTestId("public-share").waitFor({ timeout: 60_000 });
  const badge = await page.getByTestId("share-badge").count();
  const badgeText = badge ? await page.getByTestId("share-badge").innerText() : "";
  t.ok(want(badge === 1 && /Made with boqlet/i.test(badgeText)), `${label}: the share page ${expectMark ? "shows" : "doesn't show"} a small "Made with boqlet" note`, badgeText);
  await qa.shot(page, `QA-S-145-share-${label}`);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("share-excel").click()]);
  const file = `${x.TMP}/${label}-share.xlsx`;
  await dl.saveAs(file);
  const sw = x.readXlsx(file);
  const sv = sw.sheets.filter((s) => s.state === "visible");
  t.ok(want(sv.every((s) => /Made with boqlet \(Free plan\)/.test(JSON.stringify(s.headerFooter)))), `${label}: the share page's Excel ${expectMark ? "has" : "has no"} the watermark header`, sv.map((s) => s.headerFooter.oddHeader));
  const pr = ctx.qa.problems();
  t.ok(pr.length === 0, `${label}: no console or network problems on the share page`, pr.slice(0, 3));
  await ctx.close();
}

await round("free", true);
await qa.setPlan(org.id, "professional");
const ent = await qa.must(lead, "GET", `/orgs/${org.id}`);
ev.afterPlan = ent.plan ?? ent.entitlements;
// a new run so the new files are written on Professional
const boq = await x.boqOf(lead, boqId);
await x.generate(lead, boq.currentRevision.id);
await round("professional", false);
await browser.close();
await qa.evidence("QA-S-145-watermark", ev);
process.exit(t.done() === "fail" ? 1 : 0);
