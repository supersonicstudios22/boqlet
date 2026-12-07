// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * QA BUG-126 (D318): a row's remove button that is off says why. It was a raw `<button disabled>`, which shows no
 * hint and has no description; with a reason it is the shared Button (off, focusable, described).
 */
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "en", useFormatter: () => ({}) }));

const { RemoveButton } = await import("./rule-parts");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});
function mount(disabled: boolean, onClick: () => void) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<RemoveButton label="Remove answer a" disabled={disabled} reason="A choice keeps at least one answer." onClick={onClick} />));
  return host.querySelector("button")!;
}

describe("RemoveButton with a reason", () => {
  it("off: keeps the focus, does nothing when pressed, and is described by its reason", () => {
    const onClick = vi.fn();
    const b = mount(true, onClick);
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.disabled).toBe(false);
    expect(document.getElementById(b.getAttribute("aria-describedby")!)!.textContent).toBe("A choice keeps at least one answer.");
    act(() => b.click());
    expect(onClick).not.toHaveBeenCalled();
    expect(b.getAttribute("aria-label")).toBe("Remove answer a");
  });
  it("on: removes, with no description", () => {
    const onClick = vi.fn();
    const b = mount(false, onClick);
    expect(b.getAttribute("aria-describedby")).toBeNull();
    act(() => b.click());
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
