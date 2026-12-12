// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import boqs from "../../../messages/en/boqs.json";
import shell from "../../../messages/en/shell.json";
import { WorkspaceShortcuts } from "@/features/boqs/workspace-shortcuts";
import { openShortcuts, Shortcuts } from "./shortcuts";

/** P71: the app's letter keys: `g` then a letter goes to a page, `?` lists the keys, a screen adds its own `g` keys. */

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
// Base UI's dialog loads the workspace root's React 18 here; plain elements are enough for what is checked.
vi.mock("@/components/ui/dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Dialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
    DialogContent: ({ children, ...rest }: { children?: ReactNode }) => <div {...rest}>{children}</div>,
    DialogHeader: Pass,
    DialogTitle: Pass,
    DialogDescription: Pass,
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement;
function mount(ui: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <NextIntlClientProvider locale="en" messages={{ boqs, shell }} timeZone="UTC">
        {ui}
      </NextIntlClientProvider>,
    ),
  );
}
function press(key: string, target: EventTarget = document.body) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}
const dialog = () => document.querySelector('[data-testid="shortcuts-dialog"]');

beforeEach(() => router.push.mockReset());
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

describe("app shortcuts", () => {
  it("g then d, p or l goes to the dashboard, the projects or the library", () => {
    mount(<Shortcuts org="acme" />);
    press("g");
    press("p");
    press("g");
    press("l");
    press("g");
    press("d");
    expect(router.push.mock.calls.map((c) => c[0])).toEqual(["/acme/projects", "/acme/library", "/acme"]);
  });

  it("a letter alone, or while typing in a field, does nothing", () => {
    mount(<Shortcuts org="acme" />);
    press("p");
    const input = document.createElement("input");
    document.body.append(input);
    press("g", input);
    press("p", input);
    press("?", input);
    expect(router.push).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("? and the Help menu's item open the list; outside the workspace it has no workspace section", () => {
    mount(<Shortcuts org="acme" />);
    press("?");
    expect(dialog()?.textContent).toContain("Go to the library");
    expect(dialog()?.textContent).not.toContain("In the BoQ workspace");
    act(() => root!.unmount());
    root = null;
    document.body.innerHTML = "";
    mount(<Shortcuts org="acme" />);
    act(() => openShortcuts());
    expect(dialog()).not.toBeNull();
  });

  it("the workspace adds its tabs' g keys and its section, and only for the tabs it shows", () => {
    const hrefOf = (tab: string) => `/acme/projects/p1/boqs/b1?tab=${tab}`;
    mount(
      <>
        <Shortcuts org="acme" />
        <WorkspaceShortcuts hrefOf={hrefOf} sheetOpen={false} tabs={["sheet", "questions", "viewer", "log"]} />
      </>,
    );
    press("g");
    press("q");
    press("g");
    press("v");
    // No Exports tab here (a saved version opened read-only): `g e` does nothing.
    press("g");
    press("e");
    // The app's keys still work beside the workspace's.
    press("g");
    press("p");
    expect(router.push.mock.calls.map((c) => c[0])).toEqual([hrefOf("questions"), hrefOf("viewer"), "/acme/projects"]);
    press("?");
    expect(dialog()?.textContent).toContain("In the BoQ workspace");
    expect(dialog()?.textContent).toContain("Go to the 3D view");
  });
});
