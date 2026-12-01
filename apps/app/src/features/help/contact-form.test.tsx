// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import help from "../../../messages/en/help.json";

/** Review D-57: the support form sends the message with the open org and the page it came from, then says where the answer goes. */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { help } as never, namespace: namespace as never }),
  };
});
const sent = vi.hoisted(() => [] as unknown[]);
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("from=%2Fstudio%2Fprojects") }));
vi.mock("@/api/hooks/me", () => ({
  useMe: () => ({
    data: {
      user: { email: "olivia@example.com" },
      memberships: [
        { org: { id: "o1", name: "Studio" } },
        { org: { id: "o2", name: "Small Firm" } },
      ],
    },
  }),
}));
vi.mock("@/features/orgs/org-context", () => ({ useOrgScope: () => ({ org: { id: "o2" } }) }));
vi.mock("@/api/hooks/support", () => ({
  useSendSupportMessage: () => ({ isPending: false, mutateAsync: async (v: unknown) => { sent.push(v); return { id: "m", createdAt: "" }; } }),
}));
vi.mock("./support", () => ({ useSupportEmail: () => ({ data: "support@example.com" }) }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: () => {} }));
vi.mock("@/components/ui/button", async () => {
  const React = await import("react");
  const Button = (props: Record<string, unknown>) => React.createElement("button", Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size")));
  return { Button };
});
vi.mock("@/components/ui/input", async () => {
  const React = await import("react");
  return { Input: (props: Record<string, unknown>) => React.createElement("input", props) };
});

const { ContactForm } = await import("./contact-form");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  sent.length = 0;
});

function type(element: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, text);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("contact support", () => {
  it("sends the subject, the message, the open org and the page, then confirms", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<ContactForm />));
    const q = <T extends Element>(id: string) => host.querySelector<T>(`[data-testid=${id}]`)!;
    expect(q<HTMLSelectElement>("help-contact-org").value).toBe("o2");
    expect(q<HTMLButtonElement>("help-contact-send").disabled).toBe(true);
    type(q("help-contact-subject"), "  The export is empty ");
    type(q("help-contact-message"), "The sheet has no lines.");
    expect(q<HTMLButtonElement>("help-contact-send").disabled).toBe(false);
    await act(async () => q<HTMLButtonElement>("help-contact-send").click());
    expect(sent).toEqual([{ subject: "The export is empty", body: "The sheet has no lines.", orgId: "o2", page: "/studio/projects" }]);
    expect(q("help-contact-sent").textContent).toContain("olivia@example.com");
    expect(host.querySelector("a[href='mailto:support@example.com']")).not.toBeNull();
    host.remove();
  });
});
