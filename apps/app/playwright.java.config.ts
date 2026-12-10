import { defineConfig, devices } from "@playwright/test";
import { timeFactor } from "../../tests/support/time-factor.mjs";

/**
 * The browser smoke suite against the Java backend (FE-041/FE-043, `e2e-java/`): the app with the
 * native adapter (P50), proxying `/api/v1` to a Java instance with native sign-in. The JUnit test
 * `NativeWorkerTest#browserSmokeAgainstJava` starts Java (PostgreSQL, object storage, MailHog, the
 * engine workers) and runs this config with:
 *
 * - `BOQLET_JAVA_API`: the Java instance's base URL (its `/api/v1` and `/_test`);
 * - `BOQLET_JAVA_APP`: the app's origin, which Java checks on every state-changing request (the harness passes
 *   its own, `http://localhost:3100` unless `BOQLET_JAVA_APP` moves it: a second harness in another checkout, G-108);
 * - `BOQLET_SUITE_MAILHOG`: MailHog's HTTP API.
 *
 * Its own dev build folder (`.next-java`), so it runs beside `npm run dev:app` on port 3000.
 *
 * On a loaded machine every timeout is multiplied by `BOQLET_TEST_TIME_FACTOR` (review B-08), and a
 * test that failed only by its timeout is tried once more (e2e-java/fixtures.ts); tests that pass on
 * the retry are listed as flaky (e2e-java/flaky-reporter.ts).
 */
const factor = timeFactor();
// The UI performance spec (`@perf`, e2e-java/perf.spec.ts, review B-07) runs only when asked, on a production
// build (its numbers mean little on `next dev`): the nightly job sets BOQLET_BROWSER_PERF=1.
const perf = process.env.BOQLET_BROWSER_PERF === "1";
const app = new URL(process.env.BOQLET_JAVA_APP ?? "http://localhost:3100");
const api = process.env.BOQLET_JAVA_API;
if (!api) throw new Error("BOQLET_JAVA_API is not set: run the suite through NativeWorkerTest#browserSmokeAgainstJava.");
// CI runs the suite in parallel jobs (review G-054): `BOQLET_BROWSER_SMOKE_SHARD=1/2` runs the first of two shares
// of the spec files (Playwright's own split, so a new spec is never left out).
const shardSpec = process.env.BOQLET_BROWSER_SMOKE_SHARD || undefined;
const shardParts = shardSpec?.match(/^([1-9]\d*)\/([1-9]\d*)$/);
if (shardSpec && !shardParts) throw new Error(`BOQLET_BROWSER_SMOKE_SHARD must look like 1/2, not ${shardSpec}`);
// An acceptance run of a flaky-prone spec (review G-026, G-028): `BOQLET_BROWSER_SMOKE_REPEAT_EACH=10` with a filter runs
// each chosen test ten times (Playwright's `repeatEach`), through the harness like every other run.
const repeatSpec = process.env.BOQLET_BROWSER_SMOKE_REPEAT_EACH || undefined;
if (repeatSpec && !/^[1-9]\d*$/.test(repeatSpec)) throw new Error(`BOQLET_BROWSER_SMOKE_REPEAT_EACH must be a whole number from 1, not ${repeatSpec}`);
const node = JSON.stringify(process.env.BOQLET_NODE ?? process.execPath);
const next = JSON.stringify(require.resolve("next/dist/bin/next"));

export default defineConfig({
  testDir: "e2e-java",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  grepInvert: perf ? undefined : /@perf/,
  repeatEach: repeatSpec ? Number(repeatSpec) : undefined,
  shard: shardParts ? { current: Number(shardParts[1]), total: Number(shardParts[2]) } : null,
  // Only a timeout is retried: e2e-java/fixtures.ts fails the retry of any other failure at once.
  retries: 1,
  reporter: [["list"], ["./e2e-java/flaky-reporter.ts"]],
  // The dev server compiles a route on its first visit; that can take several seconds.
  expect: { timeout: 20_000 * factor },
  timeout: 180_000 * factor,
  outputDir: "test-results/java",
  // Compiles every route the tests visit once, after the app is up (e2e-java/global-setup.ts).
  globalSetup: "./e2e-java/global-setup.ts",
  use: { baseURL: app.origin, trace: "retain-on-failure", ...devices["Desktop Chrome"] },
  webServer: {
    command: perf
      ? `${node} scripts/pseudo-locale.mjs && ${node} ${next} build && ${node} ${next} start --port ${app.port}`
      : `${node} scripts/pseudo-locale.mjs && ${node} ${next} dev --port ${app.port}`,
    url: app.origin,
    env: {
      API_PROXY_TARGET: api,
      NEXT_DIST_DIR: perf ? ".next-java-perf" : ".next-java",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    reuseExistingServer: false,
    timeout: (perf ? 600_000 : 240_000) * factor,
    stdout: "pipe",
  },
});
