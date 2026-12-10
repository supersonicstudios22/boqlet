import { expect, test } from "./fixtures";
import { apiAs, createOrg, invitationToken, newEmail, newPerson, useSession, waitFor } from "./helpers";

/**
 * Smoke against Java: what a project role sees in the BoQ workspace. Tag for `BOQLET_BROWSER_SMOKE_FILTER`: `@roles`.
 * - C-14 (review G-016): the Changes tab is for everyone who can view the BoQ, a project viewer included; the API
 *   side is `tests/scenarios/versions-roles.test.ts` ("C-14").
 */

test.describe.configure({ timeout: 360_000 });

type Boq = { id: string; currentRevision: { id: string; currentRun?: { id: string; status: string } } };
const finished = (status?: string) => status === "complete" || status === "needs_input";

test("C-14: a project viewer opens the Changes tab, picks the earlier run and reads the change report @roles @g016-viewer-changes", async ({ page }) => {
  const owner = await newPerson("Rina Roles");
  const org = await createOrg(owner, "Roles Firm");
  const project = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  const boq = await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<Boq[]>(owner, "GET", `/projects/${project.id}/boqs`);
    return finished(boqs[0]?.currentRevision.currentRun?.status) ? boqs[0] : undefined;
  });
  const earlier = boq.currentRevision.currentRun!.id;
  // A second run of the working version, so there is an earlier run to compare with.
  const started = await apiAs<{ run: { id: string } }>(owner, "POST", `/revisions/${boq.currentRevision.id}/runs`, {});
  await waitFor("the second run", async () => {
    const current = (await apiAs<Boq>(owner, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun;
    return current?.id === started.run.id && finished(current.status) ? true : undefined;
  });

  // The viewer: a member of the org with the project's viewer role.
  const email = newEmail("viewer");
  await apiAs(owner, "POST", `/orgs/${org.id}/invitations`, { email, role: "member" });
  const viewer = await newPerson("Vic Viewer", email);
  await apiAs(viewer, "POST", `/invitations/${await invitationToken(email)}/accept`);
  await apiAs(owner, "POST", `/projects/${project.id}/members`, { userId: viewer.id, role: "viewer" });

  await useSession(page.context(), viewer);
  await page.goto(`/${org.slug}/projects/${project.id}/boqs/${boq.id}`, { waitUntil: "domcontentloaded" });
  // Read-only for the viewer, and the Changes tab is there.
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-editable", "false", { timeout: 60_000 });
  await expect(page.getByTestId("tab-changes")).toBeVisible();
  await page.getByTestId("tab-changes").click();
  await expect(page.getByTestId("changes-tab")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("changes-from").selectOption(earlier);
  const report = page.getByTestId("changes-report");
  await expect(report).toBeVisible({ timeout: 120_000 });
  await expect(report).toHaveAttribute("data-diff", /.+/);
});
