import { expect, test } from "./fixtures";
import { apiAs, createOrg, invitationToken, mailLinks, makePlatformAdmin, newEmail, newPerson, rawAs, setDefaultPlan, switchSession, unique, useSession, waitFor } from "./helpers";

/** Smoke against Java: invitations, plan limits, owners and several orgs (F01, F14). */

test("F01-AC2: an invitation opened by someone signed in with another email is refused", async ({ page }) => {
  const owner = await newPerson("Inviting Owner");
  const org = await createOrg(owner, "Mismatch Firm");
  const invited = newEmail("invited");
  await apiAs(owner, "POST", `/orgs/${org.id}/invitations`, { email: invited, role: "member" });
  const token = await invitationToken(invited);

  const stranger = await newPerson("Someone Else");
  await useSession(page.context(), stranger);
  await page.goto(`/invite/${token}`);
  await expect(page.getByTestId("invitation")).toContainText("Join Mismatch Firm");
  await expect(page.getByTestId("email-mismatch")).toBeVisible();
  await expect(page.getByTestId("accept-invitation")).toHaveCount(0);
  // Java refuses it too, and the invitation stays open for the invited person.
  const accept = await rawAs(stranger, "POST", `/invitations/${token}/accept`);
  expect(accept).toMatchObject({ status: 409, body: { code: "email_mismatch" } });
  expect((await apiAs<{ status: string }>(stranger, "GET", `/invitations/${token}`)).status).toBe("pending");
});

test("F01-AC3: with the plan's seats full the invite is closed with the reason, and the API refuses one (402 seats)", async ({ page }) => {
  const owner = await newPerson("Free Owner");
  // Two seats: the owner and one pending invitation (Free alone has one, P57).
  const org = await createOrg(owner, "Free Firm", { seats: 2 });
  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}/settings/members`);
  await page.getByTestId("invite-email").fill(newEmail("one"));
  await page.getByTestId("invite-submit").click();
  await expect(page.getByTestId("invitations-table")).toBeVisible();
  // QA BUG-016: the quota beside the invite follows the invitation at once, so the full plan closes the button
  // (review C-44) before a second invitation can be sent; the limit dialog itself is the unit tests' (QA BUG-070).
  await expect(page.getByTestId("invite-quota")).toHaveAttribute("data-full", "true");
  await page.getByTestId("invite-email").fill(newEmail("two"));
  await expect(page.getByTestId("invite-submit")).toBeDisabled();
  const refused = await rawAs(owner, "POST", `/orgs/${org.id}/invitations`, { email: newEmail("two"), role: "member" });
  expect(refused).toMatchObject({ status: 402, body: { code: "limit_reached", details: { limit: "seats" } } });
});

test("F01-AC4: the last owner can't leave or be demoted", async ({ page }) => {
  const owner = await newPerson("Sole Owner");
  const org = await createOrg(owner, "Sole Firm");
  await useSession(page.context(), owner);
  await page.goto("/account");
  await page.getByTestId(`account-org-menu-${org.slug}`).click();
  await page.getByTestId(`leave-${org.slug}`).click();
  await expect(page.getByTestId(`account-org-${org.slug}`)).toContainText("at least one owner");
  // Their own row has no role picker; Java refuses the demotion as well.
  await page.goto(`/${org.slug}/settings/members`);
  await expect(page.getByTestId(`member-${owner.email}`)).toContainText("Owner");
  await expect(page.getByTestId(`member-${owner.email}`).locator("select")).toHaveCount(0);
  // Nobody changes their own role (`own_role`); only an owner could demote them, and there is none other.
  const demoted = await rawAs(owner, "PATCH", `/orgs/${org.id}/members/${owner.id}`, { role: "member" });
  expect(demoted).toMatchObject({ status: 409, body: { code: "own_role" } });
  const left = await rawAs(owner, "DELETE", `/orgs/${org.id}/members/${owner.id}`);
  expect(left).toMatchObject({ status: 409, body: { code: "last_owner" } });
  const members = await apiAs<{ role: string }[]>(owner, "GET", `/orgs/${org.id}/members`);
  expect(members.map((m) => m.role)).toEqual(["owner"]);
});

test("F01-AC6: a person in two orgs switches between them and sees the other org's data", async ({ page }) => {
  const person = await newPerson("Two Orgs");
  const own = await createOrg(person, "First Firm");
  const other = await newPerson("Other Owner");
  const second = await createOrg(other, "Second Firm");
  await apiAs(other, "POST", `/orgs/${second.id}/invitations`, { email: person.email, role: "member" });
  await apiAs(person, "POST", `/invitations/${await invitationToken(person.email)}/accept`);

  await useSession(page.context(), person);
  await page.goto(`/${own.slug}/settings/general`);
  await expect(page.getByTestId("settings-name")).toHaveValue("First Firm");
  await page.getByTestId("org-switcher").click();
  await page.getByTestId(`switch-org-${second.slug}`).click();
  await expect(page).toHaveURL(new RegExp(`/${second.slug}$`));
  await page.goto(`/${second.slug}/settings/general`);
  await expect(page.getByTestId("settings-name")).toHaveValue("Second Firm");
  // A member there: read-only settings, no invitations.
  await expect(page.getByTestId("read-only-note")).toBeVisible();
});

test("C-30: on a plan with seats, onboarding offers to invite colleagues; on Free it promises nothing it can't do", async ({ page }) => {
  try {
    await setDefaultPlan("team");
    const owner = await newPerson("Team Founder");
    await useSession(page.context(), owner);
    await page.goto("/onboarding");
    await expect(page.getByText("You can invite colleagues from Settings › Members when your plan allows.")).toBeVisible();
    await page.getByTestId("org-name").fill(`Team Firm ${unique("t")}`);
    await page.getByTestId("create-org").click();
    const step = page.getByTestId("invite-step");
    await expect(step).toContainText("Invite colleagues");
    const colleague = newEmail("colleague");
    await page.getByTestId("invite-step-email-0").fill(colleague);
    await page.getByTestId("invite-step-role-0").selectOption("admin");
    await page.getByTestId("invite-step-send").click();
    await expect(page).toHaveURL(/\/setup$/);
    const token = await waitFor("the invitation mail", async () =>
      (await mailLinks(colleague)).map((l) => /\/invite\/([A-Za-z0-9_-]{43})/.exec(l)?.[1]).find(Boolean), 30_000);
    expect(await apiAs(owner, "GET", `/invitations/${token}`)).toMatchObject({ email: colleague, role: "admin", status: "pending" });
  } finally {
    await setDefaultPlan("free");
  }

  // Free has one seat: no invite step, straight to the wizard.
  const solo = await newPerson("Solo Founder");
  await switchSession(page, solo);
  await page.goto("/onboarding");
  await page.getByTestId("org-name").fill(`Solo Firm ${unique("s")}`);
  await page.getByTestId("create-org").click();
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByTestId("invite-step")).toHaveCount(0);
});

test("@c10 review C-44, C-46: quotas before the wall on Free; a suspended org is read-only", async ({ page }) => {
  const owner = await newPerson("Quinn Quota");
  const org = await createOrg(owner, "Quota Firm", { seats: null });       // Free as it is: one seat, one project
  await apiAs(owner, "POST", `/orgs/${org.id}/projects`, { name: "The one project" });
  await useSession(page.context(), owner);
  // C-44: the invite says the seat is used and is disabled; the new project form says the project is used.
  await page.goto(`/${org.slug}/settings/members`);
  await expect(page.getByTestId("invite-quota")).toHaveAttribute("data-full", "true");
  await expect(page.getByTestId("invite-submit")).toBeDisabled();
  await page.goto(`/${org.slug}/projects/new`);
  await expect(page.getByTestId("project-quota")).toContainText("Archive a project");
  await page.getByTestId("project-name").fill("A second one");
  await expect(page.getByTestId("create-project")).toBeDisabled();

  // C-46: suspended by a platform admin, the org shows the banner and no write action.
  const admin = await newPerson("Pat Platform");
  await makePlatformAdmin(admin.id);
  await apiAs(admin, "PATCH", `/admin/orgs/${org.id}`, { status: "suspended", reason: "Shared smoke suite: C-46" });
  const project = (await apiAs<{ id: string; sample?: boolean }[]>(owner, "GET", `/orgs/${org.id}/projects`)).find((p) => !p.sample)!;
  await page.goto(`/${org.slug}`);
  await expect(page.getByTestId("org-suspended")).toBeVisible();
  await expect(page.getByTestId("new-project")).toHaveCount(0);
  await page.goto(`/${org.slug}/projects/${project.id}/models`);
  await expect(page.getByTestId("models-list")).toBeVisible();
  await expect(page.getByTestId("model-drop-zone")).toHaveCount(0);
});
