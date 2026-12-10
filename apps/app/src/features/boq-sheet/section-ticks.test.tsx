// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSectionTicks } from "./section-ticks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

/** A promise resolved from outside: the keys `/lines/keys` answers, when the test says so. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

type Api = ReturnType<typeof useSectionTicks> & { checked: ReadonlySet<string> };

function mount() {
  const api = {} as { current: Api };
  function Harness() {
    const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
    const check = (keys: readonly string[], on: boolean) =>
      setChecked((prev) => {
        const next = new Set(prev);
        for (const k of keys) if (on) next.add(k);
        else next.delete(k);
        return next;
      });
    api.current = { ...useSectionTicks(checked, check), checked };
    return null;
  }
  root = createRoot(document.createElement("div"));
  act(() => root!.render(<Harness />));
  return api;
}

describe("useSectionTicks (review G-004: a group tick shows at once)", () => {
  it("shows a tick at once, while the section's keys are read, then ticks them", async () => {
    const api = mount();
    const keys = deferred<string[] | null>();
    act(() => api.current.tick("g1", true, () => keys.promise));
    expect(api.current.isTicked("g1")).toBe(true);
    expect(api.current.isLoading("g1")).toBe(true);
    expect(api.current.checked.size).toBe(0);
    await act(async () => keys.resolve(["a", "b"]));
    expect(api.current.isLoading("g1")).toBe(false);
    expect(api.current.isTicked("g1")).toBe(true);
    expect([...api.current.checked]).toEqual(["a", "b"]);
  });

  it("goes back when the keys can't be read (the caller says why)", async () => {
    const api = mount();
    const keys = deferred<string[] | null>();
    act(() => api.current.tick("g1", true, () => keys.promise));
    expect(api.current.isTicked("g1")).toBe(true);
    await act(async () => keys.resolve(null));
    expect(api.current.isTicked("g1")).toBe(false);
    expect(api.current.checked.size).toBe(0);
    // A load that throws goes back too.
    act(() => api.current.tick("g2", true, () => Promise.reject(new Error("offline"))));
    expect(api.current.isTicked("g2")).toBe(true);
    await act(async () => {});
    expect(api.current.isTicked("g2")).toBe(false);
  });

  it("reads a section's keys once: an untick and a second tick apply them at once, with no request", async () => {
    const api = mount();
    const load = vi.fn(() => Promise.resolve(["a", "b"]));
    await act(async () => api.current.tick("g1", true, load));
    expect(api.current.checked.size).toBe(2);
    act(() => api.current.tick("g1", false, load));
    expect(api.current.isTicked("g1")).toBe(false);
    expect(api.current.checked.size).toBe(0);
    act(() => api.current.tick("g1", true, load));
    expect(api.current.isTicked("g1")).toBe(true);
    expect(api.current.checked.size).toBe(2);
    expect(load).toHaveBeenCalledTimes(1);
    // A line unticked on its own: the section's box is no longer ticked.
    act(() => api.current.tick("other", false, () => Promise.resolve(["a"])));
    await act(async () => {});
    expect(api.current.isTicked("g1")).toBe(false);
  });

  it("keeps the last of two ticks made while the keys are read", async () => {
    const api = mount();
    const first = deferred<string[] | null>();
    const second = deferred<string[] | null>();
    act(() => api.current.tick("g1", true, () => first.promise));
    act(() => api.current.tick("g1", false, () => second.promise));
    expect(api.current.isTicked("g1")).toBe(false);
    await act(async () => first.resolve(["a"]));
    expect(api.current.checked.size).toBe(0);
    expect(api.current.isTicked("g1")).toBe(false);
    await act(async () => second.resolve(["a"]));
    expect(api.current.checked.size).toBe(0);
    expect(api.current.isLoading("g1")).toBe(false);
  });
});
