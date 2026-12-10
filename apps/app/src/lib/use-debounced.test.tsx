// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDebounced } from "./use-debounced";

/** E-37 (N-34): one debounce hook for the search boxes and editors. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
const seen: string[] = [];
function Probe({ value }: { value: string }) {
  const settled = useDebounced(value, 200);
  seen.push(settled);
  return <span data-testid="out">{settled}</span>;
}
const out = () => document.querySelector("[data-testid=out]")!.textContent;
beforeEach(() => {
  vi.useFakeTimers();
  seen.length = 0;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("useDebounced", () => {
  it("starts with the value and follows it once it stops changing", () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<Probe value="a" />));
    expect(out()).toBe("a");
    act(() => root!.render(<Probe value="ab" />));
    act(() => vi.advanceTimersByTime(150));
    act(() => root!.render(<Probe value="abc" />));
    act(() => vi.advanceTimersByTime(150));
    expect(out()).toBe("a");
    act(() => vi.advanceTimersByTime(60));
    expect(out()).toBe("abc");
    expect(seen).not.toContain("ab");
  });

  it("settles: no further renders once the value has arrived", () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<Probe value="x" />));
    act(() => root!.render(<Probe value="y" />));
    act(() => vi.advanceTimersByTime(250));
    const renders = seen.length;
    act(() => vi.advanceTimersByTime(2000));
    expect(seen.length).toBe(renders);
  });
});

/** E-37 (G-025): the one debounce. Nothing else in `src/lib` waits on a timer of its own (`useHeldWhileTyping` builds on this hook). */
describe("one debounce", () => {
  it("no other file in src/lib starts a timer", () => {
    const others = readdirSync(__dirname).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && f !== "use-debounced.ts" && /\bset[T]imeout\(/.test(readFileSync(path.join(__dirname, f), "utf8")));
    expect(others).toEqual([]);
  });
});
