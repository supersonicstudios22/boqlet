import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "./fixtures";
import { APP, apiAs, createOrg, newPerson, useSession, waitFor, type Person } from "./helpers";

/**
 * Smoke against Java: the sheet with the mouse and the screens' states.
 * - TF-104: a double-click on a cell of a line that isn't selected edits that cell.
 * - TF-103: the Item code picker's list is above the next rows; a mouse pick works.
 * - TF-106: without WebGL the viewer says so and lists the elements.
 * - TF-017/TF-019: a project that can't be loaded says so with Try again, and recovers.
 * - Review C-39: failed uploads (S13 cut short, S14 not IFC) say why, offer another file and removing the attempt.
 */

const DUPLEX = path.resolve(__dirname, "..", "..", "..", "fixtures", "ifc", "Ifc2x3_Duplex_Architecture.ifc");
/** S14 of the review samples: a text file named `.ifc`. */
const NOT_IFC = Buffer.from("This is a plain text file pretending to be an IFC model. It is not STEP.");

test.describe.configure({ timeout: 360_000 });

type Boq = { id: string; currentRevision: { id: string; currentRun?: { status: string } } };

async function sampleBoq(name: string): Promise<{ owner: Person; url: string; projectUrl: string; boq: Boq }> {
  const owner = await newPerson(name);
  const org = await createOrg(owner, `${name} Firm`);
  const project = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  const boq = await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<Boq[]>(owner, "GET", `/projects/${project.id}/boqs`);
    const status = boqs[0]?.currentRevision.currentRun?.status;
    return status === "complete" || status === "needs_input" ? boqs[0] : undefined;
  });
  const projectUrl = `/${org.slug}/projects/${project.id}`;
  return { owner, boq, projectUrl, url: `${projectUrl}/boqs/${boq.id}` };
}

async function splitOff(page: Page) {
  const toggle = page.getByTestId("toggle-model");
  if ((await toggle.count()) && (await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
}

test("TF-104 and TF-103: double-click a quantity of a line not selected; pick a code with the mouse", async ({ page }) => {
  const { owner, url } = await sampleBoq("Dora Double");
  await useSession(page.context(), owner);
  await page.goto(url);
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-editable", "true");
  await splitOff(page);
  const line = page.locator('[data-testid="sheet-line"][data-source="measured"]').nth(3);
  await expect(line).not.toHaveAttribute("aria-selected", "true");
  await line.locator('[data-column="quantity"]').dblclick();
  await expect(page.getByTestId("cell-editor")).toBeFocused();
  await page.keyboard.press("Escape");

  // The Item picker (only while grouping by a classification).
  // Without a classification there is no Item column (the sheet may still group by storey, review C-07).
  if ((await page.locator('[data-testid="sheet-line"] [data-column="item"]').count()) === 0) test.skip(true, "the sample BoQ has no classification");
  const mid = page.locator('[data-testid="sheet-line"][data-source="measured"]').nth(5);
  const key = (await mid.getAttribute("data-key"))!;
  await mid.locator('[data-column="item"]').dblclick();
  const list = page.getByTestId("cell-editor-list");
  await expect(list).toBeVisible();
  const option = list.locator("[role=option]").nth(1);
  const code = ((await option.innerText()).split(/\s/)[0])!;
  // What is under the option's centre is the option, not the next row.
  const box = (await option.boundingBox())!;
  expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest("[role=option]"), { x: box.x + 8, y: box.y + box.height / 2 })).toBe(true);
  await option.click();
  await expect(page.locator(`[data-testid="sheet-line"][data-key=${JSON.stringify(key)}] [data-column="item"]`)).toHaveText(code);
});

// A browser of its own without WebGL (launch options can't be set per describe group: they need a new worker).
test("TF-106: without WebGL the viewer says so and lists the elements; picking one shows its lines", async ({ playwright }) => {
  const { owner, url } = await sampleBoq("Nia Nogl");
  const browser = await playwright.chromium.launch({ args: ["--disable-webgl", "--disable-webgl2", "--disable-3d-apis"] });
  try {
    const context = await browser.newContext({ baseURL: APP });
    await useSession(context, owner);
    const page = await context.newPage();
    await page.goto(`${url}?tab=viewer`);
    await expect(page.getByTestId("viewer-no-webgl")).toBeVisible();
    await expect(page.getByTestId("viewer-list-element").first()).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("viewer-list-element").nth(3).click();
    await expect(page.getByTestId("viewer-selection")).toBeVisible();
  } finally {
    await browser.close();
  }
});

test("QA BUG-007: an archived BoQ leaves the list, is found under Show archived and restored from its menu", async ({ page }) => {
  const owner = await newPerson("Ana Archive");
  const org = await createOrg(owner, "Archive Firm");
  const project = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Variants" });
  const boq = await apiAs<{ id: string }>(owner, "POST", `/projects/${project.id}/boqs`, { name: "Abandoned variant" });
  await useSession(page.context(), owner);
  const list = `/${org.slug}/projects/${project.id}/boqs`;
  await page.goto(`${list}/${boq.id}`);
  await page.getByTestId("boq-menu").click();
  await page.getByTestId("archive-boq").click();
  await expect(page.getByTestId("boq-menu")).toBeVisible();
  await expect.poll(async () => (await apiAs<{ archived: boolean }>(owner, "GET", `/boqs/${boq.id}`)).archived).toBe(true);

  await page.goto(list);
  await expect(page.getByTestId("show-archived")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid^="boq-row-"]')).toHaveCount(0);
  await page.getByTestId("show-archived").check();
  const row = page.getByTestId("boq-row-Abandoned variant");
  await expect(row).toBeVisible();
  await row.getByRole("link").first().click();
  await page.getByTestId("boq-menu").click();
  await page.getByTestId("restore-boq").click();
  await expect.poll(async () => (await apiAs<{ archived: boolean }>(owner, "GET", `/boqs/${boq.id}`)).archived).toBe(false);
  await page.goto(list);
  await expect(page.getByTestId("boq-row-Abandoned variant")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("show-archived")).toHaveCount(0);
});

test("TF-017 / TF-019: a project the API can't load says so with Try again, and recovers", async ({ page }) => {
  const { owner, projectUrl } = await sampleBoq("Rory Retry");
  await useSession(page.context(), owner);
  let down = true;
  await page.route("**/api/v1/projects/*", (route) => (down && route.request().method() === "GET" ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "api_unavailable", message: "" }) }) : route.continue()));
  await page.goto(projectUrl);
  await expect(page.getByTestId("inline-error")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("not-found")).toHaveCount(0);
  down = false;
  await page.getByTestId("inline-error-retry").click();
  await expect(page.getByTestId("overview-models")).toBeVisible();
});

test("@c9-failed review C-39: failed uploads say why and what to do; a failed version can be removed and dismissed", async ({ page }) => {
  const owner = await newPerson("Fay Failure");
  const org = await createOrg(owner, "Failure Firm");
  const project = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Uploads" });
  const model = await apiAs<{ id: string }>(owner, "POST", `/projects/${project.id}/models`, { name: "Architecture", discipline: "architecture" });
  const modelUrl = `/${org.slug}/projects/${project.id}/models/${model.id}`;
  await useSession(page.context(), owner);

  // S14 from the browser: refused before anything is sent (no version number used).
  await page.goto(`/${org.slug}/projects/${project.id}/models`);
  const input = page.getByTestId(`upload-input-${model.id}`);
  await input.setInputFiles({ name: "S14-not-an-ifc.ifc", mimeType: "application/octet-stream", buffer: NOT_IFC });
  await expect(page.getByTestId("upload-error")).toContainText("doesn't look like an IFC file");
  expect(await apiAs<unknown[]>(owner, "GET", `/models/${model.id}/versions`)).toHaveLength(0);

  // S13 from the browser: the parse fails as truncated_file; the page says so with both ways on.
  await input.setInputFiles({ name: "S13-truncated-duplex.ifc", mimeType: "application/octet-stream", buffer: (await readFile(DUPLEX)).subarray(0, 1_000_000) });
  await expect(page.getByTestId("version-page")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("version-error")).toContainText("cut short", { timeout: 240_000 });
  const actions = page.getByTestId("failed-actions");
  await expect(actions.getByTestId(`upload-${model.id}`)).toHaveText("Upload a different file");
  await expect(actions.getByTestId("remove-version-1")).toBeVisible();
  // The models list names the attempt instead of "No version uploaded yet".
  await page.goto(`/${org.slug}/projects/${project.id}/models`);
  await expect(page.getByTestId("model-attempt-Architecture")).toHaveText("v1 failed — file cut short");
  // Needs you names the model and version, and the failure can be dismissed.
  await page.goto(`/${org.slug}`);
  const item = page.getByTestId("needs-you").locator("li", { hasText: "Architecture v1 could not be processed" });
  await expect(item).toBeVisible();
  await item.getByTestId("needs-you-dismiss").click();
  await expect(item).toHaveCount(0);

  // S14 through the API (a client without the browser's check): not_ifc with the hint, and both actions.
  const created = await apiAs<{ version: { id: string }; upload: { url: string; method: string; headers?: Record<string, string> } }>(
    owner, "POST", `/models/${model.id}/versions`, { fileName: "S14-not-an-ifc.ifc", sizeBytes: NOT_IFC.byteLength });
  expect((await fetch(created.upload.url, { method: created.upload.method, headers: created.upload.headers, body: NOT_IFC })).ok).toBe(true);
  await apiAs(owner, "POST", `/model-versions/${created.version.id}/complete`, {});
  await page.goto(`${modelUrl}/versions/${created.version.id}`);
  await expect(page.getByTestId("version-error")).toHaveText("This file is not an IFC file.");
  await expect(page.getByTestId("version-error-hint")).toContainText("ISO-10303-21");
  await expect(page.getByTestId("failed-actions").getByTestId(`upload-${model.id}`)).toBeVisible();
  // Remove this version: back on the model, where v1 stays a failed attempt and v2 is gone.
  await page.getByTestId("remove-version-2").click();
  await page.getByTestId("remove-version-confirm").click();
  await expect(page).toHaveURL(new RegExp(`${modelUrl}$`));
  await expect(page.getByTestId("version-row-1")).toContainText("failed attempt");
  await expect(page.getByTestId("version-row-2")).toHaveCount(0);
});
