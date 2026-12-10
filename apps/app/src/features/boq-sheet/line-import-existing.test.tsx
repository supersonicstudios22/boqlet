// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import units from "../../../messages/en/units.json";
import errors from "../../../messages/en/errors.json";
import common from "../../../messages/en/common.json";
import { makeQueryClient } from "@/api/query-client";

/**
 * QA BUG-032 (contract C125): a file imported again added nothing and said nothing. The build leaves out the rows
 * the BoQ already has as manual lines and counts them in `stats.existing`; the dialog says so, also when no row is left.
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

const built = { value: { items: [] as unknown[], problems: [], stats: { lines: 0, toConfirm: 0, skipped: 0, existing: 2 } as { lines: number; toConfirm: number; skipped: number; existing?: number } } };
vi.mock("@/api/client", () => ({
  setAccessTokenSource: () => {},
  currentAccessToken: () => null,
  api: {
    GET: () => new Promise(() => {}),
    POST: async (path: string) => {
      if (path === "/boqs/{boqId}/line-import/read") return { data: { sheets: [{ name: "Lines", rows: [["Description", "Unit", "Qty"], ["Site fence", "m", "40"], ["Site cabin", "item", "1"]], guess: { headerRow: 0, description: 0, unit: 1, quantity: 2 } }] } };
      return { data: built.value };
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
});

async function withFileRead() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <QueryClientProvider client={makeQueryClient()}>
        <LineImportDialog boqId="b1" onClose={() => {}} onAdded={() => {}} />
      </QueryClientProvider>,
    ),
  );
  const file = host.querySelector<HTMLInputElement>("[data-testid=line-import-file]")!;
  Object.defineProperty(file, "files", { configurable: true, value: [new File(["Description;Unit;Qty"], "lines.csv")] });
  await act(async () => {
    file.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
  });
  return host;
}

describe("BUG-032 rows the BoQ already has", () => {
  it("are said to be left out, also when nothing is left to add", async () => {
    built.value = { items: [], problems: [], stats: { lines: 0, toConfirm: 0, skipped: 0, existing: 2 } };
    const host = await withFileRead();
    expect(host.querySelector("[data-testid=line-import-existing]")!.textContent).toBe("2 rows are already in this BoQ as manual lines and left out, so the same file adds nothing twice.");
    expect(host.querySelector<HTMLButtonElement>("[data-testid=line-import-apply]")!.disabled).toBe(true);
  });

  it("nothing is said when no row is one", async () => {
    built.value = { items: [{ input: { item: { id: "import-1", kind: "other", description: "Site fence", unit: "m", quantity: 40 } } }], problems: [], stats: { lines: 1, toConfirm: 0, skipped: 0 } };
    const host = await withFileRead();
    expect(host.querySelector("[data-testid=line-import-result]")).not.toBeNull();
    expect(host.querySelector("[data-testid=line-import-existing]")).toBeNull();
  });
});
