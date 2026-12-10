import { expect, test } from "./fixtures";
import { createOrg, makePlatformAdmin, newPerson, useSession } from "./helpers";

/**
 * Review WP-D4 (F14) in the browser, tag `@d4-billing` for `BOQLET_BROWSER_SMOKE_FILTER`: with the stub payment
 * provider a plan is requested (D-15, D-19), the request stays on the billing page and reaches the admin console.
 */
test.describe.configure({ timeout: 300_000 });

test("D-15, D-19, E-25: an owner requests a plan with a message; the platform admin sees it on the overview and the org page and closes it with a reason @d4-billing @e25-close", async ({ page }) => {
  const owner = await newPerson("Rhea Request");
  const org = await createOrg(owner, "Request Firm");
  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}/settings/billing`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("billing-settings")).toBeVisible({ timeout: 60_000 });
  // The stub has no portal and no checkout page: no "Manage billing", and each other plan is requested.
  await expect(page.getByTestId("billing-portal")).toHaveCount(0);
  const team = page.locator('[data-testid="plan-card"][data-plan="team"]');
  await team.getByTestId("choose-plan").click();
  await page.getByTestId("request-plan-message").fill("Five estimators from January.");
  await page.getByTestId("request-plan-submit").click();
  await expect(page.getByTestId("plan-requested")).toHaveAttribute("data-plan", "team", { timeout: 30_000 });
  await expect(team.getByTestId("choose-plan")).toBeDisabled();

  const admin = await newPerson("Otto Operator");
  await makePlatformAdmin(admin.id);
  await useSession(page.context(), admin);
  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  const row = page.getByTestId("admin-plan-requests-table").getByTestId("plan-request").filter({ hasText: "Request Firm" });
  await expect(row).toContainText("Five estimators from January.", { timeout: 60_000 });
  await row.getByRole("link", { name: "Request Firm" }).click();
  const request = page.getByTestId("admin-org-plan-requests-table").getByTestId("plan-request");
  await expect(request).toHaveAttribute("data-open", "true", { timeout: 60_000 });

  // Review E-25 (`@e25-close`): the operator closes it with a reason; the owner sees why and can ask again.
  const reason = "We set Team plans up after a call; book one on our site.";
  await request.getByTestId("plan-request-close").click();
  const dialog = page.locator('[data-testid$="-dialog"]').filter({ has: page.locator('input[data-testid$="-reason"]') });
  await dialog.locator('input[data-testid$="-reason"]').fill(reason);
  await dialog.locator('button[data-testid$="-submit"]').click();
  await expect(request).toHaveAttribute("data-open", "false", { timeout: 30_000 });
  await expect(request.getByTestId("plan-request-status")).toContainText(reason);

  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}/settings/billing`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("plan-request-closed-reason")).toHaveText(reason, { timeout: 60_000 });
  await expect(page.getByTestId("plan-requested")).toHaveCount(0);
  await expect(team.getByTestId("choose-plan")).toBeEnabled();
});
