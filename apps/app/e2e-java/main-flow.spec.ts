import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "./fixtures";
import { apiAs, createOrg, cspViolations, newPerson, useSession, waitFor, zipOne } from "./helpers";

/**
 * Smoke against Java: the main flow in the browser (FL-1): the sample project, then a project of
 * one's own, the Duplex uploaded straight to object storage (a signed PUT from the browser, the
 * bucket's CORS as the pilot sets it), parsed by the engine worker, a BoQ generated, its sheet, the
 * Excel download and a share link opened with no account.
 */

const DUPLEX = path.resolve(__dirname, "..", "..", "..", "fixtures", "ifc", "Ifc2x3_Duplex_Architecture.ifc");
test.describe.configure({ timeout: 360_000 });

test("FL-1 step 5 (P70): a new org starts empty; Import a sample project lists the public models with their credit; a sample opens with its BoQ", async ({ page }) => {
  const owner = await newPerson("Sample Owner");
  const org = await createOrg(owner, "Sample Firm");
  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}`);
  // The welcome offers the catalogue: each model with what it is, whose it is and its licence.
  await expect(page.getByTestId("empty-dashboard")).toBeVisible();
  await page.getByTestId("empty-dashboard").getByTestId("import-sample").click();
  const dialog = page.getByTestId("import-sample-dialog");
  await expect(dialog.getByTestId("sample-entry")).toHaveCount(6);
  await expect(dialog.locator('[data-sample="fzk_haus"]').getByTestId("sample-credit")).toContainText("Karlsruhe Institute of Technology");
  await expect(dialog.locator('[data-sample="clinic"]')).toContainText("CC BY 4.0");
  await dialog.getByRole("button", { name: "Close" }).first().click();
  // The catalogue's models come from their sources (not fetched in CI); the bundled Duplex is imported through the API.
  const sample = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  await page.goto(`/${org.slug}/projects/${sample.id}`);
  await expect(page.getByTestId("project-title")).toHaveText("Duplex (sample)");
  await expect(page.getByTestId("sample-source")).toContainText("buildingSMART International");
  const project = page.url();
  // The bundled Duplex is parsed and its BoQ generated in the background.
  await page.goto(`${project}/boqs`);
  const row = page.locator('[data-testid^="boq-row-"]').first();
  await expect(row).toBeVisible({ timeout: 180_000 });
  await row.getByRole("link").first().click();
  await expect(page.getByTestId("sheet-line").first()).toBeVisible({ timeout: 180_000 });
  // Outside the project limit: the dashboard lists it, and a project of one's own still fits.
  await page.goto(`/${org.slug}`);
  await expect(page.getByTestId("project-cards")).toContainText("Duplex (sample)");
});

test("main flow: project, Duplex uploaded from the browser, BoQ generated, sheet, Excel download, share link opened without an account", async ({ page, browser }) => {
  const owner = await newPerson("Flow Owner");
  const org = await createOrg(owner, "Flow Firm");
  await useSession(page.context(), owner);
  const violations = await cspViolations(page.context());

  // Review A-38: every page has the Content-Security-Policy, with a nonce (the smoke's `next dev` enforces it).
  const first = await page.goto(`/${org.slug}/projects/new`);
  const policy = first!.headers()["content-security-policy"] ?? "";
  expect(policy).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(policy).toContain("frame-ancestors 'none'");
  await page.getByTestId("project-name").fill("Duplex tender");
  await page.getByTestId("create-project").click();
  await expect(page.getByTestId("project-title")).toHaveText("Duplex tender");
  const project = page.url();

  // Upload: one file in the drop zone becomes a model named after it (review C-38), and goes from the browser
  // straight to object storage.
  await page.goto(`${project}/models`);
  const put = page.waitForResponse((r) => r.request().method() === "PUT" && !r.url().startsWith(new URL(page.url()).origin), { timeout: 60_000 });
  await page.getByTestId("model-drop-input").setInputFiles({ name: "Architecture.ifc", mimeType: "application/octet-stream", buffer: await readFile(DUPLEX) });
  expect((await put).status()).toBe(200);
  await expect(page.getByTestId("version-page")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("input-check-report")).toBeVisible({ timeout: 240_000 });
  await expect(page.getByTestId("version-page")).toContainText("IFC2X3");
  // The 3D view: geometry from object storage through a signed URL.
  await page.getByTestId("version-view-3d").click();
  await expect(page.getByTestId("viewer-model").first()).toHaveAttribute("data-loaded", "true", { timeout: 120_000 });

  // A BoQ with the project's defaults, generated.
  await page.goto(`${project}/boqs`);
  await page.getByTestId("new-boq").click();
  const dialog = page.getByTestId("create-boq-dialog");
  await expect(dialog.getByTestId("create-model-Architecture")).toBeChecked();
  await dialog.getByTestId("boq-name").fill("Tender BoQ");
  await dialog.getByTestId("create-boq-submit").click();
  await expect(page.getByTestId("setup-tab")).toBeVisible();
  await page.getByTestId("generate").click();
  await expect(page.getByTestId("current-run")).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId("boq-header")).toHaveAttribute("data-state", /complete|needs_input/, { timeout: 180_000 });

  // The sheet.
  await page.getByTestId("tab-sheet").click();
  await expect(page.getByTestId("sheet-line").first()).toBeVisible();
  expect(Number(await page.getByTestId("sheet-grid").getAttribute("data-lines"))).toBeGreaterThan(30);

  // The Excel export (made by the engine worker, downloaded from object storage).
  const download = page.waitForEvent("download", { timeout: 180_000 });
  // P64: the export is in the toolbar's Import / export menu.
  await page.getByTestId("import-export").click();
  await page.getByTestId("export-xlsx").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  const saved = test.info().outputPath(file.suggestedFilename());
  await file.saveAs(saved);
  const bytes = await readFile(saved);
  expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");

  // A share link, opened in a fresh browser with no account.
  await page.getByTestId("share-boq").click();
  const share = page.getByTestId("share-dialog");
  await share.getByTestId("share-label").fill("For the client");
  await share.getByTestId("share-create").click();
  const link = await share.getByTestId("share-url").inputValue();
  expect(link).toMatch(/\/s\/[A-Za-z0-9_-]{43}$/);
  const visitor = await browser.newContext();
  const publicViolations = await cspViolations(visitor);
  const pub = await visitor.newPage();
  const opened = await pub.goto(new URL(link).pathname);
  expect(opened!.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(pub.getByTestId("share-title")).toHaveText("Tender BoQ");
  await expect(pub.getByTestId("share-line").first()).toBeVisible();
  // Review C-26: at a phone's width and a desktop's the quantities stay on screen.
  for (const width of [390, 1280]) {
    await pub.setViewportSize({ width, height: 844 });
    const quantity = pub.getByTestId("share-quantity").first();
    await quantity.scrollIntoViewIfNeeded();
    const box = (await quantity.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  // A line opens its explanation (F18-AC1; TF-085: the page crashed here).
  await pub.getByTestId("share-line").first().click();
  await expect(pub.getByTestId("share-detail")).toBeVisible();
  await expect(pub.getByText("Something went wrong")).toHaveCount(0);
  await expect(pub.locator("body")).not.toContainText("Flow Owner");
  await visitor.close();
  expect(violations, "CSP violations in the app").toEqual([]);
  expect(publicViolations, "CSP violations on the share page").toEqual([]);
});

test("@c9-drop review C-38: two files dropped at once become two models parsing, an .ifczip among them; a file dropped on a row is its next version", async ({ page }) => {
  const owner = await newPerson("Drop Owner");
  const org = await createOrg(owner, "Drop Firm");
  const project = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Federated" });
  await useSession(page.context(), owner);
  // The overview's empty state leads to the upload.
  await page.goto(`/${org.slug}/projects/${project.id}`);
  await page.getByTestId("overview-upload").click();
  await expect(page.getByTestId("model-drop-zone")).toBeVisible();
  const duplex = await readFile(DUPLEX);
  await page.getByTestId("model-drop-input").setInputFiles([
    { name: "Duplex_A.ifc", mimeType: "application/octet-stream", buffer: duplex },
    // A zipped model (its own source file, so it parses on its own).
    { name: "Duplex_S.ifczip", mimeType: "application/zip", buffer: zipOne("Duplex_S.ifc", duplex) },
  ]);
  await expect(page.getByTestId("model-drop-file")).toHaveCount(2);
  await expect(page.getByTestId("model-Duplex_A")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("model-Duplex_S")).toBeVisible();
  const models = await waitFor("both models parsed", async () => {
    const list = await apiAs<{ id: string; name: string; latestVersion?: { status: string; fileName: string } }[]>(owner, "GET", `/projects/${project.id}/models`);
    return list.length === 2 && list.every((m) => m.latestVersion?.status === "ready") ? list : undefined;
  });
  expect(models.map((m) => m.latestVersion!.fileName).sort()).toEqual(["Duplex_A.ifc", "Duplex_S.ifczip"]);
  // Dropping a file on a model's row uploads that model's next version.
  const row = page.getByTestId("model-Duplex_A");
  const transfer = await page.evaluateHandle(async (text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], "Duplex_A_v2.ifc"));
    return dt;
  }, duplex.toString("latin1"));
  await row.dispatchEvent("drop", { dataTransfer: transfer });
  await expect(page).toHaveURL(/\/versions\//, { timeout: 60_000 });
  await expect(page.getByTestId("version-page")).toContainText("Duplex_A_v2.ifc");
});
