import { expect, test } from "./fixtures";
import { APP, PASSWORD, createOrg, cspViolations, hydrated, newAccount, newPerson, resetAuthLimits, setPublicSignUp, signInWithForm, useSession } from "./helpers";

/** P58: the public landing page at `/{lang}` (`/` sends a visitor there), and signed-in visitors going straight to the app (`/app`). */

test.afterAll(async () => {
  await setPublicSignUp(false);
});

test("P58: signed out, / sends to the landing page in the browser's language, with Sign in, and its links lead on", async ({ page }) => {
  const violations = await cspViolations(page.context());
  await page.goto("/");
  await hydrated(page);
  await expect(page).toHaveURL(new RegExp(`^${APP}/en$`));
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bills of quantities from IFC models. Every number shows its work.");
  await expect(page.getByRole("table", { name: "Sample bill of quantities lines" })).toBeVisible();
  // One primary action per screen (P55): the header offers only "Sign in" (review L-07).
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Request access" })).toHaveCount(0);
  // The sample sheet scrolls sideways on a phone, so the keyboard can reach it (review L-08).
  await expect(page.getByRole("region", { name: "Sample bill of quantities lines" })).toHaveAttribute("tabindex", "0");
  // G-045: the canonical URL and a shared image that loads (the origin is BOQLET_APP_URL; in development the local app).
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^https?:\/\/[^/]+\/en$/);
  await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute("href", /\/en$/);
  const image = new URL((await page.locator('meta[property="og:image"]').getAttribute("content"))!);
  expect(image.pathname).toBe("/en/og-image.png");
  const served = await page.request.get(image.pathname + image.search);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");
  await page.getByTestId("landing-sign-in").click();
  await expect(page).toHaveURL(/\/sign-in$/);
  expect(violations).toEqual([]);
});

test("P66: signed-out pages stay light with the OS in dark mode and the saved theme dark, and offer no theme switch", async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: "dark" });
  await context.addInitScript(() => localStorage.setItem("boqlet-theme", "dark"));
  const page = await context.newPage();
  for (const path of ["/en", "/sign-in", "/en/privacy"]) {
    await page.goto(path);
    await hydrated(page);
    await expect(page.locator("html"), path).not.toHaveClass(/\bdark\b/);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), path).toBe("light");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), path).toMatch(/rgb\(255, 255, 255\)|rgb\(246, 246, 247\)/);
    await expect(page.getByTestId("theme-switch"), path).toHaveCount(0);
  }
  // The saved choice is kept for the app.
  expect(await page.evaluate(() => localStorage.getItem("boqlet-theme"))).toBe("dark");
  await context.close();
});

test("P66: signed-out pages look the same, pixel for pixel, with the OS light, the OS dark and the saved theme dark", async ({ browser }) => {
  const shots = new Map<string, Buffer[]>();
  for (const [scheme, saved] of [["light", null], ["dark", null], ["light", "dark"]] as const) {
    const context = await browser.newContext({ colorScheme: scheme, reducedMotion: "reduce", viewport: { width: 1280, height: 800 } });
    if (saved) await context.addInitScript((theme) => localStorage.setItem("boqlet-theme", theme), saved);
    const page = await context.newPage();
    for (const path of ["/en", "/sign-in", "/reset-password", "/en/terms"]) {
      await page.goto(path);
      await hydrated(page);
      // The legal text and the support address arrive after load: shoot the settled page.
      await page.waitForLoadState("networkidle");
      await page.mouse.move(0, 0);
      shots.set(path, [...(shots.get(path) ?? []), await page.screenshot()]);
    }
    await context.close();
  }
  for (const [path, [first, ...rest]] of shots) for (const shot of rest) expect(shot.equals(first!), path).toBe(true);
});

test("review L-01: the closing action follows public sign-up: invitation and Sign in while closed, Create an account while open", async ({ page }) => {
  await setPublicSignUp(false);
  await page.goto("/");
  await hydrated(page);
  await expect(page.getByTestId("landing-access-body")).toContainText("by invitation");
  await expect(page.getByTestId("landing-access")).toHaveText("Sign in");
  await page.getByTestId("landing-access").click();
  await expect(page).toHaveURL(/\/sign-in$/);

  await setPublicSignUp(true);
  await page.goto("/");
  await hydrated(page);
  await expect(page.getByTestId("landing-access")).toHaveText("Create an account");
  await expect(page.getByTestId("landing-access-body")).toContainText("sign-up is open");
  await page.getByTestId("landing-access").click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await setPublicSignUp(false);
});

test("P58, P62: signed in, / opens the app: the server sends a browser with the hint; without it the app finds the session", async ({ page }) => {
  const person = await newPerson("Landing Visitor");
  const org = await createOrg(person, "Landing Firm");

  // A session but no hint (not opened by a sign-in in this browser): the landing page asks nobody (P62) and
  // stays; the app asks, finds the session and sets the hint.
  const asked: string[] = [];
  // The app asks for the session at `/auth/session` (QA BUG-117, C127); `/sessions/current` was asked before.
  page.on("request", (r) => void (/\/api\/v1\/(auth\/session|sessions\/current)(\?|$)/.test(r.url()) && asked.push(r.url())));
  await useSession(page.context(), person, { hint: false });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bills of quantities from IFC models. Every number shows its work.");
  await hydrated(page);
  expect(asked).toEqual([]);
  await page.goto("/app");
  await expect(page).toHaveURL(new RegExp(`/${org.slug}$`));
  expect((await page.context().cookies()).some((c) => c.name === "boqlet-signed-in")).toBe(true);

  // With the hint, the server redirects before anything of the landing page is sent.
  const response = await page.request.get("/", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers()["location"]).toBe("/app");
});

test("P58: a sign-in without a returnTo opens the app, and a session that has ended clears the hint so / is the landing page again", async ({ page }) => {
  // An account with no open session (a `newPerson` has one, and the form would ask to take it over) and no org yet.
  const person = await newAccount("Hint Clearer");
  await page.goto("/sign-in");
  await signInWithForm(page, person.email, { landing: /\/onboarding$/ });
  expect((await page.context().cookies()).some((c) => c.name === "boqlet-signed-in")).toBe(true);

  await page.context().clearCookies({ name: "boqlet_session" });
  await page.goto("/app");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp/);
  await hydrated(page);
  await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === "boqlet-signed-in")).toBe(false);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bills of quantities from IFC models. Every number shows its work.");
});

test("P56, P65: after a sign-in the logo's fold plays once over the app and gives way by itself; a reload doesn't play it again", async ({ page }) => {
  const person = await newAccount("Splash Watcher");
  await resetAuthLimits();
  await page.goto("/sign-in");
  await hydrated(page);
  await page.locator('input[name="email"]').fill(person.email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();

  // 2.6 s (the wordmark holds, folds into the mark in 1.2 s, the mark holds), then a 0.3 s fade; nobody clicks.
  const splash = page.getByTestId("splash");
  await expect(splash).toBeVisible();
  const shown = Date.now();
  await expect(splash).toHaveCount(0, { timeout: 10_000 });
  expect(Date.now() - shown).toBeGreaterThan(2_000);

  await page.reload();
  await hydrated(page);
  await expect(splash).toHaveCount(0);
});
