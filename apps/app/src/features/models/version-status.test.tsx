// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import models from "../../../messages/en/models.json";

/** TF-020: Retry on a failed parse only for people who may upload (`editModels`) and failures that can be retried. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { models } as never, namespace: namespace as never }) };
});
vi.mock("@tanstack/react-query", () => ({
  useMutation: (options: { mutationFn: () => Promise<unknown> }) => ({ mutate: () => void options.mutationFn(), isPending: false }),
  useQueryClient: () => ({}),
}));
const posted: { path: string; params: unknown }[] = [];
vi.mock("@/api/client", () => ({ api: { POST: async (path: string, init: { params: unknown }) => void posted.push({ path, params: init.params }) } }));
vi.mock("@/api/hooks/models", () => ({ useJobProgress: () => ({ data: undefined }) }));
vi.mock("@/components/dimension-rule", () => ({ DimensionRule: () => null }));
vi.mock("@/components/ui/button", () => ({
  // variant and size are styling only
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
const scope = vi.hoisted(() => ({ editModels: false }));
vi.mock("@/features/projects/project-context", () => ({ useOptionalProjectScope: () => ({ can: (p: string) => p === "editModels" && scope.editModels }) }));

const { VersionStatus } = await import("./version-status");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});
const failed = (error: Record<string, unknown>) => ({ id: "v1", status: "failed", error }) as never;
function retryShown(version: never) {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<VersionStatus version={version} detailed />));
  return [...host.querySelectorAll("button")].some((b) => b.textContent === models.status.retry);
}

describe("TF-020 VersionStatus retry", () => {
  it("is not offered to someone who can't upload", () => {
    scope.editModels = false;
    expect(retryShown(failed({ code: "engine_unavailable", message: "x" }))).toBe(false);
  });
  it("is offered to an uploader for a failure that can be retried", () => {
    scope.editModels = true;
    expect(retryShown(failed({ code: "engine_unavailable", message: "x" }))).toBe(true);
    expect(retryShown(failed({ code: "timeout", message: "x", details: { retryable: true } }))).toBe(true);
  });
  it("is not offered when the API says the failure is final, or the file is wrong", () => {
    scope.editModels = true;
    expect(retryShown(failed({ code: "parse_failed", message: "x", details: { retryable: false } }))).toBe(false);
    expect(retryShown(failed({ code: "not_ifc", message: "x" }))).toBe(false);
  });
});

describe("QA BUG-019: a queued or processing parse can be cancelled", () => {
  const busy = (status: string, parseJobId: string | null = "job-1") => ({ id: "v1", status, parseJobId }) as never;
  function cancelButton(version: never, detailed = true) {
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<VersionStatus version={version} detailed={detailed} />));
    return host.querySelector<HTMLButtonElement>("[data-testid=version-cancel]");
  }
  it("is offered to an uploader while queued and while processing, and cancels the version's parse job", () => {
    scope.editModels = true;
    expect(cancelButton(busy("queued"))?.textContent).toBe("Cancel processing");
    act(() => root?.unmount());
    const button = cancelButton(busy("processing"))!;
    posted.length = 0;
    act(() => button.click());
    expect(posted).toEqual([{ path: "/jobs/{jobId}/cancel", params: { path: { jobId: "job-1" } } }]);
  });
  it("is not offered to someone who can't upload, in a table's tag, or once the parse is over", () => {
    scope.editModels = false;
    expect(cancelButton(busy("queued"))).toBeNull();
    act(() => root?.unmount());
    scope.editModels = true;
    expect(cancelButton(busy("queued"), false)).toBeNull();
    act(() => root?.unmount());
    expect(cancelButton(failed({ code: "cancelled", message: "x" }))).toBeNull();
    act(() => root?.unmount());
    expect(cancelButton({ id: "v1", status: "ready", parseJobId: "job-1" } as never)).toBeNull();
  });
});

describe("review C-39: a failure says why and what to do", () => {
  function shown(version: never) {
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<VersionStatus version={version} detailed />));
    return { reason: host.querySelector("[data-testid=version-error]")?.textContent, hint: host.querySelector("[data-testid=version-error-hint]")?.textContent };
  }
  it("names S13's truncated file and S14's wrong file with their own words", () => {
    expect(shown(failed({ code: "truncated_file", message: "x" })).reason).toBe("The file is cut short: it stops before its end. Export or upload it again.");
    expect(shown(failed({ code: "not_ifc", message: "x" }))).toEqual({ reason: models.status.errors.not_ifc, hint: models.status.hints.not_ifc });
  });
  it("falls back to the API's message for a code it doesn't know, without a hint", () => {
    expect(shown(failed({ code: "something_new", message: "The API's words." }))).toEqual({ reason: "The API's words.", hint: undefined });
  });
});

describe("QA BUG-020, BUG-062: the reason names what the API knows (C118)", () => {
  function shown(error: Record<string, unknown>) {
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<VersionStatus version={failed(error)} detailed />));
    return { reason: host.querySelector("[data-testid=version-error]")?.textContent, hint: host.querySelector("[data-testid=version-error-hint]")?.textContent, retry: [...host.querySelectorAll("button")].some((b) => b.textContent === models.status.retry) };
  }
  it("a file cut short or damaged names the line and byte", () => {
    expect(shown({ code: "truncated_file", message: "x", details: { line: 11824, byte: 1000000, retryable: false } }).reason).toBe(
      "The file is cut short: it stops at line 11,824 (byte 1,000,000), before its end. Export or upload it again.",
    );
    expect(shown({ code: "corrupt_file", message: "x", details: { line: 42, byte: 3071 } }).reason).toBe("The file could not be read: it is damaged at line 42 (byte 3,071).");
    // A version that failed before the details were kept reads as it did.
    expect(shown({ code: "corrupt_file", message: "x", details: { retryable: false } }).reason).toBe("The file could not be read. It may be damaged or incomplete.");
  });
  it("an archive of two models says what it holds and what to do, and offers no retry", () => {
    scope.editModels = true;
    const two = shown({ code: "archive_entries", message: "x", details: { files: 2, ifcFiles: 2 } });
    expect(two.reason).toBe("This .ifczip archive holds 2 files, 2 of them IFC files. An archive must hold exactly one IFC file and nothing else.");
    expect(two.hint).toBe(models.status.hints.archive_entries);
    expect(two.retry).toBe(false);
    expect(shown({ code: "archive_entries", message: "x", details: { files: 2, ifcFiles: 1 } }).reason).toContain("holds 2 files, 1 of them an IFC file.");
    expect(shown({ code: "archive_entries", message: "x" }).reason).toBe("This .ifczip archive does not hold exactly one IFC file and nothing else.");
  });
});
