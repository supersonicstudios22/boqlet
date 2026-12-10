// Screenshots of every signed-in page, both themes, 1440 and 390 px, for the Technical UI rework.
// Usage (from the repo root, with `npm run local:demo` running and the account a platform admin):
//   node docs/design/rework/capture.mjs <before|after> <email> <password> [only-name-substring]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../../apps/app/package.json"));
const { chromium } = require("@playwright/test");

const [phase, email, password, only] = process.argv.slice(2);
if (!phase || !email || !password) throw new Error("usage: capture.mjs <before|after> <email> <password> [filter]");
const APP = process.env.APP ?? "http://localhost:3000";
const out = process.env.OUT ?? path.join(here, phase);
const WIDTHS = (process.env.WIDTHS ?? "1440,390").split(",").map(Number);
const THEMES = (process.env.THEMES ?? "light,dark").split(",");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const page = await ctx.newPage();

// Sign in through the form, skip the splash.
await page.goto(`${APP}/sign-in`, { waitUntil: "domcontentloaded" });
await page.waitForSelector('html[data-hydrated="true"]', { timeout: 120_000 });
await page.locator('input[name="email"]').fill(email);
await page.locator('input[name="password"]').fill(password);
await page.locator('button[type="submit"]').click();
// The account is open elsewhere (an earlier run): the form asks to end that session; the same button does.
const question = page.getByTestId("takeover-question");
await Promise.race([
  question.waitFor({ timeout: 60_000 }).then(() => page.locator('button[type="submit"]').click()),
  page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 60_000 }),
]).catch(() => {});
await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 120_000 });
const splash = page.getByTestId("splash");
if (await splash.isVisible().catch(() => false)) await splash.click().catch(() => {});

const api = async (p) => {
  const res = await page.request.get(`${APP}/api/v1${p}`);
  if (!res.ok()) throw new Error(`GET ${p} → ${res.status()}`);
  return res.json();
};
const me = await api("/me");
const membership = me.memberships[0];
const orgId = membership.org?.id ?? membership.id ?? membership.orgId;
const slug = membership.org?.slug ?? membership.slug;
const projects = await api(`/orgs/${orgId}/projects`);
const project = (projects.items ?? projects)[0];
const boqs = await api(`/projects/${project.id}/boqs`);
const boq = (boqs.items ?? boqs)[0];
const models = await api(`/projects/${project.id}/models`);
const model = (models.items ?? models)[0];
const versions = await api(`/models/${model.id}/versions`);
const version = (versions.items ?? versions)[0];
const preset = async (kind) => ((await api(`/orgs/${orgId}/presets?kind=${kind}&layer=system`)).items ?? (await api(`/orgs/${orgId}/presets?kind=${kind}&layer=system`)))[0]?.id;

const o = `/${slug}`;
const p = `${o}/projects/${project.id}`;
const b = `${p}/boqs/${boq.id}`;
const screens = [
  ["dashboard", o],
  ["projects", `${o}/projects`],
  ["project-new", `${o}/projects/new`],
  ["team", `${o}/team`],
  ["project-overview", p],
  ["models", `${p}/models`],
  ["model", `${p}/models/${model.id}`],
  ["model-version", `${p}/models/${model.id}/versions/${version.id}`],
  ["boqs", `${p}/boqs`],
  ["boq-sheet", b, "sheet-line"],
  // The sheet with a line selected: the line's detail under the model (P64).
  ["boq-sheet-line", b, "sheet-line", '[data-testid="sheet-line"][data-source="derived"]'],
  ...["questions", "viewer", "changes", "log", "setup", "exports", "versions"].map((t) => [`boq-${t}`, `${b}?tab=${t}`]),
  ["decisions", `${p}/decisions`],
  ["project-library", `${p}/library`],
  ["project-settings", `${p}/settings`],
  ["project-activity", `${p}/activity`],
  ["library", `${o}/library`],
  ["library-answers", `${o}/library/answers`],
  ["library-new", `${o}/library/rule_set/new`],
  ["lib-rule-set", `${o}/library/rule_set/${await preset("rule_set")}`],
  ["lib-classification", `${o}/library/classification/${await preset("classification")}`],
  ["lib-dictionary", `${o}/library/dictionary/${await preset("dictionary")}`],
  ...["general", "members", "billing", "usage", "audit", "sso", "shares"].map((s) => [`settings-${s}`, `${o}/settings/${s}`]),
  ["setup", `${o}/setup`],
  ["account", "/account"],
  ["notifications", "/notifications"],
  ["help", "/help"],
  ["help-measuring", "/help/measuring"],
  ["help-contact", "/help/contact"],
  ["not-found", `${o}/projects/00000000-0000-0000-0000-000000000000`],
  ...["", "/funnel", "/orgs", "/users", "/support", "/announcements", "/plans", "/plans/new", "/settings", "/health"].map((s) => [`admin${s.replace(/\//g, "-") || "-overview"}`, `/admin${s}`]),
  ["admin-org", `/admin/orgs/${orgId}`],
];

const failures = [];
for (const theme of THEMES) {
  await page.evaluate((t) => localStorage.setItem("boqlet-theme", t), theme);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const [name, url, ready, click] of screens) {
      if (only && !name.includes(only)) continue;
      const file = path.join(out, `${name}.${theme}.${width}.png`);
      try {
        await page.goto(`${APP}${url}`, { waitUntil: "domcontentloaded" });
        await page.locator("h1, main").first().waitFor({ timeout: 60_000 });
        if (ready) await page.getByTestId(ready).first().waitFor({ timeout: 90_000 });
        if (click) await page.locator(click).first().click();
        await page.locator('[aria-busy="true"]').first().waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
        await page.waitForTimeout(800);
        await page.mouse.move(0, 0);
        await page.screenshot({ path: file, fullPage: true });
        console.log("ok", path.basename(file));
      } catch (e) {
        failures.push(`${name} ${theme} ${width}: ${e.message.split("\n")[0]}`);
        await page.screenshot({ path: file, fullPage: true }).catch(() => {});
        console.log("FAIL", path.basename(file));
      }
    }
  }
}
await browser.close();
if (failures.length) console.log(failures.join("\n"));
