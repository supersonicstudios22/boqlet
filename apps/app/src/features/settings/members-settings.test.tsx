// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import settings from "../../../messages/en/settings.json";
import common from "../../../messages/en/common.json";
import projects from "../../../messages/en/projects.json";

/** Settings › Members (S22): what the page does around its requests (QA BUG-014, BUG-016, BUG-101). */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { settings, common, projects } as never, namespace: namespace as never }),
    useFormatter: () => ({ dateTime: () => "a date" }),
  };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/i18n/use-relative-time", () => ({ useRelativeTime: () => () => "today" }));
const plain = (tag: string) => {
  function Plain(props: Record<string, unknown>) {
    const { children, ...rest } = props as { children?: ReactNode };
    const clean = Object.fromEntries(Object.entries(rest).filter(([k]) => !["variant", "size", "render", "nativeButton", "label", "hint", "error"].includes(k)));
    return tag === "input" ? <input {...clean} /> : tag === "select" ? <select {...clean}>{children}</select> : tag === "button" ? <button {...clean}>{children}</button> : <div {...clean}>{children}</div>;
  }
  return Plain;
};
vi.mock("@/components/field", () => ({ Field: plain("div") }));
vi.mock("@/components/native-select", () => ({ NativeSelect: plain("select") }));
vi.mock("@/components/ui/button", () => ({ Button: plain("button") }));
vi.mock("@/components/ui/input", () => ({ Input: plain("input") }));
vi.mock("@/components/ui/dialog", () => {
  const D = plain("div");
  return { Dialog: D, DialogClose: D, DialogContent: D, DialogFooter: D, DialogHeader: D, DialogTitle: D, DialogTrigger: D };
});
vi.mock("@/components/errors/inline-error", () => ({ InlineError: () => <div data-testid="inline-error" /> }));
// The dialog itself has its own behaviour (confirm-dialog.tsx); here: the trigger, the question and the confirm button.
vi.mock("@/components/confirm-dialog", () => ({
  ConfirmDialog: ({ trigger, title, testId, onConfirm }: { trigger: ReactNode; title: ReactNode; testId?: string; onConfirm: () => Promise<unknown> }) => (
    <>
      {trigger}
      <div role="alertdialog">
        {title}
        <button data-testid={testId} onClick={() => void onConfirm()} />
      </div>
    </>
  ),
}));

type QueryState = { data?: unknown; isPending?: boolean; isError?: boolean; error?: unknown };
const state = vi.hoisted(() => ({
  queries: {} as Record<string, QueryState>,
  invalidated: [] as unknown[][],
  calls: [] as string[],
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({ data: undefined, isPending: false, isError: false, error: null, refetch: vi.fn(), ...state.queries[String(queryKey[0])] }),
  useMutation: (o: { mutationFn: (v: unknown) => Promise<unknown>; onSuccess?: (r: unknown) => unknown }) => {
    const run = async (v: unknown) => {
      const r = await o.mutationFn(v);
      await o.onSuccess?.(r);
      return r;
    };
    return { mutate: (v: unknown) => void run(v), mutateAsync: run, isPending: false, error: null };
  },
  useQueryClient: () => ({ invalidateQueries: async ({ queryKey }: { queryKey: unknown[] }) => void state.invalidated.push(queryKey) }),
}));
vi.mock("@/api/client", () => {
  const verb = (name: string) => async (path: string) => {
    state.calls.push(`${name} ${path}`);
    return { data: {} };
  };
  return { api: { GET: verb("GET"), POST: verb("POST"), PATCH: verb("PATCH"), DELETE: verb("DELETE") } };
});
vi.mock("@/api/idempotency", () => ({ idempotencyHeaders: () => ({}) }));
vi.mock("@/api/hooks/me", () => ({ useMe: () => ({ data: { user: { id: "me" } } }) }));
vi.mock("@/api/hooks/projects", () => ({ useProjects: () => ({ data: [] }) }));
vi.mock("@/api/hooks/billing", () => ({
  freeSeatRoles: () => null,
  useEntitlements: () => ({ data: { limits: {}, usage: {} } }),
  useQuota: () => ({ used: 4, max: 4, full: true }),
}));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "o1", name: "Acme" }, role: "owner", can: () => true }) }));

const { MembersSettings } = await import("./members-settings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement;
const member = (id: string, name: string) => ({ user: { id, name, email: `${id}@example.com` }, role: "member", createdAt: "2026-01-01T00:00:00Z", lastActiveAt: null });
beforeEach(() => {
  state.queries = {
    members: { data: [member("me", "Me"), member("u2", "Vera")] },
    invitations: { data: [{ id: "i1", email: "new@example.com", role: "member", status: "pending", expiresAt: "2026-01-01T00:00:00Z" }] },
    teams: { data: [] },
  };
  state.invalidated = [];
  state.calls = [];
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});
function render() {
  host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<MembersSettings />));
}
const click = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true })));

describe("BUG-014 removing a member asks first", () => {
  it("Remove on the row sends nothing; the dialog names the person and the org, and its confirm removes", async () => {
    render();
    const row = host.querySelector('[data-testid="member-u2@example.com"]')!;
    await click(row.querySelector('button[aria-label="Remove Vera"]'));
    expect(state.calls).toEqual([]);
    expect(row.querySelector('[role="alertdialog"]')!.textContent).toContain("Remove Vera from Acme?");
    await click(row.querySelector('[data-testid="member-remove-confirm"]'));
    expect(state.calls).toEqual(["DELETE /orgs/{orgId}/members/{userId}"]);
  });
});

describe("BUG-016 the seat quota follows a change at once", () => {
  const entitlementsRefetched = () => state.invalidated.some((k) => k[0] === "entitlements" && k[1] === "o1");
  it("withdrawing an invitation refetches the entitlements", async () => {
    render();
    await click([...host.querySelectorAll('[data-testid="invitation-new@example.com"] button')].find((b) => b.textContent === "Withdraw"));
    expect(state.calls).toEqual(["DELETE /orgs/{orgId}/invitations/{invitationId}"]);
    expect(entitlementsRefetched()).toBe(true);
  });
  it("so does removing a member", async () => {
    render();
    await click(host.querySelector('[data-testid="member-u2@example.com"] [data-testid="member-remove-confirm"]'));
    expect(entitlementsRefetched()).toBe(true);
  });
});

describe("BUG-101 the lists while they load", () => {
  it("members, teams and invitations each show a busy region, not an empty table or an empty-list text", () => {
    state.queries = { members: { isPending: true }, invitations: { isPending: true }, teams: { isPending: true } };
    render();
    expect(host.querySelectorAll('[aria-busy="true"]').length).toBe(3);
    expect(host.querySelector('[data-testid="members-table"]')).toBeNull();
    expect(host.textContent).not.toContain(settings.members.noInvitations);
  });
  it("a failed teams or invitations list shows its error", () => {
    state.queries = { members: { data: [] }, invitations: { isError: true }, teams: { isError: true } };
    render();
    expect(host.querySelectorAll('[data-testid="inline-error"]').length).toBe(2);
  });
  it("loaded lists show no busy region", () => {
    render();
    expect(host.querySelector('[aria-busy="true"]')).toBeNull();
    expect(host.querySelector('[data-testid="members-table"]')).not.toBeNull();
  });
});
