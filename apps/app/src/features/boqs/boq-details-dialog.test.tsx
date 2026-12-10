// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import errors from "../../../messages/en/errors.json";
import common from "../../../messages/en/common.json";
import { makeQueryClient } from "@/api/query-client";

/** QA BUG-022: the app had no way to rename a BoQ or change its description, though `PATCH /boqs/{boqId}` takes both. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, errors, common } as never, namespace: namespace as never }), useLocale: () => "en" };
});
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
vi.mock("@/components/ui/label", () => ({ Label: (props: Record<string, unknown>) => <label {...props} /> }));
vi.mock("@/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Dialog: Part, DialogClose: Part, DialogContent: Part, DialogDescription: Part, DialogFooter: Part, DialogHeader: Part, DialogTitle: Part };
});
const patched: { boqId: string; body: unknown }[] = [];
vi.mock("@/api/client", () => ({
  api: {
    PATCH: async (_path: string, init: { params: { path: { boqId: string } }; body: unknown }) => {
      patched.push({ boqId: init.params.path.boqId, body: init.body });
      return { data: { id: init.params.path.boqId } };
    },
  },
}));

const { BoqDetailsDialog } = await import("./boq-details-dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  patched.length = 0;
});

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  act(() => void el.dispatchEvent(new Event("input", { bubbles: true })));
}

async function open(closed: boolean[] = []) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const boq = { id: "boq-1", projectId: "project-1", name: "Tender", description: "First issue" } as never;
  await act(async () =>
    root!.render(
      <QueryClientProvider client={makeQueryClient()}>
        <BoqDetailsDialog boq={boq} open onOpenChange={(v) => closed.push(v)} />
      </QueryClientProvider>,
    ),
  );
  return host;
}

describe("BoqDetailsDialog", () => {
  it("starts from the BoQ's name and description and saves both, trimmed", async () => {
    const closed: boolean[] = [];
    const host = await open(closed);
    const name = host.querySelector<HTMLInputElement>("[data-testid=boq-details-name]")!;
    const description = host.querySelector<HTMLTextAreaElement>("[data-testid=boq-details-description]")!;
    expect([name.value, description.value]).toEqual(["Tender", "First issue"]);
    type(name, "  Tender A — Ünïcode  ");
    type(description, "");
    await act(async () => void host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(patched).toEqual([{ boqId: "boq-1", body: { name: "Tender A — Ünïcode", description: "" } }]);
    expect(closed).toEqual([false]);
  });

  it("does not save a blank name", async () => {
    const host = await open();
    type(host.querySelector<HTMLInputElement>("[data-testid=boq-details-name]")!, "   ");
    expect(host.querySelector<HTMLButtonElement>("[data-testid=boq-details-save]")!.disabled).toBe(true);
    await act(async () => void host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(patched).toEqual([]);
  });
});
