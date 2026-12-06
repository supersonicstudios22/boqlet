// QA-S-211 · Persona: the casual one-time user. Public sign-up → email link → onboarding → suggested setup →
// project → drop S05 → first BoQ → Generate → a line's explanation → answer the questions → Excel (totals checked
// against the sheet) → share link opened signed out. Time per step recorded. Opens public sign-up as the platform
// admin and puts it back.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as per from "./QA-S-PER-lib.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const t = qa.checks("QA-S-211");
const time = per.timer();
const before = (await qa.adminCall("GET", "/admin/settings")).body;
const setSignUp = async (open) => {
  const r = await qa.adminCall("PUT", "/admin/settings", { publicSignUp: open, reason: "QA run PER QA-S-211" });
  if (r.status !== 200) throw new Error(`settings answered ${r.status}`);
};
const browser = await chromium.launch();
const addr = qa.email("per-casual");
const state = {};
try {
  await setSignUp(true);
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();

  // ------------------------------------------------------------------ 1. sign up from the landing page
  await time.step("sign up (landing → form → check your email)", async () => {
    await page.goto(qa.APP);
    const cta = page.getByTestId("landing-access");
    const offers = await page.waitForFunction(() => document.querySelector('[data-testid="landing-access"]')?.getAttribute("href") === "/sign-up", null, { timeout: 15_000 }).then(() => true, () => false);
    t.ok(offers, "while sign-up is open the landing page's action leads to /sign-up", await cta.innerText().catch(() => ""));
    await per.dump(page, "landing");
    await cta.click();
    await page.waitForURL(/\/sign-up/, { timeout: 15_000 }).catch(() => {});
    t.ok(/\/sign-up/.test(page.url()), "the call to action opens /sign-up", page.url());
    await page.getByTestId("sign-up-form").waitFor({ timeout: 15_000 });
    await page.getByTestId("sign-up-form").locator('input[name="email"]').fill(addr);
    await qa.sleep(3500); // a person takes a few seconds; the form refuses bot-fast submits silently
    await page.getByTestId("link-submit").click();
    await page.getByTestId("link-sent").waitFor({ timeout: 15_000 });
  });
  // ------------------------------------------------------------------ 2. the email link, set the password
  await time.step("email link → set password → signed in", async () => {
    const mail = await qa.waitMail(addr, /sign-up\?token=/, 120_000);
    const link = qa.linkIn(mail);
    t.ok(/\/sign-up\?token=/.test(link ?? ""), "the sign-up email carries the link", mail.subject);
    await page.goto(link);
    await page.locator('input[name="password"]').waitFor({ timeout: 15_000 });
    await page.locator('input[name="name"]').fill("Casey Casual");
    await page.locator('input[name="password"]').fill(qa.PASSWORD);
    await page.locator('input[name="acceptTerms"]').check();
    await page.getByTestId("auth-submit").click();
    await page.waitForURL(/\/onboarding/, { timeout: 30_000 }).catch(() => {});
    t.ok(/\/onboarding/.test(page.url()), "the link signs the person in and opens onboarding", page.url());
  });
  await setSignUp(before.publicSignUp); // the account exists: put the platform setting back at once
  const cookie = (await ctx.cookies()).find((c) => c.name === "boqlet_session");
  const who = { email: addr, cookie: `boqlet_session=${cookie?.value}` };
  // ------------------------------------------------------------------ 3. onboarding: name the firm
  const slug = `qa-per-casual-${qa.RUN.toLowerCase()}`;
  await time.step("onboarding (name the org)", async () => {
    await page.getByTestId("org-name").waitFor({ timeout: 20_000 });
    await per.dump(page, "onboarding");
    await page.getByTestId("org-name").fill(`Casual Studio ${qa.RUN}`);
    await page.getByTestId("org-slug-change").click();
    await page.getByTestId("org-slug").fill(slug);
    await page.getByTestId("create-org").click();
    await page.waitForURL(/\/setup/, { timeout: 30_000 }).catch(() => {});
    t.ok(page.url().endsWith(`/${slug}/setup`), "creating the org opens the setup wizard", page.url());
  });
  await time.step("setup wizard: use the suggested setup", async () => {
    const go = page.getByTestId("setup-suggested-go");
    await go.waitFor({ timeout: 30_000 });
    await per.dump(page, "setup");
    await go.click();
    await page.waitForURL((u) => u.pathname.replace(/\/$/, "") === `/${slug}`, { timeout: 30_000 }).catch(() => {});
    t.ok(new URL(page.url()).pathname.replace(/\/$/, "") === `/${slug}`, "one click lands on the dashboard", page.url());
    await page.getByTestId("project-cards").waitFor({ timeout: 30_000 }).catch(() => {});
    await qa.shot(page, "QA-S-211-dashboard");
    await per.dump(page, "dashboard");
  });
  const me = (await page.request.get(`${qa.APP}/api/v1/me`).then((r) => r.json()));
  state.org = me.memberships.find((m) => m.org.slug === slug)?.org;
  t.ok(state.org, "the org exists", slug);
  // The journey doesn't open the sample project: free the shared engine queue of its parse (BRIEF, wave-1 lesson).
  await qa.cancelSampleParse(who, state.org.id);
  if (process.env.PER_STOP === "dashboard") throw new Error("stop");

  // ------------------------------------------------------------------ 4. a project of their own
  await time.step("create a project", async () => {
    await page.getByTestId("empty-dashboard").getByText(/create your first project/i).click();
    await page.waitForURL(/\/projects\/new/, { timeout: 20_000 }).catch(() => {});
    await page.getByTestId("project-name").waitFor({ timeout: 20_000 });
    const quota = await page.getByTestId("project-quota").innerText().catch(() => "");
    state.quota = quota;
    await per.dump(page, "new project");
    await qa.shot(page, "QA-S-211-new-project");
    await page.getByTestId("project-name").fill("Duplex house – client A");
    const createBtn = page.getByTestId("create-project");
    t.ok(await createBtn.isEnabled(), "Create project is enabled on Free with the sample project present", quota);
    await createBtn.click();
    await page.waitForURL(/\/projects\/[0-9a-f-]{36}/, { timeout: 30_000 }).catch(() => {});
    t.ok(/\/projects\/[0-9a-f-]{36}/.test(page.url()), "the new project opens", page.url());
    state.projectId = page.url().match(/projects\/([0-9a-f-]{36})/)?.[1];
    await page.getByTestId("project-title").waitFor({ timeout: 20_000 }).catch(() => {});
    await per.dump(page, "project");
    await qa.shot(page, "QA-S-211-project");
  });
  if (process.env.PER_STOP === "project") throw new Error("stop");

  // ------------------------------------------------------------------ 5. upload S05 with the file picker
  await time.step("upload S05 (choose file → uploaded)", async () => {
    await page.getByText("Upload IFC files", { exact: true }).click();
    await page.getByTestId("model-drop-zone").waitFor({ timeout: 20_000 });
    await per.dump(page, "models");
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("model-drop-choose").click();
    await (await chooser).setFiles(qa.samplePath("S05"));
  });
  await time.step("wait for the model to be ready (parse)", async () => {
    const ok = await per.until(async () => {
      const txt = (await page.locator('[data-testid^="version-status-"]').first().innerText().catch(() => "")).trim();
      if (/failed/i.test(txt)) return "failed";
      return /ready/i.test(txt) ? "ready" : null;
    }, 900_000, 1000, "the model to be ready");
    t.ok(ok === "ready", "the page shows the model ready without a reload", ok);
    await qa.shot(page, "QA-S-211-model-ready");
    await per.dump(page, "models ready");
  });
  if (process.env.PER_STOP === "model") throw new Error("stop");

  // ------------------------------------------------------------------ 6. the first BoQ
  await time.step("create a BoQ (BoQs → New BoQ)", async () => {
    await page.getByRole("link", { name: "BoQs", exact: true }).click();
    await page.getByTestId("new-boq").click();
    await page.getByTestId("create-boq-dialog").waitFor({ timeout: 15_000 });
    t.ok(await page.getByTestId("create-model-S05-duplex-architecture-ifc2x3").isChecked(), "the ready model is preselected in New BoQ");
    await page.getByTestId("boq-name").fill("First BoQ");
    await page.getByTestId("create-boq-submit").click();
    await page.waitForURL(/\/boqs\/[0-9a-f-]{36}/, { timeout: 30_000 }).catch(() => {});
    t.ok(/\/boqs\/[0-9a-f-]{36}/.test(page.url()), "the new BoQ opens", page.url());
    state.boqId = page.url().match(/boqs\/([0-9a-f-]{36})/)?.[1];
    await page.getByTestId("boq-header").waitFor({ timeout: 20_000 });
    await per.dump(page, "boq");
    await qa.shot(page, "QA-S-211-boq-new");
  });
  await time.step("Generate (click → lines on the sheet)", async () => {
    const gen = page.getByTestId("generate");
    await gen.waitFor({ timeout: 20_000 });
    await gen.click();
    await page.getByTestId("current-run").and(page.locator('[data-status="complete"], [data-status="needs_input"], [data-status="failed"]')).waitFor({ timeout: 900_000 });
    state.runStatus = await page.getByTestId("current-run").getAttribute("data-status");
    state.runId = await page.getByTestId("current-run").getAttribute("data-run");
    await page.getByTestId("sheet-line").first().waitFor({ timeout: 30_000 }).catch(() => {});
    t.ok(state.runStatus !== "failed", "the run finishes", state.runStatus);
    await per.dump(page, "boq generated");
    await qa.shot(page, "QA-S-211-boq-generated");
  });
  if (process.env.PER_STOP === "run") throw new Error("stop");

  // ------------------------------------------------------------------ 7. the numbers: baseline, a line's explanation
  const firstLines = await prj.linesWithTrace(who, state.runId);
  const diffs = prj.diffLines(prj.baselineLines("S05-default"), firstLines);
  t.ok(diffs.length === 0, "the first BoQ equals the baseline stack/S05-default (key, quantity, unit, elements)", { lines: firstLines.length, diffs: diffs.slice(0, 5) });
  await time.step("open the sheet and read a line's explanation", async () => {
    await page.getByTestId("tab-sheet").click();
    await page.getByTestId("sheet-line").first().waitFor({ timeout: 30_000 });
    const row = page.getByTestId("sheet-line").filter({ hasText: "Wall, Foundation - Concrete (417mm)" }).first();
    await row.click();
    const detail = page.getByTestId("line-detail");
    await detail.waitFor({ timeout: 15_000 });
    await page.getByTestId("how-calculated").waitFor({ timeout: 15_000 });
    const how = (await page.getByTestId("how-calculated").innerText()).replace(/\s+/g, " ");
    t.ok(/64\.4/.test(how) && /element/i.test(how), "the line's explanation shows its steps, value and elements", how.slice(0, 160));
    t.ok(await page.getByTestId("detail-formula").count() > 0 && await page.getByTestId("detail-elements").count() > 0, "the detail has the formula and the elements");
    await qa.shot(page, "QA-S-211-line-detail");
  });
  // ------------------------------------------------------------------ 8. the questions
  await time.step("answer the questions and Generate again", async () => {
    await page.getByTestId("tab-questions").click();
    await page.getByTestId("questions-list").waitFor({ timeout: 20_000 });
    const rows = page.getByTestId("questions-list").getByTestId("question-row");
    const n = await rows.count();
    state.questions = n;
    // accept each suggested answer (a click on the preselected option, Q60); an answered row leaves the list
    for (let i = 0; i < 10; i++) {
      const radio = page.getByTestId("questions-list").getByTestId("question-row").locator('input[type="radio"]:checked');
      if (!(await radio.count())) break;
      await radio.first().click();
      await qa.sleep(1500);
    }
    // the "for information" group (an answer that changes nothing): a careful person answers it too
    const info = page.getByTestId("questions-info");
    if (await info.count()) {
      if (!(await info.evaluate((d) => d.open).catch(() => true))) await info.locator("summary").first().click();
      await qa.sleep(800);
      await per.dump(page, "info");
      const cand = info.getByTestId("question-candidate").first();
      const pick = info.locator('[data-testid="question-row"] input[type="radio"]:checked').first();
      if (await cand.isVisible().catch(() => false)) { await cand.click(); await qa.sleep(1500); }
      else if (await pick.isVisible().catch(() => false)) { await pick.click(); await qa.sleep(1500); }
      state.infoAnswered = await info.locator('[data-testid="question-row"]').evaluateAll((els) => els.map((e) => `${e.getAttribute("data-answered")}: ${e.innerText.replace(/\s+/g, " ").slice(0, 120)}`)).catch(() => []);
    }
    await qa.sleep(1500);
    await qa.shot(page, "QA-S-211-questions-answered");
    const summary = (await page.getByTestId("questions-summary").innerText()).replace(/\s+/g, " ");
    state.questionsSummary = summary;
    const decisions = qa.rows(`SELECT count(*) FROM decisions d WHERE d.project_id = ${qa.quote(state.projectId)} AND d.superseded_at IS NULL`)[0][0];
    t.ok(Number(decisions) >= 3, "accepting the suggested answers records them as decisions", { decisions, summary });
    await page.getByTestId("generate").click();
    await page.waitForFunction((old) => { const e = document.querySelector('[data-testid="current-run"]'); return e && e.getAttribute("data-run") !== old && ["complete", "needs_input", "failed"].includes(e.getAttribute("data-status")); }, state.runId, { timeout: 900_000 });
    state.run2 = await page.getByTestId("current-run").getAttribute("data-run");
    const left = (await page.getByTestId("open-questions-count").innerText().catch(() => "0")).trim();
    t.ok(left === "0" || left === "", "after Generate again no question is left open", left);
    const hdr = (await page.getByTestId("run-state").innerText()).replace(/\s+/g, " ");
    state.headerAfter = hdr;
    await qa.shot(page, "QA-S-211-after-answers");
  });
  const lines2 = await prj.linesWithTrace(who, state.run2);
  t.ok(prj.diffLines(firstLines, lines2).length === 0, "answering with the suggested answers changes no quantity", prj.diffLines(firstLines, lines2).slice(0, 3));
  // ------------------------------------------------------------------ 9. Excel (Exports tab, and the sheet's own button)
  const xlsx = path.join(qa.SCREENSHOTS, "QA-S-211-exports-tab.xlsx"); // git-ignored with the screenshots
  const xlsxSheet = path.join(qa.SCREENSHOTS, "QA-S-211-sheet-button.xlsx");
  await time.step("Exports → Export Excel → download", async () => {
    await page.getByTestId("tab-exports").click();
    await page.getByTestId("exports-new").waitFor({ timeout: 20_000 });
    const before = await page.getByTestId("export-row").count();
    await page.getByTestId("exports-new").click();
    await per.until(async () => (await page.getByTestId("export-row").count()) > before, 300_000, 1000, "the new export row");
    const dl = page.waitForEvent("download", { timeout: 120_000 });
    await page.getByTestId("export-row").first().getByTestId("export-download").click();
    const d = await dl;
    await d.saveAs(xlsx);
    state.xlsxName = d.suggestedFilename();
    t.ok(/\.xlsx$/.test(state.xlsxName), "an .xlsx downloads", state.xlsxName);
    await qa.shot(page, "QA-S-211-exports-tab");
  });
  // the sheet as the person sees it (the grid draws only rows near the window: scrolled and collected)
  await page.getByTestId("tab-sheet").click();
  const screen = await per.collectSheet(page);
  const groupsScreen = [...new Set(screen.map((s) => s.group))];
  await time.step("the sheet's Excel button → download", async () => {
    const dl = page.waitForEvent("download", { timeout: 300_000 });
    await page.getByTestId("export-xlsx").click();
    await (await dl).saveAs(xlsxSheet);
  });
  const compare = (book, label) => {
    t.ok(book.lines.length === lines2.length, `${label}: one row per line`, { workbook: book.lines.length, run: lines2.length });
    const byKey = new Map(lines2.map((l) => [l.key, l]));
    const wrong = book.lines.filter((r) => { const l = byKey.get(r.key); return !l || String(l.positionNo) !== r.pos || (l.quantity ?? null) !== (r.quantity ?? null) || (l.unit ?? null) !== (r.unit ?? null); });
    t.ok(wrong.length === 0, `${label}: every row's Ref, quantity and unit equal the line's`, wrong.slice(0, 3));
    const sameGroups = JSON.stringify(book.groups.map((g) => g.group)) === JSON.stringify(groupsScreen);
    t.ok(sameGroups, `${label}: its sections are the sheet's groups, in order`, { sheet: groupsScreen, workbook: book.groups.map((g) => g.group), title: book.title });
    const screenWrong = screen.filter((s) => { const r = book.lines.find((x) => x.key === s.key); const qty = s.qty === "" ? null : Number(s.qty.replace(/[\s ,]/g, "")); return !r || r.pos !== s.pos || (qty === null ? r.quantity !== null : Math.abs(qty - r.quantity) > 0.005) || (sameGroups && r.group !== s.group); });
    t.ok(screen.length === lines2.length && screenWrong.length === 0, `${label}: the sheet on screen and the workbook agree line by line`, { screen: screen.length, wrong: screenWrong.slice(0, 3) });
    const badSub = book.subtotals.filter((s) => {
      const rows = book.lines.filter((l) => l.group === s.group).map((l) => l.row);
      const m = /SUBTOTAL\(9,F(\d+):F(\d+)\)/.exec(s.formula ?? "");
      return !m || Number(m[1]) !== Math.min(...rows) || Number(m[2]) !== Math.max(...rows) || !String(s.note).startsWith(`${rows.length} line`);
    });
    t.ok(book.subtotals.length === book.groups.length && badSub.length === 0, `${label}: each section's subtotal covers exactly its rows and counts them`, badSub.slice(0, 3));
    const tm = /SUBTOTAL\(9,F(\d+):F(\d+)\)/.exec(book.total?.formula ?? "");
    const rowsAll = book.lines.map((l) => l.row);
    t.ok(tm && Number(tm[1]) <= Math.min(...rowsAll) && Number(tm[2]) >= Math.max(...rowsAll), `${label}: the TOTAL covers every row once (SUBTOTAL skips the subtotals)`, book.total);
    t.ok(/Made with boqlet \(Free plan\)/.test(book.watermark ?? ""), `${label}: the Free watermark in the sheet header (C-21)`, book.watermark);
    return { title: book.title, groups: book.groups.map((g) => g.group), subtotals: book.subtotals.map((x) => `${x.group}: ${x.formula} ${x.note}`), total: book.total };
  };
  const evid = { sheetGroups: groupsScreen, screenRows: screen.length };
  evid.exportsTab = compare(per.readBoqSheet(xlsx), "Exports-tab workbook");
  evid.sheetButton = compare(per.readBoqSheet(xlsxSheet), "sheet-button workbook");
  await qa.evidence("QA-S-211-workbook-vs-sheet", evid);

  // ------------------------------------------------------------------ 10. share and open signed out
  let shareUrl;
  await time.step("share a link", async () => {
    await page.getByTestId("share-boq").click();
    await page.getByTestId("share-dialog").waitFor({ timeout: 15_000 });
    await page.getByTestId("share-create").click();
    await page.getByTestId("share-url").waitFor({ timeout: 20_000 });
    shareUrl = await page.getByTestId("share-url").inputValue();
    t.ok(/\/s\/[A-Za-z0-9_-]+/.test(shareUrl), "a share link is created and shown", shareUrl.replace(/\/s\/.+/, "/s/…"));
    await page.keyboard.press("Escape");
  });
  await time.step("open the share link signed out", async () => {
    const anon = await qa.signedInContext(browser, null);
    const p2 = await anon.newPage();
    await p2.goto(shareUrl);
    await p2.getByTestId("public-share").waitFor({ timeout: 30_000 });
    await p2.getByTestId("share-line").first().waitFor({ timeout: 30_000 });
    const n = await p2.getByTestId("share-line").count();
    const txt = (await p2.locator("body").innerText()).replace(/\s+/g, " ");
    t.ok(n === lines2.length, "the share page shows every line", { shown: n, lines: lines2.length });
    t.ok(/Made with boqlet/i.test(txt), "the share page carries the \"Made with boqlet\" note (C-21)", (txt.match(/Made with[^.]{0,60}/) ?? [""])[0]);
    const q = (await p2.getByTestId("share-line").filter({ hasText: "Foundation - Concrete (417mm)" }).first().innerText()).replace(/\s+/g, " ");
    t.ok(/64\.42/.test(q), "the share page's quantity equals the sheet's", q);
    await qa.shot(p2, "QA-S-211-share");
    t.ok(per.problems(anon).length === 0, "no console errors or failed requests on the share page", per.problems(anon).slice(0, 3));
    await anon.close();
  });
  t.ok(per.problems(ctx).length === 0, "no console errors, failed requests or 5xx along the journey", per.problems(ctx).slice(0, 5));
} finally {
  await setSignUp(before.publicSignUp);
  const now = (await qa.adminCall("GET", "/admin/settings")).body.publicSignUp;
  console.log(`restored publicSignUp=${now} (was ${before.publicSignUp})`);
  await browser.close();
}
await qa.evidence("QA-S-211-timings", { steps: time.steps, totalSeconds: time.total() });
process.exit(t.done() === "pass" ? 0 : 1);
