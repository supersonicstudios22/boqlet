// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * QA BUG-044: unarchiving a company preset needs room in the plan's company-preset limit; the API answers
 * `402 limit_reached` (`libraryOrgPresets`), and Unarchive in the Library then shows the limit dialog, with no
 * "something went wrong" toast and no promise left rejected.
 */

const answer = vi.hoisted(() => ({ status: 402, body: {} as unknown }));
// An absolute base, so the request can be made outside a page.
vi.mock("@/config", () => ({ APP_NAME: "boqlet", API_BASE_URL: "http://api.test/api/v1" }));
vi.stubGlobal(
  "fetch",
  vi.fn(async () => new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "Content-Type": "application/json" } })),
);

const { registerGlobalErrorHandler } = await import("@/api/global-errors");
const { makeQueryClient } = await import("@/api/query-client");
const { useUnarchivePreset } = await import("./library");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe("QA BUG-044 Unarchive at the company-preset limit", () => {
  it("a 402 from POST /presets/{id}/unarchive opens the limit dialog with the limit's numbers, and nothing else", async () => {
    const details = { limit: "libraryOrgPresets", current: 1, max: 1 };
    answer.status = 402;
    answer.body = { code: "limit_reached", message: "", details };
    const limitReached = vi.fn();
    const failed = vi.fn();
    const off = [registerGlobalErrorHandler("limitReached", limitReached), registerGlobalErrorHandler("failed", failed)];
    const done = vi.fn();
    let unarchive!: ReturnType<typeof useUnarchivePreset>;
    function Probe() {
      unarchive = useUnarchivePreset("p1");
      return null;
    }
    root = createRoot(document.createElement("div"));
    act(() => root!.render(<QueryClientProvider client={makeQueryClient()}><Probe /></QueryClientProvider>));
    try {
      // As the button does: `mutate` with the toast on success, so a refusal leaves no rejected promise.
      await act(async () => {
        unarchive.mutate(undefined, { onSuccess: done });
        await vi.waitFor(() => expect(unarchive.isError).toBe(true));
      });
      expect(unarchive.error).toMatchObject({ status: 402 });
      expect(limitReached).toHaveBeenCalled();
      expect(limitReached.mock.calls[0]![0]).toMatchObject({ status: 402, code: "limit_reached", details });
      expect(failed).not.toHaveBeenCalled();
      expect(done).not.toHaveBeenCalled();
    } finally {
      off.forEach((f) => f());
    }
  });

  it("the Unarchive button uses `mutate`, not an awaited `mutateAsync` whose refusal nothing catches", () => {
    const src = readFileSync(path.resolve(__dirname, "../../features/library/preset-page.tsx"), "utf8");
    expect(src).not.toMatch(/await unarchive\.mutateAsync\(\)/);
    expect(src).toMatch(/unarchive\.mutate\(undefined, \{ onSuccess:/);
  });
});
