// @vitest-environment jsdom
import { act, Suspense, useSyncExternalStore, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentNotFound, forgetNotFound, subscribeNotFound } from "@/api/not-found";
import boqs from "../../../messages/en/boqs.json";
import units from "../../../messages/en/units.json";
import errors from "../../../messages/en/errors.json";
import common from "../../../messages/en/common.json";
import { ApiError } from "@/api/errors";
import { makeQueryClient } from "@/api/query-client";
import type { Boq, Run } from "@/api/hooks/boqs";
import type { ManualItemRecord } from "@/api/hooks/edits";

/**
 * Review G-057: above 20,000 lines, saving a manual line selected it and opened the line detail, whose
 * `/lines/by-key` read answered 404 (the run has no such line until the next run places it); the global 404
 * 404 handling took that for the page's, and the BoQ page became "Not found".
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, units, errors, common } as never, namespace: namespace as never }),
    useLocale: () => "en",
    useFormatter: () => ({ list: (items: string[]) => items.join(", ") }),
  };
});
let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search), usePathname: () => "/firm/projects/p/boqs/b" }));
// `next/dynamic` as a lazy component: the line detail and the dialogs below load as on the page.
vi.mock("next/dynamic", async () => {
  const React = await import("react");
  return {
    default: (loader: () => Promise<React.ComponentType<Record<string, unknown>>>) => {
      const Lazy = React.lazy(() => loader().then((C) => ({ default: C })));
      return (props: Record<string, unknown>) => React.createElement(React.Suspense, { fallback: null }, React.createElement(Lazy, props));
    },
  };
});
// The line detail reads its line as the real panel does (`useLine`); its body is not under test here.
vi.mock("./line-detail", async () => {
  const React = await import("react");
  const { useLine } = await import("@/api/hooks/sheet");
  const { InlineError } = await import("@/components/errors/inline-error");
  return {
    LineDetailPanel: ({ run, lineKey, children }: { run: Run; lineKey: string; children?: ReactNode }) => {
      const detail = useLine(run.id, lineKey);
      return React.createElement("aside", { "data-testid": "line-detail", "data-pending": "false" }, children, detail.isError ? React.createElement(InlineError, { error: detail.error }) : null);
    },
  };
});
// The manual line dialog: one button that saves a line, as its form does.
vi.mock("./edit-dialogs", async () => {
  const React = await import("react");
  return {
    ReasonDialog: () => null,
    ManualLineDialog: ({ onSave }: { onSave: (input: unknown) => void }) =>
      React.createElement("button", { "data-testid": "manual-save", onClick: () => onSave({ item: { id: "manual-fence", kind: "preliminary", description: "Site fence", unit: "m", quantity: 40 } }) }),
  };
});
vi.mock("@/extensions", () => ({ extensions: () => [] }));
// Base UI and lucide load the workspace root's React, which the test's aliases can't reach (vitest.config.ts): plain
// elements for them (the filter bar is not under test).
vi.mock("./filter-bar", () => ({ FilterBar: () => null }));
vi.mock("lucide-react", () => ({ ChevronDown: () => null, ChevronRight: () => null, Plus: () => null, X: () => null }));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size" && k !== "render" && k !== "nativeButton"))} />,
}));

const RUN_AT = "2026-12-01T10:00:00Z";
const saved: ManualItemRecord[] = [];
const requests: string[] = [];
const notFound = () => new ApiError(404, "not_found", "Not found");
vi.mock("@/api/client", () => ({
  setAccessTokenSource: () => {},
  currentAccessToken: () => null,
  api: {
    GET: async (path: string) => {
      requests.push(`GET ${path}`);
      if (path === "/runs/{runId}/lines") return { data: { items: [], groups: [{ path: "L1", title: "Level 1", count: 25_000 }], total: 25_000 } };
      if (path === "/boqs/{boqId}/overrides") return { data: [] };
      if (path === "/boqs/{boqId}/manual-items") return { data: [...saved] };
      // No line of the run is read in these tests but one it doesn't have: the 404 the run answers for it.
      throw notFound();
    },
    POST: async (path: string, init: { body: { item: ManualItemRecord["item"] } }) => {
      requests.push(`POST ${path}`);
      if (path === "/boqs/{boqId}/overrides/batch") return { data: { overrides: [], manualItems: [] } };
      if (path !== "/boqs/{boqId}/manual-items") throw notFound();
      const record = { id: "rec-1", boqId: "boq", item: init.body.item, createdAt: "2026-12-04T09:00:00Z" } as unknown as ManualItemRecord;
      saved.push(record);
      return { data: record };
    },
    PATCH: async (path: string, init: { params: { path: { itemId: string } }; body: { item: ManualItemRecord["item"] } }) => {
      requests.push(`PATCH ${path} ${init.params.path.itemId} ${String(init.body.item.description)}`);
      return { data: { id: init.params.path.itemId, boqId: "boq", item: init.body.item, createdAt: "2026-12-04T09:00:00Z" } };
    },
  },
}));

const { LargeSheet } = await import("./large-sheet");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The route's not-found gate: the not-found page for a 404 the query client reports as the page's (QA BUG-054). */
function RouteBoundary({ children }: { children: ReactNode }) {
  const report = useSyncExternalStore(subscribeNotFound, currentNotFound, () => null);
  return report ? <p data-testid="route-not-found" /> : children;
}

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  forgetNotFound();
  document.body.innerHTML = "";
  saved.length = 0;
  requests.length = 0;
  search = "";
  sessionStorage.clear();
});

const run = { id: "run", createdAt: RUN_AT, classifications: [], models: [] } as unknown as Run;
const boq = { id: "boq" } as unknown as Boq;

async function settle() {
  for (let i = 0; i < 10; i++) await act(() => new Promise((r) => setTimeout(r, 0)));
}

async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const client = makeQueryClient();
  await act(async () =>
    root!.render(
      <QueryClientProvider client={client}>
        <RouteBoundary>
          <Suspense fallback={null}>
            <LargeSheet run={run} boq={boq} total={25_000} editable showEdits />
          </Suspense>
        </RouteBoundary>
      </QueryClientProvider>,
    ),
  );
  await settle();
  const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid=${id}]`);
  const click = async (id: string) => {
    await act(async () => q(id)!.click());
    await settle();
  };
  return { host, q, click };
}

describe("a manual line saved in the server-grouped sheet (review G-057)", () => {
  it("is selected and its detail shows, the page stays, and the run is never asked for the line", async () => {
    const { q, click } = await mount();
    expect(q("large-sheet")).not.toBeNull();
    await click("add-line");
    await click("manual-save");
    expect(requests).toContain("POST /boqs/{boqId}/manual-items");
    expect(q("route-not-found")).toBeNull();
    expect(q("large-sheet-pending")?.textContent).toContain("Site fence");
    const detail = q("line-detail");
    expect(detail?.dataset.pending).toBe("true");
    expect(detail?.textContent).toContain("Site fence");
    expect(detail?.textContent).toContain(boqs.edits.pendingManual);
    expect(requests).not.toContain("GET /runs/{runId}/lines/by-key");
    // Closed, then picked again from the list on top: the same detail, still without a read of the run.
    await click("close-detail");
    expect(q("line-detail")).toBeNull();
    await act(async () => q("large-sheet-pending")!.querySelector<HTMLElement>("[data-testid=sheet-line] td")!.click());
    await settle();
    expect(q("line-detail")?.dataset.pending).toBe("true");
    expect(requests).not.toContain("GET /runs/{runId}/lines/by-key");
    expect(q("route-not-found")).toBeNull();
  });

  it("a line the run doesn't have, opened by link, is the detail's error, not the page's", async () => {
    search = "line=gone";
    const { q } = await mount();
    expect(requests).toContain("GET /runs/{runId}/lines/by-key");
    expect(q("route-not-found")).toBeNull();
    expect(q("large-sheet")).not.toBeNull();
    expect(q("line-detail")?.querySelector("[data-testid=inline-error]")?.textContent).toContain(errors.codes.not_found);
  });
});

describe("an edit refused because the session ended, in the server-grouped sheet (BUG-005, TF-146)", () => {
  const kept = [{ apply: { overrides: [{ lineKey: "wall", description: "Wall after idle" }] }, undo: null }];

  it("is offered again after signing in, and saved by \"Save again\"", async () => {
    sessionStorage.setItem("boqlet-kept-edits:boq", JSON.stringify(kept));
    const { q, click } = await mount();
    expect(q("edit-unsaved")?.textContent).toContain("Your last change was not saved: you were signed out.");
    expect(sessionStorage.getItem("boqlet-kept-edits:boq")).toBeNull();
    await click("edit-unsaved-retry");
    expect(requests).toContain("POST /boqs/{boqId}/overrides/batch");
    expect(q("edit-unsaved")).toBeNull();
  });

  it("is dropped by Discard, and nothing is offered when nothing was kept", async () => {
    sessionStorage.setItem("boqlet-kept-edits:boq", JSON.stringify(kept));
    const first = await mount();
    await first.click("edit-unsaved-discard");
    expect(first.q("edit-unsaved")).toBeNull();
    expect(requests).not.toContain("POST /boqs/{boqId}/overrides/batch");
    act(() => root?.unmount());
    const second = await mount();
    expect(second.q("edit-unsaved")).toBeNull();
  });
});

describe("a manual line refused because the session ended, in the server-grouped sheet (BUG-113)", () => {
  const item = { id: "manual-fence", kind: "preliminary", description: "Site fence 2", unit: "m", quantity: 40 };

  it("a kept change to a manual line that exists is offered again and saved as that change", async () => {
    sessionStorage.setItem("boqlet-kept-edits:boq", JSON.stringify([{ apply: {}, undo: null, manual: { id: "rec-1", input: { item } } }]));
    const { q, click } = await mount();
    expect(q("edit-unsaved")).not.toBeNull();
    await click("edit-unsaved-retry");
    expect(requests).toContain("PATCH /manual-items/{itemId} rec-1 Site fence 2");
    expect(requests).not.toContain("POST /boqs/{boqId}/overrides/batch");
    expect(q("edit-unsaved")).toBeNull();
  });
});
