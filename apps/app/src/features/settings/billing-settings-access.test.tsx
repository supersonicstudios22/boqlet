// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import settings from "../../../messages/en/settings.json";

/** QA BUG-081: the billing page of someone who isn't the owner asks the API for nothing it answers 403. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { settings } as never, namespace: namespace as never }),
    useFormatter: () => ({ number: String, dateTime: () => "a date" }),
  };
});
const asked = vi.hoisted(() => ({ paths: [] as string[], owner: false }));
vi.mock("@/api/client", () => ({
  api: {
    GET: async (path: string) => {
      asked.paths.push(path);
      return { data: path.endsWith("/billing") ? { planId: "free", status: "active", plans: [] } : { planId: "free", limits: {}, usage: {} } };
    },
  },
}));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/components/errors/inline-error", () => ({ InlineError: () => null }));
vi.mock("@/features/help/support", () => ({ HelpLink: () => null, SupportLine: () => null }));
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "o1", name: "Acme", slug: "acme" }, can: (p: string) => asked.owner || p !== "manageBilling" }) }));

const { BillingSettings } = await import("./billing-settings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  asked.paths = [];
});
async function render(owner: boolean) {
  asked.owner = owner;
  const host = document.createElement("div");
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root!.render(
      <QueryClientProvider client={client}>
        <BillingSettings />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 20));
  });
  return host;
}

describe("BUG-081 the billing page and the billing record", () => {
  it("an admin reads the owner-only text and the billing record is not requested", async () => {
    const host = await render(false);
    expect(host.textContent).toBe(settings.billing.ownerOnly);
    expect(asked.paths).not.toContain("/orgs/{orgId}/billing");
  });
  it("the owner's page requests it", async () => {
    await render(true);
    expect(asked.paths).toContain("/orgs/{orgId}/billing");
  });
});
