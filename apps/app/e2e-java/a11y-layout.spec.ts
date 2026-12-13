import { expect, test } from "./fixtures";
import { apiAs, createOrg, newPerson, useSession, waitFor, type Person } from "./helpers";

/**
 * Smoke against Java: keyboard focus, page titles and narrow screens (Stage 4 accessibility and widths).
 * - TF-167: each page has its own title.
 * - TF-161: the sheet is one Tab stop.
 * - TF-160: focus returns to the trigger or the grid, or moves to what replaced the focused button.
 * - TF-171: a saved version is readable at 768 px (Quantity in view, no sideways page scroll).
 * - TF-172: the share page shows Quantity at 360 px.
 * - G-049: the Decisions table's columns line up (header and rows) at 1400 and 768 px.
 * - G-018: a tooltip on hover, on keyboard focus, and dismissed with Esc.
 */

test.describe.configure({ timeout: 360_000 });

type Boq = { id: string; name: string; currentRevision: { id: string; currentRun?: { status: string } } };

async function sampleBoq(name: string): Promise<{ owner: Person; boq: Boq; projectUrl: string; url: string }> {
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

const focused = (page: import("@playwright/test").Page) => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName);

test("TF-167, TF-161, TF-160: titles, one Tab stop, focus that follows", async ({ page }) => {
  const { owner, boq, projectUrl, url } = await sampleBoq("Tess Tabs");
  await useSession(page.context(), owner);
  await page.goto(url);
  await expect(page.getByTestId("sheet-grid")).toBeVisible();
  await expect(page).toHaveTitle(`${boq.name} · Sheet · Duplex (sample) · boqlet`);

  // One Tab stop: from the grid, Tab leaves it.
  await page.getByTestId("sheet-grid").focus();
  // The arrows also stop on group headings (treegrid, whose buttons are no Tab stops): down to the first line.
  const line = page.locator('[data-testid="sheet-line"][aria-selected="true"]');
  for (let i = 0; i < 6 && !(await line.count()); i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  expect(await focused(page)).not.toBe("line-check");
  expect(await page.evaluate(() => !!document.activeElement?.closest("[data-testid=sheet-grid]"))).toBe(false);

  // A group heading is reached by the arrows and closed and opened by Left and Right.
  await page.getByTestId("sheet-grid").focus();
  await page.keyboard.press("ArrowUp");
  const heading = page.locator('[data-testid="sheet-group"][aria-selected="true"]');
  if (await heading.count()) {
    await page.keyboard.press("ArrowLeft");
    await expect(heading).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("ArrowRight");
    await expect(heading).toHaveAttribute("aria-expanded", "true");
  }
  for (let i = 0; i < 6 && !(await line.count()); i++) await page.keyboard.press("ArrowDown");

  // An in-cell edit committed with Enter gives focus back to the grid.
  await page.getByTestId("sheet-grid").focus();
  await page.keyboard.press("F2");
  await page.keyboard.press("End");
  await page.keyboard.type(" (kbd)");
  await page.keyboard.press("Enter");
  await expect.poll(() => focused(page)).toBe("sheet-grid");

  // Generate: focus goes to Cancel while it runs.
  await page.getByTestId("generate").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => focused(page), { timeout: 20_000 }).toMatch(/cancel-run|generate/);

  // Share: "Create link" is replaced by the link, which takes focus.
  await page.getByTestId("share-boq").click();
  await page.getByTestId("share-create").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("share-url")).toBeFocused();
  await page.keyboard.press("Escape");

  // New BoQ dialog closed with Escape: focus back on its button.
  await page.goto(`${projectUrl}/boqs`);
  await page.getByTestId("new-boq").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("create-boq-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("new-boq")).toBeFocused();
});

test("TF-171: a saved version at 768 px shows Quantity without sideways scrolling", async ({ browser }) => {
  const { owner, boq, url } = await sampleBoq("Wendy Width");
  const saved = await apiAs<{ id: string }>(owner, "POST", `/revisions/${boq.currentRevision.id}/issue`, { label: "A", notModelledConfirmed: true });
  const context = await browser.newContext({ viewport: { width: 768, height: 900 } });
  await useSession(context, owner);
  const page = await context.newPage();
  await page.goto(`${url}?tab=sheet&version=${saved.id}`);
  await expect(page.getByTestId("sheet-grid")).toBeVisible();
  const r = await page.evaluate(() => {
    const q = document.querySelector("[data-testid=sheet-line] [data-column=quantity]")!.getBoundingClientRect();
    return { qRight: q.right, vw: innerWidth, scrollW: document.documentElement.scrollWidth };
  });
  expect(r.qRight).toBeLessThanOrEqual(r.vw);
  expect(r.scrollW).toBeLessThanOrEqual(r.vw);
  await context.close();
});

test("TF-172: the share page shows Quantity at 360 px", async ({ browser }) => {
  const { owner, boq } = await sampleBoq("Sam Small");
  const link = await apiAs<{ url: string }>(owner, "POST", `/boqs/${boq.id}/share-links`, { mode: "pinned", revisionId: boq.currentRevision.id, include: { lineDetail: true, viewer: true } });
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  await page.goto(new URL(link.url).pathname);
  await expect(page.getByTestId("share-line").first()).toBeVisible();
  const r = await page.evaluate(() => {
    const q = document.querySelector("[data-testid=share-line] td:last-child")!.getBoundingClientRect();
    return { qRight: q.right, vw: innerWidth, scrollW: document.documentElement.scrollWidth };
  });
  expect(r.qRight).toBeLessThanOrEqual(r.vw);
  expect(r.scrollW).toBeLessThanOrEqual(r.vw);
  await context.close();
});

test("@c12b review C-56, G-102, G-103: no horizontal scroll at 390, 360 and 320 px on the dashboard, the sheet, the questions, the Library and the Models page", async ({ page }) => {
  const owner = await newPerson("Nora Narrow");
  const org = await createOrg(owner, "Narrow Firm");
  const project = await apiAs<{ id: string; sample?: boolean }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  // A project of the org's own: the dashboard's Projects heading then has "Import a sample project" and "New project" (G-103).
  await apiAs(owner, "POST", `/orgs/${org.id}/projects`, { name: "Narrow project" });
  const boq = await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<{ id: string; currentRevision: { currentRun?: { status: string } } }[]>(owner, "GET", `/projects/${project.id}/boqs`);
    const status = boqs[0]?.currentRevision.currentRun?.status;
    return status === "complete" || status === "needs_input" ? boqs[0] : undefined;
  });
  await useSession(page.context(), owner);
  const routes = [`/${org.slug}`, `/${org.slug}/projects/${project.id}/boqs/${boq.id}`, `/${org.slug}/projects/${project.id}/boqs/${boq.id}?tab=questions`, `/${org.slug}/library`, `/${org.slug}/projects/${project.id}/models`];
  // 360 px (G-102): the shell's top bar was 364 px wide there, its account menu past the edge on every page.
  // 320 px (G-103, WCAG reflow): the dashboard's Projects heading row put "New project" at 334 px.
  for (const [viewport, pages] of [[390, routes], [360, [routes[0]!, routes[4]!]], [320, [routes[0]!]]] as const) {
    await page.setViewportSize({ width: viewport, height: 844 });
    for (const route of pages) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1_500);
      const [scroll, width] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      expect(scroll, `${route} is ${scroll} px wide at ${width} px`).toBeLessThanOrEqual(width);
    }
  }
});

test("review C-53 (G-020): the Models page has one primary button with an empty model listed", async ({ page }) => {
  const owner = await newPerson("Una Uploader");
  const org = await createOrg(owner, "Upload Firm");
  const project = await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "One primary" });
  await apiAs(owner, "POST", `/projects/${project.id}/models`, { name: "Structure", discipline: "structure" });
  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}/projects/${project.id}/models`);
  await expect(page.getByTestId("model-Structure")).toBeVisible();
  // The empty model's "Upload IFC" is there, but as a secondary: the drop zone's "Choose files…" is the one primary.
  await expect(page.getByTestId("model-Structure").getByRole("button")).toHaveCount(1);
  const primaries = page.locator("button.bg-action:visible, a.bg-action:visible");
  await expect(primaries).toHaveCount(1);
  await expect(primaries).toHaveAttribute("data-testid", "model-drop-choose");
});

test("review C-18, C-57 (G-049): the Decisions table's header lines up with its rows at 1400 and 768 px, nothing overlaps", async ({ page }) => {
  const owner = await newPerson("Dora Decided");
  const org = await createOrg(owner, "Decided Firm");
  const project = await apiAs<{ id: string; sample?: boolean }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  // The sample's example answer is stored with its BoQ, once the model is parsed (SampleProjects), and the page
  // doesn't refresh: wait for the sample's run (its "Used by latest runs" filled too) before opening it.
  await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<Boq[]>(owner, "GET", `/projects/${project.id}/boqs`);
    const status = boqs[0]?.currentRevision.currentRun?.status;
    return status === "complete" || status === "needs_input" ? boqs[0] : undefined;
  });
  expect((await apiAs<unknown[]>(owner, "GET", `/projects/${project.id}/decisions`)).length).toBeGreaterThan(0);
  await useSession(page.context(), owner);
  for (const width of [1400, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/${org.slug}/projects/${project.id}/decisions`);
    await expect(page.getByTestId("decision-row").first()).toBeVisible({ timeout: 120_000 });
    const measured = await page.getByTestId("decisions-table").evaluate((table) => {
      const left = (el: Element) => Math.round(el.getBoundingClientRect().left);
      const heads = [...table.querySelectorAll('[role="columnheader"]')].map(left);
      const rows = [...table.querySelectorAll('[data-testid="decision-row"]')].map((row) => {
        const cells = [...row.querySelectorAll(':scope > [role="cell"]')];
        // A cell's text drawn inside another cell's box ("Decided" ran over "Note" before G-049).
        const overlaps: string[] = [];
        cells.forEach((cell, i) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          for (const box of range.getClientRects()) {
            cells.forEach((other, j) => {
              const o = other.getBoundingClientRect();
              if (j !== i && box.right > o.left + 0.5 && box.left < o.right - 0.5 && box.bottom > o.top + 0.5 && box.top < o.bottom - 0.5) overlaps.push(`${i} over ${j}`);
            });
          }
        });
        return { lefts: cells.map(left), overlaps };
      });
      return { heads, rows };
    });
    expect(measured.rows.length).toBeGreaterThan(0);
    for (const row of measured.rows) {
      // Before G-049 the rows' columns started up to 393 px left of their headers (the actions column was `auto`).
      expect(row.lefts.length).toBe(measured.heads.length);
      row.lefts.forEach((x, i) => expect(Math.abs(x - measured.heads[i]!), `column ${i} at ${width} px`).toBeLessThanOrEqual(2));
      expect(row.overlaps, `at ${width} px`).toEqual([]);
    }
  }
});

test("review C-52, C-58b (G-018): a tooltip shows on hover and on keyboard focus and Esc dismisses it", async ({ page }) => {
  const owner = await newPerson("Tilda Tips");
  const org = await createOrg(owner, "Tips Firm");
  await useSession(page.context(), owner);
  await page.goto(`/${org.slug}/library`);
  const tab = page.getByTestId("library-kind-classification");
  await expect(tab).toBeVisible();
  const hint = "Item numbers, groups and item texts for every line. Never changes a number.";
  // The one open tooltip (a tooltip that is closing stays mounted, `data-closed`, until its fade-out ends), and this
  // tab's own tooltip, open or closing.
  const open = page.locator('[data-slot="tooltip"][data-open]');
  const tip = page.locator('[data-slot="tooltip"]').filter({ hasText: hint });
  // Hover: the kind's glossary hint; it goes when the pointer leaves.
  await tab.hover();
  await expect(open).toHaveText(hint);
  await page.mouse.move(5, 800);
  await expect(tip).toBeHidden();
  await expect(open).toHaveCount(0);
  // Keyboard focus (Tab from the tab before it): the same hint, and only it open (the Measuring rules tab's tip, shown on
  // its focus, closes as focus leaves); Esc dismisses it while focus stays.
  await page.getByTestId("library-kind-rule_set").focus();
  await page.keyboard.press("Tab");
  await expect(tab).toBeFocused();
  await expect(open).toHaveText(hint);
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(open).toHaveCount(0);
  await expect(tab).toBeFocused();
});
