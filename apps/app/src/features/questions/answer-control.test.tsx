// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/components/ui/input", () => ({ Input: () => null }));
vi.mock("@/components/native-select", () => ({ NativeSelect: () => null }));
vi.mock("./search-picker", () => ({ SearchPicker: () => null }));

const { AnswerControl } = await import("./answer-control");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const choice = { kind: "choice", options: [{ value: "stated", label: "Stated", recommended: true }, { value: "measured", label: "Measured" }] } as const;

/** TF-173 (Q60): a click on the preselected suggested option accepts it. */
describe("choice answers", () => {
  it("a click on the option already checked commits it", () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const onChange = vi.fn();
    act(() => root!.render(<AnswerControl type={choice as never} value="stated" onChange={onChange} context={{ terms: [] }} label="Answer" />));
    const radios = host.querySelectorAll<HTMLInputElement>("input[type=radio]");
    expect(radios[0]!.checked).toBe(true);
    act(() => radios[0]!.click());
    expect(onChange).toHaveBeenCalledWith("stated", true);
    onChange.mockClear();
    act(() => radios[1]!.click());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("measured", true);
    host.remove();
  });

  it("plan F9: each option says its result in the question's words; the value stays the engine's", () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const describe = (o: { value: string; label: string }, i: number) => ({ label: `#${i} ${o.value}`, ...(o.value === "stated" ? { result: "The lines take the stated value." } : {}) });
    act(() => root!.render(<AnswerControl type={choice as never} value={undefined} onChange={vi.fn()} context={{ terms: [] }} label="Answer" describe={describe} />));
    const labels = [...host.querySelectorAll("label")].map((l) => l.textContent);
    expect(labels).toEqual(["#0 statedrecommendedThe lines take the stated value.", "#1 measured"]);
    expect([...host.querySelectorAll<HTMLInputElement>("input[type=radio]")].map((r) => r.value)).toEqual(["stated", "measured"]);
    host.remove();
  });
});

/** QA BUG-052: the keyboard accepts the preselected suggestion, and an arrow key moves the choice without answering. */
describe("choice answers from the keyboard", () => {
  function mount(value: string | undefined) {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const onChange = vi.fn();
    const show = (v: string | undefined) => act(() => root!.render(<AnswerControl type={choice as never} value={v} onChange={onChange} context={{ terms: [] }} label="Answer" />));
    show(value);
    const radios = host.querySelectorAll<HTMLInputElement>("input[type=radio]");
    return { host, onChange, show, stated: radios[0]!, measured: radios[1]! };
  }
  const key = (el: HTMLElement, k: string) => {
    const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
    act(() => void el.dispatchEvent(event));
    return event;
  };

  it("Space on the checked suggestion accepts it, once, also when the browser clicks the radio for that Space", () => {
    const { host, onChange, stated } = mount("stated");
    stated.focus();
    expect(key(stated, " ").defaultPrevented).toBe(true);
    expect(onChange.mock.calls).toEqual([["stated", true]]);
    act(() => stated.click()); // the click some browsers make of the same key press
    expect(onChange).toHaveBeenCalledTimes(1);
    host.remove();
  });

  it("Enter on the checked suggestion accepts it", () => {
    const { host, onChange, stated } = mount("stated");
    stated.focus();
    key(stated, "Enter");
    expect(onChange.mock.calls).toEqual([["stated", true]]);
    host.remove();
  });

  it("an arrow key moves the choice without answering; Space then answers with it", () => {
    const { host, onChange, show, stated, measured } = mount("stated");
    stated.focus();
    key(stated, "ArrowRight");
    act(() => measured.click()); // what the browser does for the arrow: the next radio is checked and changes
    expect(onChange.mock.calls).toEqual([["measured", false]]);
    show("measured");
    measured.focus();
    key(measured, " ");
    expect(onChange.mock.calls).toEqual([["measured", false], ["measured", true]]);
    host.remove();
  });

  it("leaving the group after an arrow move answers with the option moved to; coming back to where it started answers nothing", () => {
    const { host, onChange, show, stated, measured } = mount("stated");
    const outside = document.createElement("button");
    document.body.append(outside);
    stated.focus();
    key(stated, "ArrowRight");
    act(() => measured.click());
    show("measured");
    act(() => measured.focus());
    expect(onChange).toHaveBeenCalledTimes(1); // focus moved inside the group: not an answer
    act(() => outside.focus());
    expect(onChange.mock.calls).toEqual([["measured", false], ["measured", true]]);

    onChange.mockClear();
    measured.focus();
    key(measured, "ArrowLeft");
    act(() => stated.click());
    show("stated");
    act(() => stated.focus());
    key(stated, "ArrowRight");
    act(() => measured.click());
    show("measured");
    act(() => measured.focus());
    act(() => outside.focus());
    expect(onChange.mock.calls.filter(([, commit]) => commit)).toEqual([]);
    outside.remove();
    host.remove();
  });

  it("a mouse click on another option still answers at once", () => {
    const { host, onChange, measured } = mount("stated");
    act(() => measured.click());
    expect(onChange.mock.calls).toEqual([["measured", true]]);
    host.remove();
  });
});
