// @vitest-environment jsdom
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import common from "../../../messages/en/common.json";

/** QA BUG-115: every field with a `maxLength` says when a paste lost its end, through the shared input and text area. */
const toasts = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { common } as never, namespace: namespace as never }) };
});
// Base UI reaches React through a CommonJS shim the test aliases can't follow (vitest.config.ts): a plain input here.
vi.mock("@base-ui/react/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));

const { Input } = await import("./input");
const { Textarea } = await import("./textarea");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  toasts.warning.mockClear();
});

function mount(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
  const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")!;
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setNative = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  /** What a browser does with a paste at the end of the field: the event, then the value cut at `maxLength`. */
  return (text: string) => {
    field.setSelectionRange(field.value.length, field.value.length);
    const event = new Event("paste", { bubbles: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
    const next = (field.value + text).slice(0, field.maxLength);
    act(() => {
      field.dispatchEvent(event);
      setNative.call(field, next);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return field.value;
  };
}

function Controlled({ seen }: { seen: (v: string) => void }) {
  const [value, setValue] = useState("");
  return <Input maxLength={10} value={value} onChange={(e) => { setValue(e.target.value); seen(e.target.value); }} />;
}

describe("the shared input and text area with a limit", () => {
  it("say that a paste longer than the limit lost its end; the field's own onChange still runs", () => {
    const seen = vi.fn();
    const paste = mount(<Controlled seen={seen} />);
    expect(paste("12345678901234")).toBe("1234567890");
    expect(seen).toHaveBeenLastCalledWith("1234567890");
    expect(toasts.warning).toHaveBeenCalledTimes(1);
    expect(toasts.warning.mock.calls[0]![0]).toBe("The pasted text was longer than 10 characters: the end of it was left out.");
  });

  it("an uncontrolled input says it too; a paste that fits says nothing", () => {
    const paste = mount(<Input maxLength={10} defaultValue="" />);
    paste("12345");
    expect(toasts.warning).not.toHaveBeenCalled();
    paste("678901");
    expect(toasts.warning).toHaveBeenCalledTimes(1);
  });

  it("a text area counts its line breaks", () => {
    const paste = mount(<Textarea maxLength={10} defaultValue="" />);
    paste("1234\n6789\n");
    expect(toasts.warning).not.toHaveBeenCalled();
    paste("x");
    expect(toasts.warning).toHaveBeenCalledTimes(1);
  });

  it("a field without a limit, or one that handles its own paste, is left alone", () => {
    const own = vi.fn();
    mount(<Input maxLength={10} defaultValue="" onPaste={own} />)("12345678901234");
    expect(own).toHaveBeenCalled();
    expect(toasts.warning).not.toHaveBeenCalled();
  });
});
