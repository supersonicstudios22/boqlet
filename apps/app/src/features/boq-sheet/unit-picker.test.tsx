// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UNITS } from "@ifc-boq/types";
import units from "../../../messages/en/units.json";

/** QA BUG-031: a line's Unit cell picks from the unit registry; a text outside it is refused, never sent. */

const toasts = vi.hoisted(() => ({ error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));

const { UnitCellPicker, searchUnits, unitItems } = await import("./unit-picker");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

const label = (unit: string) => (units as Record<string, string>)[unit] ?? unit;

function open(onCommit: (unit: string) => string | undefined = () => undefined) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const commit = vi.fn(onCommit);
  const onCancel = vi.fn();
  act(() => root!.render(<UnitCellPicker unitLabel={label} label="Unit" onCommit={commit} onCancel={onCancel} data-testid="cell-editor" />));
  const input = host.querySelector<HTMLInputElement>("[data-testid=cell-editor]")!;
  act(() => input.focus());
  const type = (text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const enter = () => act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const options = () => [...document.querySelectorAll("[data-testid=cell-editor-list] [role=option]")].map((o) => o.textContent);
  return { input, commit, onCancel, type, enter, options };
}

describe("QA BUG-031 the Unit cell's picker", () => {
  it("offers the unit registry, every unit and nothing else", () => {
    expect(unitItems(label).map((i) => i.value)).toEqual(Object.keys(UNITS));
    expect(open().options()).toHaveLength(Object.keys(UNITS).length);
  });

  it("puts the unit the text names first, by id or by label", () => {
    const items = unitItems(label);
    expect(searchUnits(items, "m")[0]!.value).toBe("m");
    expect(searchUnits(items, "m2")[0]!.value).toBe("m2");
    expect(searchUnits(items, "m²")[0]!.value).toBe("m2");
    expect(searchUnits(items, " M3 ")[0]!.value).toBe("m3");
    expect(searchUnits(items, "pcs")).toEqual([]);
    expect(searchUnits(items, "")).toHaveLength(items.length);
  });

  it("typing a unit and Enter saves that unit", () => {
    const { commit, type, enter } = open();
    type("m");
    enter();
    expect(commit).toHaveBeenCalledWith("m");
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it("a text that is no unit is refused with the reason on Enter, and the editor stays", () => {
    const { input, commit, onCancel, type, enter } = open((unit) => `“${unit}” is not a unit`);
    type("pcs");
    enter();
    expect(commit).toHaveBeenCalledWith("pcs");
    // The reason stays while the editor is open, and goes with it.
    expect(toasts.error).toHaveBeenCalledWith("“pcs” is not a unit", expect.objectContaining({ duration: Infinity }));
    expect(onCancel).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    toasts.dismiss.mockClear();
    act(() => root!.unmount());
    root = null;
    expect(toasts.dismiss).toHaveBeenCalledTimes(1);
  });
});
