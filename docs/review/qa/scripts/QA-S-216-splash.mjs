// QA-S-216 · The sign-in splash (P60): signs in three times through the form in each browser, screenshots the
// splash, reads its composition (4–6 shapes, one per quarter, clear of the logo and each other, a dimension line over
// one), checks it ends by itself on the org, and with prefers-reduced-motion: reduce no animation; the sign-in
// poster shows the still logo; no console errors. Self-contained.
import { chromium, firefox, webkit } from "playwright";
import * as qa from "./lib/qa.mjs";

const t = qa.checks("QA-S-216");
const who = await qa.person("qa-ui-splash", "Sia Splash");
const org = await qa.createOrg(who, "QA UI Splash", "qa-ui-splash");
await qa.cancelSampleParse(who, org.id);
await qa.finishSetup(who, org.id);

const probe = () => {
  const splash = document.querySelector('[data-testid="splash"]');
  if (!splash) return null;
  const vw = window.innerWidth, vh = window.innerHeight;
  const logo = splash.querySelector('svg[role="img"][aria-label]')?.getBoundingClientRect();
  const pieces = [...splash.querySelectorAll('[data-testid="splash-shapes"] > div')].map((el) => {
    const r = el.getBoundingClientRect();
    return { kind: el.getAttribute("data-kind"), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), measured: !!el.querySelector("[class*=measure]") };
  });
  return {
    entrance: splash.querySelector('[data-testid="splash-shapes"]')?.getAttribute("data-entrance"),
    pieces,
    logo: logo ? { x: Math.round(logo.left), y: Math.round(logo.top), w: Math.round(logo.width), h: Math.round(logo.height) } : null,
    running: document.getAnimations().filter((a) => a.playState === "running").length,
    vw, vh,
  };
};
const overlap = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;

async function signInOnce(browser, name, i, opts = {}) {
  const ctx = await qa.signedInContext(browser, null, { viewport: { width: 1440, height: 900 }, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto(`${qa.APP}/sign-in`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("sign-in-email").waitFor();
  if (i === 0 && !opts.reducedMotion) {
    // The sign-in poster: the still logo (no animation on it).
    await page.waitForTimeout(800);
    // The poster's shapes rise and its dimension line draws; the logo (the large svg[role=img]) itself never animates.
    const posterAnimations = await page.evaluate(() => {
      const logos = [...document.querySelectorAll('svg[role="img"][aria-label]')];
      return { logos: logos.length, onLogo: document.getAnimations().filter((a) => logos.some((l) => l === a.effect?.target || l.contains(a.effect?.target))).length };
    });
    t.ok(posterAnimations.logos >= 1 && posterAnimations.onLogo === 0, `${name}: the sign-in poster's logo is still (no animation on it)`, posterAnimations);
    await qa.shot(page, `QA-S-216-${name}-poster`);
  }
  await page.getByTestId("sign-in-email").fill(who.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click();
  const takeover = page.getByTestId("takeover-question");
  const splash = page.getByTestId("splash");
  await Promise.race([splash.waitFor({ timeout: 30_000 }), takeover.waitFor({ timeout: 30_000 })]).catch(() => {});
  if (await takeover.isVisible().catch(() => false)) {
    await page.getByTestId("auth-submit").click();
    await splash.waitFor({ timeout: 30_000 }).catch(() => {});
  }
  const seenAt = Date.now();
  const comp = await page.evaluate(probe);
  if (comp && !opts.reducedMotion) { await page.waitForTimeout(1500); await qa.shot(page, `QA-S-216-${name}-splash-${i + 1}`); }
  // It ends by itself and leaves the app on the org.
  await splash.waitFor({ state: "detached", timeout: 15_000 }).catch(() => {});
  const goneAfter = Date.now() - seenAt;
  const stillThere = await splash.count();
  const url = page.url();
  // The 401 of /sessions/current (ORG-1) and the 409 of the takeover question (AUTH-1) are reported already.
  const problems = ctx.qa.problems().filter((p) => !(p.kind === "console" && /(401 \(Unauthorized\)|409 \(Conflict\))/.test(p.text)) && !/sessions\/current/.test(p.url));
  await ctx.close();
  return { comp, goneAfter, stillThere, url, problems };
}

const evidence = {};
for (const [name, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
  const browser = await type.launch();
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await signInOnce(browser, name, i));
  const comps = runs.map((r) => r.comp).filter(Boolean);
  t.ok(comps.length === 3, `${name}: the splash shows after each of three sign-ins`, comps.length);
  for (const [i, r] of runs.entries()) {
    const c = r.comp;
    if (!c) continue;
    const n = c.pieces.length;
    t.ok(n >= 4 && n <= 6, `${name} #${i + 1}: 4–6 shapes`, `${n} (${c.pieces.map((p) => p.kind).join(",")}; ${c.entrance})`);
    const quarters = c.pieces.map((p) => `${p.x + p.w / 2 < c.vw / 2 ? "L" : "R"}${p.y + p.h / 2 < c.vh / 2 ? "T" : "B"}`);
    t.ok(["LT", "RT", "LB", "RB"].every((q) => quarters.includes(q)), `${name} #${i + 1}: a shape in every quarter`, quarters.join(","));
    const onLogo = c.logo ? c.pieces.filter((p) => overlap(p, c.logo)).map((p) => p.kind) : [];
    t.ok(onLogo.length === 0, `${name} #${i + 1}: shapes clear of the logo`, onLogo);
    let clash = 0;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (overlap(c.pieces[a], c.pieces[b])) clash++;
    t.ok(clash === 0, `${name} #${i + 1}: shapes clear of each other`, clash);
    t.ok(c.pieces.filter((p) => p.measured).length <= 1, `${name} #${i + 1}: at most one dimension line`, c.pieces.filter((p) => p.measured).length);
    t.ok(r.stillThere === 0 && r.goneAfter < 8_000, `${name} #${i + 1}: the splash ends by itself`, `${r.goneAfter} ms`);
    t.ok(new URL(r.url).pathname === `/${org.slug}`, `${name} #${i + 1}: lands on the org`, new URL(r.url).pathname);
    t.ok(r.problems.length === 0, `${name} #${i + 1}: no console errors`, r.problems.slice(0, 3));
  }
  const sig = comps.map((c) => JSON.stringify(c.pieces.map((p) => [p.kind, p.x, p.y])));
  t.ok(new Set(sig).size === comps.length, `${name}: the shapes are laid out differently each time`);
  // Reduced motion: the still logo for 300 ms, then the app with no fade.
  const still = await signInOnce(browser, name, 0, { reducedMotion: "reduce" });
  t.ok(!still.comp || still.comp.running === 0, `${name}: reduced motion: no animation running on the splash`, still.comp?.running);
  t.ok(still.goneAfter < 2_000 && still.stillThere === 0, `${name}: reduced motion: the app shows at once`, `${still.goneAfter} ms`);
  t.ok(new URL(still.url).pathname === `/${org.slug}`, `${name}: reduced motion: lands on the org`, new URL(still.url).pathname);
  evidence[name] = { runs: runs.map((r) => ({ ...r.comp, goneAfter: r.goneAfter, url: r.url })), reduced: { ...still.comp, goneAfter: still.goneAfter } };
  // A reload doesn't play it again.
  const ctx = await qa.signedInContext(browser, await qa.signIn(who.email));
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${org.slug}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  t.ok((await page.getByTestId("splash").count()) === 0, `${name}: no splash on a plain visit or reload`);
  await ctx.close();
  await browser.close();
}
await qa.evidence("QA-S-216-splash", evidence);
process.exit(t.done() === "pass" ? 0 : 1);
