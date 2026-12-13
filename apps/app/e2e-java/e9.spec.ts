import { expect, test } from "./fixtures";
import { apiAs, createOrg, makePlatformAdmin, newPerson, useSession, waitFor, type Person } from "./helpers";

/**
 * Review WP-E9 in a browser. Tags for `BOQLET_BROWSER_SMOKE_FILTER`: `@e9-presets` (E-36: the creation form's
 * preset pickers, the language-seed hint), `@e9-invite` (E-38: a role per project in an invitation).
 */
test.describe.configure({ timeout: 600_000 });

type Preset = { id: string; slug: string; name: string; layer: string; latestPublishedVersion?: { id: string } | null };
type Boq = { id: string; currentRevision: { id: string; currentRun?: { id: string; status: string } } };

let owner: Person;
let org: { id: string; slug: string; name: string };

test.beforeAll(async () => {
  owner = await newPerson("Pia Presets");
  org = await createOrg(owner, "Presets Firm");
  // Free allows one active project; these tests make three (a platform admin's override, as the scenarios' allowProjects).
  const admin = await newPerson("Ada Admin");
  await makePlatformAdmin(admin.id);
  const current = (await apiAs<{ overrides?: Record<string, unknown> | null }>(admin, "GET", `/admin/orgs/${org.id}`)).overrides ?? {};
  await apiAs(admin, "PUT", `/admin/orgs/${org.id}/entitlement-overrides`, { overrides: { ...current, activeProjects: 10 }, reason: "Browser smoke: projects for E-36 and E-38" });
});

const systemDictionary = async (slug: string) =>
  (await apiAs<Preset[]>(owner, "GET", `/orgs/${org.id}/presets?kind=dictionary&layer=system`)).find((p) => p.slug === slug)!;

test("E-36: a project created with a preset other than the defaults uses it @e9-presets", async ({ page }) => {
  const dutch = await systemDictionary("seed-nl");
  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}/projects/new`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("project-name").fill("Amsterdam offices");
  // Prefilled with what the project would get; the person adds the Dutch seed.
  const presets = page.getByTestId("new-project-presets");
  await expect(presets).toBeVisible({ timeout: 60_000 });
  // Folded into one line until "Change…" (ease-of-use plan §6).
  await presets.getByTestId("new-project-presets-change").click();
  await expect(presets.getByTestId("chosen-dictionary").first()).toBeVisible();
  await presets.getByTestId("add-dictionary").selectOption(dutch.id);
  await expect(presets.getByTestId("chosen-dictionary").filter({ hasText: dutch.name })).toHaveCount(1);
  await page.getByTestId("create-project").click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const projectId = page.url().split("/").pop()!;
  const project = await apiAs<{ defaults: { dictionaryVersionIds?: string[] } }>(owner, "GET", `/projects/${projectId}`);
  expect(project.defaults.dictionaryVersionIds).toContain(dutch.latestPublishedVersion!.id);
});

test("E-36: the BoQ setup and the name questions name the language seeds the BoQ leaves out @e9-presets", async ({ page }) => {
  const project = await apiAs<{ id: string; sample?: boolean }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  const boq = await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<Boq[]>(owner, "GET", `/projects/${project.id}/boqs`);
    const status = boqs[0]?.currentRevision.currentRun?.status;
    return status === "complete" || status === "needs_input" ? boqs[0] : undefined;
  });
  const dutch = await systemDictionary("seed-nl");
  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}/projects/${project.id}/boqs/${boq.id}?tab=setup`, { waitUntil: "domcontentloaded" });
  // The sample's dictionaries have no Dutch seed: the hint names it.
  await expect(page.getByTestId("setup-seed-hint")).toContainText(dutch.name, { timeout: 60_000 });
});

test("E-38: an invitation names two projects with a role each @e9-invite", async ({ page }) => {
  const north = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "North wing" });
  const south = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "South wing" });
  const email = `two-roles-${Date.now().toString(36)}@example.test`;
  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}/settings/members`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("invite-email").fill(email);
  await page.getByTestId("invite-projects").locator("summary").click();
  await page.getByTestId("invite-project-North wing").check();
  await page.getByTestId("invite-project-South wing").check();
  await page.getByTestId("invite-project-role-South wing").selectOption("approver");
  await page.getByTestId("invite-submit").click();
  const invitation = await waitFor("the invitation", async () =>
    (await apiAs<{ email: string; projects?: { projectId: string; role: string }[] }[]>(owner, "GET", `/orgs/${org.id}/invitations`)).find((i) => i.email === email), 30_000);
  expect(Object.fromEntries((invitation.projects ?? []).map((p) => [p.projectId, p.role]))).toEqual({ [north.id]: "estimator", [south.id]: "approver" });
  await expect(page.getByTestId("invitation-projects").filter({ hasText: "South wing" })).toBeVisible();
});
