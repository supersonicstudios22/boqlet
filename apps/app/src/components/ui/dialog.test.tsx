// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
// Base UI's parts as plain elements: what is checked is the classes the app's dialogs give their popup.
const primitive = vi.hoisted(() => () => {
  const Part = ({ children, render: _render, initialFocus: _focus, finalFocus: _final, ...props }: Record<string, unknown>) => {
    void _render;
    void _focus;
    void _final;
    return <div {...(props as object)}>{children as React.ReactNode}</div>;
  };
  return { Root: Part, Trigger: Part, Portal: Part, Close: Part, Backdrop: Part, Popup: Part, Title: Part, Description: Part };
});
vi.mock("@base-ui/react/dialog", () => ({ Dialog: primitive() }));
vi.mock("@base-ui/react/alert-dialog", () => ({ AlertDialog: primitive() }));

const { Dialog, DialogContent, DialogTitle } = await import("./dialog");
const { AlertDialog, AlertDialogContent, AlertDialogTitle } = await import("./alert-dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

async function render(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
}

const title = "A dialog";
const classesOf = (slot: string) => (document.querySelector(`[data-slot=${slot}]`)?.className ?? "").split(/\s+/);

/**
 * QA BUG-136: a dialog taller than the window (New BoQ in a project with 23 models: 1,065 px in a 900 px window) was
 * centred with no max height and `overflow: visible`, and the page behind it can't scroll while it is open: its title
 * and its "Create BoQ" button were out of reach. Every dialog is at most the window's height and scrolls inside.
 */
describe("a dialog taller than the window", () => {
  it("is at most the window's height and scrolls inside", async () => {
    await render(
      <Dialog open>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{title}</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const classes = classesOf("dialog-content");
    expect(classes).toContain("max-h-[calc(100dvh-2rem)]");
    expect(classes).toContain("overflow-y-auto");
  });

  it("keeps a dialog's own height limit", async () => {
    await render(
      <Dialog open>
        <DialogContent className="max-h-[85vh]" showCloseButton={false}>
          <DialogTitle>{title}</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const classes = classesOf("dialog-content");
    expect(classes).toContain("max-h-[85vh]");
    expect(classes).not.toContain("max-h-[calc(100dvh-2rem)]");
    expect(classes).toContain("overflow-y-auto");
  });

  it("holds for an alert dialog too", async () => {
    await render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>{title}</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const classes = classesOf("alert-dialog-content");
    expect(classes).toContain("max-h-[calc(100dvh-2rem)]");
    expect(classes).toContain("overflow-y-auto");
  });
});
