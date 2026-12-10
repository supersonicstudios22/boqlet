// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * QA BUG-089: a reload, Back or a closed tab while a model file was uploading stopped the upload without a
 * word. While bytes are on their way the browser now asks first (`beforeunload`), as the sheet does for an
 * edit that is not saved yet; not before the upload, and not after it ended or stopped.
 */

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useFormatter: () => ({ number: (n: number) => String(n) }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: async () => {} }) }));
vi.mock("@/components/dimension-rule", () => ({ DimensionRule: () => null }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => (e: unknown) => String(e) }));
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/api/client", () => ({ api: { POST: async () => ({ data: { id: "m1" } }) } }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "org-1" } }) }));
vi.mock("@/api/hooks/billing", () => ({ useEntitlements: () => ({ data: undefined }) }));

const sending = vi.hoisted(() => ({ finish: [] as ((version: unknown) => void)[], fail: [] as ((error: unknown) => void)[] }));
vi.mock("./upload", () => {
  class UploadInterrupted extends Error {
    session = {};
    cause = new Error("the connection dropped");
  }
  return {
    UploadInterrupted,
    checkFile: () => null,
    looksLikeIfc: async () => true,
    refusedMb: () => 0,
    sameUpload: () => true,
    modelNameOf: (name: string) => name,
    startModelUpload: async () => ({}),
    resumeModelUpload: async () => ({}),
    sendModelUpload: () =>
      new Promise((resolve, reject) => {
        sending.finish.push(resolve);
        sending.fail.push(reject);
      }),
  };
});

const { useVersionUpload } = await import("./upload-button");
const { ModelDropZone } = await import("./drop-zone");
const { UploadInterrupted } = (await import("./upload")) as unknown as { UploadInterrupted: new () => Error };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  sending.finish.length = 0;
  sending.fail.length = 0;
});

/** Whether the browser would ask before leaving now: a `beforeunload` that a listener cancels. */
const asksBeforeLeaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const file = { name: "S07.ifc", size: 1000 } as File;

async function versionUpload() {
  let upload: ReturnType<typeof useVersionUpload> | undefined;
  function Probe() {
    upload = useVersionUpload("m1");
    return null;
  }
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(<Probe />));
  return () => upload!;
}

describe("leaving the page while a model file uploads", () => {
  it("is asked about while a version's upload runs, and no longer once it is done", async () => {
    const upload = await versionUpload();
    expect(asksBeforeLeaving()).toBe(false);
    await act(async () => void upload().upload(file));
    await settle();
    expect(upload().share).not.toBeNull();
    expect(asksBeforeLeaving()).toBe(true);

    await act(async () => sending.finish[0]!({ id: "v1" }));
    await settle();
    expect(upload().share).toBeNull();
    expect(asksBeforeLeaving()).toBe(false);
  });

  it("is not asked about after the upload stopped part way (nothing is on its way; Resume is offered)", async () => {
    const upload = await versionUpload();
    await act(async () => void upload().upload(file));
    await settle();
    expect(asksBeforeLeaving()).toBe(true);
    await act(async () => sending.fail[0]!(new UploadInterrupted()));
    await settle();
    expect(upload().stopped).not.toBeNull();
    expect(asksBeforeLeaving()).toBe(false);
  });

  it("is asked about while the project's drop zone uploads a dropped file", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root!.render(<ModelDropZone projectId="p1" />));
    expect(asksBeforeLeaving()).toBe(false);
    const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await settle();
    expect(asksBeforeLeaving()).toBe(true);
    await act(async () => sending.finish[0]!({ id: "v1" }));
    await settle();
    expect(asksBeforeLeaving()).toBe(false);
  });
});
