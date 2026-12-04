import { expect, test, type Locator, type Page } from "./fixtures";
import { PASSWORD, apiAs, createOrg, hydrated, invitationToken, newEmail, newPerson, resetAuthLimits, skipSplash, useSession, waitFor } from "./helpers";

/**
 * Smoke against Java: live co-editing (F06 §14, criterion 10) through Java's realtime stream. An
 * invited colleague sets up their account from the invitation (native sign-up), joins, and both
 * open the sample BoQ: each sees the other, and an edit in one browser appears in the other. Before the colleague
 * is added to the project: the member empty states (review C-32, G-017; tag `@g017-member-empty`).
 */

test.describe.configure({ timeout: 360_000 });

const lineAt = (page: Page, key: string) => page.locator(`[data-testid="sheet-line"][data-key=${JSON.stringify(key)}]`);
const cell = (line: Locator, column: string) => line.locator(`[data-column="${column}"]`);

test("F06-AC10: an invited colleague joins; two browsers on one BoQ see each other, and an edit in one shows in the other within seconds @g017-member-empty", async ({ page, browser }) => {
  const owner = await newPerson("Olga Owner");
  const org = await createOrg(owner, "Live Firm");
  const project = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  const email = newEmail("colleague");
  // Review C-32 (G-017): only owners, admins and project leads create projects here.
  await apiAs(owner, "PATCH", `/orgs/${org.id}`, { settings: { projectCreation: "leads_and_admins" } });
  await apiAs(owner, "POST", `/orgs/${org.id}/invitations`, { email, role: "member" });
  const token = await invitationToken(email);

  // The colleague: from the invitation to an account, signed in, joined.
  const other = await browser.newContext();
  const page2 = await other.newPage();
  await page2.goto(`/invite/${token}`);
  await expect(page2.getByTestId("invitation")).toContainText("Join Live Firm");
  // Review C-31: an address without an account joins in one screen: name, password, done.
  await expect(page2.getByTestId("invitation")).toContainText("Olga Owner invited");
  await hydrated(page2);
  await page2.getByTestId("join-name").fill("Carl Colleague");
  await page2.getByTestId("join-password").fill(PASSWORD);
  await page2.getByTestId("accept-terms").check();
  await resetAuthLimits();
  await page2.getByTestId("join-submit").click();
  await expect(page2).toHaveURL(new RegExp(`/${org.slug}$`));
  await skipSplash(page2);

  // Review C-32 (G-017): on no project yet, the colleague is told whom to ask, by name, never shown the owner's
  // "Create your first project"; and as one who may not create projects, no "New project" on the Projects page either.
  // Soft, so a failure here still shows the Projects page's.
  await expect.soft(page2.getByTestId("not-added-yet")).toContainText("Ask Olga Owner to add you");
  await expect.soft(page2.getByTestId("empty-dashboard")).toHaveCount(0);
  await expect.soft(page2.getByText(/Create your first project|New project/)).toHaveCount(0);
  await page2.goto(`/${org.slug}/projects`);
  const empty = page2.getByTestId("projects-empty");
  await expect.soft(empty).toHaveAttribute("data-variant", "member");
  await expect.soft(empty).toContainText("ask an owner or admin of Live Firm");
  await expect.soft(page2.getByText(/New project/)).toHaveCount(0);

  const members = await apiAs<{ user: { id: string; email: string } }[]>(owner, "GET", `/orgs/${org.id}/members`);
  const colleague = members.find((m) => m.user.email === email)!.user;
  await apiAs(owner, "POST", `/projects/${project.id}/members`, { userId: colleague.id, role: "estimator" });
  const boq = await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<{ id: string; currentRevision: { currentRun?: { status: string } } }[]>(owner, "GET", `/projects/${project.id}/boqs`);
    const status = boqs[0]?.currentRevision.currentRun?.status;
    return status === "complete" || status === "needs_input" ? boqs[0] : undefined;
  });
  const url = `/${org.slug}/projects/${project.id}/boqs/${boq.id}`;

  await useSession(page.context(), owner);
  await page.goto(url);
  await page2.goto(url);
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-editable", "true");
  await expect(page2.getByTestId("sheet")).toHaveAttribute("data-editable", "true");

  // Presence: each sees the other.
  await expect(page.locator('[data-testid="presence-user"][data-name="Carl Colleague"]')).toBeVisible();
  await expect(page2.locator('[data-testid="presence-user"][data-name="Olga Owner"]')).toBeVisible();

  // The owner edits a quantity: the colleague's sheet shows it without a reload.
  const key = (await page.locator('[data-testid="sheet-line"][data-source="measured"]').first().getAttribute("data-key"))!;
  await lineAt(page, key).click();
  await cell(lineAt(page, key), "quantity").dblclick();
  await page.getByTestId("cell-editor").fill("123.5");
  await page.getByTestId("cell-editor").press("Enter");
  await page.getByTestId("reason-input").fill("Measured on site");
  await page.getByTestId("reason-confirm").click();
  await expect(cell(lineAt(page, key), "quantity")).toHaveText("123.5");
  const shownAt = Date.now();
  await expect(cell(lineAt(page2, key), "quantity")).toHaveText("123.5", { timeout: 5_000 });
  expect(Date.now() - shownAt).toBeLessThan(5_000);

  // The colleague leaves: the owner no longer sees them.
  await page2.goto(`/${org.slug}/projects/${project.id}`);
  await expect(page.locator('[data-testid="presence-user"][data-name="Carl Colleague"]')).toHaveCount(0, { timeout: 15_000 });
  await other.close();
});
