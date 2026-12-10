// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import models from "../../../messages/en/models.json";

/**
 * BUG-010: the size check before an upload follows the org's own limit (`getEntitlements`: overrides and the
 * org's plan version included), as the API does; not the public plan list's.
 */

vi.mock("next-intl", async () => {
  const { createTranslator, createFormatter } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { models } as never, namespace: namespace as never }),
    useFormatter: () => createFormatter({ locale: "en" }),
  };
});
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("@/components/dimension-rule", () => ({ DimensionRule: () => null }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/api/client", () => ({ api: {} }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "org-1", planId: "free" } }) }));

const state = vi.hoisted(() => ({ plans: [] as { id: string; entitlements: { maxModelVersionMb: number } }[], orgLimit: undefined as number | undefined, asked: [] as unknown[] }));
// The public plan list: what the check read before (the plan's current version, without the org's overrides).
vi.mock("@/api/hooks/models", () => ({ usePlans: () => ({ data: state.plans }) }));
vi.mock("@/api/hooks/billing", () => ({
  useEntitlements: (orgId: string | undefined) => {
    state.asked.push(orgId);
    return { data: state.orgLimit === undefined ? undefined : { planId: "free", limits: { maxModelVersionMb: state.orgLimit }, usage: {} } };
  },
}));

const { useFileCheck } = await import("./upload-button");

/** A file of a given size that starts like IFC, without holding its bytes. */
const ifc = (size: number, name = "S10.ifc") =>
  ({ name, size, slice: () => ({ arrayBuffer: async () => new TextEncoder().encode("ISO-10303-21;\nHEADER;").buffer }) }) as unknown as File;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
/** The hook's check as a component gets it, run on one file. */
async function check(file: File) {
  let run: ((file: File) => Promise<string | null>) | undefined;
  function Probe() {
    run = useFileCheck();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  const answer = await run!(file);
  act(() => root.unmount());
  return answer;
}

describe("BUG-010 the size check before an upload", () => {
  it("lets through a file over the public plan's size when the org's own limit allows it", async () => {
    state.plans = [{ id: "free", entitlements: { maxModelVersionMb: 50 } }];
    state.orgLimit = 100;
    expect(await check(ifc(65_078_748))).toBeNull();
    expect(state.asked).toContain("org-1");
  });

  it("refuses by the org's limit, in words, also when the org's plan is not in the public list", async () => {
    state.plans = [];                       // a hidden plan: not in GET /plans
    state.orgLimit = 50;
    expect(await check(ifc(65_078_748))).toBe("This file is 65.1 MB; your plan allows files up to 50 MB.");
    expect(await check(ifc(50_000_000))).toBeNull();
  });

  it("refuses by the org's limit when it is below the plan's current version", async () => {
    state.plans = [{ id: "free", entitlements: { maxModelVersionMb: 200 } }];
    state.orgLimit = 50;
    expect(await check(ifc(65_078_748))).toMatch(/up to 50 MB/);
  });

  it("leaves the size to the API until the org's limits are loaded", async () => {
    state.plans = [{ id: "free", entitlements: { maxModelVersionMb: 50 } }];
    state.orgLimit = undefined;
    expect(await check(ifc(65_078_748))).toBeNull();
  });
});
