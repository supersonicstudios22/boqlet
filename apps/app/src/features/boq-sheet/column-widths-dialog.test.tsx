// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";

/** Review E-34 (N-45): a column is widened by keyboard from Columns › Column widths…. */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs } as never, namespace: namespace as never }) };
});
vi.mock("@/components/ui/dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Dialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
    DialogContent: Pass,
    DialogHeader: Pass,
    DialogTitle: Pass,
    DialogDescription: Pass,
  };
});
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...(props as object)} /> }));
const { ColumnWidthsDialog, typedWidth } = await import("./column-widths-dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});
function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("typedWidth", () => {
  it("a whole number of pixels, empty for the default, anything else not yet", () => {
    expect(typedWidth("240")).toBe(240);
    expect(typedWidth(" ")).toBeNull();
    expect(typedWidth("12.5")).toBeUndefined();
    expect(typedWidth("-3")).toBeUndefined();
  });
});

describe("ColumnWidthsDialog", () => {
  const mount = (onResize: (id: string, w: number | null, save: boolean) => void) => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <ColumnWidthsDialog
          open
          onOpenChange={() => {}}
          columns={[
            { id: "description", name: "Description" },
            { id: "unit", name: "Unit" },
          ]}
          widths={{ unit: 96 }}
          measured={(id) => (id === "description" ? 320.4 : 96)}
          onResize={onResize}
        />,
      ),
    );
    return host;
  };

  it("lists the visible columns with their widths, labelled for a screen reader", () => {
    const host = mount(() => {});
    const description = host.querySelector<HTMLInputElement>("[data-testid=column-width-description]")!;
    const unit = host.querySelector<HTMLInputElement>("[data-testid=column-width-unit]")!;
    expect(description.value).toBe("");
    expect(description.placeholder).toBe("320");
    expect(description.getAttribute("aria-label")).toBe("Width of Description, in pixels");
    expect(unit.value).toBe("96");
  });

  it("a typed width applies and is kept; empty puts the default back; the arrow starts from the width on screen", () => {
    const onResize = vi.fn();
    const host = mount(onResize);
    const description = host.querySelector<HTMLInputElement>("[data-testid=column-width-description]")!;
    act(() => type(description, "4"));
    expect(onResize).not.toHaveBeenCalled();
    act(() => type(description, "480"));
    expect(onResize).toHaveBeenLastCalledWith("description", 480, true);
    act(() => type(description, ""));
    expect(onResize).toHaveBeenLastCalledWith("description", null, true);
    act(() => {
      description.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(onResize).toHaveBeenLastCalledWith("description", 328, true);
    expect(description.value).toBe("328");
  });
});
