// QA-S-194 · Theme (light/dark, kept after a reload, the viewer follows it), page titles specific per screen (C-47),
// breadcrumbs where a page has one, one primary button per screen (C-53), disabled actions say why (C-52), hints on
// hover and focus. Owner of the qa-ui fixture (and the admin for the admin console's titles). Three browsers for the
// theme; titles and buttons in Chromium. QA_UI_REUSE=1 reuses the fixture.
import { chromium, firefox, webkit } from "playwright";
import { uiFixture, screens, openScreen, qa } from "./QA-S-UI-fixture.mjs";

const t = qa.checks("QA-S-194");
const f = await uiFixture();
const list = screens(f);
const url = (n) => list.find((s) => s.name === n).url;
const ev = { titles: {}, primaries: {}, disabled: {}, theme: {} };

// Mean luminance of a region of a screenshot, measured in the page (a canvas), 0–255.
async function luminance(page, clip) {
  const png = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return Math.round(s / (d.length / 4));
  }, png);
}

// ------------------------------------------------------------------ theme, three browsers
for (const [bn, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
  const browser = await type.launch();
  const ctx = await qa.signedInContext(browser, f.owner, { reducedMotion: "reduce", colorScheme: "light" });
  const page = await ctx.newPage();
  await openScreen(page, url("dashboard"));
  const pick = async (theme) => {
    await page.getByTestId("theme-switch").click();
    await page.getByTestId(`theme-${theme}`).click();
    // The radio items keep the menu open: close it.
    if (await page.getByTestId(`theme-${theme}`).isVisible().catch(() => false)) await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  };
  const state = () => page.evaluate(() => ({ dark: document.documentElement.classList.contains("dark"), bg: getComputedStyle(document.body).backgroundColor }));
  await pick("dark");
  const dark = await state();
  t.ok(dark.dark, `${bn}: Dark puts the page in dark`, dark);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);
  const kept = await state();
  t.ok(kept.dark, `${bn}: dark is kept after a reload`, kept);
  // The viewer follows the theme (C-55)
  await openScreen(page, url("boq-viewer"));
  const canvas = page.locator("canvas").first();
  const hasCanvas = await canvas.waitFor({ timeout: 30_000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(3000);
  let vDark = null, vLight = null;
  if (hasCanvas) {
    const box = await canvas.boundingBox();
    // The canvas may end below the window (a banner over the tabs pushes it down): the corner stays inside the window.
    const corner = { x: box.x + 4, y: Math.min(box.y + box.height, page.viewportSize().height) - 40, width: 60, height: 30 };
    vDark = await luminance(page, corner);
    if (bn === "chromium") await qa.shot(page, "QA-S-194-viewer-dark");
    await pick("light");
    await page.waitForTimeout(1500);
    vLight = await luminance(page, corner);
    if (bn === "chromium") await qa.shot(page, "QA-S-194-viewer-light");
    t.ok(vDark < 110 && vLight > 150, `${bn}: the viewer's background follows a theme switch made on the viewer (C-55)`, { dark: vDark, light: vLight });
    // After a reload in light, and a live switch to dark
    await page.reload({ waitUntil: "domcontentloaded" });
    await canvas.waitFor({ timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const vReload = await luminance(page, corner);
    t.ok(vReload > 150, `${bn}: the viewer is light after a reload in light`, vReload);
    await pick("dark");
    await page.waitForTimeout(1500);
    const vLive = await luminance(page, corner);
    t.ok(vLive < 110, `${bn}: a live switch to dark darkens the viewer`, vLive);
    if (bn === "chromium") await qa.shot(page, "QA-S-194-viewer-live-dark");
    await pick("light");
    Object.assign(ev.theme, { [`${bn}-viewer`]: { vDark, vLight, vReload, vLive } });
  } else {
    t.ok(false, `${bn}: the viewer has a canvas (WebGL)`, "no canvas within 30 s");
    await pick("light");
  }
  const light = await state();
  t.ok(!light.dark, `${bn}: Light puts the page back in light`, light);
  // System follows prefers-color-scheme
  await pick("system");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(500);
  const sys = await state();
  t.ok(sys.dark, `${bn}: System follows the OS's dark scheme`, sys);
  ev.theme[bn] = { dark, kept, vDark, vLight, sys };
  await page.emulateMedia({ colorScheme: "light" });
  await ctx.close();
  await browser.close();
}

// ------------------------------------------------------------------ titles, breadcrumbs, primaries, disabled actions (Chromium)
const browser = await chromium.launch();
const ctxs = {};
const pageFor = async (who) => {
  if (!ctxs[who ?? "visitor"]) { const c = await qa.signedInContext(browser, who ? f[who] : null, { reducedMotion: "reduce" }); ctxs[who ?? "visitor"] = { c, p: await c.newPage() }; }
  return ctxs[who ?? "visitor"].p;
};
const generic = [];
const dupes = {};
const seenAt = new Set();
for (const s of list) {
  if (s.who === "viewer") continue;
  const page = await pageFor(s.who);
  await openScreen(page, s.url);
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
    const primaries = [...document.querySelectorAll('button[data-slot="button"], a[data-slot="button"]')].filter((b) => vis(b) && /\bbg-action\b/.test(b.className) && !b.closest('[role=dialog],[role=menu]')).map((b) => b.innerText.trim().slice(0, 30));
    const disabled = [...document.querySelectorAll("main button:disabled, main [aria-disabled=true]")].filter(vis).map((b) => {
      const ids = (b.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
      const reason = ids.map((id) => document.getElementById(id)?.innerText?.trim()).filter(Boolean).join(" ");
      return { text: (b.innerText || b.getAttribute("aria-label") || "").trim().slice(0, 30), reason: reason.slice(0, 80) };
    });
    const crumbs = [...document.querySelectorAll('nav[aria-label*="readcrumb" i] li, [data-slot="breadcrumb-item"]')].map((e) => e.innerText.trim()).filter(Boolean);
    return { title: document.title, primaries, disabled, crumbs, h1: document.querySelector("h1")?.innerText?.trim().slice(0, 60) ?? null };
  });
  ev.titles[s.name] = { title: info.title, h1: info.h1, crumbs: info.crumbs };
  ev.primaries[s.name] = info.primaries;
  if (info.disabled.length) ev.disabled[s.name] = info.disabled;
  if (/^boqlet$/i.test(info.title.trim()) || !info.title.trim()) generic.push(s.name);
  // A screen that only redirects (/app to the dashboard, /{org}/settings to General, /session-conflict to the
  // sign-in page for a visitor) is the screen it lands on: counted once (corrected with BUG-103).
  const landed = new URL(page.url()).pathname + new URL(page.url()).search.replace(/([?&])returnTo=[^&]*/, "$1").replace(/[?&]$/, "");
  if (!seenAt.has(landed)) (dupes[info.title] ??= []).push(s.name);
  seenAt.add(landed);
}
for (const c of Object.values(ctxs)) await c.c.close();
await browser.close();
// Expected-generic pages: none (C-47). A not-found page may be generic.
const genericApp = generic.filter((n) => !["not-found", "unknown-route", "invite-bad"].includes(n));
t.ok(genericApp.length === 0, "every page has a specific title (not just \"boqlet\")", genericApp);
const shared = Object.entries(dupes).filter(([title, names]) => names.length > 1 && !names.every((n) => n.startsWith("boq-")) && !/^boqlet$/i.test(title)).map(([title, names]) => `${title}: ${names.join(",")}`);
t.ok(shared.length === 0, "different screens have different titles (BoQ tabs aside)", shared.slice(0, 10));
const many = Object.entries(ev.primaries).filter(([, p]) => p.length > 1).map(([n, p]) => `${n}: ${p.join(" | ")}`);
t.ok(many.length === 0, "at most one primary button per screen (C-53)", many);
const noReason = Object.entries(ev.disabled).flatMap(([n, ds]) => ds.filter((d) => !d.reason).map((d) => `${n}: "${d.text}"`));
t.ok(noReason.length === 0, "every disabled action says why (its description: text beside it, or its hint, C-52, D318)", noReason.slice(0, 15));
const preset = ev.titles["library-preset"];
t.ok(preset?.crumbs?.length >= 2, "the library preset page has breadcrumbs", preset);
console.log("titles:", JSON.stringify(Object.fromEntries(Object.entries(ev.titles).map(([k, v]) => [k, v.title]))).slice(0, 4000));
await qa.evidence("QA-S-194-theme-titles", ev);
process.exit(t.done() === "pass" ? 0 : 1);
