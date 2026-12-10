// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import library from "../../../messages/en/library.json";
import errors from "../../../messages/en/errors.json";
import common from "../../../messages/en/common.json";
import { makeQueryClient } from "@/api/query-client";

/** QA BUG-066: a double click on "Create BoQ" made two BoQs: the second submit came before the button was disabled. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, library, errors, common } as never, namespace: namespace as never }), useLocale: () => "en" };
});
const pushed: string[] = [];
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (href: string) => pushed.push(href) }) }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
vi.mock("@/components/ui/label", () => ({ Label: (props: Record<string, unknown>) => <label {...props} /> }));
vi.mock("@/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Dialog: Part, DialogClose: Part, DialogContent: Part, DialogDescription: Part, DialogFooter: Part, DialogHeader: Part, DialogTitle: Part };
});
vi.mock("@/features/library/shared/examples", () => ({ hasExamples: () => false, pickable: (all: unknown[]) => all, ShowExamples: () => null }));

const posts: string[] = [];
const held = vi.hoisted(() => ({ presets: false }));
const answers: ((value: unknown) => void)[] = [];
vi.mock("@/api/client", () => ({
  setAccessTokenSource: () => {},
  currentAccessToken: () => null,
  api: {
    // QA BUG-141: the presets request can be held back (it starts only when the dialog opens).
    GET: (path: string) => (path.includes("/presets") && held.presets ? new Promise(() => {}) : Promise.resolve({ data: [] })),
    POST: (path: string) => {
      posts.push(path);
      return new Promise((resolve) => answers.push(resolve));
    },
  },
}));

const { CreateBoqDialog } = await import("./create-boq-dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  posts.length = 0;
  answers.length = 0;
  pushed.length = 0;
});

const project = { id: "p1", defaults: {} } as never;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

async function open() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <QueryClientProvider client={makeQueryClient()}>
        <CreateBoqDialog orgSlug="firm" orgId="o1" project={project} open onOpenChange={() => {}} />
      </QueryClientProvider>,
    ),
  );
  const name = host.querySelector<HTMLInputElement>("[data-testid=boq-name]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Double");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const form = host.querySelector("form")!;
  return { submit: () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })) };
}

describe("New BoQ", () => {
  it("submitted twice before the button is disabled (a double click) creates one BoQ", async () => {
    const dialog = await open();
    // Both clicks of a double click, before React has rendered the pending state.
    await act(async () => {
      dialog.submit();
      dialog.submit();
    });
    await settle();
    expect(posts).toEqual(["/projects/{projectId}/boqs"]);
  });

  it("can be submitted again after a refusal", async () => {
    const dialog = await open();
    await act(async () => void dialog.submit());
    expect(posts).toHaveLength(1);
    await act(async () => answers[0]!(Promise.reject(new Error("refused"))));
    await settle();
    await act(async () => void dialog.submit());
    expect(posts).toHaveLength(2);
  });
});

/**
 * QA BUG-141: until the presets request returned (it starts when the dialog opens), the rule set select of a project
 * with a default read "The project's default"; the firm's rule set by name came 3 s later. It says it is loading.
 */
describe("New BoQ while the presets load", () => {
  it("says so in the rule set select, not \"The project's default\"", async () => {
    held.presets = true;
    try {
      const host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
      await act(async () =>
        root!.render(
          <QueryClientProvider client={makeQueryClient()}>
            <CreateBoqDialog orgSlug="firm" orgId="o1" project={{ id: "p1", defaults: { ruleSetVersionId: "rs-v2" } } as never} open onOpenChange={() => {}} />
          </QueryClientProvider>,
        ),
      );
      const select = host.querySelector<HTMLSelectElement>("#boq-rule-set")!;
      expect(select.textContent).not.toContain(boqs.create.projectDefault);
      expect(select.textContent).toContain(common.loading);
      expect(select.disabled).toBe(true);
    } finally {
      held.presets = false;
    }
  });
});
