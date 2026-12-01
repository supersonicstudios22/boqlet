// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import settings from "../../../messages/en/settings.json";
import common from "../../../messages/en/common.json";
import errors from "../../../messages/en/errors.json";

/**
 * Review D-51: Settings › Sign-in. An owner sees the domain's TXT record and the SSO form (the client secret never
 * filled in) and makes a SCIM token, shown once; an admin reads the same, without the controls that change it.
 */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { settings, common, errors } as never, namespace: namespace as never }) };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/i18n/use-relative-time", () => ({ useRelativeTime: () => () => "today" }));
vi.mock("@/components/hydration", () => ({ useHydrated: () => true }));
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
vi.mock("@/components/loading", () => ({ LoadingLines: () => null }));
vi.mock("@/components/errors/inline-error", () => ({ InlineError: () => null }));
vi.mock("@/components/confirm-dialog", () => ({ ConfirmDialog: ({ trigger }: { trigger: ReactNode }) => trigger }));
const state = vi.hoisted(() => ({ role: "owner" as "owner" | "admin", created: vi.fn() }));
vi.mock("@/features/orgs/org-context", () => ({
  useOrg: () => ({ org: { id: "o1", name: "Acme" }, can: (action: string) => action === "seeSso" || state.role === "owner" }),
}));
vi.mock("@/api/hooks/sso", () => {
  const mutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, error: null });
  return {
    useOrgDomains: () => ({ data: [{ domain: "corp.example", verified: false, txtName: "_boqlet-verification.corp.example", txtValue: "boqlet-domain-verification=abc", createdAt: "2026-12-01T10:00:00Z" }] }),
    useSsoConnection: () => ({ data: { issuer: "https://login.example/tenant/v2.0", clientId: "boqlet", hasClientSecret: true, defaultRole: "member", enabled: false, enforced: false, redirectUri: "https://booqlet.example/sso/callback", updatedAt: "2026-12-01T10:00:00Z" } }),
    useScimToken: () => ({ data: null }),
    useSsoMutations: () => ({
      addDomain: mutation(), verifyDomain: mutation(), removeDomain: mutation(), saveConnection: mutation(), deleteConnection: mutation(),
      createScimToken: { ...mutation(), mutateAsync: state.created }, revokeScimToken: mutation(),
    }),
  };
});

const { SsoSettings } = await import("./sso-settings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function render() {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<SsoSettings />));
  return host;
}

describe("Settings › Sign-in", () => {
  it("an owner sees the TXT record, an empty secret field, and a SCIM token shown once", async () => {
    state.role = "owner";
    state.created.mockResolvedValue({ token: "scim_once", baseUrl: "https://booqlet.example/api/v1/scim/v2", createdAt: "2026-12-01T10:00:00Z" });
    const host = render();
    expect(host.querySelector("[data-testid='domain-status-corp.example']")!.textContent).toBe(settings.sso.domains.unverified);
    expect(host.textContent).toContain("boqlet-domain-verification=abc");
    expect(host.querySelector("[data-testid=sso-redirect-uri]")!.textContent).toBe("https://booqlet.example/sso/callback");
    expect(host.querySelector<HTMLInputElement>("[data-testid=sso-client-secret]")!.value).toBe("");
    expect(host.querySelector<HTMLInputElement>("[data-testid=sso-enforced]")!.disabled).toBe(true);
    await act(async () => host.querySelector<HTMLButtonElement>("[data-testid=scim-create]")!.click());
    expect(host.querySelector("[data-testid=scim-token]")!.textContent).toBe("scim_once");
    expect(host.querySelector("[data-testid=scim-base-url]")!.textContent).toBe("https://booqlet.example/api/v1/scim/v2");
  });

  it("an admin reads it without the controls", () => {
    state.role = "admin";
    const host = render();
    expect(host.textContent).toContain(settings.sso.readOnly);
    expect(host.querySelector("[data-testid=sso-client-secret]")).toBeNull();
    expect(host.querySelector("[data-testid=sso-save]")).toBeNull();
    expect(host.querySelector("[data-testid=scim-create]")).toBeNull();
    expect(host.querySelector("[data-testid=sso-domain-input]")).toBeNull();
    expect(host.querySelector<HTMLInputElement>("[data-testid=sso-issuer]")!.disabled).toBe(true);
  });
});
