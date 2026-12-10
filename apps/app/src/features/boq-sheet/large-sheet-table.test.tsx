// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import units from "../../../messages/en/units.json";
import type { SheetLine } from "./edits";

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, units } as never, namespace: namespace as never }),
    useLocale: () => "en",
    useFormatter: () => ({ list: (items: string[]) => items.join(", ") }),
  };
});

const { LineTable } = await import("./large-sheet");
const { DOUBLE_CLICK_MS } = await import("./edits");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
});

const line = (key: string): SheetLine =>
  ({ key, ruleId: "r", ruleKind: "item", description: `Wall ${key}`, unit: "m2", quantity: 12.5, source: "measured", keys: {}, trace: { formula: "", params: {}, elements: [] }, codes: {}, tags: [], notes: [], sortIndex: 0, positionNo: "1.1" }) as unknown as SheetLine;

function render({ editable = true, selected = null as string | null } = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const onSelect = vi.fn();
  const editing = { overrides: [], lists: new Map(), editable, codeSystem: null, editCell: vi.fn(), drop: vi.fn(), checked: new Set<string>(), check: vi.fn() };
  act(() => root!.render(<LineTable lines={[line("a"), line("b")]} codeSystem={null} selected={selected} onSelect={onSelect} editing={editing} />));
  const row = (key: string) => host.querySelector<HTMLElement>(`[data-testid=sheet-line][data-key=${key}]`)!;
  return { host, onSelect, row };
}

/** A mouse click (or the second of a double-click) on `target`: mousedown, click and, the second time, dblclick. */
function mouse(target: Element, detail = 1) {
  act(() => {
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail }));
    target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, detail }));
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));
    if (detail === 2) target.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail }));
  });
}

/** Review G-003: above 20,000 lines a click on a line opens its detail, as in the sheet; a double-click edits a cell. */
describe("the server-grouped sheet's lines: select vs edit in place (review G-003)", () => {
  it("a click on an editable cell selects the line once the double-click time is out, and opens no editor", () => {
    const { host, onSelect, row } = render();
    mouse(row("a").querySelector("[data-testid=large-quantity]")!);
    expect(onSelect).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(DOUBLE_CLICK_MS));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("a");
    expect(host.querySelector("[data-testid=large-quantity-input]")).toBeNull();
  });

  it("a click on a cell that isn't edited (No., source) selects at once", () => {
    const { onSelect, row } = render();
    mouse(row("b").querySelector("[data-testid=position-no]")!);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("a click on the selected line selects it at once (its detail stays)", () => {
    const { onSelect, row } = render({ selected: "a" });
    mouse(row("a").querySelector("[data-testid=large-description]")!);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("a double-click on a cell edits that cell (E-30b) and selects the line, once", () => {
    const { host, onSelect, row } = render();
    const cell = row("a").querySelector("[data-testid=large-quantity]")!;
    mouse(cell);
    mouse(cell, 2);
    act(() => vi.advanceTimersByTime(DOUBLE_CLICK_MS * 2));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("a");
    const input = host.querySelector<HTMLInputElement>("[data-testid=large-quantity-input]");
    expect(input?.value).toBe("12.5");
  });

  it("Enter or Space on a cell's button (a click without a mouse) edits it at once", () => {
    const { host, onSelect, row } = render();
    act(() => row("a").querySelector<HTMLButtonElement>("[data-testid=large-description]")!.click());
    expect(host.querySelector<HTMLInputElement>("[data-testid=large-cell-input]")?.value).toBe("Wall a");
    act(() => vi.advanceTimersByTime(DOUBLE_CLICK_MS));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("clicks inside the cell being edited stay there", () => {
    const { host, onSelect, row } = render();
    act(() => row("a").querySelector<HTMLButtonElement>("[data-testid=large-quantity]")!.click());
    mouse(host.querySelector("[data-testid=large-quantity-input]")!);
    act(() => vi.advanceTimersByTime(DOUBLE_CLICK_MS));
    expect(onSelect).not.toHaveBeenCalled();
    expect(host.querySelector("[data-testid=large-quantity-input]")).not.toBeNull();
  });

  it("a line that can't be edited (a saved version, a viewer) selects on a click at once", () => {
    const { host, onSelect, row } = render({ editable: false });
    expect(host.querySelector("[data-testid=large-quantity]")).toBeNull();
    mouse(row("a").querySelectorAll("td")[4]!);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("a");
  });
});
