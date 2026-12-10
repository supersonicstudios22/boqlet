// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/errors";
import { registerGlobalErrorHandler } from "@/api/global-errors";
import * as hooks from "@/api/hooks/edits";
import { keys } from "@/api/keys";
import { makeQueryClient } from "@/api/query-client";
import * as kept from "./kept-edits";

/**
 * BUG-005: an edit refused with a 401 (the session expired or was taken over) is kept in the tab before anything
 * can leave the page. It used to be kept by the caller's rejection handler, which runs only after the global 401
 * handler has started the way to sign-in and after the hook's refetches: the page was usually gone by then, and
 * the edit with it (TF-146's "kept and offered again" didn't hold).
 */

const post = vi.hoisted(() => ({ fn: (): Promise<unknown> => Promise.resolve({ data: {} }) }));
vi.mock("@/api/client", () => ({ api: { POST: () => post.fn(), PATCH: () => post.fn(), GET: () => new Promise(() => {}) } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const storedKeys = () => Object.keys(sessionStorage).filter((k) => k.startsWith("boqlet-kept-edits"));

type Mutation<V = hooks.EditBatch> = { mutateAsync: (batch: V) => Promise<unknown> };
/** Runs `use` in a component under the app's real query client, whose mutation cache sends a 401 to the global handler. */
function mount<V = hooks.EditBatch>(use: () => Mutation<V>) {
  const client = makeQueryClient();
  // The sheet is open: its overrides are on screen, so settling an edit refetches them (the wait the edit was lost in).
  client.setQueryData(keys.overrides("b1"), []);
  let mutation: Mutation<V> | undefined;
  function Probe() {
    mutation = use();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
  return { send: (batch: V) => mutation!.mutateAsync(batch).catch((e: unknown) => e), unmount: () => act(() => root.unmount()) };
}

/** The global 401 handler as the auth adapter's: it leaves for sign-in at once. What the tab holds at that moment is all that survives. */
function leavingPage() {
  const left: { kept: string[] | null } = { kept: null };
  const off = registerGlobalErrorHandler("unauthorized", () => {
    left.kept ??= storedKeys();
  });
  return { left, off };
}

const apply: hooks.EditBatch = { overrides: [{ lineKey: "wall", description: "Wall after idle" }] };
const undo: hooks.EditBatch = { removeOverrideLineKeys: ["wall"] };

afterEach(() => {
  sessionStorage.clear();
  post.fn = () => Promise.resolve({ data: {} });
});

describe("BUG-005 an edit refused because the session ended", () => {
  it("is handed over before the global 401 handler leaves the page", async () => {
    post.fn = () => Promise.reject(new ApiError(401, "session_expired", "expired"));
    const { left, off } = leavingPage();
    const seen: hooks.EditBatch[] = [];
    const useEditLines = hooks.useEditLines as (boqId: string, options: { onSignedOut: (batch: hooks.EditBatch) => void }) => Mutation;
    const sheet = mount(() =>
      useEditLines("b1", {
        onSignedOut: (batch) => {
          seen.push(batch);
          sessionStorage.setItem("boqlet-kept-edits:probe", "1");
        },
      }),
    );
    const error = await sheet.send(apply);
    off();
    sheet.unmount();
    expect(error).toMatchObject({ status: 401 });
    expect(seen).toEqual([apply]);
    expect(left.kept).toEqual(["boqlet-kept-edits:probe"]);
  });

  it("is in the tab's storage, with its undo, when the page leaves for sign-in; the sheet takes it after signing in", async () => {
    post.fn = () => Promise.reject(new ApiError(401, "session_expired", "expired"));
    const { left, off } = leavingPage();
    const sheet = mount(() => kept.useKeptEditLines("b1"));
    kept.rememberUndo(apply, undo);
    await sheet.send(apply);
    off();
    sheet.unmount();
    expect(left.kept).toEqual(["boqlet-kept-edits:b1"]);
    expect(kept.takeKeptEdits("b1")).toEqual([{ apply, undo }]);
  });

  it("keeps nothing for an edit that was saved, or refused for another reason", async () => {
    const sheet = mount(() => kept.useKeptEditLines("b1"));
    await sheet.send(apply);
    post.fn = () => Promise.reject(new ApiError(403, "forbidden", "no"));
    await sheet.send(apply);
    post.fn = () => Promise.reject(new ApiError(409, "boq_confirmed", "confirmed"));
    await sheet.send(apply);
    sheet.unmount();
    expect(storedKeys()).toEqual([]);
  });
});

/**
 * BUG-113: a manual line saved while the session has ended was lost (only the edits batch was kept): typed again
 * after signing in. A new line is kept as a batch that adds it; a change to a line that exists as that change.
 */
describe("BUG-113 a manual line refused because the session ended", () => {
  const input: hooks.ManualItemInput = { item: { id: "manual-fence", kind: "preliminary", description: "Site fence", unit: "m", quantity: 40 } };
  type Save = Mutation<{ id?: string; input: hooks.ManualItemInput }>;
  const useKeptSaveManualItem = (boqId: string) => (kept as unknown as { useKeptSaveManualItem: (boqId: string) => Save }).useKeptSaveManualItem(boqId);

  it("a new line is in the tab's storage, as a batch that adds it, when the page leaves for sign-in", async () => {
    post.fn = () => Promise.reject(new ApiError(401, "session_expired", "expired"));
    const { left, off } = leavingPage();
    const sheet = mount(() => useKeptSaveManualItem("b1"));
    const error = await sheet.send({ input });
    off();
    sheet.unmount();
    expect(error).toMatchObject({ status: 401 });
    expect(left.kept).toEqual(["boqlet-kept-edits:b1"]);
    expect(kept.takeKeptEdits("b1")).toEqual([{ apply: { manualItems: [input] }, undo: null }]);
  });

  it("a change to a line that exists is kept as that change", async () => {
    post.fn = () => Promise.reject(new ApiError(401, "session_expired", "expired"));
    const { left, off } = leavingPage();
    const sheet = mount(() => useKeptSaveManualItem("b1"));
    await sheet.send({ id: "rec-1", input });
    off();
    sheet.unmount();
    expect(left.kept).toEqual(["boqlet-kept-edits:b1"]);
    expect(kept.takeKeptEdits("b1")).toEqual([{ apply: {}, undo: null, manual: { id: "rec-1", input } }]);
  });

  it("keeps nothing for a line that was saved, or refused for another reason", async () => {
    const sheet = mount(() => useKeptSaveManualItem("b1"));
    await sheet.send({ input });
    post.fn = () => Promise.reject(new ApiError(400, "invalid_body", "no"));
    await sheet.send({ input });
    sheet.unmount();
    expect(storedKeys()).toEqual([]);
  });
});
