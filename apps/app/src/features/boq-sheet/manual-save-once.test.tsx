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
import type { Run } from "@/api/hooks/boqs";
import type { ManualItemInput } from "@/api/hooks/edits";
import { ManualLineDialog } from "./edit-dialogs";

/**
 * QA BUG-144: the manual line dialog's Save was guarded only by `saving`, which reaches the button a render after
 * the click. A fast double click called onSave twice, each time with a new item id: two manual lines.
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, units, errors, common } as never, namespace: namespace as never }),
    useLocale: () => "en",
    useFormatter: () => ({ list: (items: string[]) => items.join(", ") }),
  };
});
// Base UI and lucide load the workspace root's React, which the test's aliases can't reach (vitest.config.ts).
vi.mock("@/components/ui/dialog", () => {
  const Plain = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Dialog: Plain, DialogContent: Plain, DialogDescription: Plain, DialogFooter: Plain, DialogHeader: Plain, DialogTitle: Plain };
});
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
vi.mock("@/components/native-select", () => ({ NativeSelect: (props: Record<string, unknown>) => <select {...props} /> }));
vi.mock("@/features/questions/search-picker", () => ({ SearchPicker: () => null }));
vi.mock("lucide-react", () => ({ Info: () => null, X: () => null }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => (
    <button {...Object.fromEntries(Object.entries(props).filter(([k]) => !["variant", "size", "render", "nativeButton", "reason", "reasonClassName"].includes(k)))} />
  ),
}));


let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function setValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("BUG-144 the manual line dialog saves once", () => {
  it("a double click on Save calls onSave once", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const saves: ManualItemInput[] = [];
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const run = { id: "run-1", snapshotVersions: {} } as unknown as Run;
    act(() =>
      root!.render(
        <QueryClientProvider client={makeQueryClient()}>
          <ManualLineDialog run={run} systems={[]} lists={{} as never} saving={false} error={null} onSave={(input) => saves.push(input)} onClose={() => {}} />
        </QueryClientProvider>,
      ),
    );
    const description = host.querySelector<HTMLInputElement>('[data-testid="manual-description"]')!;
    const quantity = host.querySelector<HTMLInputElement>('[data-testid="manual-quantity"]')!;
    act(() => setValue(description, "Site fence"));
    act(() => setValue(quantity, "40"));
    const save = host.querySelector<HTMLButtonElement>('[data-testid="manual-save"]')!;
    expect(save.disabled).toBe(false);
    // The parent's `saving` never arrives between the two clicks: exactly the double click's timing.
    await act(async () => {
      save.click();
      save.click();
    });
    expect(saves).toHaveLength(1);
  });
});
