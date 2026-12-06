// QA-S-180 · Refresh and close during a run (UI): a federated BoQ (S07 + S08). Generate and reload at once; Generate
// and close the tab, reopen after a minute. The run goes on at the server, the reopened page follows it to the result
// without a reload (SSE), a notification arrives, and no second run is made.
import * as qa from "./lib/qa.mjs";
import { fedFixture, fedBoq, boqUrl, until, finish } from "./QA-S-ROB-lib.mjs";
import { pw } from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-180");
const f = await fedFixture();
const who = f.est;
const ev = {};
const { chromium } = pw();
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const runsOf = (rev) => qa.rows(`SELECT id, status FROM runs WHERE revision_id = ${qa.quote(rev)} ORDER BY created_at`);
const notes = async () => (await qa.must(who, "GET", "/notifications")).items ?? [];

{
  // ---- 1. Generate, reload at once
  {
    const b = await fedBoq(f, `Run reload ${qa.RUN}`);
    const before = (await notes()).length;
    const page = await ctx.newPage();
    await page.goto(boqUrl(f, b.boq));
    await page.getByTestId("generate").waitFor({ timeout: 60_000 });
    const t0 = Date.now();
    await page.getByTestId("generate").click();
    await until(() => runsOf(b.revision.id).length > 0, "the run row", 30_000, 100);
    await page.reload();
    await page.getByTestId("boq-header").waitFor({ timeout: 60_000 });
    await qa.sleep(1500);
    const stateAfterReload = { header: await page.getByTestId("boq-header").getAttribute("data-state"), cancel: await page.getByTestId("cancel-run").count(), runState: (await page.getByTestId("run-state").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 160), db: runsOf(b.revision.id) };
    ev.reload = { stateAfterReload };
    await qa.shot(page, "QA-S-180-after-reload");
    const dbStatus = stateAfterReload.db[0]?.[1];
    t.ok(stateAfterReload.db.length === 1, "reload at once: one run exists", stateAfterReload.db);
    t.ok(["queued", "running"].includes(dbStatus) ? stateAfterReload.header === "active" : true, "reload at once: the reloaded page shows the run in progress", stateAfterReload);
    // no further reload: the page must reach the result by itself
    const progress = new Set();
    const sawResult = await until(async () => {
      const s = (await page.getByTestId("run-state").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      if (s) progress.add(s.slice(0, 80));
      return (await page.locator('[data-testid="current-run"][data-status="complete"], [data-testid="current-run"][data-status="needs_input"]').count()) > 0;
    }, "the page shows the finished run without a reload", 900_000, 500).catch(() => false);
    const run = await qa.must(who, "GET", `/runs/${runsOf(b.revision.id)[0][0]}`);
    ev.reload.progressTexts = [...progress].slice(0, 12);
    ev.reload.run = { status: run.status, lines: run.stats?.lines, ms: Date.now() - t0 };
    t.ok(["complete", "needs_input"].includes(run.status), "reload at once: the run finished on the server", ev.reload.run);
    t.ok(sawResult, "reload at once: the page shows the finished run without another reload (SSE)", [...progress].slice(-2));
    t.ok(progress.size >= 2, "reload at once: the page showed progress steps while the run went on", [...progress].slice(0, 6));
    await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 }).catch(() => {});
    t.ok(await page.getByTestId("sheet-grid").count() === 1, "reload at once: the sheet shows the lines");
    t.ok(runsOf(b.revision.id).length === 1, "reload at once: still one run (no duplicate)");
    await until(async () => (await notes()).length > before, "a notification", 30_000).catch(() => {});
    const fresh = (await notes()).slice(0, (await notes()).length - before);
    ev.reload.notifications = fresh.map((n) => n.kind);
    t.ok(fresh.some((n) => /run\.|job\./.test(n.kind)), "reload at once: a notification about the run arrived", ev.reload.notifications);
    await page.close();
  }

  // ---- 2. Generate, close the tab, reopen after a minute
  {
    const b = await fedBoq(f, `Run close ${qa.RUN}`);
    const before = (await notes()).length;
    const page = await ctx.newPage();
    await page.goto(boqUrl(f, b.boq));
    await page.getByTestId("generate").waitFor({ timeout: 60_000 });
    await page.getByTestId("generate").click();
    await until(() => runsOf(b.revision.id).length > 0, "the run row", 30_000, 100);
    await page.close();
    await qa.sleep(60_000);
    const mid = runsOf(b.revision.id);
    const page2 = await ctx.newPage();
    await page2.goto(boqUrl(f, b.boq));
    await page2.getByTestId("boq-header").waitFor({ timeout: 60_000 });
    await qa.sleep(1500);
    ev.close = { afterAMinute: mid, header: await page2.getByTestId("boq-header").getAttribute("data-state"), runState: (await page2.getByTestId("run-state").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 160) };
    const sawResult = await until(async () => (await page2.locator('[data-testid="current-run"][data-status="complete"], [data-testid="current-run"][data-status="needs_input"]').count()) > 0, "the reopened page shows the result", 900_000, 500).catch(() => false);
    const rows = runsOf(b.revision.id);
    t.ok(rows.length === 1 && ["complete", "needs_input"].includes(rows[0][1]), "close and reopen: the run finished on the server, one run only", rows);
    t.ok(sawResult, "close and reopen: the reopened page shows the progress or the finished result", ev.close);
    await until(async () => (await notes()).length > before, "a notification", 30_000).catch(() => {});
    const all = await notes();
    ev.close.notifications = all.slice(0, all.length - before).map((n) => n.kind);
    t.ok(ev.close.notifications.some((k) => /run\.|job\./.test(k)), "close and reopen: a notification about the run arrived", ev.close.notifications);
    const bell = await page2.getByTestId("notification-count").innerText().catch(() => "");
    ev.close.bell = bell;
    await qa.shot(page2, "QA-S-180-reopened");
    await page2.close();
  }
  const problems = ctx.qa.problems();
  ev.problems = problems.slice(0, 10);
  t.ok(problems.length === 0, "no console error, failed request or 5xx", problems.slice(0, 4));
  await qa.evidence("QA-S-180-run", ev);
  await browser.close();
  finish(t);
}
