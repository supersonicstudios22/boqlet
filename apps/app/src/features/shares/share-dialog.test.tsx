// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import shares from "../../../messages/en/shares.json";
import common from "../../../messages/en/common.json";
import errors from "../../../messages/en/errors.json";

/** QA BUG-042: an expired link's row had no Edit, so it could not be given a new expiry (P54 Q46: a later expiry revives it). */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { shares, common, errors } as never, namespace: namespace as never }),
    useFormatter: () => ({ list: (items: string[]) => items.join(", "), dateTime: (d: Date) => d.toISOString() }),
    useLocale: () => "en",
  };
});
vi.mock("lucide-react", () => ({ Copy: () => <span /> }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
vi.mock("@/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Dialog: Part, DialogContent: Part, DialogDescription: Part, DialogHeader: Part, DialogTitle: Part };
});
vi.mock("@/components/confirm-dialog", () => ({ ConfirmDialog: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</> }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => (e: unknown) => String(e) }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { settings: {} } }) }));
vi.mock("@/i18n/use-relative-time", () => ({ useRelativeTime: () => () => "" }));

const updates: Record<string, unknown>[] = [];
vi.mock("@/api/hooks/shares", () => ({
  useShareLinks: () => ({ data: [] }),
  useCreateShareLink: () => ({ mutate: () => {}, isPending: false, error: null }),
  useRevokeShareLink: () => ({ mutateAsync: async () => {}, error: null }),
  useUpdateShareLink: () => ({
    mutate: (body: Record<string, unknown>, options?: { onSuccess?: () => void }) => {
      updates.push(body);
      options?.onSuccess?.();
    },
    isPending: false,
    error: null,
  }),
}));

const { LinkRow } = await import("./share-dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  updates.length = 0;
});

const link = (over: Record<string, unknown>) =>
  ({
    id: "l1",
    status: "active",
    mode: "pinned",
    label: "For the client",
    include: { lineDetail: true, viewer: true, log: false, excel: false, editMarks: true },
    expiresAt: "2026-01-01T00:00:00Z",
    views: 0,
    permissions: { edit: true, revoke: true },
    ...over,
  }) as never;

async function row(over: Record<string, unknown>) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<LinkRow link={link(over)} />));
  return host;
}
const click = (el: Element) => act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));

describe("a share link's row", () => {
  it("offers Edit on an expired link, and saving sends a new expiry in the future (which revives it)", async () => {
    const host = await row({ status: "expired" });
    const edit = host.querySelector("[data-testid=share-edit]");
    expect(edit).not.toBeNull();
    await click(edit!);
    // Only the expiry: there is nothing to "keep" on a link that has run out, and what it shows stays as it was.
    const select = host.querySelector("select")!;
    expect([...select.options].map((o) => o.value)).toEqual(["never", "7", "30", "90"]);
    expect(host.querySelector("[data-testid=share-include-viewer]")).toBeNull();
    const before = Date.now();
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(updates).toHaveLength(1);
    const sent = updates[0]!;
    expect(Object.keys(sent).sort()).toEqual(["expiresAt", "id"]);
    expect(new Date(sent.expiresAt as string).getTime()).toBeGreaterThan(before);
  });

  it("offers no Edit on an expired link to someone who may not edit it", async () => {
    const host = await row({ status: "expired", permissions: { edit: false, revoke: true } });
    expect(host.querySelector("[data-testid=share-edit]")).toBeNull();
  });

  it("keeps the expiry of an active link unless another is chosen", async () => {
    const host = await row({});
    await click(host.querySelector("[data-testid=share-edit]")!);
    expect(host.querySelector("select[id^=share-expiry]")).not.toBeNull();
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(updates[0]).not.toHaveProperty("expiresAt");
    expect(updates[0]).toHaveProperty("include");
  });
});
