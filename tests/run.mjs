#!/usr/bin/env node
// Runs a shared suite: `node run.mjs contract|scenarios|perf|modules [file,file]` (perf: TS-002 API latency; modules:
// the optional modules' suites, against a backend with the module on for the platform, e.g. the pricing module with
// BOQLET_MODULES_PRICING_ENABLED=true; never part of the core's suites, P36).
// Against API_URL=<base>/api/v1: a Java instance with the test-only routes, which NativeWorkerTest
// (services/api) starts before it runs this script, or with BOQLET_TARGET=local the local Docker
// stack (`npm run local:suites`; docs/testing/README.md).
// Plain Node so it runs the same on Windows and in CI.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const suite = process.argv[2];
if (suite !== "contract" && suite !== "scenarios" && suite !== "perf" && suite !== "modules") {
  console.error("usage: node run.mjs contract|scenarios|perf|modules [file,file]");
  process.exit(2);
}

// The suites need a harness that makes the seeded people and opens their sessions. Inside the Java
// test harness (NativeWorkerTest) that is its test-only routes (SuiteSupport), native sign-in and the six
// seeded users it passes as BOQLET_JAVA_SUITE_USERS. Against the local Docker stack
// (BOQLET_TARGET=local, `npm run local:suites`) this script does it, through the stack's own sign-up
// links and native sign-in (support/local-stack.mjs).
if (!process.env.BOQLET_JAVA_SUITE_USERS) {
  if (process.env.BOQLET_TARGET === "local") {
    const { provisionLocal } = await import("./support/local-provision.mjs");
    await provisionLocal();
  } else {
    console.error(
      `[tests] the ${suite} suite needs a harness: inside the Java test harness (NativeWorkerTest), or the local stack.\n` +
        "  Local stack: npm run local:up, then npm run local:suites (BOQLET_TARGET=local).\n" +
        "  Java harness: mvn -f services/api/pom.xml verify, with BOQLET_NATIVE_WORKER_PYTHON, BOQLET_NATIVE_NODE\n" +
        "  (and BOQLET_NATIVE_SCENARIOS=1 for the scenarios, BOQLET_API_PERF=1 for perf). See docs/testing/README.md.",
    );
    process.exit(2);
  }
}

// Vitest needs one spelling of the path on Windows (see apps/app/scripts/vitest.mjs).
if (/^[a-z]:/.test(process.cwd())) process.chdir(process.cwd()[0].toUpperCase() + process.cwd().slice(1));

let code = 1;
try {
  const require = createRequire(path.join(process.cwd(), "package.json"));
  const { startVitest } = await import(pathToFileURL(require.resolve("vitest/node")).href);
  // An optional file filter after the suite: `node run.mjs scenarios library`; several are comma-separated.
  const only = process.argv.slice(3).find((a) => !a.startsWith("--"));
  const filters = only ? only.split(",").filter(Boolean).map((name) => `${suite}/${name}`) : [`${suite}/`];
  // CI runs the scenarios in parallel jobs (review G-054): `BOQLET_SCENARIO_SHARD=1/2` runs the first of two
  // shares of the files (Vitest's own split, so a new file is never left out). The scenarios only.
  const shard = suite === "scenarios" ? process.env.BOQLET_SCENARIO_SHARD || undefined : undefined;
  if (shard && !/^[1-9]\d*\/[1-9]\d*$/.test(shard)) throw new Error(`BOQLET_SCENARIO_SHARD must look like 1/2, not ${shard}`);
  const vitest = await startVitest("test", filters, { run: true, root: here, config: path.join(here, "vitest.config.ts"), shard });
  code = process.exitCode ?? (vitest?.state.getCountOfFailedTests() ? 1 : 0);
  await vitest?.close();
} catch (failed) {
  console.error(failed);
}
process.exit(code);
