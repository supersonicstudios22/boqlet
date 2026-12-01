// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHeldWhileTyping } from "./held-while-typing";

/** Review E-33: the 3D view beside the sheet waits for a pause in typing; every other change reaches it at once. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
const seen: string[] = [];

function Probe({ value, text }: { value: string; text: string }) {
  seen.push(useHeldWhileTyping(value, text, 300));
  return null;
}
function show(value: string, text: string) {
  act(() => root!.render(<Probe value={value} text={text} />));
}
const last = () => seen[seen.length - 1];

beforeEach(() => {
  vi.useFakeTimers();
  seen.length = 0;
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
});

describe("useHeldWhileTyping", () => {
  it("passes a change at once when the text is unchanged", () => {
    show("all", "");
    show("walls", "");
    expect(last()).toBe("walls");
  });

  it("holds the value from before the first key until typing pauses", () => {
    show("all", "");
    show("w", "w");
    show("wa", "wa");
    act(() => void vi.advanceTimersByTime(200));
    show("wal", "wal");
    act(() => void vi.advanceTimersByTime(299));
    expect(last()).toBe("all");
    act(() => void vi.advanceTimersByTime(1));
    expect(last()).toBe("wal");
  });

  it("follows the value again after the pause", () => {
    show("all", "");
    show("w", "w");
    act(() => void vi.advanceTimersByTime(300));
    show("w, slabs", "w");
    expect(last()).toBe("w, slabs");
  });
});
