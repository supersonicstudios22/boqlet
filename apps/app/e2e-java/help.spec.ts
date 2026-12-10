import { expect, test } from "./fixtures";
import { apiAs, createOrg, makePlatformAdmin, newPerson, unique, useSession } from "./helpers";

/**
 * Smoke against Java: in-product help (review D-11, G-023), tag `@d11-help` for `BOQLET_BROWSER_SMOKE_FILTER`. The
 * Help menu in the top bar (Guide, How boqlet measures, Contact support), the guide's support line with the
 * platform's support address, and that address under a failed plan change ("contact us" says where).
 */

test.describe.configure({ timeout: 300_000 });

test("D-11: the Help menu leads to the guide, How boqlet measures and the support form; the support address is under the guide and a failed plan change @d11-help", async ({ page }) => {
  // The platform's support address (Admin → Settings), put back afterwards: other tests read it.
  const admin = await newPerson("Hal Helpdesk");
  await makePlatformAdmin(admin.id);
  const before = (await apiAs<{ supportEmail?: string | null }>(admin, "GET", "/admin/settings")).supportEmail ?? "";
  const support = `${unique("support")}@example.test`;
  await apiAs(admin, "PUT", "/admin/settings", { supportEmail: support, reason: "G-023 smoke" });
  try {
    const owner = await newPerson("Hana Help");
    const org = await createOrg(owner, "Help Firm");
    await useSession(page.context(), owner);
    await page.goto(`/${org.slug}`, { waitUntil: "domcontentloaded" });

    // The menu and its three items; Contact support says which page the person came from.
    const menu = page.getByTestId("help-menu");
    await expect(menu).toBeVisible({ timeout: 60_000 });
    await menu.click();
    await expect(page.getByTestId("help-measuring")).toBeVisible();
    await expect(page.getByTestId("help-contact")).toHaveAttribute("href", `/help/contact?from=${encodeURIComponent(`/${org.slug}`)}`);
    await page.getByTestId("help-guide").click();
    await expect(page).toHaveURL(/\/help$/);
    // The page itself (`main`): the menu's items carry the same test ids.
    await expect(page.locator('main[data-testid="help-guide"]')).toBeVisible();
    await expect(page.getByTestId("help-section-support")).toBeVisible();
    // The support line is a mailto link to the platform's address.
    await expect(page.getByTestId("support-line").getByRole("link", { name: support })).toHaveAttribute("href", `mailto:${support}`);

    await page.getByTestId("help-menu").click();
    await page.getByTestId("help-measuring").click();
    await expect(page).toHaveURL(/\/help\/measuring$/);
    await expect(page.locator('main[data-testid="help-measuring"]')).toBeVisible();

    await page.getByTestId("help-menu").click();
    await page.getByTestId("help-contact").click();
    await expect(page).toHaveURL(/\/help\/contact\?from=%2Fhelp%2Fmeasuring$/);
    await expect(page.getByTestId("help-contact-page")).toBeVisible();

    // A plan change that fails: the error, and under it where to write.
    await page.route(`**/api/v1/orgs/${org.id}/billing/checkout`, (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "billing_unavailable", message: "" }) }),
    );
    await page.goto(`/${org.slug}/settings/billing`, { waitUntil: "domcontentloaded" });
    const billing = page.getByTestId("billing-settings");
    await expect(billing).toBeVisible({ timeout: 60_000 });
    await billing.locator('[data-testid="plan-card"][data-plan="team"]').getByTestId("choose-plan").click();
    await page.getByTestId("request-plan-message").fill("From January.");
    await page.getByTestId("request-plan-submit").click();
    await page.keyboard.press("Escape");
    await expect(billing.getByRole("alert")).toBeVisible();
    await expect(billing.getByTestId("support-line").getByRole("link", { name: support })).toHaveAttribute("href", `mailto:${support}`);
  } finally {
    await apiAs(admin, "PUT", "/admin/settings", { supportEmail: before, reason: "G-023 smoke: put back" });
  }
});
