import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import type { Download } from "@playwright/test";
import { expect, test, type Page } from "./fixtures";
import { apiAs, createOrg, newPerson, useSession, waitFor, type Person } from "./helpers";

/**
 * Review E-40 (N-55): the Exports tab's workbooks in a browser. "To send" is Cover and BoQ only, "To send, with the
 * calculation" adds the Calculation sheet, "Working" is the audit workbook; a share link's Excel follows the share
 * dialog's choice. Engine, Java and scenario tests check the sheets; this checks that the UI asks for them.
 * Tag for `BOQLET_BROWSER_SMOKE_FILTER`: `@e9-exports`.
 */
test.describe.configure({ mode: "serial", timeout: 600_000 });

type Boq = { id: string; currentRevision: { id: string; currentRun?: { id: string; status: string } } };

let owner: Person;
let url: string;

test.beforeAll(async () => {
  owner = await newPerson("Xena Exports");
  const org = await createOrg(owner, "Exports Firm");
  // The Duplex sample, imported (P70: a new org starts empty).
  const project = await apiAs<{ id: string; sample?: boolean }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  const boq = await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<Boq[]>(owner, "GET", `/projects/${project.id}/boqs`);
    const status = boqs[0]?.currentRevision.currentRun?.status;
    return status === "complete" || status === "needs_input" ? boqs[0] : undefined;
  });
  url = `/${org.slug}/projects/${project.id}/boqs/${boq.id}`;
});

/** One file of a zip (an .xlsx), from its central directory: stored or deflated. */
function zipEntry(zip: Buffer, name: string): Buffer {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip file");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extra = zip.readUInt16LE(at + 30);
    const comment = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    if (zip.subarray(at + 46, at + 46 + nameLength).toString("utf8") === name) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      return method === 0 ? data : inflateRawSync(data);
    }
    at += 46 + nameLength + extra + comment;
  }
  throw new Error(`${name} is not in the zip`);
}

/** The workbook's sheets a person sees, in order (hidden ones, as `_boqlet`, left out). */
function visibleSheets(xlsx: Buffer): string[] {
  const workbook = zipEntry(xlsx, "xl/workbook.xml").toString("utf8");
  return [...workbook.matchAll(/<sheet\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => !/state="(hidden|veryHidden)"/.test(tag))
    .map((tag) => /name="([^"]*)"/.exec(tag)![1]!.replace(/&amp;/g, "&"));
}

async function sheetsOf(download: Download): Promise<string[]> {
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const saved = test.info().outputPath(`${Date.now()}-${download.suggestedFilename()}`);
  await download.saveAs(saved);
  return visibleSheets(await readFile(saved));
}

async function exportFromTab(page: Page, profile: "working" | "issue" | "issueCalculation"): Promise<string[]> {
  await page.getByTestId("exports-format").selectOption("xlsx");
  await page.getByTestId("exports-profile").selectOption(profile);
  const download = page.waitForEvent("download", { timeout: 180_000 });
  await page.getByTestId("exports-new").click();
  return sheetsOf(await download);
}

test("E-40: the Exports tab's profiles: to send is Cover and BoQ; with the calculation adds it; working is the audit workbook @e9-exports", async ({ page }) => {
  await useSession(page.context(), owner);
  await page.goto(`${url}?tab=exports`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("exports-tab")).toBeVisible({ timeout: 60_000 });

  expect(await exportFromTab(page, "issue")).toEqual(["Cover", "BoQ"]);
  expect(await exportFromTab(page, "issueCalculation")).toEqual(["Cover", "BoQ", "Calculation"]);
  const working = await exportFromTab(page, "working");
  expect(working).toEqual(expect.arrayContaining(["BoQ", "Calculation", "Lines", "Log", "Questions", "Inputs"]));
  // Each export is listed with its kind, to download again.
  await expect(page.getByTestId("export-row").first()).toBeVisible({ timeout: 60_000 });
});

test("E-40: a share link's Excel follows the share dialog's choice: to send is Cover and BoQ @e9-exports", async ({ page, browser }) => {
  await useSession(page.context(), owner);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.getByTestId("share-boq").click();
  const share = page.getByTestId("share-dialog");
  await share.getByTestId("share-include-excel").check();
  // "To send" carries a Calculation sheet when the link also shares line detail (C-22, DEC-40): without it, Cover and BoQ
  await share.getByTestId("share-include-lineDetail").uncheck();
  await share.getByTestId("share-excel-profile").selectOption("issue");
  await share.getByTestId("share-label").fill("For the contractor");
  await share.getByTestId("share-create").click();
  const link = await share.getByTestId("share-url").inputValue();

  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  await pub.goto(new URL(link).pathname);
  await expect(pub.getByTestId("share-excel")).toBeVisible({ timeout: 60_000 });
  const download = pub.waitForEvent("download", { timeout: 180_000 });
  await pub.getByTestId("share-excel").click();
  expect(await sheetsOf(await download)).toEqual(["Cover", "BoQ"]);
  await visitor.close();
});
