// Screenshots of every signed-out page, 1440 and 390 px, in three conditions, for the marketing restyle (P66):
//   os-light  — the OS in light mode, no saved theme
//   os-dark   — the OS in dark mode, no saved theme
//   app-dark  — the OS in light mode, the app's theme toggle saved as dark (localStorage "boqlet-theme")
// Usage (from the repo root, with the local stack running: `npm run local:demo` or `npm run dev:app`):
//   node docs/design/marketing/capture.mjs <before|after> [only-name-substring]
// Signed out throughout (a fresh browser context per condition). The set-password page needs a real sign-up link:
// SIGN_UP_LINK=/sign-up?token=… (from `npm run local:user -- <throwaway email>`), else one asked for on the
// form and read from the local MailHog (MAILHOG, default http://localhost:8025; only when public sign-up is open).
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../../apps/app/package.json"));
const { chromium } = require("@playwright/test");

const [phase, only] = process.argv.slice(2);
if (!phase) throw new Error("usage: capture.mjs <before|after> [filter]");
const APP = process.env.APP ?? "http://localhost:3000";
const MAILHOG = process.env.MAILHOG ?? "http://localhost:8025";
const out = process.env.OUT ?? path.join(here, phase);
const WIDTHS = (process.env.WIDTHS ?? "1440,390").split(",").map(Number);
const CONDITIONS = (process.env.CONDITIONS ?? "os-light,os-dark,app-dark").split(",");
mkdirSync(out, { recursive: true });

const FAKE = "x".repeat(43); // the shape of a real token, matching nothing
const stamp = Date.now();

/** A real sign-up link (the set-password form): ask for one, read it from MailHog. */
async function signUpLink(page) {
  const email = `marketing-shots+${stamp}@example.test`;
  await page.goto(`${APP}/sign-up`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('html[data-hydrated="true"]', { timeout: 120_000 });
  await page.waitForTimeout(3_500); // the form's minimum open time (P57)
  await page.getByTestId("link-email-input").fill(email);
  await page.getByTestId("link-submit").click();
  await page.getByTestId("link-sent").waitFor({ timeout: 30_000 });
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAILHOG}/api/v2/search?kind=to&query=${encodeURIComponent(email)}`);
    const { items } = await res.json();
    if (items?.length) {
      const raw = items[0].Content.Body.replace(/=\r?\n/g, "").replace(/=3D/g, "=");
      const m = /\/sign-up\?token=([A-Za-z0-9_-]+)/.exec(raw);
      if (m) return `/sign-up?token=${m[1]}`;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

// [name, url, action?] — action runs after load, to reach a state (an inline error, a sent message).
const screens = [
  ["landing", "/"],
  ["sign-in", "/sign-in"],
  ["sign-in-error", "/sign-in", async (page) => {
    await page.locator('input[name="email"]').fill("nobody@example.test");
    await page.locator('input[name="password"]').fill("wrong-password-1");
    await page.locator('button[type="submit"]').click();
    await page.locator('[role="alert"]').first().waitFor({ timeout: 20_000 });
  }],
  ["sign-in-email-invalid", "/sign-in", async (page) => {
    await page.locator('input[name="email"]').fill("not-an-email");
    await page.locator('button[type="submit"]').click();
    await page.locator('[role="alert"]').first().waitFor({ timeout: 10_000 });
  }],
  ["sign-up", "/sign-up"],
  ["sign-up-sent", "/sign-up", async (page) => {
    await page.waitForTimeout(3_500);
    await page.getByTestId("link-email-input").fill(`marketing-shots+${stamp}-sent@example.test`);
    await page.getByTestId("link-submit").click();
    await page.getByTestId("link-sent").waitFor({ timeout: 30_000 });
  }],
  ["set-password", "SIGN_UP_LINK"],
  ["set-password-stale", `/sign-up?token=${FAKE}`],
  ["reset-password", "/reset-password"],
  ["reset-sent", "/reset-password", async (page) => {
    await page.getByTestId("link-email-input").fill("nobody@example.test");
    await page.getByTestId("link-submit").click();
    await page.getByTestId("link-sent").waitFor({ timeout: 30_000 });
  }],
  ["invite-invalid", `/invite/${FAKE}`],
  ["session-conflict", "/session-conflict"],
  ["sso-callback", "/sso/callback"],
  ["share-invalid", `/s/${FAKE}`],
  ["privacy", "/privacy"],
  ["terms", "/terms"],
  ["not-found", "/no-such-page"],
];

const browser = await chromium.launch();
const failures = [];
let link = process.env.SIGN_UP_LINK ?? null;
for (const condition of CONDITIONS) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: condition === "os-dark" ? "dark" : "light",
    // The final state of every animation: the screenshots compare looks, not frames.
    reducedMotion: "reduce",
  });
  if (condition === "app-dark") await ctx.addInitScript(() => localStorage.setItem("boqlet-theme", "dark"));
  // A second dev server on another port (ORIGIN=http://localhost:3000): the backend allows one origin, so the
  // API calls carry that one.
  if (process.env.ORIGIN)
    // Writes are sent from here, not the browser: a browser sets the Origin itself, whatever a route says. Reads
    // (event streams among them) go as they are.
    await ctx.route("**/api/v1/**", async (route) =>
      route.request().method() === "GET"
        ? route.continue()
        : route.fulfill({ response: await route.fetch({ headers: { ...route.request().headers(), origin: process.env.ORIGIN } }) }),
    );
  const page = await ctx.newPage();
  if (!link && (!only || "set-password".includes(only))) link = await signUpLink(page).catch(() => null);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const [name, target, action] of screens) {
      if (only && !name.includes(only)) continue;
      const url = target === "SIGN_UP_LINK" ? link : target;
      const file = path.join(out, `${name}.${condition}.${width}.png`);
      if (!url) {
        failures.push(`${name} ${condition} ${width}: no sign-up link from MailHog`);
        continue;
      }
      try {
        await page.goto(`${APP}${url}`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('html[data-hydrated="true"]', { timeout: 120_000 });
        await page.locator("h1, main").first().waitFor({ timeout: 60_000 });
        if (action) await action(page);
        await page.locator('[aria-busy="true"]').first().waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
        await page.waitForTimeout(800);
        await page.mouse.move(0, 0);
        await page.screenshot({ path: file, fullPage: true });
        console.log("ok", path.basename(file));
      } catch (e) {
        failures.push(`${name} ${condition} ${width}: ${e.message.split("\n")[0]}`);
        await page.screenshot({ path: file, fullPage: true }).catch(() => {});
        console.log("FAIL", path.basename(file));
      }
    }
  }
  await ctx.close();
}
await browser.close();
if (failures.length) console.log(failures.join("\n"));

// The three conditions must look the same (P66): compare each screen's files byte for byte, per width.
if (CONDITIONS.length > 1) {
  const differ = [];
  for (const [name] of screens)
    for (const width of WIDTHS) {
      const files = CONDITIONS.map((c) => path.join(out, `${name}.${c}.${width}.png`)).filter((f) => existsSync(f));
      const first = files[0] && readFileSync(files[0]);
      for (const f of files.slice(1)) if (!first.equals(readFileSync(f))) differ.push(path.basename(f));
    }
  console.log(differ.length ? `DIFFER from ${CONDITIONS[0]}:\n${differ.join("\n")}` : `identical across ${CONDITIONS.join(", ")}`);
}
