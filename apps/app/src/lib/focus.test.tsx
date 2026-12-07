// @vitest-environment jsdom
import { act, StrictMode, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keepFocusIn, settleFocusIn, tabStops, trapTab, useRefocusWhenLost } from "./focus";

/** TF-160: when the focused control goes away, focus lands on a sensible place, not on the page body. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function Runner() {
  const [running, setRunning] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  useRefocusWhenLost(cancel, [running]);
  return running ? <button ref={cancel} data-testid="cancel" /> : <button data-testid="generate" onClick={() => setRunning(true)} />;
}
const start = () => document.querySelector<HTMLButtonElement>("[data-testid=generate]")!.click();

describe("useRefocusWhenLost", () => {
  it("doesn't take focus when the page opens", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    function Opened() {
      const ref = useRef<HTMLButtonElement>(null);
      useRefocusWhenLost(ref, []);
      return <button ref={ref} />;
    }
    act(() => root!.render(<Opened />));
    act(() => vi.advanceTimersToNextFrame());
    expect(document.activeElement).toBe(document.body);
    vi.useRealTimers();
  });

  it("moves focus to the new control when the focused one was replaced", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<Runner />));
    host.querySelector<HTMLButtonElement>("[data-testid=generate]")!.focus();
    act(() => start());
    act(() => vi.advanceTimersToNextFrame());
    expect(document.activeElement).toBe(host.querySelector("[data-testid=cancel]"));
    vi.useRealTimers();
  });

  it("leaves focus the person put elsewhere", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const host = document.createElement("div");
    const other = document.createElement("input");
    document.body.append(host, other);
    root = createRoot(host);
    act(() => root!.render(<Runner />));
    other.focus();
    act(() => start());
    act(() => vi.advanceTimersToNextFrame());
    expect(document.activeElement).toBe(other);
    vi.useRealTimers();
  });

  it("doesn't take focus on load under StrictMode, whose effects run twice (review C-04, DEC-50)", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    function Header({ kind }: { kind: string }) {
      const ref = useRef<HTMLButtonElement>(null);
      useRefocusWhenLost(ref, [kind]);
      return <button ref={ref} data-testid="generate-again" />;
    }
    act(() =>
      root!.render(
        <StrictMode>
          <Header kind="complete" />
        </StrictMode>,
      ),
    );
    act(() => vi.advanceTimersToNextFrame());
    expect(document.activeElement).toBe(document.body);
    // Data arriving later (the run's state while nobody is in the page) doesn't pull focus either.
    act(() =>
      root!.render(
        <StrictMode>
          <Header kind="needs_input" />
        </StrictMode>,
      ),
    );
    act(() => vi.advanceTimersToNextFrame());
    expect(document.activeElement).toBe(document.body);
    vi.useRealTimers();
  });

  it("still follows a replaced control under StrictMode", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <StrictMode>
          <Runner />
        </StrictMode>,
      ),
    );
    act(() => vi.advanceTimersToNextFrame());
    expect(document.activeElement).toBe(document.body);
    host.querySelector<HTMLButtonElement>("[data-testid=generate]")!.focus();
    act(() => start());
    act(() => vi.advanceTimersToNextFrame());
    expect(document.activeElement).toBe(host.querySelector("[data-testid=cancel]"));
    vi.useRealTimers();
  });

  it("follows a control that was disabled (focus went to the page) before it was replaced", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    function Pending({ phase }: { phase: "idle" | "pending" | "running" }) {
      const cancel = useRef<HTMLButtonElement>(null);
      useRefocusWhenLost(cancel, [phase === "running"]);
      return phase === "running" ? <button key="cancel" ref={cancel} data-testid="cancel" /> : <button key="generate" data-testid="generate" disabled={phase === "pending"} />;
    }
    act(() => root!.render(<Pending phase="idle" />));
    host.querySelector<HTMLButtonElement>("[data-testid=generate]")!.focus();
    act(() => root!.render(<Pending phase="pending" />));
    // The browser's focus fixup: a disabled control loses focus to the page.
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.activeElement).toBe(document.body);
    act(() => root!.render(<Pending phase="running" />));
    act(() => vi.advanceTimersToNextFrame());
    expect(document.activeElement).toBe(host.querySelector("[data-testid=cancel]"));
    vi.useRealTimers();
  });
});

/** QA BUG-048: Tab never leaves a modal dialog, not even for the frame Base UI's focus guards take to send it back. */
describe("trapTab", () => {
  const shown = () => true; // jsdom lays nothing out
  function dialog(html: string) {
    document.body.innerHTML = `<a href="/" id="behind">Skip to content</a><div role="dialog" tabindex="-1" id="dialog"><span data-base-ui-focus-guard tabindex="0"></span>${html}<span data-base-ui-focus-guard tabindex="0"></span></div>`;
    return document.getElementById("dialog")!;
  }
  function press(container: HTMLElement, shiftKey = false) {
    let prevented = false;
    trapTab({ key: "Tab", shiftKey, defaultPrevented: false, preventDefault: () => (prevented = true) }, container, shown);
    return prevented;
  }
  const focused = () => document.activeElement?.id;

  it("lists the dialog's Tab stops: no guards, nothing disabled, hidden or tabindex -1, one radio per group", () => {
    const d = dialog(
      `<input id="a"><button id="off" disabled></button><button id="skip" tabindex="-1"></button><div hidden><button id="hidden"></button></div>` +
        `<input type="radio" name="g" id="r1"><input type="radio" name="g" id="r2" checked><button id="close"></button>`,
    );
    expect(tabStops(d, shown).map((el) => el.id)).toEqual(["a", "r2", "close"]);
  });

  it("Tab on the last stop goes to the first, in the keydown", () => {
    const d = dialog(`<input id="a"><input id="b"><button id="close"></button>`);
    document.getElementById("close")!.focus();
    expect(press(d)).toBe(true);
    expect(focused()).toBe("a");
  });

  it("Shift+Tab on the first stop, or on the dialog itself, goes to the last", () => {
    const d = dialog(`<input id="a"><input id="b"><button id="close"></button>`);
    document.getElementById("a")!.focus();
    expect(press(d, true)).toBe(true);
    expect(focused()).toBe("close");
    d.focus();
    expect(press(d, true)).toBe(true);
    expect(focused()).toBe("close");
  });

  it("leaves Tab between two stops of the dialog to the browser", () => {
    const d = dialog(`<input id="a"><input id="b"><button id="close"></button>`);
    document.getElementById("a")!.focus();
    expect(press(d)).toBe(false);
    expect(focused()).toBe("a");
  });

  it("keeps focus on a dialog's only stop (the command palette's input)", () => {
    const d = dialog(`<input id="only">`);
    document.getElementById("only")!.focus();
    expect(press(d)).toBe(true);
    expect(press(d, true)).toBe(true);
    expect(focused()).toBe("only");
  });

  it("doesn't touch a key pressed outside the dialog (a menu the dialog opened), another key, or one already handled", () => {
    const d = dialog(`<input id="a">`);
    document.getElementById("behind")!.focus();
    expect(press(d)).toBe(false);
    document.getElementById("a")!.focus();
    let prevented = false;
    trapTab({ key: "Enter", shiftKey: false, defaultPrevented: false, preventDefault: () => (prevented = true) }, d, shown);
    trapTab({ key: "Tab", shiftKey: false, defaultPrevented: true, preventDefault: () => (prevented = true) }, d, shown);
    expect(prevented).toBe(false);
  });
});

// QA BUG-123: after Escape in a sheet cell editor WebKit found focus on the page: it came back to the grid a frame late.
describe("keepFocusIn", () => {
  function grid() {
    const host = document.createElement("div");
    host.innerHTML = '<div id="grid" tabindex="0"><input id="editor" /></div><button id="other"></button>';
    document.body.append(host);
    return { host, grid: host.querySelector<HTMLElement>("#grid")!, editor: host.querySelector<HTMLElement>("#editor")!, other: host.querySelector<HTMLElement>("#other")! };
  }
  it("takes focus from the editor inside the grid at once, before the editor is removed", () => {
    const g = grid();
    g.editor.focus();
    keepFocusIn(g.grid);
    expect(document.activeElement).toBe(g.grid);
    g.editor.remove();
    expect(document.activeElement).toBe(g.grid);
    g.host.remove();
  });
  it("leaves focus that is elsewhere, or nowhere, where it is", () => {
    const g = grid();
    g.other.focus();
    keepFocusIn(g.grid);
    expect(document.activeElement).toBe(g.other);
    g.other.blur();
    keepFocusIn(g.grid);
    expect(document.activeElement).toBe(document.body);
    keepFocusIn(null);
    g.host.remove();
  });
});

// QA BUG-048 follow-up (QA-S-191, WebKit): a dialog opened from a menu item with Enter left focus on the menu item:
// the menu's queued focus of its item cancelled the dialog's queued focus of its first control (one shared queue).
describe("settleFocusIn", () => {
  const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
  function opened() {
    document.body.innerHTML = '<div role="menu"><button role="menuitem" id="item"></button></div><div role="dialog" tabindex="-1" id="dialog"><input id="first" /><button id="close"></button></div>';
    const get = (id: string) => document.getElementById(id)!;
    // jsdom lays nothing out: every stop counts as shown through the dialog's own focus calls.
    for (const el of [get("first"), get("close")]) el.getClientRects = () => [{}] as unknown as DOMRectList;
    get("item").focus();
    return { item: get("item"), dialog: get("dialog"), first: get("first"), close: get("close") };
  }

  it("moves focus from the menu item to the dialog's first control before anything else runs, not a frame later", async () => {
    const d = opened();
    const stop = settleFocusIn(d.dialog);
    // Still the menu item while the commit that mounted the dialog runs (Base UI reads it as the place to return to).
    expect(document.activeElement).toBe(d.item);
    await Promise.resolve();
    expect(document.activeElement).toBe(d.first);
    stop();
  });

  it("goes to the control the dialog names (`initialFocus`), and to the dialog itself with a coarse pointer", async () => {
    const d = opened();
    const stop = settleFocusIn(d.dialog, () => d.close);
    await Promise.resolve();
    expect(document.activeElement).toBe(d.close);
    stop();
    d.item.focus();
    window.matchMedia = ((query: string) => ({ matches: query === "(pointer: coarse)" })) as unknown as typeof window.matchMedia;
    const stopTouch = settleFocusIn(d.dialog);
    await Promise.resolve();
    expect(document.activeElement).toBe(d.dialog);
    stopTouch();
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it("brings focus back when the menu's queued focus takes it in the next frame", async () => {
    const d = opened();
    const stop = settleFocusIn(d.dialog);
    await Promise.resolve();
    // The menu's focus of its item, queued after the dialog's own and so the one that runs.
    requestAnimationFrame(() => d.item.focus());
    await frame();
    await frame();
    expect(document.activeElement).toBe(d.first);
    stop();
  });

  it("leaves focus the dialog's own code put on one of its controls, and lets go after its frames", async () => {
    const d = opened();
    const stop = settleFocusIn(d.dialog);
    await Promise.resolve();
    d.close.focus();
    for (let i = 0; i < 4; i++) await frame();
    expect(document.activeElement).toBe(d.close);
    // Later, focus that leaves (a menu the dialog opens, the dialog closing) is not its business.
    d.item.focus();
    await frame();
    expect(document.activeElement).toBe(d.item);
    stop();
  });

  it("does nothing once stopped (the dialog closed at once)", async () => {
    const d = opened();
    settleFocusIn(d.dialog)();
    await Promise.resolve();
    await frame();
    expect(document.activeElement).toBe(d.item);
  });
});
