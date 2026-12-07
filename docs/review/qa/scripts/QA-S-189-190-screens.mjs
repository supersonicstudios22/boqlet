// QA-S-189 · Every screen: axe, console, network · QA-S-190 · Responsive layouts.
// Every route of QA-PLAN Appendix A.1 that is a page (the BoQ tabs, a saved version, review, confirmed, needs input,
// the share page, the admin pages) as owner, viewer, platform admin and visitor, in one browser per process:
//   node QA-S-189-190-screens.mjs [chromium|firefox|webkit] (default all three, in turn)
// At 1440×900, 820×1180 and 390×844: horizontal overflow, controls cut off at the window's edge, overlapping
// controls; at 1440: axe (WCAG 2.x A/AA, serious and critical), console errors, page errors, failed requests,
// 4xx/5xx answers, CSP (report-only) violations. Writes evidence/QA-S-189-<browser>.json.
// QA_UI_REUSE=1 reuses the seeded qa-ui fixture (QA-S-UI-fixture.mjs).
import { chromium, firefox, webkit } from "playwright";
import path from "node:path";
import { uiFixture, screens, openScreen, qa } from "./QA-S-UI-fixture.mjs";

const AXE = path.join(qa.ROOT, "node_modules", "axe-core", "axe.min.js");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WIDTHS = [[1440, 900], [820, 1180], [390, 844]];
const BROWSERS = { chromium, firefox, webkit };
const only = process.argv[2];
const ids = only ? [only] : Object.keys(BROWSERS);
const t = qa.checks(`QA-S-189-190${only ? `-${only}` : ""}`);
const f = await uiFixture();
const list = screens(f);

/** What the layout looks like at the current width: overflow, controls off screen, overlapping controls. */
const layoutProbe = () => {
  const root = document.documentElement;
  const vw = window.innerWidth;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    // What a closed <details> holds isn't drawn, though Chromium still gives it a box ("Also add to projects").
    if (el.closest("details:not([open])") && !el.closest("summary")) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05;
  };
  const clipped = (el) => {
    // Inside a scroll or clip container (a table, a tab strip): its own scrolling is fine.
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return true;
    }
    return false;
  };
  const name = (el) => (el.getAttribute("data-testid") ? `[data-testid=${el.getAttribute("data-testid")}]` : el.tagName.toLowerCase()) + ` "${(el.innerText || el.getAttribute("aria-label") || el.value || "").trim().slice(0, 40)}"`;
  const controls = [...document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], h1, h2")].filter(visible);
  const offscreen = controls.filter((el) => { const r = el.getBoundingClientRect(); return (r.right > vw + 1 || r.left < -1) && !clipped(el); }).map(name);
  const overlaps = [];
  const boxes = controls.filter((el) => !el.closest('[role=dialog],[role=tooltip],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]')).map((el) => [el, el.getBoundingClientRect()]);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, ra] = boxes[i], [b, rb] = boxes[j];
      if (a.contains(b) || b.contains(a)) continue;
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w <= 2 || h <= 2) continue;
      const small = Math.min(ra.width * ra.height, rb.width * rb.height);
      if ((w * h) / small < 0.2) continue;
      // Only when both are on screen at that point (one isn't simply stacked under a sticky header).
      const cx = Math.max(ra.left, rb.left) + w / 2, cy = Math.max(ra.top, rb.top) + h / 2;
      if (cy < 0 || cy > window.innerHeight || cx < 0 || cx > vw) continue;
      overlaps.push(`${name(a)} × ${name(b)}`);
      if (overlaps.length > 8) break;
    }
  }
  return { scrollWidth: root.scrollWidth, innerWidth: vw, overflow: root.scrollWidth - root.clientWidth, offscreen: offscreen.slice(0, 8), overlaps: overlaps.slice(0, 8), title: document.title, h1: document.querySelector("h1")?.innerText?.slice(0, 80) ?? null };
};

async function axe(page) {
  await page.mouse.move(0, 0).catch(() => {});
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 8_000 }).catch(() => {});
  if (!(await page.evaluate(() => !!window.axe).catch(() => false))) await page.addScriptTag({ path: AXE });
  const r = await page.evaluate(async (tags) => {
    const res = await window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] });
    return res.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 4).map((n) => n.target.join(" ")), summary: v.nodes[0]?.failureSummary?.slice(0, 200) }));
  }, TAGS);
  return r;
}

const all = {};
for (const id of ids) {
  const browser = await BROWSERS[id].launch();
  const out = (all[id] = []);
  const contexts = {};
  const ctxFor = async (who) => {
    if (contexts[who ?? "visitor"]) return contexts[who ?? "visitor"];
    const ctx = await qa.signedInContext(browser, who ? f[who] : null, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await ctx.addInitScript(() => {
      window.__csp = [];
      document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`.slice(0, 160)));
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(45_000);
    const http4xx = [];
    page.on("response", (r) => { if (r.status() >= 400 && r.status() < 500) http4xx.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
    contexts[who ?? "visitor"] = { ctx, page, http4xx };
    return contexts[who ?? "visitor"];
  };
  for (const s of list) {
    const { ctx, page, http4xx } = await ctxFor(s.who);
    const rec = { name: s.name, url: s.url, who: s.who ?? "visitor", widths: {} };
    try {
      for (const [w, h] of WIDTHS) {
        await page.setViewportSize({ width: w, height: h });
        ctx.qa.clear(); http4xx.length = 0;
        const res = await openScreen(page, s.url);
        const lay = await page.evaluate(layoutProbe);
        rec.widths[w] = lay;
        if (w === 1440) {
          rec.status = res?.status() ?? null;
          rec.finalUrl = page.url().replace(qa.APP, "");
          rec.axe = await axe(page).catch((e) => [{ id: "axe-error", help: String(e).slice(0, 200) }]);
          rec.csp = await page.evaluate(() => window.__csp ?? []);
          rec.problems = ctx.qa.problems().map((p) => `${p.kind} ${p.url.replace(qa.APP, "")} ${p.text.slice(0, 160)}`);
          rec.http4xx = [...new Set(http4xx)];
          if (id === "chromium" && ["landing", "dashboard", "boq-sheet", "settings-general", "admin", "share", "not-found", "library"].includes(s.name)) await qa.shot(page, `QA-S-189-${s.name}-1440`);
        }
        if ((lay.overflow > 1 || lay.offscreen.length || lay.overlaps.length) && id !== "never") {
          await qa.shot(page, `QA-S-190-${id}-${s.name}-${w}`);
        }
      }
    } catch (e) {
      rec.error = String(e).slice(0, 300);
    }
    out.push(rec);
    const flags = [];
    for (const [w] of WIDTHS) { const l = rec.widths[w]; if (!l) continue; if (l.overflow > 1) flags.push(`${w}:overflow ${l.overflow}px`); if (l.offscreen.length) flags.push(`${w}:offscreen ${l.offscreen.length}`); if (l.overlaps.length) flags.push(`${w}:overlap ${l.overlaps.length}`); }
    const axeIds = (rec.axe ?? []).map((v) => v.id);
    console.log(`${id} ${s.name} [${rec.status}] axe=${axeIds.join(",") || "-"} problems=${rec.problems?.length ?? "?"} 4xx=${rec.http4xx?.length ?? "?"} csp=${rec.csp?.length ?? "?"} ${flags.join(" ")}${rec.error ? ` ERROR ${rec.error.slice(0, 120)}` : ""}`);
  }
  for (const c of Object.values(contexts)) await c.ctx.close();
  await browser.close();
  await qa.evidence(`QA-S-189-${id}`, out);
  // Checks per browser (each screen family summarised; details in the evidence file).
  const axeBad = out.filter((r) => (r.axe ?? []).length);
  t.ok(axeBad.length === 0, `${id}: no serious or critical axe violation`, axeBad.map((r) => `${r.name}: ${r.axe.map((v) => v.id).join(",")}`).slice(0, 20));
  // A project that isn't there stays a 404 (D322: the app doesn't ask that question on purpose, and the 404 also hides
  // projects the caller may not see): on the not-found screen the browser's line for that one answer is expected.
  const expected = (r, p) => r.name === "not-found" && /^console .*status of 404/.test(p);
  const consoleBad = out.map((r) => ({ ...r, problems: (r.problems ?? []).filter((p) => !expected(r, p)) })).filter((r) => r.problems.length);
  t.ok(consoleBad.length === 0, `${id}: no console error, page error or failed request`, consoleBad.map((r) => `${r.name}: ${r.problems[0]}`).slice(0, 20));
  const http = out.filter((r) => (r.http4xx ?? []).filter((x) => !(r.name === "not-found" && /^404/.test(x))).length);
  t.ok(http.length === 0, `${id}: no unexpected 4xx answers`, http.map((r) => `${r.name}: ${r.http4xx.join("; ")}`).slice(0, 20));
  const csp = out.filter((r) => (r.csp ?? []).length);
  t.ok(csp.length === 0, `${id}: no CSP violation on the app's pages`, csp.map((r) => `${r.name}: ${r.csp[0]}`).slice(0, 10));
  for (const [w] of WIDTHS) {
    const over = out.filter((r) => r.widths[w]?.overflow > 1);
    t.ok(over.length === 0, `${id} ${w}px: no horizontal overflow`, over.map((r) => `${r.name}: +${r.widths[w].overflow}px`));
    const off = out.filter((r) => r.widths[w]?.offscreen.length);
    t.ok(off.length === 0, `${id} ${w}px: no control cut off at the window's edge`, off.map((r) => `${r.name}: ${r.widths[w].offscreen.slice(0, 2).join(" | ")}`).slice(0, 15));
    const ovl = out.filter((r) => r.widths[w]?.overlaps.length);
    t.ok(ovl.length === 0, `${id} ${w}px: no overlapping controls`, ovl.map((r) => `${r.name}: ${r.widths[w].overlaps.slice(0, 2).join(" | ")}`).slice(0, 15));
  }
  const errs = out.filter((r) => r.error);
  t.ok(errs.length === 0, `${id}: every screen opened`, errs.map((r) => `${r.name}: ${r.error.slice(0, 100)}`));
}
process.exit(t.done() === "pass" ? 0 : 1);
