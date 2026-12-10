import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "./fixtures";
import { timeFactor } from "../../../tests/support/time-factor.mjs";
import { API, APP, apiAs, createOrg, inflateRun, newPerson, useSession, waitFor, type Person } from "./helpers";

/**
 * UI performance budgets (review B-07, docs/architecture/overview.md "API and UI"), tagged `@perf`: not in the
 * deploy smoke (playwright.java.config.ts leaves `@perf` out unless `BOQLET_BROWSER_PERF=1`), run nightly by
 * `.github/workflows/nightly.yml` on a production build of the app. Each number is the median of 3, printed as
 * a `[perf]` JSON line; a median over its budget fails the test.
 * - the change report (F08-AC4): an uncached Duplex v1 -> v2 report ready <= 3 s;
 * - a large BoQ (the Duplex run's lines repeated to 4,000, the size of the review's S08 per-element BoQ):
 *   the first sheet row <= 4 s after navigation, and no task longer than 100 ms while typing in its search.
 * The first row is a regression gate above today's spread (2026-11-25, three runs: first row 2.1-2.8 s); B-18
 * and B-19 work to the target 2 s (DEC-114). The search is at its target, 100 ms, since review E-33 (the 3D view
 * beside the sheet follows the search once typing pauses; it was 250 ms, the spread 87-141 ms). Review G-005
 * (DEC-353): the 100 ms counts the key presses, up to the pause; the 3D view's one repaint after the pause is a
 * frame of the viewer, gated at the viewer's 250 ms (D-55): without a GPU (CI's runners) it is software rasterising.
 * - the server-grouped sheet (review B-19, E-30b): its first rows, its change report's first lines, a group ticked, the
 *   shared filter, a line's detail (its first read since the inflate, review G-058), each <= 2 s, at 50,000 lines
 *   (E-30b's size, D303: the grouped reads read each line's narrow stored head, not its JSON, review G-052); `BOQLET_PERF_LARGE_LINES=25000` runs them at B-19's size (D296's gate until then).
 * Every budget is multiplied by `BOQLET_TEST_TIME_FACTOR` (1 unless set; the nightly leaves it unset, so the budgets
 * hold as written there), as the suites' timeouts and the engine's timed tests are (review B-08, G-046): a run beside
 * other work on a developer machine sets it.
 */
// Not serial: each budget is measured even when another is over (a failure restarts the worker, which sets up again).
test.describe.configure({ timeout: 900_000 });

const factor = timeFactor();
const BUDGET = Object.fromEntries(
  Object.entries({ changeReportMs: 3_000, firstRowMs: 4_000, searchLongestTaskMs: 100, largeFirstRowsMs: 2_000, largeActionMs: 2_000 }).map(([k, ms]) => [k, ms * factor]),
) as Record<"changeReportMs" | "firstRowMs" | "searchLongestTaskMs" | "largeFirstRowsMs" | "largeActionMs", number>;
const LARGE = Number(process.env.BOQLET_PERF_LARGE_LINES || 50_000);
/** The lines a large change report shows first (`DIFF_FIRST_PAGE`, review G-004). */
const FIRST_CHANGE_LINES = 100;
const LINES = 4_000;

type Boq = { id: string; currentRevision: { id: string; currentRun?: { id: string; status: string } } };
type Job = { id: string; status: string; output?: { diffId?: string } };

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const report = (name: string, values: number[], budget: number) =>
  console.log(`[perf] ${JSON.stringify({ name, ms: median(values), runs: values, budget, against: "java", ...(factor > 1 ? { timeFactor: factor } : {}) })}`);

let owner: Person;
let boq: Boq;
let url: string;
let firstRun: string;

async function finishedRun(runId: string): Promise<string> {
  return waitFor(`run ${runId}`, async () => {
    const run = await apiAs<{ status: string }>(owner, "GET", `/runs/${runId}`);
    return run.status === "complete" || run.status === "needs_input" ? runId : undefined;
  });
}

async function generate(): Promise<string> {
  const started = await apiAs<{ run: { id: string } }>(owner, "POST", `/revisions/${boq.currentRevision.id}/runs`, {});
  return finishedRun(started.run.id);
}

test.beforeAll(async () => {
  owner = await newPerson("Pia Perf");
  const org = await createOrg(owner, "Perf Firm");
  const projectId = (await apiAs<{ id: string }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" })).id;
  boq = await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<Boq[]>(owner, "GET", `/projects/${projectId}/boqs`);
    const status = boqs[0]?.currentRevision.currentRun?.status;
    return status === "complete" || status === "needs_input" ? boqs[0] : undefined;
  });
  firstRun = boq.currentRevision.currentRun!.id;
  url = `/${org.slug}/projects/${projectId}/boqs/${boq.id}`;

  // Duplex v2 as the model's next version, used by the working revision (as the change-report scenarios do).
  const [model] = await apiAs<{ id: string }[]>(owner, "GET", `/projects/${projectId}/models`);
  const bytes = await readFile(path.resolve(__dirname, "../../../fixtures/ifc/Ifc2x3_Duplex_Architecture_v2.ifc"));
  const staged = await apiAs<{ version: { id: string }; upload: { method: string; url: string; headers?: Record<string, string> } }>(owner, "POST", `/models/${model!.id}/versions`, {
    fileName: "Ifc2x3_Duplex_Architecture_v2.ifc",
    sizeBytes: bytes.byteLength,
  });
  const put = await fetch(staged.upload.url, { method: staged.upload.method, headers: { ...(staged.upload.headers ?? {}), Origin: APP }, body: bytes });
  expect(put.ok).toBe(true);
  await apiAs(owner, "POST", `/model-versions/${staged.version.id}/complete`, {});
  await waitFor("v2 parsed", async () => ((await apiAs<{ status: string }>(owner, "GET", `/model-versions/${staged.version.id}`)).status === "ready" ? true : undefined));
  const revision = await apiAs<{ inputs: { models: { modelId: string; discipline?: string }[] } }>(owner, "GET", `/revisions/${boq.currentRevision.id}`);
  await apiAs(owner, "PATCH", `/revisions/${boq.currentRevision.id}`, {
    inputs: { models: revision.inputs.models.map((m) => ({ modelId: m.modelId, modelVersionId: staged.version.id, discipline: m.discipline })) },
  });
});

test("F08-AC4: an uncached Duplex v1 -> v2 change report is ready in <= 3 s (median of 3) @perf", async () => {
  const times: number[] = [];
  for (let i = 0; i < 3; i++) {
    // A new run each time, so every report is computed, not read from the cache.
    const later = await generate();
    const started = Date.now();
    const res = await fetch(`${API}/api/v1/runs/${later}/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: APP, Cookie: `boqlet_session=${owner.session}` },
      body: JSON.stringify({ againstRunId: firstRun }),
    });
    expect(res.status).toBe(202);
    const job = (await res.json()) as Job;
    const done = await waitFor("the compare job", async () => {
      const state = await apiAs<Job>(owner, "GET", `/jobs/${job.id}`);
      if (state.status === "failed") throw new Error(`compare job ${job.id} failed`);
      return state.status === "succeeded" ? state : undefined;
    });
    await apiAs(owner, "GET", `/diffs/${done.output!.diffId}/lines`);
    times.push(Date.now() - started);
  }
  report("change report, uncached Duplex v1 -> v2", times, BUDGET.changeReportMs);
  expect(median(times)).toBeLessThanOrEqual(BUDGET.changeReportMs);
});

async function openLarge(page: Page): Promise<number> {
  const started = Date.now();
  await page.goto(url, { waitUntil: "commit" });
  await expect(page.getByTestId("sheet-line").first()).toBeVisible({ timeout: 120_000 });
  return Date.now() - started;
}

test.describe("a 4,000-line BoQ", () => {
  test.beforeAll(async () => {
    const run = await generate();
    expect((await inflateRun(run, LINES)).lines).toBe(LINES);
  });

  test("the first sheet row is visible <= 4 s after navigation (median of 3) @perf", async ({ page }) => {
    await useSession(page.context(), owner);
    await openLarge(page); // a first visit warms the server's caches; it is not counted
    const times: number[] = [];
    for (let i = 0; i < 3; i++) times.push(await openLarge(page));
    report(`first sheet row, ${LINES} lines`, times, BUDGET.firstRowMs);
    expect(median(times)).toBeLessThanOrEqual(BUDGET.firstRowMs);
  });

  test("typing in search never blocks the page > 100 ms (median of 3) @perf", async ({ page }) => {
    // Review G-005 (DEC-353): the pause after which the 3D view follows the search (`TYPING_PAUSE_MS`,
    // src/lib/held-while-typing.ts); a task from then on is the 3D view's repaint, gated as a viewer frame (D-55).
    const PAUSE_MS = 300;
    const VIEWER_FRAME_MS = 250 * factor;
    await page.addInitScript(() => {
      const w = window as unknown as { __longTasks: { start: number; ms: number }[]; __keys: number[] };
      w.__longTasks = [];
      w.__keys = [];
      new PerformanceObserver((list) => list.getEntries().forEach((e) => w.__longTasks.push({ start: e.startTime, ms: e.duration }))).observe({ type: "longtask", buffered: true });
      addEventListener("keydown", () => w.__keys.push(performance.now()), true);
    });
    await useSession(page.context(), owner);
    const typing: number[] = [];
    const repaint: number[] = [];
    for (let i = 0; i < 3; i++) {
      await openLarge(page);
      // The model beside the sheet loaded, and its ghost pass drawn once (`viewer:warm`, scene-view.ts): its load is
      // not the typing's.
      await expect(page.getByTestId("viewer")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
      await page.waitForFunction(() => performance.getEntriesByName("viewer:warm").length > 0, null, { timeout: 60_000 });
      await page.waitForTimeout(1_000);
      await page.evaluate(() => {
        const w = window as unknown as { __longTasks: unknown[]; __keys: unknown[] };
        w.__longTasks = [];
        w.__keys = [];
      });
      const search = page.getByTestId("sheet-search");
      await search.click();
      await search.pressSequentially("wall", { delay: 120 });
      await page.waitForTimeout(1_500);
      const { tasks, keys } = await page.evaluate(() => {
        const w = window as unknown as { __longTasks: { start: number; ms: number }[]; __keys: number[] };
        return { tasks: w.__longTasks, keys: w.__keys };
      });
      const paused = Math.max(...keys) + PAUSE_MS;
      typing.push(Math.round(Math.max(0, ...tasks.filter((t) => t.start < paused).map((t) => t.ms))));
      repaint.push(Math.round(Math.max(0, ...tasks.filter((t) => t.start >= paused).map((t) => t.ms))));
    }
    report(`search, longest task while typing, ${LINES} lines`, typing, BUDGET.searchLongestTaskMs);
    report(`search, the 3D view's repaint once typing pauses, ${LINES} lines`, repaint, VIEWER_FRAME_MS);
    expect(median(typing)).toBeLessThanOrEqual(BUDGET.searchLongestTaskMs);
    expect(median(repaint)).toBeLessThanOrEqual(VIEWER_FRAME_MS);
  });
});

test.describe(`a ${LARGE.toLocaleString("en")}-line BoQ (review B-19, E-30b)`, () => {
  let largeRun: string;
  test.beforeAll(async () => {
    largeRun = await generate();
    expect((await inflateRun(largeRun, LARGE)).lines).toBe(LARGE);
  });

  test("its change report pages: the first lines <= 2 s, no line of the run loaded (median of 3, review E-30b) @perf", async ({ page }) => {
    await useSession(page.context(), owner);
    const changes = `${url}?${new URLSearchParams({ tab: "changes", from: firstRun, to: largeRun }).toString()}`;
    const lineRequests: string[] = [];
    page.on("request", (r) => {
      if (/\/runs\/[^/]+\/lines(\?|$)/.test(r.url()) && r.url().includes(largeRun)) lineRequests.push(r.url());
    });
    const open = async () => {
      const started = Date.now();
      await page.goto(changes, { waitUntil: "commit" });
      await expect(page.getByTestId("change-line").first()).toBeVisible({ timeout: 300_000 });
      return Date.now() - started;
    };
    await open(); // the report is computed once, not counted
    const times: number[] = [];
    for (let i = 0; i < 3; i++) times.push(await open());
    report(`change report, first lines, ${LARGE} lines (paged)`, times, BUDGET.largeActionMs);
    await expect(page.getByTestId("changes-more-lines")).toBeVisible();
    expect(await page.getByTestId("change-line").count()).toBeLessThanOrEqual(FIRST_CHANGE_LINES);
    // The run's lines are never listed whole (a picked element's are read by key).
    expect(lineRequests.filter((u) => !u.includes("limit=1&") && !u.endsWith("limit=1"))).toEqual([]);
    expect(median(times)).toBeLessThanOrEqual(BUDGET.largeActionMs);
  });

  test("opens grouped on the server with its groups collapsed, the first rows visible <= 2 s (median of 3) @perf", async ({ page }) => {
    await useSession(page.context(), owner);
    const open = async () => {
      const started = Date.now();
      await page.goto(url, { waitUntil: "commit" });
      await expect(page.getByTestId("sheet-group").first()).toBeVisible({ timeout: 120_000 });
      return Date.now() - started;
    };
    await open(); // warms the server's caches, not counted
    const times: number[] = [];
    for (let i = 0; i < 3; i++) times.push(await open());
    report(`first rows, ${LARGE} lines (server-grouped)`, times, BUDGET.largeFirstRowsMs);
    await expect(page.getByTestId("large-sheet")).toHaveAttribute("data-total", String(LARGE));
    await expect(page.locator('[data-testid="sheet-group"][data-open="true"]')).toHaveCount(0);
    await expect(page.getByTestId("sheet-line")).toHaveCount(0);
    // A group opens on its own lines, a page at a time. (Diagnosis, review B-19: if its request is still unanswered
    // after 10 s, the database's busy sessions are printed.)
    const watch = setTimeout(async () => {
      const busy = await fetch(`${API}/_test/db-activity`).then((r) => r.text()).catch((e) => String(e));
      console.log(`[diagnose] group lines unanswered after 10 s; database: ${busy}`);
    }, 10_000);
    await page.getByTestId("sheet-group-toggle").first().click();
    await expect(page.getByTestId("sheet-line").first()).toBeVisible({ timeout: 60_000 }).finally(() => clearTimeout(watch));
    // A click anywhere on the line opens its detail, on an editable cell too (review G-003: E-30b's cells took the click).
    // Its whole trace is one read, timed here: the first line detail of the run since its indexing (review G-058, nightly
    // 47415666574 took 43 s), so its statistics may not know the run yet.
    const detailRead = page.waitForResponse((r) => r.url().includes("/lines/by-key"), { timeout: 120_000 });
    const clicked = Date.now();
    await page.getByTestId("sheet-line").first().getByTestId("large-quantity").click();
    await expect(page.getByTestId("line-detail")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("large-quantity-input")).toHaveCount(0);
    expect((await detailRead).ok()).toBe(true);
    const detailMs = Date.now() - clicked;
    report(`line detail, ${LARGE} lines (server-grouped, first read since the inflate)`, [detailMs], BUDGET.largeActionMs);
    expect(median(times)).toBeLessThanOrEqual(BUDGET.largeFirstRowsMs);
    expect(detailMs).toBeLessThanOrEqual(BUDGET.largeActionMs);
  });

  test("above the threshold a person edits a quantity, adds a manual line and groups by storey (review E-30) @perf", async ({ page }) => {
    await useSession(page.context(), owner);
    await page.goto(url, { waitUntil: "commit" });
    await expect(page.getByTestId("large-sheet")).toHaveAttribute("data-editable", "true", { timeout: 120_000 });
    // By storey, on the server: the Duplex's levels.
    await page.getByTestId("group-by").selectOption("~storey");
    await expect(page.getByTestId("sheet-group").first()).toBeVisible({ timeout: 60_000 });
    expect(await page.getByTestId("sheet-group").count()).toBeGreaterThan(1);
    // A quantity edited in its cell, with a reason: the line shows the edit at once.
    await page.getByTestId("sheet-group-toggle").first().click();
    const line = page.getByTestId("sheet-line").first();
    await expect(line).toBeVisible({ timeout: 60_000 });
    await line.getByTestId("large-quantity").dblclick(); // a click opens the line's detail, a double-click edits (G-003)
    await line.getByTestId("large-quantity-input").fill("123.5");
    await line.getByTestId("large-quantity-input").press("Enter");
    await page.getByTestId("reason-input").fill("Measured on site");
    await page.getByTestId("reason-confirm").click();
    await expect(line).toHaveAttribute("data-edited", "true", { timeout: 30_000 });
    await expect(line.getByTestId("large-quantity")).toHaveText("123.5");
    // A manual line: listed on top until the next run places it, and its detail open, without the run asked for it (the
    // run has no such line until the next run: its 404 turned the page into "Not found", review G-057).
    const lineReads: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/lines/by-key")) lineReads.push(r.url());
    });
    await page.getByTestId("add-line").click();
    await page.getByTestId("manual-description").fill("Site fence (E-30)");
    await page.getByTestId("manual-quantity").fill("40");
    await page.getByTestId("manual-save").click();
    await expect(page.getByTestId("large-sheet-pending")).toContainText("Site fence (E-30)", { timeout: 30_000 });
    const detail = page.getByTestId("line-detail");
    await expect(detail).toHaveAttribute("data-pending", "true");
    await expect(detail).toContainText("Site fence (E-30)");
    await expect(page.getByTestId("large-sheet")).toBeVisible();
    expect(lineReads).toEqual([]);
  });

  test("above the threshold a group is ticked by key, the shared filter narrows the groups and a description is edited in its cell, each <= 2 s (review E-30b) @perf", async ({ page }) => {
    await useSession(page.context(), owner);
    // A manual line the run doesn't have yet, listed on top without a position number, whether or not the E-30 test
    // before ran in this worker and added its own (review G-053: the nightly's "empty No." was that line).
    await apiAs(owner, "POST", `/boqs/${boq.id}/manual-items`, { item: { id: "e30b-pending", kind: "preliminary", description: "Hoarding (E-30b)", unit: "m", quantity: 12 } });
    await page.goto(url, { waitUntil: "commit" });
    await expect(page.getByTestId("large-sheet")).toHaveAttribute("data-editable", "true", { timeout: 120_000 });
    await expect(page.getByTestId("sheet-group").first()).toBeVisible({ timeout: 60_000 });
    expect(await page.getByTestId("sheet-group").count()).toBeGreaterThanOrEqual(3);
    // Ticking a whole group: its keys from the server (`/lines/keys`), none of its lines loaded. Three groups, so each
    // tick reads its keys (a group's keys are read once). `check` fails unless the box shows the tick at once, before
    // its keys are read (review G-004); the untick of a group whose keys are known is at once too.
    const ticks: number[] = [];
    for (let i = 0; i < 3; i++) {
      const box = page.getByTestId("sheet-group").nth(i).getByTestId("group-check");
      const started = Date.now();
      await box.check();
      await expect(page.getByTestId("sheet-bulk-bar")).toBeVisible({ timeout: 30_000 });
      ticks.push(Date.now() - started);
      await box.uncheck();
      await expect(page.getByTestId("sheet-bulk-bar")).toHaveCount(0, { timeout: 30_000 });
    }
    report(`tick a group, ${LARGE} lines (server-grouped)`, ticks, BUDGET.largeActionMs);
    // Not one of the group's lines was loaded to tick it (the pending manual line of the test before is listed on top).
    await expect(page.getByTestId("sheet-group").getByTestId("sheet-line")).toHaveCount(0);
    // The shared filter through `/lines`: the groups count only the lines it leaves.
    const filters: number[] = [];
    for (const word of ["wall", "slab", "door"]) {
      const started = Date.now();
      await page.getByTestId("sheet-search").fill(word);
      await expect(page.getByTestId("filtered-count")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("sheet-group").first()).toBeVisible({ timeout: 30_000 });
      filters.push(Date.now() - started);
    }
    report(`filter by search, ${LARGE} lines (server-grouped)`, filters, BUDGET.largeActionMs);
    await page.getByTestId("clear-filters").click();
    // A description edited in its cell shows at once (the edit over the loaded page). The line is one of the opened
    // group's, numbered by the run; the pending manual line on top has no number until the next run places it.
    await expect(page.getByTestId("large-sheet-pending")).toContainText("Hoarding (E-30b)");
    await expect(page.getByTestId("large-sheet-pending").getByTestId("position-no").first()).toBeEmpty();
    await page.getByTestId("sheet-group-toggle").first().click();
    const line = page.getByTestId("sheet-group").first().getByTestId("sheet-line").first();
    await expect(line).toBeVisible({ timeout: 60_000 });
    await expect(line.getByTestId("position-no")).not.toBeEmpty();
    await line.getByTestId("large-description").dblclick();
    await line.getByTestId("large-cell-input").fill("Renamed in the large sheet (E-30b)");
    await line.getByTestId("large-cell-input").press("Enter");
    await expect(line).toHaveAttribute("data-edited", "true", { timeout: 30_000 });
    await expect(line.getByTestId("large-description")).toHaveText("Renamed in the large sheet (E-30b)");
    expect(median(ticks)).toBeLessThanOrEqual(BUDGET.largeActionMs);
    expect(median(filters)).toBeLessThanOrEqual(BUDGET.largeActionMs);
  });
});

/**
 * Review D-55: a 200k-element model stays interactive (overview.md "Viewer: 200k elements"). No such model is in the
 * corpus, so the Viewer tab of the Duplex BoQ is served a synthetic one in place of its model version's scene and
 * geometry (`page.route`): 200,000 one-metre boxes on a grid, one glTF node per GlobalId sharing one mesh, as the
 * engine writes them. Measured: the cold load to every element drawn, picking (the `viewer:pick` measure, median of
 * 3 clicks), and the longest main-thread task while changing the colour mode (until its frame is on the canvas,
 * `viewer:shown`, and a second on) and while orbiting (medians of 3). Review G-109 (DEC-373): without a GPU (CI's
 * runners) the viewer draws each frame off screen and shows it once drawn, so the page is not held while it is
 * rasterised, and a click made meanwhile is picked once that frame is shown; how long the frame takes to show and how
 * long a click waited are printed too (no budget: a frame of 200k boxes rasterised in software).
 */
const MODEL_ELEMENTS = 200_000;
const VIEWER_BUDGET = { readyMs: 60_000 * factor, pickMs: 100 * factor, longestTaskMs: 250 * factor };

/** A GLB of `count` unit boxes on a 500-wide grid (nodes named by a synthetic GlobalId), and its scene index. */
function syntheticModel(count: number) {
  const guid = (i: number) => `perf${i.toString(36).padStart(8, "0")}`;
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1]);
  const indices = new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  const bin = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(indices.buffer)]);
  const nodes = Array.from({ length: count }, (_, i) => ({ name: guid(i), mesh: 0, translation: [(i % 500) * 2, Math.floor(i / 500) * 2, 0] }));
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: "VEC3", min: [0, 0, 0], max: [1, 1, 1] },
      { bufferView: 1, componentType: 5123, count: 36, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
    ],
    buffers: [{ byteLength: bin.length }],
  };
  const pad = (b: Buffer, fill: number) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const jsonChunk = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const binChunk = pad(bin, 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
  const chunk = (data: Buffer, type: number) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(type, 4);
    return Buffer.concat([head, data]);
  };
  const glb = Buffer.concat([header, chunk(jsonChunk, 0x4e4f534a), chunk(binChunk, 0x004e4942)]);
  const elements = Object.fromEntries(nodes.map((n, i) => [n.name, { ifcClass: i % 5 ? "IfcWall" : "IfcSlab", name: n.name, storey: `Level ${Math.floor(i / 20_000)}` }]));
  return { glb, scene: JSON.stringify({ elements, spaces: [], openings: [] }) };
}

test.describe("a 200k-element model in the viewer (review D-55)", () => {
  let versionIds: string[] = [];
  let model: ReturnType<typeof syntheticModel>;
  test.beforeAll(async () => {
    const run = await generate();
    const detail = await apiAs<{ snapshotVersions?: { models?: { modelVersionId: string }[] } }>(owner, "GET", `/runs/${run}`);
    versionIds = (detail.snapshotVersions?.models ?? []).map((m) => m.modelVersionId);
    expect(versionIds.length).toBeGreaterThan(0);
    model = syntheticModel(MODEL_ELEMENTS);
  });

  test("loads, picks within 100 ms, and no task over 250 ms while recolouring or orbiting (medians of 3) @perf @perf-viewer", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __longTasks: number[] };
      w.__longTasks = [];
      new PerformanceObserver((list) => list.getEntries().forEach((e) => w.__longTasks.push(e.duration))).observe({ type: "longtask", buffered: true });
    });
    for (const id of versionIds) {
      await page.route(`**/model-versions/${id}/scene`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: model.scene }));
      await page.route(`**/model-versions/${id}/geometry`, (route) => route.fulfill({ status: 200, contentType: "model/gltf-binary", body: model.glb }));
    }
    // A picked box's lines: the run doesn't know the synthetic GlobalIds (its own read would be a 404, the not-found page).
    await page.route(/\/runs\/[^/]+\/elements\/perf[^/?]+$/, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ guid: decodeURIComponent(route.request().url().split("/").pop()!), lines: [] }) }),
    );
    await useSession(page.context(), owner);
    const started = Date.now();
    await page.goto(`${url}?tab=viewer`, { waitUntil: "commit" });
    const viewer = page.getByTestId("viewer");
    await expect(viewer).toHaveAttribute("data-meshes", String(MODEL_ELEMENTS * versionIds.length), { timeout: 300_000 });
    const readyMs = Date.now() - started;
    report(`viewer ready, ${MODEL_ELEMENTS} elements (cold)`, [readyMs], VIEWER_BUDGET.readyMs);
    // The viewer's passes built once the page is idle (`viewer:warm`, scene-view.ts; review G-005, G-006): the first
    // click is timed as every later one.
    await page.waitForFunction(() => performance.getEntriesByName("viewer:warm").length > 0, null, { timeout: 120_000 });
    await page.waitForTimeout(1_000);

    /** How long after `since` (the page's clock) a frame was shown, waiting for it (review G-109). */
    const shownAfter = async (since: number) =>
      Math.round(
        await page
          .waitForFunction((t) => {
            const m = performance.getEntriesByName("viewer:shown").at(-1);
            return m && m.startTime > t ? m.startTime - t : false;
          }, since, { timeout: 60_000 })
          .then((h) => h.jsonValue() as Promise<number>),
      );
    const now = () => page.evaluate(() => performance.now());
    const printInfo = (name: string, values: number[]) => console.log(`[perf] ${JSON.stringify({ name, ms: median(values), runs: values, against: "java", ...(factor > 1 ? { timeFactor: factor } : {}) })}`);
    const longestWhile = async (act: () => Promise<void>) => {
      await page.evaluate(() => ((window as unknown as { __longTasks: number[] }).__longTasks = []));
      await act();
      await page.waitForTimeout(1_000);
      return Math.round(await page.evaluate(() => Math.max(0, ...(window as unknown as { __longTasks: number[] }).__longTasks)));
    };

    // Picking: clicks around the canvas's centre, where the fitted grid is (review G-006: the clicks at its upper left
    // fell beside the grid and found nothing), each timed by the viewer itself, with whether it found an element.
    const canvas = page.getByTestId("viewer-canvas").locator("canvas");
    const size = (await canvas.boundingBox())!;
    const picks: number[] = [];
    const hits: boolean[] = [];
    const waited: number[] = [];
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => performance.clearMeasures("viewer:pick"));
      await canvas.click({ position: { x: size.width / 2 + (i - 1) * 6, y: size.height / 2 + (i - 1) * 4 } });
      // Without a GPU a click while a frame is being drawn is picked once it is shown (review G-109): waited for.
      const pick = await page
        .waitForFunction(() => {
          const m = performance.getEntriesByName("viewer:pick").at(-1) as PerformanceMeasure | undefined;
          const detail = (m?.detail ?? {}) as { hit?: boolean; waited?: number };
          return m ? { ms: m.duration, hit: detail.hit === true, waited: detail.waited ?? 0 } : false;
        }, null, { timeout: 30_000 })
        .then((h) => h.jsonValue() as Promise<{ ms: number; hit: boolean; waited: number }>)
        .catch(() => null);
      picks.push(Math.round(pick?.ms ?? Infinity));
      hits.push(pick?.hit ?? false);
      waited.push(Math.round(pick?.waited ?? 0));
    }
    report(`viewer pick, ${MODEL_ELEMENTS} elements`, picks, VIEWER_BUDGET.pickMs);
    printInfo(`viewer pick, waited for a frame being drawn, ${MODEL_ELEMENTS} elements`, waited);
    expect(hits, "every click on the grid picks an element").toEqual([true, true, true]);
    await expect(viewer).toHaveAttribute("data-picked", "1");

    const recolour: number[] = [];
    const recolourShown: number[] = [];
    for (const mode of ["type", "code", "type"])
      recolour.push(
        await longestWhile(async () => {
          const since = await now();
          await page.getByTestId("viewer-mode").selectOption(mode);
          recolourShown.push(await shownAfter(since));
        }),
      );
    report(`viewer recolour, longest task, ${MODEL_ELEMENTS} elements`, recolour, VIEWER_BUDGET.longestTaskMs);
    printInfo(`viewer recolour, frame shown after, ${MODEL_ELEMENTS} elements`, recolourShown);

    const box = (await canvas.boundingBox())!;
    const orbit: number[] = [];
    for (let i = 0; i < 3; i++)
      orbit.push(
        await longestWhile(async () => {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          for (let s = 1; s <= 20; s++) await page.mouse.move(box.x + box.width / 2 + s * 8, box.y + box.height / 2 + s * 3);
          await page.mouse.up();
        }),
      );
    report(`viewer orbit, longest task, ${MODEL_ELEMENTS} elements`, orbit, VIEWER_BUDGET.longestTaskMs);

    expect(readyMs).toBeLessThanOrEqual(VIEWER_BUDGET.readyMs);
    expect(median(picks)).toBeLessThanOrEqual(VIEWER_BUDGET.pickMs);
    expect(median(recolour)).toBeLessThanOrEqual(VIEWER_BUDGET.longestTaskMs);
    expect(median(orbit)).toBeLessThanOrEqual(VIEWER_BUDGET.longestTaskMs);
  });
});
