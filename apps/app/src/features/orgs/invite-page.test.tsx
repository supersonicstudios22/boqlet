// @vitest-environment jsdom
import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createTranslator } from "use-intl/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import common from "../../../messages/en/common.json";
import orgs from "../../../messages/en/orgs.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = createTranslator({ locale: "en", messages: { orgs, common }, namespace: namespace as "orgs" }) as unknown as ((key: string, values?: object) => string) & { has: (key: string) => boolean };
    const out = (key: string, values?: object) => t(key, values as never);
    out.has = (key: string) => t.has(key as never);
    return out;
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }) }));
vi.mock("@/auth", () => ({ useAuth: () => ({ appSession: () => null, signIn: async () => {}, signOut: async () => {} }), useSession: () => ({ status: "anonymous" }) }));
vi.mock("@/auth/app-session", () => ({ openAppSession: async () => ({ kind: "opened" }) }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/features/orgs/join-form", () => ({ JoinForm: () => null }));
vi.mock("@/features/orgs/org-context", () => ({ rememberOrg: () => {} }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: () => {} }));

const asked: string[] = [];
let answer: unknown = { found: false };
vi.mock("@/api/client", () => ({
  api: {
    GET: async (route: string) => {
      asked.push(route);
      return { data: answer };
    },
  },
}));

const { default: InvitePage } = await import("../../../app/(public)/(auth)/invite/[token]/page");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  asked.length = 0;
});

async function open() {
  const host = document.createElement("div");
  root = createRoot(host);
  const params = Promise.resolve({ token: "not-a-token" });
  await act(async () =>
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <Suspense>
          <InvitePage params={params} />
        </Suspense>
      </QueryClientProvider>,
    ),
  );
  for (let i = 0; i < 5; i++) await act(() => new Promise<void>((r) => setTimeout(r, 0)));
  return host;
}

/**
 * QA BUG-132 (contract C128): the page asks what the link is through `GET /invitations/{token}/state`, which answers
 * a link that is no invitation with `200 {found: false}`: an expected miss is not a failed request in the console.
 */
describe("the invitation page", () => {
  it("asks for the link's state and says a link that is no invitation isn't one", async () => {
    answer = { found: false };
    const host = await open();
    expect(asked).toEqual(["/invitations/{token}/state"]);
    expect(host.querySelector("[role=alert]")!.textContent).toBe(orgs.invite.notFound);
  });

  it("shows the invitation the state carries", async () => {
    answer = { found: true, invitation: { orgName: "Acme", email: "new@example.test", role: "estimator", status: "pending", hasAccount: true } };
    const host = await open();
    expect(host.querySelector("h1")!.textContent).toContain("Acme");
    expect(host.querySelector("[data-testid=invite-sign-in]")).not.toBeNull();
    expect(host.querySelector("[role=alert]")).toBeNull();
  });
});
