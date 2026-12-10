// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import auth from "../../messages/en/auth.json";
import errors from "../../messages/en/errors.json";

/**
 * Review D-51: the page the identity provider sends the person back to. The code goes to the API once; an account open
 * elsewhere gets the takeover question, answered with the state alone; a refusal is said by its code.
 */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { auth, errors } as never, namespace: namespace as never }),
  };
});
vi.mock("@/i18n/use-relative-time", () => ({ useRelativeTime: () => () => "5 minutes ago" }));
let search = "code=the-code&state=the-state";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/components/shell/splash", () => ({ requestSplash: () => {} }));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.unstubAllGlobals();
  search = "code=the-code&state=the-state";
});

async function render() {
  const { SsoCallback } = await import("./sso-callback");
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<SsoCallback />));
  return host;
}

describe("SSO callback", () => {
  it("sends the code once; the takeover question is answered with the state alone", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return bodies.length === 1
          ? Response.json({ code: "session_active", message: "Active.", activeSession: { id: "s", status: "active", deviceLabel: "Firefox on Windows", lastSeenAt: "2026-12-01T10:00:00Z" } }, { status: 409 })
          : Response.json({ session: { id: "n", status: "active" }, returnTo: "/acme" }, { status: 201 });
      }),
    );
    const host = await render();
    expect(bodies).toEqual([{ state: "the-state", code: "the-code", askTakeover: true, askCode: true, deviceLabel: "Web browser" }]);
    expect(host.querySelector("[data-testid=takeover-question]")!.textContent)
      .toContain("You're signed in on Firefox on Windows, last active 5 minutes ago.");
    await act(async () => host.querySelector<HTMLButtonElement>("[data-testid=auth-submit]")!.click());
    expect(bodies[1]).toEqual({ state: "the-state", takeover: true, askCode: true, deviceLabel: "Web browser" });
    host.remove();
  });

  // QA BUG-117 (contract C127): asked with `askTakeover`, another active session is a 200 with it, not a 409.
  it("BUG-117: a 200 with `activeSession` is the takeover question, not a sign-in", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return bodies.length === 1
          ? Response.json({ activeSession: { id: "s", status: "active", deviceLabel: "Firefox on Windows", lastSeenAt: "2026-12-01T10:00:00Z" } })
          : Response.json({ session: { id: "n", status: "active" }, returnTo: "/acme" }, { status: 201 });
      }),
    );
    const host = await render();
    expect(host.querySelector("[data-testid=takeover-question]")!.textContent).toContain("You're signed in on Firefox on Windows");
    await act(async () => host.querySelector<HTMLButtonElement>("[data-testid=auth-submit]")!.click());
    expect(bodies[1]).toEqual({ state: "the-state", takeover: true, askCode: true, deviceLabel: "Web browser" });
    host.remove();
  });

  /** Gap G-007: an account with two-step sign-in gives its code after the provider; the retries send the state alone. */
  it("asks for the account's code, sends it with the state, says a wrong one, and keeps it for the takeover", async () => {
    const bodies: Record<string, unknown>[] = [];
    const answers = [
      // QA BUG-132 (contract C128): asked with `askCode`, the code question is a 200, not `401 mfa_required`.
      () => Response.json({ codeRequired: true }),
      () => Response.json({ code: "mfa_invalid", message: "Wrong." }, { status: 401 }),
      () => Response.json({ code: "session_active", message: "Active.", activeSession: { id: "s", status: "active", deviceLabel: "Firefox on Windows", lastSeenAt: "2026-12-01T10:00:00Z" } }, { status: 409 }),
      () => Response.json({ session: { id: "n", status: "active" }, returnTo: "/acme" }, { status: 201 }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return answers[bodies.length - 1]!();
      }),
    );
    const host = await render();
    expect(bodies).toEqual([{ state: "the-state", code: "the-code", askTakeover: true, askCode: true, deviceLabel: "Web browser" }]);
    expect(host.querySelector("[data-testid=sso-mfa]")!.textContent).toContain(auth.sso.mfa);
    // The form is drawn again after each answer: always the current one.
    const submit = async (value: string) => {
      host.querySelector<HTMLInputElement>("[data-testid=mfa-code] input")!.value = value;
      await act(async () => host.querySelector<HTMLFormElement>("[data-testid=sso-mfa]")!.requestSubmit());
    };
    await submit("  ");
    expect(bodies).toHaveLength(1);
    expect(host.querySelector("[data-testid=sso-code-hint]")!.textContent).toBe(auth.native.codeMissing);
    await submit("123456");
    expect(bodies[1]).toEqual({ state: "the-state", askTakeover: true, mfaCode: "123456", deviceLabel: "Web browser" });
    expect(host.querySelector("[data-testid=sso-mfa-error]")!.textContent).toBe(errors.codes.mfa_invalid);
    await submit("654321");
    expect(bodies[2]).toEqual({ state: "the-state", askTakeover: true, mfaCode: "654321", deviceLabel: "Web browser" });
    await act(async () => host.querySelector<HTMLButtonElement>("[data-testid=auth-submit]")!.click());
    expect(bodies[3]).toEqual({ state: "the-state", takeover: true, mfaCode: "654321", deviceLabel: "Web browser" });
    host.remove();
  });

  it("a refusal is said by its code; the provider's own error and a link without a code send nothing", async () => {
    const fetch = vi.fn(async () => Response.json({ code: "sso_deprovisioned", message: "No." }, { status: 403 }));
    vi.stubGlobal("fetch", fetch);
    let host = await render();
    expect(host.querySelector("[data-testid=sso-callback-error]")!.textContent).toBe(errors.codes.sso_deprovisioned);
    act(() => root?.unmount());
    host.remove();

    search = "error=access_denied&state=the-state";
    host = await render();
    expect(host.querySelector("[data-testid=sso-callback-error]")!.textContent).toBe(auth.sso.providerError);
    act(() => root?.unmount());
    host.remove();

    search = "state=the-state";
    host = await render();
    expect(host.querySelector("[data-testid=sso-callback-error]")!.textContent).toBe(auth.sso.missing);
    expect(fetch).toHaveBeenCalledTimes(1);
    host.remove();
  });
});
