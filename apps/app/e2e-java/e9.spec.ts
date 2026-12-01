import { expect, test } from "./fixtures";
import { apiAs, createOrg, newPerson, useSession, waitFor, type Person } from "./helpers";

/**
 * Review WP-E9 in a browser. Tags for `BOQLET_BROWSER_SMOKE_FILTER`: `@e9-presets` (E-36: the creation form's
 * preset pickers, the language-seed hint).
 */
test.describe.configure({ timeout: 600_000 });

type Preset = { id: string; slug: string; name: string; layer: string; latestPublishedVersion?: { id: string } | null };
type Boq = { id: string; currentRevision: { id: string; currentRun?: { id: string; status: string } } };

let owner: Person;
let org: { id: string; slug: string; name: string };

test.beforeAll(async () => {
  owner = await newPerson("Pia Presets");
  org = await createOrg(owner, "Presets Firm");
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
  const project = (await apiAs<{ id: string; sample?: boolean }[]>(owner, "GET", `/orgs/${org.id}/projects`)).find((p) => p.sample)!;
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
