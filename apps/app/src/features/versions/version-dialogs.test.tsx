// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import errors from "../../../messages/en/errors.json";
import common from "../../../messages/en/common.json";
import type { Boq } from "@/api/hooks/boqs";
import { makeQueryClient } from "@/api/query-client";

/**
 * QA BUG-090: a double click on "Submit for review" sent the request twice (the second answered 409): the second
 * submit came before the button was disabled. The same for "Request changes", its neighbour.
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, errors, common } as never, namespace: namespace as never }), useLocale: () => "en" };
});
vi.mock("next/link", () => ({ default: (props: Record<string, unknown>) => <a {...props} /> }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
vi.mock("@/components/ui/label", () => ({ Label: (props: Record<string, unknown>) => <label {...props} /> }));
vi.mock("@/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Dialog: Part, DialogClose: Part, DialogContent: Part, DialogDescription: Part, DialogFooter: Part, DialogHeader: Part, DialogTitle: Part };
});
vi.mock("@/features/boq-sheet/not-in-models", () => ({ NotInModelsText: () => null }));

const posts: string[] = [];
vi.mock("@/api/client", () => ({
  setAccessTokenSource: () => {},
  currentAccessToken: () => null,
  api: {
    GET: async (path: string) => ({ data: path === "/revisions/{revisionId}/reviewer-candidates" ? [{ user: { id: "u2", name: "Lee Lead" }, role: "lead" }] : path === "/me" ? { user: { id: "u1" } } : [] }),
    POST: (path: string) => {
      posts.push(path);
      return new Promise(() => {});
    },
  },
}));

const { RequestChangesDialog, SubmitDialog } = await import("./version-dialogs");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  posts.length = 0;
});

const boq = { id: "b1", projectId: "p1", currentRevision: { id: "r1", label: "A" } } as unknown as Boq;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

async function open(dialog: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<QueryClientProvider client={makeQueryClient()}>{dialog}</QueryClientProvider>));
  await settle();
  const form = host.querySelector("form")!;
  /** Both clicks of a double click, before React has rendered the pending state. */
  const submitTwice = async () => {
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await settle();
  };
  return { host, submitTwice };
}

describe("a double click on a review dialog's submit", () => {
  it("Submit for review sends one request", async () => {
    const { host, submitTwice } = await open(<SubmitDialog boq={boq} open onOpenChange={() => {}} base="/firm/projects/p1/boqs/b1" />);
    await act(async () => host.querySelector<HTMLInputElement>("[data-testid=reviewer]")!.click());
    await act(async () => host.querySelector<HTMLInputElement>("[data-testid=save-not-modelled-tick]")!.click());
    expect(host.querySelector<HTMLButtonElement>("[data-testid=submit-review]")!.disabled).toBe(false);
    await submitTwice();
    expect(posts).toEqual(["/revisions/{revisionId}/submit"]);
  });

  it("Request changes sends one request", async () => {
    const { host, submitTwice } = await open(<RequestChangesDialog boq={boq} open onOpenChange={() => {}} />);
    const comment = host.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(comment, "Check the walls");
      comment.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submitTwice();
    expect(posts).toEqual(["/revisions/{revisionId}/request-changes"]);
  });
});
