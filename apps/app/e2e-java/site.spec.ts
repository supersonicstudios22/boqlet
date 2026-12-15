import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./fixtures";
import { APP, hydrated } from "./helpers";

/**
 * P73: the public site at `/{lang}/…` (proxy.ts, src/lib/site-routing.ts, app/(marketing)/site/[lang]/): language
 * detection and the switcher, pricing from `GET /plans`, the contact form against `POST /contact`, the blog, the legal
 * pages and the IFC readiness check's switch. The UI language is English unless a test is about German.
 */

const SITE_COOKIE = "boqlet-site-locale";

/** Where a redirect leads, as a path (Next answers with an absolute URL). */
const pathOf = (location: string | undefined) => (location ? new URL(location, APP).pathname : null);

/** The app's server reads these at run time; the harness gives it the same environment as this process. */
const readinessCheckOn = process.env.BOQLET_READINESS_CHECK?.trim().toLowerCase() === "true";
const legalTextsLive = process.env.BOQLET_LEGAL_TEXTS?.trim().toLowerCase() === "live";

/** A blog post written in English and in German under a different slug, from `content/blog` (the posts the app serves). */
function translatedPost(): { en: string; de: string } {
  const dir = path.join(__dirname, "..", "content", "blog");
  const keys = (lang: string) =>
    new Map(
      readdirSync(path.join(dir, lang))
        .filter((f) => f.endsWith(".md"))
        .map((f) => {
          const key = /^key:\s*(\S+)\s*$/m.exec(readFileSync(path.join(dir, lang, f), "utf8"))?.[1];
          return [key ?? f.slice(0, -3), f.slice(0, -3)] as const;
        }),
    );
  const en = keys("en");
  const de = keys("de");
  for (const [key, slug] of en) {
    const german = de.get(key);
    if (german && german !== slug) return { en: slug, de: german };
  }
  throw new Error("No blog post is written in English and German under different slugs (content/blog).");
}

async function cookieValue(page: Page, name: string) {
  return (await page.context().cookies()).find((c) => c.name === name)?.value;
}

test("P73 @site: a path without a language redirects (307) by the switcher's cookie, then Accept-Language; /de is served as it is", async ({ page, browser }) => {
  const german = await page.request.get("/pricing", { maxRedirects: 0, headers: { "Accept-Language": "de-DE,de;q=0.9,en;q=0.5" } });
  expect(german.status()).toBe(307);
  expect(pathOf(german.headers()["location"])).toBe("/de/pricing");
  expect(german.headers()["vary"]).toMatch(/Accept-Language/i);

  // The switcher's choice wins over the browser's languages.
  await page.context().addCookies([{ name: SITE_COOKIE, value: "fr", url: APP }]);
  const french = await page.request.get("/pricing", { maxRedirects: 0, headers: { "Accept-Language": "de-DE,de;q=0.9" } });
  expect(french.status()).toBe(307);
  expect(pathOf(french.headers()["location"])).toBe("/fr/pricing");

  // A German browser lands on the German pricing page.
  const context = await browser.newContext({ locale: "de-DE" });
  const visitor = await context.newPage();
  await visitor.goto("/pricing");
  await expect(visitor).toHaveURL(new RegExp(`^${APP}/de/pricing$`));
  await expect(visitor.locator("html")).toHaveAttribute("lang", "de");
  await context.close();

  // `/de` itself is not redirected: it is the German landing page, and names the other languages.
  const direct = await page.request.get("/de", { maxRedirects: 0 });
  expect(direct.status()).toBe(200);
  await page.goto("/de");
  await expect(page).toHaveURL(new RegExp(`^${APP}/de$`));
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator('link[rel="alternate"][hreflang="de"]')).toHaveAttribute("href", /\/de$/);
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute("href", /\/en$/);
  await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute("href", /\/en$/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/de$/);
});

test("P73 @site: the language switcher keeps the page and remembers the choice for paths without a language", async ({ page }) => {
  await page.goto("/en/pricing");
  await hydrated(page);
  const banner = page.getByRole("banner");
  await banner.locator('details:has(a[hreflang="de"]) > summary').click();
  await banner.locator('a[hreflang="de"]').click();
  await expect(page).toHaveURL(new RegExp(`^${APP}/de/pricing$`));
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  expect(await cookieValue(page, SITE_COOKIE)).toBe("de");

  // The context's browser asks for English; the cookie decides.
  const again = await page.request.get("/pricing", { maxRedirects: 0 });
  expect(again.status()).toBe(307);
  expect(pathOf(again.headers()["location"])).toBe("/de/pricing");
});

test("P73 @site: pricing shows the plans with Studio highlighted, and the period switch changes the price shown", async ({ page }) => {
  await page.goto("/en/pricing");
  await expect(page.getByTestId("pricing-plans")).toBeVisible();
  const studio = page.getByTestId("pricing-plan-studio");
  await expect(studio).toBeVisible();
  await expect(page.getByTestId("pricing-recommended")).toHaveCount(1);
  await expect(studio.getByTestId("pricing-recommended")).toBeVisible();
  for (const id of ["free", "solo", "team", "enterprise"]) await expect(page.getByTestId(`pricing-plan-${id}`)).toBeVisible();

  // Annual first; the switch is two radios and CSS, so it works before (and without) JavaScript.
  const year = studio.getByTestId("pricing-price-year");
  const month = studio.getByTestId("pricing-price-month");
  await expect(year).toBeVisible();
  await expect(month).toBeHidden();
  const annual = await year.innerText();
  await page.locator('label[for="period-month"]').click();
  await expect(page.locator("#period-month")).toBeChecked();
  await expect(month).toBeVisible();
  await expect(year).toBeHidden();
  expect(await month.innerText()).not.toBe(annual);
  await page.locator('label[for="period-year"]').click();
  await expect(year).toBeVisible();
  await expect(month).toBeHidden();
});

test("P73 @site: the contact form preselects the topic from the link, shows field errors when empty and sends a valid message", async ({ page }) => {
  const posts: string[] = [];
  page.on("request", (r) => void (r.method() === "POST" && /\/api\/v1\/contact(\?|$)/.test(r.url()) && posts.push(r.url())));
  await page.goto("/en/contact?topic=pricing");
  await hydrated(page);
  // The form's own controls.
  const form = page.getByTestId("contact-form");
  await expect(form.getByTestId("contact-topic")).toHaveValue("pricing");

  // Empty: every required field says what is missing, and nothing is sent.
  await form.getByTestId("contact-send").click();
  for (const field of ["name", "email", "message", "consent"]) {
    await expect(form.getByTestId(`contact-${field}`)).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator(`#contact-${field}-error`)).toBeVisible();
  }
  await expect(form.getByTestId("contact-name")).toBeFocused();
  expect(posts).toEqual([]);

  await form.getByTestId("contact-name").fill("Site Visitor");
  await form.getByTestId("contact-email").fill(`site-${Date.now().toString(36)}@example.test`);
  await form.getByTestId("contact-message").fill("We would like to see a demo of measuring our IFC models.");
  await form.getByTestId("contact-consent").check();
  await expect(page.locator("#contact-name-error")).toHaveCount(0);
  // A person takes a few seconds; a form sent sooner after its token was issued is a bot's (FormTokens.MIN_FILL_MILLIS).
  await page.waitForTimeout(3_500);
  const answer = page.waitForResponse((r) => r.request().method() === "POST" && /\/api\/v1\/contact(\?|$)/.test(r.url()));
  await form.getByTestId("contact-send").click();
  expect((await answer).ok()).toBe(true);
  await expect(page.getByTestId("contact-sent")).toBeVisible();
  await expect(page.getByTestId("contact-error")).toHaveCount(0);
});

test("P73 @site: the blog lists posts and opens one; a post under another language's slug redirects (308) to its own", async ({ page }) => {
  await page.goto("/en/blog");
  const posts = page.getByTestId("blog-posts");
  await expect(posts.getByRole("listitem").first()).toBeVisible();
  const first = posts.getByRole("link").first();
  const href = await first.getAttribute("href");
  expect(href).toMatch(/^\/en\/blog\/[^/]+$/);
  await first.click();
  await expect(page).toHaveURL(new RegExp(`^${APP}${href}$`));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("article")).toBeVisible();

  const { en, de } = translatedPost();
  const moved = await page.request.get(`/de/blog/${en}`, { maxRedirects: 0 });
  expect(moved.status()).toBe(308);
  expect(pathOf(moved.headers()["location"])).toBe(`/de/blog/${de}`);
  await page.goto(`/de/blog/${en}`);
  await expect(page).toHaveURL(new RegExp(`^${APP}/de/blog/${de}$`));
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
});

test("P73 @site: the terms show the pending note or the published version, and are not indexed while the texts aren't live", async ({ page }) => {
  const response = await page.goto("/en/terms");
  expect(response?.status()).toBe(200);
  await expect(page.getByTestId("legal-terms")).toBeVisible();
  const robots = page.locator('meta[name="robots"]');
  if (legalTextsLive) {
    await expect(page.getByTestId("legal-pending")).toHaveCount(0);
    await expect(robots).not.toHaveAttribute("content", /noindex/);
  } else {
    await expect(page.getByTestId("legal-pending").or(page.getByTestId("legal-version"))).toBeVisible();
    await expect(robots).toHaveAttribute("content", /noindex/);
  }
});

test("P73 @site: the IFC readiness check exists only while it is switched on (BOQLET_READINESS_CHECK)", async ({ page }) => {
  const response = await page.goto("/en/ifc-check");
  if (readinessCheckOn) {
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("ifc-check")).toBeVisible();
  } else {
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId("ifc-check")).toHaveCount(0);
    // Nor do the site's links lead there.
    await page.goto("/en");
    await expect(page.locator('a[href="/en/ifc-check"]')).toHaveCount(0);
  }
});
