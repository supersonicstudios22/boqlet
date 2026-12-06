// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import units from "../../../messages/en/units.json";
import errors from "../../../messages/en/errors.json";
import common from "../../../messages/en/common.json";
import { ApiError } from "@/api/errors";
import { makeQueryClient } from "@/api/query-client";
import { takeKeptEdits } from "./kept-edits";

/**
 * BUG-113: lines imported while the session has ended were lost: the file was read and mapped again after signing
 * in. The dialog's batch is kept in the tab the moment the 401 arrives, so the sheet offers it again (TF-146).
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, units, errors, common } as never, namespace: namespace as never }),
    useLocale: () => "en",
  };
});
vi.mock("@/features/library/classification/code-import", () => ({ letter: (i: number) => String.fromCharCode(65 + i) }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("@/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Dialog: Part, DialogContent: Part, DialogDescription: Part, DialogFooter: Part, DialogHeader: Part, DialogTitle: Part };
});

const items = [
  { input: { item: { id: "import-1", kind: "other", description: "Site fence", unit: "m", quantity: 40 } } },
  { input: { item: { id: "import-2", kind: "other", description: "Site cabin", unit: "item", quantity: 1 } } },
];
const batch = { fn: (): Promise<unknown> => Promise.resolve({ data: { overrides: [], manualItems: [] } }) };
vi.mock("@/api/client", () => ({
  setAccessTokenSource: () => {},
  currentAccessToken: () => null,
  api: {
    GET: () => new Promise(() => {}),
    POST: async (path: string) => {
      if (path === "/boqs/{boqId}/line-import/read") return { data: { sheets: [{ name: "Lines", rows: [["Description", "Unit", "Qty"], ["Site fence", "m", "40"], ["Site cabin", "item", "1"]], guess: { headerRow: 0, description: 0, unit: 1, quantity: 2 } }] } };
      if (path === "/boqs/{boqId}/line-import/build") return { data: { items, problems: [], stats: { lines: 2, toConfirm: 0, skipped: 0 } } };
      return batch.fn();
    },
  },
}));

const { LineImportDialog } = await import("./line-import-dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  sessionStorage.clear();
  batch.fn = () => Promise.resolve({ data: { overrides: [], manualItems: [] } });
});

/** The dialog with a file read and its lines built, ready for "Add". */
async function withLinesBuilt(onAdded: (n: number) => void) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <QueryClientProvider client={makeQueryClient()}>
        <LineImportDialog boqId="b1" onClose={() => {}} onAdded={onAdded} />
      </QueryClientProvider>,
    ),
  );
  const file = host.querySelector<HTMLInputElement>("[data-testid=line-import-file]")!;
  Object.defineProperty(file, "files", { configurable: true, value: [new File(["Description;Unit;Qty"], "lines.csv")] });
  await act(async () => {
    file.dispatchEvent(new Event("change", { bubbles: true }));
    // The build follows the read after the dialog's 250 ms pause.
    await new Promise((r) => setTimeout(r, 400));
  });
  const apply = host.querySelector<HTMLButtonElement>("[data-testid=line-import-apply]")!;
  expect(apply.disabled).toBe(false);
  await act(async () => {
    apply.click();
    await new Promise((r) => setTimeout(r, 50));
  });
}

describe("BUG-113 lines imported when the session has ended", () => {
  it("are kept in the tab, to be offered again after signing in", async () => {
    batch.fn = () => Promise.reject(new ApiError(401, "session_expired", "expired"));
    const onAdded = vi.fn();
    await withLinesBuilt(onAdded);
    expect(onAdded).not.toHaveBeenCalled();
    expect(takeKeptEdits("b1")).toEqual([{ apply: { manualItems: items.map((i) => i.input) }, undo: null }]);
  });

  it("that are added keep nothing", async () => {
    const onAdded = vi.fn();
    await withLinesBuilt(onAdded);
    expect(onAdded).toHaveBeenCalledWith(2);
    expect(takeKeptEdits("b1")).toEqual([]);
  });
});
