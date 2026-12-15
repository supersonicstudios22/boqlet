// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import readiness from "../../../messages/en/readiness.json";
import { ApiError } from "@/api/errors";
import type { ReadinessCheck as Check, ReadinessClient, ReadinessReport } from "./readiness-api";
import { readinessCheckEnabled, readinessMaxMb } from "./config";

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { readiness } as never, namespace: namespace as never }),
    useLocale: () => "en",
  };
});
// variant and size are styling only
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));

const { ReadinessCheck } = await import("./readiness-check");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REPORT: ReadinessReport = {
  schemaVersion: "1",
  scoreRule: "readiness-score/1",
  engineVersion: "0.1.0",
  header: { ifcSchema: "IFC2X3", authoringApp: "Some Authoring Tool 2026", sizeBytes: 2_400_000 },
  elements: { total: 218, byClass: [{ ifcClass: "IfcWall", count: 57, withBaseQuantities: 0, baseQuantityShare: 0 }] },
  baseQuantities: { elements: 0, share: 0 },
  proxies: { count: 0, share: 0 },
  materials: { checked: 120, missing: 11, share: 0.092 },
  typeNames: { missing: 0, share: 0 },
  names: { distinct: 78, unrecognised: 32, top: [{ field: "type_name", name: "1000mm", count: 18, readByRules: true }] },
  storeys: { count: 2, list: [{ name: "Level 1", elevation: 0, elements: 103 }, { elevation: 3.1, elements: 93 }], elementsWithoutStorey: 0 },
  questions: { total: 3, blocking: 1, byKind: [{ kind: "contradiction", count: 2 }, { kind: "unknown_name", count: 1 }], ruleSet: "as-modelled@1.7.1", dictionaries: ["global-seed"] },
  openings: { total: 50, withoutHost: 0, withoutFilling: 12, doorsAndWindows: 38, doorsAndWindowsWithoutOpening: 0 },
  trades: [
    { trade: "structure", elements: 45, score: 68, band: "fair", parts: { baseQuantities: 0, geometry: 0.956, materials: 0.725 } },
    { trade: "walls", elements: 57, score: 85, band: "good", parts: { baseQuantities: 1 } },
    { trade: "openings", elements: 0 },
    { trade: "finishes", elements: 34, score: 30, band: "poor", parts: { geometry: 0.3 } },
  ],
  fixes: [
    { code: "base_quantities", severity: "high", count: 218, share: 1, links: ["ifc-base-quantities-explained", "revit-ifc-export-for-quantities"] },
    { code: "missing_materials", severity: "medium", count: 11, share: 0.092, links: [] },
  ],
};

const check = (over: Partial<Check>): Check => ({ status: "queued", expiresAt: "2026-12-15T12:00:00Z", fileName: "House.ifc", ...over });

function fakeClient(states: Check[], over: Partial<ReadinessClient> = {}) {
  const calls = { start: [] as unknown[], get: 0 };
  const client: ReadinessClient = {
    start: async (file, challenge) => {
      calls.start.push({ ...file, challenge });
      return { id: "t".repeat(43), maxMb: 50, expiresAt: "2026-12-15T12:00:00Z", upload: { method: "PUT", url: "https://storage.test/put" } };
    },
    upload: async (_instructions, _file, onProgress) => {
      onProgress(0.5);
      onProgress(1);
    },
    complete: async () => check({ status: "queued", position: 1 }),
    get: async () => states[Math.min(calls.get++, states.length - 1)]!,
    ...over,
  };
  return { client, calls };
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function choose(container: HTMLElement, name: string, size: number) {
  const input = container.querySelector<HTMLInputElement>("input[type=file]")!;
  const file = new File([new Uint8Array(Math.min(size, 16))], name);
  Object.defineProperty(file, "size", { value: size });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
}

async function submit(container: HTMLElement) {
  await act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
}

describe("the readiness check", () => {
  it("waits for the human check, uploads, follows the check and shows the report with the sign-up call", async () => {
    const { client, calls } = fakeClient([
      check({ status: "processing", progress: { stage: "geometry", pct: 40 } }),
      check({ status: "succeeded", report: REPORT }),
    ]);
    const slots: number[] = [];
    let answer: ((response: string | null) => void) | null = null;
    const page = mount(
      <ReadinessCheck
        client={client}
        pollMs={1}
        humanCheck={({ onChange, resetKey }) => {
          slots.push(resetKey);
          answer = onChange;
          return <span data-testid="widget" />;
        }}
      />,
    );
    expect(page.querySelector("[data-testid=widget]")).not.toBeNull();
    choose(page, "House.ifc", 2_400_000);
    const button = page.querySelector<HTMLButtonElement>("button[type=submit]")!;
    expect(button.disabled).toBe(true);
    expect(page.textContent).toContain(readiness.humanCheck.needed);
    act(() => answer!("token-from-widget"));
    expect(button.disabled).toBe(false);

    await submit(page);
    await settle();
    expect(calls.start).toEqual([{ name: "House.ifc", size: 2_400_000, challenge: "token-from-widget" }]);
    expect(Math.max(...slots)).toBeGreaterThan(0);                 // the widget is reset once its answer is used

    // The report: a meter per scored trade, the unscored one says so, fixes with their guides, the tables.
    const meters = [...page.querySelectorAll("[role=meter]")];
    expect(meters.map((m) => m.getAttribute("aria-valuenow"))).toEqual(["68", "85", "30"]);
    expect(meters[0]!.getAttribute("aria-label")).toBe("Structure and concrete: 68 of 100, fair");
    expect(page.textContent).toContain(readiness.report.trades.noElements);
    const fixes = [...page.querySelectorAll("ol > li")];
    expect(fixes[0]!.textContent).toContain(readiness.report.fixes.base_quantities.title);
    expect(fixes[0]!.textContent).toContain("218 elements have no base quantity set");
    expect([...fixes[0]!.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/blog/ifc-base-quantities-explained",
      "/blog/revit-ifc-export-for-quantities",
    ]);
    expect(page.textContent).toContain("Type name");                      // a name's field, worded
    expect(page.textContent).toContain(readiness.report.questions.kinds.contradiction);
    expect(page.textContent).toContain(readiness.report.storeys.unnamed);
    expect(page.querySelectorAll("table th[scope=col]").length).toBeGreaterThan(0);
    const cta = [...page.querySelectorAll("a")].find((a) => a.textContent === readiness.cta.action)!;
    expect(cta.getAttribute("href")).toBe("/sign-up?ref=readiness");
  });

  it("says how long to wait when the hour's checks are used up, and resets the widget", async () => {
    const { client } = fakeClient([], {
      start: async () => {
        throw new ApiError(429, "rate_limited", "Too many requests.", { retryAfterSeconds: 1190 });
      },
    });
    const slots: number[] = [];
    const page = mount(
      <ReadinessCheck
        client={client}
        humanCheck={({ onChange, resetKey }) => {
          slots.push(resetKey);
          if (resetKey === 0) queueMicrotask(() => onChange("ok"));
          return null;
        }}
      />,
    );
    await settle(2);
    choose(page, "House.ifc", 1000);
    await submit(page);
    await settle(2);
    expect(page.querySelector("[role=alert]")!.textContent).toBe("You have used the free checks for this hour. Try again in 20 minutes.");
    expect(slots.at(-1)).toBe(1);
  });

  it("refuses a file that is not .ifc or over the limit before sending anything", async () => {
    const { client, calls } = fakeClient([]);
    const page = mount(<ReadinessCheck client={client} maxMb={10} />);
    choose(page, "House.ifczip", 1000);
    await submit(page);
    expect(page.querySelector("[role=alert]")!.textContent).toContain("Only .ifc files");
    choose(page, "House.ifc", 10_000_001);
    await submit(page);
    expect(page.querySelector("[role=alert]")!.textContent).toBe(
      "The file is larger than 10 MB. Check a smaller model, or create an account for larger files.",
    );
    expect(calls.start).toEqual([]);
  });

  it("shows why the engine could not check the model, and still offers the sign-up", async () => {
    const { client } = fakeClient([check({ status: "failed", error: { code: "parse_error", message: "Could not parse IFC model" } })]);
    const page = mount(<ReadinessCheck client={client} pollMs={1} />);
    choose(page, "House.ifc", 1000);
    await submit(page);
    await settle();
    expect(page.querySelector("[role=alert]")!.textContent).toBe(readiness.errors.parse_error);
    expect([...page.querySelectorAll("a")].some((a) => a.getAttribute("href") === "/sign-up?ref=readiness")).toBe(true);
  });

  it("shows the queue position while the check waits", async () => {
    // The answer to the upload's completion: no poll comes in the test's time.
    const { client } = fakeClient([], { complete: async () => check({ status: "queued", position: 3 }) });
    const page = mount(<ReadinessCheck client={client} pollMs={60_000} />);
    choose(page, "House.ifc", 1000);
    await submit(page);
    await settle(3);
    expect(page.textContent).toContain("In the queue: 3 checks ahead of yours.");
    expect(page.querySelector("progress")).not.toBeNull();
  });
});

describe("the readiness check's settings", () => {
  it("is off unless the flag says true, and takes 50 MB unless told otherwise", () => {
    expect(readinessCheckEnabled({})).toBe(false);
    expect(readinessCheckEnabled({ BOQLET_READINESS_CHECK: "false" })).toBe(false);
    expect(readinessCheckEnabled({ BOQLET_READINESS_CHECK: " TRUE " })).toBe(true);
    expect(readinessMaxMb({})).toBe(50);
    expect(readinessMaxMb({ BOQLET_READINESS_MAX_MB: "20" })).toBe(20);
    expect(readinessMaxMb({ BOQLET_READINESS_MAX_MB: "-1" })).toBe(50);
    expect(readinessMaxMb({ BOQLET_READINESS_MAX_MB: "500" })).toBe(50);
  });
});
