// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "../../../messages/en/admin.json";

/**
 * QA BUG-142: in Admin › Plans a plan's name link stood beside other text in its cell (its id, "v2", the "Default"
 * badge) with no underline and 2.93:1 against that text: axe "link-in-text-block" (serious). It is underlined at rest.
 */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { admin } as never, namespace: namespace as never }),
    useFormatter: () => ({ number: (n: number) => String(n) }),
  };
});
vi.mock("@/api/hooks/admin", () => ({
  useAdminPlans: () => ({
    isError: false,
    data: { currency: "EUR", plans: [{ id: "free", name: "Free", version: 2, defaultPlan: true, public: true, price: null, orgCount: 3, entitlements: {} }] },
  }),
}));
vi.mock("@/i18n/limits", () => ({ useLimitName: () => (key: string) => key, switchLabel: () => "" }));
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/components/ui/badge", () => ({ Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => React.createElement("a", { href, className }, children) };
});

const { AdminPlansView } = await import("./plans");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe("admin plans table", () => {
  it("underlines a plan's name link at rest, beside the text of its cell", () => {
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<AdminPlansView />));
    const link = host.querySelector<HTMLAnchorElement>('[data-testid=admin-plan-row] a[href="/admin/plans/free"]')!;
    expect(link.textContent).toBe("Free");
    expect(link.className.split(/\s+/)).toContain("underline");
  });
});
