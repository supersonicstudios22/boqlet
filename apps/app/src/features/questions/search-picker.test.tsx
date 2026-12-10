// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchPicker } from "./search-picker";

/**
 * TF-103: the sheet's code picker sits in a virtualised row (positioned with a transform); its list
 * must be drawn over the page, not inside the row, or the next rows cover it and take its clicks.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const items = [
  { value: "01.01", label: "01.01", hint: "Walls" },
  { value: "01.02", label: "01.02", hint: "Slabs" },
];

describe("TF-103 SearchPicker portal", () => {
  it("draws its list at the input's place over the page, and a click on it picks", () => {
    const row = document.createElement("div");
    row.style.transform = "translateY(320px)";
    document.body.append(row);
    root = createRoot(row);
    const onPick = vi.fn();
    act(() => root!.render(<SearchPicker items={items} value={undefined} onPick={onPick} label="Item code" empty="—" portal data-testid="cell-editor" />));
    const input = row.querySelector("input")!;
    act(() => input.focus());
    const list = document.querySelector<HTMLUListElement>("[data-testid=cell-editor-list]")!;
    expect(list).not.toBeNull();
    expect(row.contains(list)).toBe(false);
    expect(list.style.position).toBe("fixed");
    act(() => list.querySelectorAll<HTMLLIElement>("[role=option]")[1]!.click());
    expect(onPick).toHaveBeenCalledWith("01.02");
  });

  it("without `portal` it stays in its parent (dialogs, forms)", () => {
    const box = document.createElement("div");
    document.body.append(box);
    root = createRoot(box);
    act(() => root!.render(<SearchPicker items={items} value={undefined} onPick={() => {}} label="Code" empty="—" data-testid="p" />));
    act(() => box.querySelector("input")!.focus());
    expect(box.querySelector("[role=listbox]")).not.toBeNull();
  });
});

describe("QA BUG-074: a picker inside a <label> (the manual line dialog's code fields)", () => {
  it("a click on an option picks and closes: it is not also a click on the label, which would focus the input and open the list again", () => {
    const box = document.createElement("div");
    document.body.append(box);
    root = createRoot(box);
    const onPick = vi.fn();
    act(() =>
      root!.render(
        <label>
          <span>{items[0]!.hint}</span>
          <SearchPicker items={items} value={undefined} onPick={onPick} label="Cost codes" empty="—" data-testid="p" />
        </label>,
      ),
    );
    const input = box.querySelector("input")!;
    // A browser's label activation focuses the labelled input; jsdom clicks it. Either way the list would open again.
    const activated = vi.fn();
    input.addEventListener("click", () => {
      activated();
      input.focus();
    });
    act(() => input.focus());
    act(() => box.querySelectorAll<HTMLLIElement>("[role=option]")[1]!.click());
    expect(onPick).toHaveBeenCalledWith("01.02");
    expect(activated).not.toHaveBeenCalled();
    expect(box.querySelector("[role=listbox]")).toBeNull();
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("E-35 (N-62): a short list is shown in full", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `c${i}`, label: `Country ${String(i).padStart(3, "0")}` }));
  const open = (list: { value: string; label: string }[]) => {
    const box = document.createElement("div");
    document.body.append(box);
    root = createRoot(box);
    act(() => root!.render(<SearchPicker items={list} value={undefined} onPick={() => {}} label="Country" empty="—" search={() => list} data-testid="p" />));
    act(() => box.querySelector("input")!.focus());
    return [...box.querySelectorAll("[role=option]")].map((o) => o.textContent);
  };

  it("250 items, nothing typed: every one, to the last", () => {
    const shown = open(many(250));
    expect(shown).toHaveLength(250);
    expect(shown.at(-1)).toBe("Country 249");
  });

  it("a long list (thousands of codes) still shows the first 50 matches", () => {
    expect(open(many(2000))).toHaveLength(50);
  });
});
