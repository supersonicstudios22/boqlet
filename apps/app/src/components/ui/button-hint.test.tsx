// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

// The tooltip's code arrives when the test lets it (a slow connection).
const arrival = vi.hoisted(() => {
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { gate, open: () => open() };
});
vi.mock("@/components/ui/tooltip", async () => {
  await arrival.gate;
  return { Tooltip: ({ children }: { children: React.ReactNode }) => <span data-testid="tooltip">{children}</span> };
});

const { ButtonHint } = await import("./button-hint");
const label = "Undo";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

/**
 * QA BUG-126: the tooltip of a button's reason is loaded when such a button is first drawn. Until its code has
 * arrived the button is drawn bare, then again inside the tooltip: a new element. A person who had tabbed to the
 * button meanwhile lost the focus to the page (seen in Chromium and WebKit with the tooltip's file held back 5 s).
 */
describe("ButtonHint", () => {
  it("keeps the focus on the button when the tooltip's code arrives, and keeps the button's own ref", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const own = createRef<HTMLButtonElement>();
    await act(async () =>
      root!.render(
        <ButtonHint content="Nothing to undo.">
          <button ref={own} data-testid="undo" aria-disabled="true">
            {label}
          </button>
        </ButtonHint>,
      ),
    );
    const bare = host.querySelector<HTMLButtonElement>("[data-testid=undo]")!;
    expect(host.querySelector("[data-testid=tooltip]")).toBeNull();
    expect(own.current).toBe(bare);
    bare.focus();
    expect(document.activeElement).toBe(bare);

    await act(async () => {
      arrival.open();
      for (let i = 0; i < 5; i++) await new Promise<void>((r) => setTimeout(r, 0));
    });
    const hinted = host.querySelector<HTMLButtonElement>("[data-testid=tooltip] [data-testid=undo]")!;
    expect(hinted).not.toBeNull();
    expect(document.activeElement).toBe(hinted);
    expect(own.current).toBe(hinted);
  });

  it("doesn't take the focus when the button didn't have it", async () => {
    const host = document.createElement("div");
    const other = document.createElement("input");
    document.body.append(other, host);
    root = createRoot(host);
    other.focus();
    await act(async () =>
      root!.render(
        <ButtonHint content="Nothing to undo.">
          <button data-testid="undo">{label}</button>
        </ButtonHint>,
      ),
    );
    await act(async () => {
      for (let i = 0; i < 5; i++) await new Promise<void>((r) => setTimeout(r, 0));
    });
    expect(host.querySelector("[data-testid=tooltip] [data-testid=undo]")).not.toBeNull();
    expect(document.activeElement).toBe(other);
  });
});
