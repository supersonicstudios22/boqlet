// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import setup from "../../../messages/en/setup.json";
import errors from "../../../messages/en/errors.json";
import { ApiError } from "@/api/errors";

/**
 * QA BUG-027: "Publish all" patched the preview project's defaults outside its error handling, and offered
 * "Use them as the defaults of …" to someone who can't edit that project (a library editor is a viewer on the
 * sample, D319): the 403 left the button busy, no message, and the setup unfinished.
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { setup, errors } as never, namespace: namespace as never }) };
});
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn(async () => {}) }) }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "o1", slug: "acme" } }) }));
const calls: { method: string; path: string }[] = [];
let patchProject: () => Promise<unknown> = async () => ({ data: {} });
vi.mock("@/api/client", () => ({
  api: {
    POST: vi.fn(async (path: string) => { calls.push({ method: "POST", path }); return { data: { id: "v-new" } }; }),
    PATCH: vi.fn(async (path: string) => { calls.push({ method: "PATCH", path }); return path === "/projects/{projectId}" ? patchProject() : { data: {} }; }),
  },
}));
vi.mock("@/api/hooks/library", () => ({
  usePresetVersion: (id: string) => ({ data: { problems: [], doc: id === "r-d" ? { extends: "base", params: { a: {} } } : id === "i-d" ? { codeList: { codes: [{ code: "A" }] }, map: { rules: [] } } : { entries: [{}] } } }),
}));
let permissions = { edit: true };
vi.mock("@/api/hooks/projects", () => ({ useProject: () => ({ data: { id: "p1", name: "Duplex (sample)", permissions, defaults: {} } }) }));
let saveSetup: () => Promise<unknown> = async () => ({});
vi.mock("@/api/hooks/setup", () => ({ useSaveOrgSetup: () => ({ mutateAsync: () => saveSetup() }) }));

const { ReviewStep } = await import("./review-step");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement;
beforeEach(() => {
  calls.length = 0;
  push.mockClear();
  permissions = { edit: true };
  patchProject = async () => ({ data: {} });
  saveSetup = async () => ({});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});

const preset = (id: string) => ({ id, name: id, draft: { id: `${id}-d`, etag: "1" } });
async function open() {
  await act(async () => root!.render(<ReviewStep rules={preset("r") as never} items={preset("i") as never} names={preset("n") as never} modelProjectId="p1" onEdit={() => {}} />));
}
const publish = () => act(async () => host.querySelector<HTMLButtonElement>("[data-testid=setup-publish-all]")!.click());

describe("ReviewStep: Publish all", () => {
  it("someone who can't edit the preview project is not offered it, and Publish all finishes without touching it", async () => {
    permissions = { edit: false };
    await open();
    expect(host.querySelector("[data-testid=setup-apply-project]")).toBeNull();
    await publish();
    expect(calls.some((c) => c.path === "/projects/{projectId}")).toBe(false);
    expect(push).toHaveBeenCalledWith("/acme");
  });

  it("someone who can is offered it, and the project takes the published rule set", async () => {
    await open();
    expect(host.querySelector("[data-testid=setup-apply-project]")).not.toBeNull();
    await publish();
    expect(calls.some((c) => c.method === "PATCH" && c.path === "/projects/{projectId}")).toBe(true);
    expect(push).toHaveBeenCalledWith("/acme");
  });

  it("a refused project update is shown and the button comes back; so is a setup that can't be marked done", async () => {
    patchProject = async () => { throw new ApiError(403, "forbidden", "Your project role does not allow this."); };
    await open();
    await publish();
    expect(host.querySelector("[data-testid=setup-finish-error]")!.textContent).toBe(errors.codes.forbidden);
    expect(host.querySelector<HTMLButtonElement>("[data-testid=setup-publish-all]")!.textContent).toBe(setup.review.publishAll);
    expect(push).not.toHaveBeenCalled();

    patchProject = async () => ({ data: {} });
    saveSetup = async () => { throw new ApiError(0, "network", "x"); };
    await publish();
    expect(host.querySelector("[data-testid=setup-finish-error]")!.textContent).toBe(errors.network);
    expect(push).not.toHaveBeenCalled();
  });
});
