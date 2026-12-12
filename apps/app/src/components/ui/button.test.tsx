// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./button";

/**
 * QA BUG-126 (QA-S-194): a disabled action says why through the shared button. A primary has the reason as visible
 * text beside it; every other level keeps the focus and shows it as its hint; both have it as their description.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const [CREATE, UNDO, COMMENT, ADD, SAVE] = ["Create project", "Undo", "Comment", "Add", "Save"];
let root: Root | null = null;
let host: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});
function mount(ui: ReactNode) {
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(ui));
  return host.querySelector("button")!;
}
/** What QA-S-194 reads: the text of the elements the control is described by. */
const described = (b: HTMLElement) =>
  (b.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? "").join(" ");

describe("Button's reason while disabled", () => {
  it("a disabled primary has its reason as visible text beside it, and as its description", () => {
    const b = mount(<Button disabled reason="Give the project a name">{CREATE}</Button>);
    expect(b.disabled).toBe(true);
    expect(described(b)).toBe("Give the project a name");
    const text = document.getElementById(b.getAttribute("aria-describedby")!)!;
    expect(text.hidden).toBe(false);
    expect(b.nextElementSibling).toBe(text);
  });

  it("the reason goes when the button is enabled, and the button is the same element", () => {
    const off = mount(<Button disabled reason="Give the project a name">{CREATE}</Button>);
    const on = mount(<Button disabled={false} reason={false}>{CREATE}</Button>);
    expect(on).toBe(off);
    expect(on.disabled).toBe(false);
    expect(on.hasAttribute("aria-describedby")).toBe(false);
    expect(host.textContent).toBe("Create project");
  });

  it("no reason while the button's own request runs", () => {
    const b = mount(<Button disabled reason={false}>{CREATE}</Button>);
    expect(b.disabled).toBe(true);
    expect(b.hasAttribute("aria-describedby")).toBe(false);
  });

  it("`loading` shows the loading mark, is busy and off, and hides a reason that waits for the person", () => {
    const b = mount(<Button loading reason="Give the project a name">{CREATE}</Button>);
    expect(b.disabled).toBe(true);
    expect(b.getAttribute("aria-busy")).toBe("true");
    expect(b.querySelector('[data-logo="loading"]')).not.toBeNull();
    expect(b.hasAttribute("aria-describedby")).toBe(false);
    expect(document.body.textContent).not.toContain("Give the project a name");
  });

  it("a disabled secondary keeps the focus, does nothing when pressed, and has the reason as its hint and description", () => {
    const press = vi.fn();
    const b = mount(<Button variant="outline" disabled reason="Nothing to undo" onClick={press}>{UNDO}</Button>);
    // Not the native `disabled`: the pointer and the focus reach it, so the tooltip can show.
    expect(b.disabled).toBe(false);
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.tabIndex).toBe(0);
    expect(described(b)).toBe("Nothing to undo");
    expect(document.getElementById(b.getAttribute("aria-describedby")!)!.hidden).toBe(true);
    act(() => b.click());
    expect(press).not.toHaveBeenCalled();
    expect(b.className).toContain("aria-disabled:opacity-50");
  });

  it("a disabled submit that keeps the focus doesn't send its form", () => {
    const send = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    const b = mount(
      <form onSubmit={send}>
        <Button type="submit" variant="outline" disabled reason="Write a comment first">{COMMENT}</Button>
      </form>,
    );
    act(() => b.click());
    expect(send).not.toHaveBeenCalled();
  });

  it("an enabled secondary is the same element as the disabled one, and works", () => {
    const press = vi.fn();
    const off = mount(<Button variant="outline" disabled reason="Nothing to undo" onClick={press}>{UNDO}</Button>);
    act(() => off.focus());
    const on = mount(<Button variant="outline" disabled={false} reason={false} onClick={press}>{UNDO}</Button>);
    expect(on).toBe(off);
    expect(document.activeElement).toBe(on);
    expect(on.getAttribute("aria-disabled")).not.toBe("true");
    expect(on.hasAttribute("aria-describedby")).toBe(false);
    act(() => on.click());
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("keeps a description of its own beside the reason; `reasonAs` overrides the level's default", () => {
    document.body.insertAdjacentHTML("beforeend", '<p id="quota">All 3 projects are in use.</p>');
    const b = mount(<Button variant="outline" reasonAs="beside" disabled reason="Choose a team" aria-describedby="quota">{ADD}</Button>);
    expect(b.disabled).toBe(true);
    expect(described(b)).toBe("All 3 projects are in use. Choose a team");
  });

  it("a button without a reason is as before", () => {
    const b = mount(<Button disabled>{SAVE}</Button>);
    expect(b.disabled).toBe(true);
    expect(b.parentElement).toBe(host);
    expect(b.hasAttribute("aria-describedby")).toBe(false);
  });
});
