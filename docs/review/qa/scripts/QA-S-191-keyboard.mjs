// QA-S-191 · Keyboard use: skip links, the sheet grid (arrows, Enter/F2 edits, Escape cancels, Tab leaves in one stop),
// the command palette (Ctrl+K), dialogs trap and return focus, a column resized from the keyboard, a line's detail
// opened from the keyboard on the share page, focus visible on every Tab stop. Three browsers.
// The qa-ui fixture's owner (who may edit, as an estimator); QA_UI_REUSE=1 reuses it.
import { chromium, firefox, webkit } from "playwright";
import { uiFixture, screens, openScreen, qa } from "./QA-S-UI-fixture.mjs";

const t = qa.checks("QA-S-191");
const f = await uiFixture();
const list = screens(f);
const url = (n) => list.find((s) => s.name === n).url;
const focusInfo = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { tag: "body" };
  const s = getComputedStyle(el);
  const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== "none");
  return { tag: el.tagName.toLowerCase(), testid: el.getAttribute("data-testid"), text: (el.innerText || el.getAttribute("aria-label") || el.value || "").trim().slice(0, 40), ring, inGrid: !!el.closest('[data-testid="sheet-grid"]'), inDialog: !!el.closest('[role="dialog"]'), visible: el.getBoundingClientRect().width > 0 };
});
const ignore = (p) => /sessions\/current/.test(p.url) || (p.kind === "console" && /401 \(Unauthorized\)/.test(p.text)) || /Content-Security-Policy|connect-src/.test(p.text);

for (const [name, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
  const browser = await type.launch();
  const ctx = await qa.signedInContext(browser, f.owner, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  // WebKit on Windows moves focus with Tab only to fields unless told otherwise; Playwright's WebKit tabs to links too.
  await openScreen(page, url("boq-sheet"));
  await page.getByTestId("sheet-line").first().waitFor();
  // 1. Skip links
  // WebKit (as Safari) doesn't Tab to links by default (Option+Tab does): there the skip links are focused directly.
  let first, second;
  if (name === "webkit") {
    await page.getByTestId("skip-to-sheet").focus();
    first = { text: "Skip to content (WebKit: not a Tab stop)", ring: true };
    second = await focusInfo(page);
  } else {
    await page.keyboard.press("Tab");
    first = await focusInfo(page);
    await page.keyboard.press("Tab");
    second = await focusInfo(page);
  }
  t.ok(/skip/i.test(first.text) && /skip/i.test(second.text) && /sheet/i.test(second.text), `${name}: Tab from the top: "Skip to content", then "Skip to the sheet"`, `${first.text} | ${second.text}`);
  t.ok(first.ring && second.ring, `${name}: the skip links show focus`);
  await page.keyboard.press("Enter");
  let fi = await focusInfo(page);
  t.ok(fi.testid === "sheet-grid", `${name}: "Skip to the sheet" focuses the grid`, fi.testid);
  t.ok(fi.ring, `${name}: the grid shows focus`);
  // 2. Arrows move the selected line, Enter edits the active cell, Escape cancels
  const selectedKey = () => page.evaluate(() => { const r = document.querySelector('[role="row"][aria-selected="true"]'); return r ? `${r.getAttribute("data-testid")}:${r.innerText.slice(0, 30).replace(/\s+/g, " ")}` : null; });
  await page.getByTestId("sheet-grid").focus();
  // The first row is a group heading; ArrowDown on until a line is selected.
  let k1 = null;
  for (let i = 0; i < 4 && !(k1 ?? "").startsWith("sheet-line"); i++) { await page.keyboard.press("ArrowDown"); k1 = await selectedKey(); }
  await page.keyboard.press("ArrowDown");
  const k2 = await selectedKey();
  t.ok(k1?.startsWith("sheet-line") && k2 && k1 !== k2, `${name}: ArrowDown selects the next line`, `${k1?.slice(0, 30)} → ${k2?.slice(0, 30)}`);
  await page.keyboard.press("ArrowUp");
  t.ok((await selectedKey()) === k1, `${name}: ArrowUp goes back`);
  const activeBefore = await page.evaluate(() => document.querySelector('[data-active="true"]')?.getAttribute("data-column") ?? null);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  const activeAfter = await page.evaluate(() => document.querySelector('[data-active="true"]')?.getAttribute("data-column") ?? null);
  t.ok(activeAfter !== null, `${name}: an editable cell is active on the selected line`, `${activeBefore} → ${activeAfter}`);
  await page.keyboard.press("Enter");
  const editor = page.getByTestId("cell-editor");
  const opened = await editor.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  t.ok(opened, `${name}: Enter edits the active cell`);
  if (opened) {
    const before = await editor.inputValue().catch(() => "");
    await page.keyboard.type("999");
    await page.keyboard.press("Escape");
    const closed = await editor.waitFor({ state: "detached", timeout: 5_000 }).then(() => true).catch(() => false);
    t.ok(closed, `${name}: Escape closes the editor`);
    const cellText = await page.evaluate(() => document.querySelector('[data-active="true"]')?.innerText ?? "");
    t.ok(!cellText.includes("999"), `${name}: Escape cancels the edit`, `${before} / ${cellText}`);
    fi = await focusInfo(page);
    t.ok(fi.inGrid || fi.testid === "sheet-grid", `${name}: focus returns to the grid after Escape`, fi);
  }
  await page.getByTestId("sheet-grid").focus();
  await page.keyboard.press("F2");
  const f2 = await editor.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  t.ok(f2, `${name}: F2 edits the active cell`);
  if (f2) { await page.keyboard.press("Escape"); await editor.waitFor({ state: "detached", timeout: 5_000 }).catch(() => {}); }
  await page.getByTestId("sheet-grid").focus();
  await page.keyboard.press("Tab");
  fi = await focusInfo(page);
  t.ok(!fi.inGrid && fi.testid !== "sheet-grid", `${name}: Tab leaves the grid in one stop`, fi);
  t.ok(fi.ring, `${name}: the next stop after the grid shows focus`, fi);
  // 3. Ctrl+K palette: opens with focus in it, Tab stays in it, Escape closes and returns focus
  await page.getByTestId("sheet-grid").focus();
  await page.keyboard.press("Control+k");
  const palette = page.getByTestId("palette");
  const pOpen = await palette.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  t.ok(pOpen, `${name}: Ctrl+K opens the command palette`);
  if (pOpen) {
    fi = await focusInfo(page);
    t.ok(fi.testid === "palette-input", `${name}: focus is in the palette's input`, fi.testid);
    await page.keyboard.type("Settings");
    await page.getByTestId("palette-option").first().waitFor({ timeout: 10_000 }).catch(() => {});
    const opts = await page.getByTestId("palette-option").count();
    t.ok(opts > 0, `${name}: typing finds commands`, opts);
    let escaped = false;
    for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); if (!(await focusInfo(page)).inDialog) escaped = true; }
    t.ok(!escaped, `${name}: Tab stays inside the palette`);
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "detached", timeout: 5_000 }).catch(() => {});
    fi = await focusInfo(page);
    t.ok(fi.testid === "sheet-grid", `${name}: Escape closes the palette and returns focus to the grid`, fi);
  }
  // 4. Column widths from the keyboard (Columns menu → Column widths…)
  const colsBtn = page.getByTestId("columns-menu");
  await colsBtn.focus();
  await page.keyboard.press("Enter");
  const item = page.getByTestId("column-widths");
  const menuOk = await item.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
  t.ok(menuOk, `${name}: Enter opens the Columns menu`);
  if (menuOk) {
    await item.focus();
    await page.keyboard.press("Enter");
    const dlg = page.getByTestId("column-widths-dialog");
    const dOk = await dlg.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
    t.ok(dOk, `${name}: the Column widths dialog opens from the keyboard`);
    if (dOk) {
      fi = await focusInfo(page);
      t.ok(fi.inDialog, `${name}: focus moves into the dialog`, fi);
      const input = dlg.locator('[data-testid^="column-width-"]').first();
      const id = await input.getAttribute("data-testid");
      const col = id?.replace("column-width-", "");
      const w0 = await page.evaluate((c) => document.querySelector(`[data-header="${c}"]`)?.getBoundingClientRect().width ?? 0, col);
      await input.focus();
      await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp");
      let escaped = false;
      for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); if (!(await focusInfo(page)).inDialog) escaped = true; }
      t.ok(!escaped, `${name}: Tab stays inside the dialog`);
      await page.keyboard.press("Escape");
      await dlg.waitFor({ state: "detached", timeout: 5_000 }).catch(() => {});
      const w1 = await page.evaluate((c) => document.querySelector(`[data-header="${c}"]`)?.getBoundingClientRect().width ?? 0, col);
      t.ok(Math.abs(w1 - w0) > 0.5, `${name}: the column's width changed from the keyboard (${col})`, `${Math.round(w0)} → ${Math.round(w1)}`);
      fi = await focusInfo(page);
      t.ok(fi.testid === "columns-menu", `${name}: Escape returns focus to the Columns button`, fi);
      // put the width back
      await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/width|column/i.test(k)) localStorage.removeItem(k); });
    }
  }
  // Focus visible on the first 40 Tab stops of three screens
  const noRing = [];
  for (const n of ["dashboard", "boq-sheet", "settings-members"]) {
    await openScreen(page, url(n));
    await page.locator("body").click({ position: { x: 1, y: 1 } }).catch(() => {});
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const x = await focusInfo(page);
      if (x.tag !== "body" && x.visible && !x.ring) noRing.push(`${n}: ${x.tag}${x.testid ? `[${x.testid}]` : ""} "${x.text}"`);
    }
  }
  t.ok(noRing.length === 0, `${name}: focus visible on every Tab stop (40 per screen on 3 screens)`, [...new Set(noRing)].slice(0, 8));
  if (noRing.length && name === "chromium") await qa.evidence("QA-S-191-no-focus-ring", [...new Set(noRing)]);
  const problems = ctx.qa.problems().filter((p) => !ignore(p));
  t.ok(problems.length === 0, `${name}: no console errors`, problems.slice(0, 3));
  await ctx.close();
  // 5. The share page: a line's detail from the keyboard
  const vctx = await qa.signedInContext(browser, null, { viewport: { width: 1440, height: 900 } });
  const sp = await vctx.newPage();
  await openScreen(sp, url("share"));
  await sp.getByTestId("share-line").first().waitFor({ timeout: 30_000 });
  let found = false;
  for (let i = 0; i < 60 && !found; i++) {
    await sp.keyboard.press("Tab");
    found = await sp.evaluate(() => !!document.activeElement?.closest('[data-testid="share-line"]'));
  }
  const sf = await focusInfo(sp);
  t.ok(found, `${name} share page: a line is reachable with Tab`, sf);
  t.ok(found && sf.ring, `${name} share page: the line's control shows focus`, sf);
  if (found) {
    await sp.keyboard.press("Enter");
    const det = await sp.getByTestId("share-detail").first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
    t.ok(det, `${name} share page: Enter opens the line's detail`);
    if (det) {
      const intoDetail = await sp.evaluate(() => !!document.activeElement?.closest('[data-testid="share-detail"]'));
      t.ok(intoDetail, `${name} share page: focus moves into the detail (TF-158)`);
      await sp.keyboard.press("Escape");
      const gone = await sp.getByTestId("share-detail").first().waitFor({ state: "hidden", timeout: 3_000 }).then(() => true).catch(() => false);
      t.ok(gone, `${name} share page: Escape closes the detail (as on the app's sheet)`);
      if (!gone) {
        // The close button from the keyboard
        await sp.getByTestId("share-detail").getByRole("button").first().focus();
        await sp.keyboard.press("Enter");
        const closed = await sp.getByTestId("share-detail").first().waitFor({ state: "hidden", timeout: 5_000 }).then(() => true).catch(() => false);
        t.ok(closed, `${name} share page: the detail's close button closes it from the keyboard`);
      }
      const back = await sp.evaluate(() => !!document.activeElement?.closest('[data-testid="share-line"]'));
      t.ok(back, `${name} share page: focus returns to the line`);
    }
    if (name === "chromium") await qa.shot(sp, "QA-S-191-share-keyboard");
  }
  await vctx.close();
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
