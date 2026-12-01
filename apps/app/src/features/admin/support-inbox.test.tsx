// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "../../../messages/en/admin.json";

/** Review D-57: the support inbox lists messages with the sender's account and org; one opens, is answered by email and marked handled. */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { admin } as never, namespace: namespace as never }),
    useFormatter: () => ({ dateTime: (d: Date) => d.toISOString() }),
  };
});
const state = vi.hoisted(() => ({ handled: [] as unknown[], status: [] as string[] }));
const messages = vi.hoisted(() => [
  {
    id: "m1",
    subject: "The export is empty",
    body: "I exported the Tender BoQ\nand the sheet is empty.",
    page: "/studio/projects",
    sender: { id: "u1", name: "Olivia Owner", email: "olivia@example.com" },
    orgId: "o1",
    orgName: "Studio",
    orgPlanId: "team",
    createdAt: "2026-12-01T09:00:00Z",
    handledAt: null,
  },
  {
    id: "m2",
    subject: "Question about seats",
    body: "How many seats does Free have?",
    page: null,
    sender: { id: "u2", name: "Marko Member", email: "marko@example.com" },
    orgId: null,
    orgName: null,
    orgPlanId: null,
    createdAt: "2026-12-01T08:00:00Z",
    handledAt: "2026-12-01T10:00:00Z",
    handledBy: { id: "p", name: "Pat Admin" },
  },
]);
vi.mock("@/api/hooks/admin", () => ({
  useAdminSupportMessages: (status: string) => {
    state.status.push(status);
    return { data: messages, isPending: false, isError: false };
  },
  useAdminHandleSupportMessage: () => ({ isPending: false, mutate: (v: unknown) => state.handled.push(v) }),
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children }: { href: string; children: ReactNode }) => React.createElement("a", { href }, children) };
});
vi.mock("@/components/ui/button", async () => {
  const React = await import("react");
  const Button = ({ render, children, ...rest }: Record<string, unknown> & { render?: React.ReactElement; children?: ReactNode }) => {
    // nativeButton, variant and size are styling or Base UI only
    const props = Object.fromEntries(Object.entries(rest).filter(([k]) => !["nativeButton", "variant", "size"].includes(k)));
    return render ? React.cloneElement(render, props, children) : React.createElement("button", props, children);
  };
  return { Button };
});
vi.mock("@/components/errors/inline-error", () => ({ InlineError: () => null }));
vi.mock("@/components/loading", () => ({ LoadingLines: () => null }));

const { AdminSupportView } = await import("./support-inbox");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  state.handled = [];
  state.status = [];
});
function render() {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<AdminSupportView />));
  return host;
}
const q = (host: Element, id: string) => host.querySelector(`[data-testid=${id}]`);

describe("support inbox", () => {
  it("lists the open messages first, with the sender and org", () => {
    const host = render();
    expect(state.status[0]).toBe("open");
    const rows = [...host.querySelectorAll("[data-testid=support-row]")];
    expect(rows.map((r) => r.textContent)).toEqual(["The export is emptyOlivia Owner · Studio", "Question about seatsMarko Member"]);
    expect(q(host, "support-detail")).toBeNull();
  });

  it("opens a message: sender, org with its plan, page, body, reply by email, mark handled", () => {
    const host = render();
    act(() => (host.querySelectorAll("[data-testid=support-row]")[0] as HTMLButtonElement).click());
    expect(q(host, "support-sender")!.textContent).toBe("Olivia Owner (olivia@example.com)");
    expect(q(host, "support-org")!.textContent).toBe("Studio (plan team)");
    expect(q(host, "support-org")!.querySelector("a")!.getAttribute("href")).toBe("/admin/orgs/o1");
    expect(q(host, "support-body")!.textContent).toBe("I exported the Tender BoQ\nand the sheet is empty.");
    expect(host.textContent).toContain("Written on /studio/projects");
    expect(q(host, "support-reply")!.getAttribute("href")).toBe(`mailto:olivia@example.com?subject=${encodeURIComponent("Re: The export is empty")}`);
    expect(q(host, "support-toggle")!.textContent).toBe(admin.support.markHandled);
    act(() => (q(host, "support-toggle") as HTMLButtonElement).click());
    expect(state.handled).toEqual([{ messageId: "m1", handled: true }]);
  });

  it("a handled message says when and by whom, and opens again", () => {
    const host = render();
    act(() => (host.querySelectorAll("[data-testid=support-row]")[1] as HTMLButtonElement).click());
    expect(q(host, "support-org")!.textContent).toBe(admin.support.noOrg);
    expect(q(host, "support-handled")!.textContent).toBe("Handled 2026-12-01T10:00:00.000Z by Pat Admin");
    act(() => (q(host, "support-toggle") as HTMLButtonElement).click());
    expect(state.handled).toEqual([{ messageId: "m2", handled: false }]);
  });
});
