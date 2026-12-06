// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useCutPaste } from "./cut-paste";

/** QA BUG-075: a paste longer than a cell's limit was cut without a word. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const MAX = 10;
function Cell({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  const paste = useCutPaste(MAX);
  return (
    <>
      <input
        maxLength={MAX}
        value={value}
        onPaste={paste.onPaste}
        onChange={(e) => {
          setValue(e.target.value);
          paste.changed(e.target.value);
        }}
      />
      {paste.cut && <span role="alert" />}
    </>
  );
}

function mount(initial: string) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Cell initial={initial} />));
  const input = host.querySelector("input")!;
  const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  return {
    said: () => host.querySelector("[role=alert]") !== null,
    /** What a browser does with a paste over the selection `from..to`: the event, then the value cut at `maxLength`. */
    paste(text: string, from = 0, to = input.value.length) {
      input.setSelectionRange(from, to);
      const event = new Event("paste", { bubbles: true });
      Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
      const next = (input.value.slice(0, from) + text.replace(/[\r\n]/g, "") + input.value.slice(to)).slice(0, MAX);
      act(() => {
        input.dispatchEvent(event);
        setNative.call(input, next);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      return input.value;
    },
    type(value: string) {
      act(() => {
        setNative.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
  };
}

describe("a paste into an input with a limit", () => {
  it("that is longer than the limit is cut, and the field says so until the next change", () => {
    const cell = mount("old");
    expect(cell.paste("12345678901")).toBe("1234567890");
    expect(cell.said()).toBe(true);
    cell.type("123456789");
    expect(cell.said()).toBe(false);
  });

  it("that leaves no room beside the text already there is cut too", () => {
    const cell = mount("12345678");
    expect(cell.paste("abc", 8, 8)).toBe("12345678ab");
    expect(cell.said()).toBe(true);
  });

  it("that fits says nothing: exactly the limit, over a selection, or with line breaks a one-line field drops", () => {
    const cell = mount("old");
    cell.paste("1234567890");
    expect(cell.said()).toBe(false);
    cell.paste("abc", 2, 5);
    expect(cell.said()).toBe(false);
    cell.paste("12345\r\n67890\n");
    expect(cell.said()).toBe(false);
  });

  it("typing up to the limit says nothing", () => {
    const cell = mount("");
    cell.type("1234567890");
    expect(cell.said()).toBe(false);
  });
});
