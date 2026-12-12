// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import auth from "../../../messages/en/auth.json";
import errors from "../../../messages/en/errors.json";
import legal from "../../../messages/en/legal.json";

/**
 * TF-113 (F01 §10, S31): when the account is open elsewhere, the sign-in form says where and since when,
 * and offers Cancel next to "End the other session and sign in". TF-188: the submit waits for React.
 */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { auth, errors, legal } as never, namespace: namespace as never }),
    useLocale: () => "en",
  };
});
vi.mock("@/i18n/use-relative-time", () => ({ useRelativeTime: () => () => "5 minutes ago" }));
let search = "email=ada%40example.test";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/components/shell/logo", async (original) => ({ ...(await original<typeof import("@/components/shell/logo")>()), Wordmark: () => null }));
vi.mock("@/components/ui/button", () => ({
  // variant and size are styling only; `loading` turns the button off, as the real one does (P71)
  Button: ({ loading, ...props }: Record<string, unknown>) => (
    <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} disabled={!!props.disabled || !!loading} />
  ),
}));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.unstubAllGlobals();
  search = "email=ada%40example.test";
});

describe("native sign-in form", () => {
  it("TF-113: the takeover question names the device and when it was last active, with Cancel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).endsWith("/auth/sign-in")
          ? Response.json({ code: "session_active", message: "Another session is active.", activeSession: { id: "s", status: "active", deviceLabel: "Firefox on Windows", lastSeenAt: "2026-11-22T10:00:00Z" } }, { status: 409 })
          : new Response("{}", { status: 401 }),
      ),
    );
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.SignInPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    const submit = host.querySelector<HTMLButtonElement>("[data-testid=auth-submit]")!;
    expect(submit.disabled).toBe(false);
    host.querySelector<HTMLInputElement>('input[name="password"]')!.value = "a long password for the test";
    await act(async () => submit.form!.requestSubmit());
    const question = host.querySelector("[data-testid=takeover-question]")!;
    expect(question.textContent).toContain("You're signed in on Firefox on Windows, last active 5 minutes ago.");
    expect(submit.textContent).toBe(auth.native.takeover);
    act(() => host.querySelector<HTMLButtonElement>("[data-testid=takeover-cancel]")!.click());
    expect(host.querySelector("[data-testid=takeover-question]")).toBeNull();
    expect(submit.textContent).toBe(auth.native.signIn);
    host.remove();
  });

  // QA BUG-117 (contract C127): asked with `askTakeover`, another active session is a 200, not a 409 the browser logs.
  it("BUG-117: the first attempt asks for the takeover question as a 200; the answer sends `takeover` alone", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (!String(url).endsWith("/auth/sign-in")) return Response.json({ signedIn: false });
        bodies.push(JSON.parse(String(init?.body)));
        return bodies.length === 1
          ? Response.json({ activeSession: { id: "s", status: "active", deviceLabel: "Firefox on Windows", lastSeenAt: "2026-11-22T10:00:00Z" } })
          : new Response("{}", { status: 500 });
      }),
    );
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.SignInPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    const submit = host.querySelector<HTMLButtonElement>("[data-testid=auth-submit]")!;
    host.querySelector<HTMLInputElement>('input[name="password"]')!.value = "a long password for the test";
    await act(async () => submit.form!.requestSubmit());
    expect(bodies[0]).toMatchObject({ askTakeover: true, takeover: false });
    expect(host.querySelector("[data-testid=takeover-question]")!.textContent).toContain("You're signed in on Firefox on Windows");
    expect(submit.textContent).toBe(auth.native.takeover);
    await act(async () => submit.form!.requestSubmit());
    expect(bodies[1]).toMatchObject({ takeover: true });
    expect(bodies[1]).not.toHaveProperty("askTakeover");
    host.remove();
  });

  // QA BUG-132 (contract C128): asked with `askCode`, the two-step code question is a 200, not a 401 the browser logs.
  it("BUG-132: the first attempt asks for the code question as a 200; the code is sent without `askCode`", async () => {
    search = "";
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (!String(url).endsWith("/auth/sign-in")) return Response.json({ signedIn: false });
        bodies.push(JSON.parse(String(init?.body)));
        return bodies.length === 1 ? Response.json({ codeRequired: true }) : new Response("{}", { status: 500 });
      }),
    );
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.SignInPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    const submit = host.querySelector<HTMLButtonElement>("[data-testid=auth-submit]")!;
    host.querySelector<HTMLInputElement>('input[name="email"]')!.value = "two.step@example.test";
    host.querySelector<HTMLInputElement>('input[name="password"]')!.value = "a long password for the test";
    await act(async () => submit.form!.requestSubmit());
    expect(bodies[0]).toMatchObject({ askCode: true, askTakeover: true });
    expect(bodies[0]).not.toHaveProperty("code");
    expect(host.querySelector("[data-testid=mfa-code]")).not.toBeNull();
    expect(host.querySelector('main [role="alert"]')).toBeNull();
    host.querySelector<HTMLInputElement>("[data-testid=mfa-code] input")!.value = "123456";
    await act(async () => submit.form!.requestSubmit());
    expect(bodies[1]).toMatchObject({ code: "123456", askTakeover: true });
    expect(bodies[1]).not.toHaveProperty("askCode");
    host.remove();
  });

  it("C-28: the set-password form names the link's address, checks the length in words, and signs in", async () => {
    search = `token=${"t".repeat(43)}`;
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : {} });
        if (String(url).endsWith("/auth/setup-link")) return Response.json({ email: "new@example.test", purpose: "setup" });
        if (String(url).endsWith("/auth/set-password")) return Response.json({ id: "s", status: "active" }, { status: 201 });
        if (String(url).endsWith("/legal/terms")) return Response.json({ kind: "terms", version: 2 });
        return new Response("{}", { status: 401 });
      }),
    );
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.SignUpPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    expect(host.querySelector("[data-testid=link-email]")!.textContent).toBe("For new@example.test");
    const form = host.querySelector("form")!;
    expect(form.noValidate).toBe(true);
    expect(host.querySelector("[data-testid=password-rule]")!.textContent).toBe("0 / 15 characters: use at least 15.");

    const password = host.querySelector<HTMLInputElement>('input[name="password"]')!;
    password.value = "too short";
    await act(async () => form.requestSubmit());
    expect(host.querySelector("[data-testid=password-rule]")!.textContent)
      .toBe("The password needs at least 15 characters; this one has 9.");
    expect(password.getAttribute("aria-invalid")).toBe("true");
    expect(calls.some((c) => c.url.endsWith("/auth/set-password"))).toBe(false);

    password.value = "a long enough password";
    // Review D-10: a new account accepts the terms first, in the version the form read.
    await act(async () => form.requestSubmit());
    expect(host.querySelector("#accept-terms-error")!.textContent).toBe(legal.acceptRequired);
    expect(calls.some((c) => c.url.endsWith("/auth/set-password"))).toBe(false);
    host.querySelector<HTMLInputElement>("[data-testid=accept-terms]")!.checked = true;
    await act(async () => form.requestSubmit());
    const sent = calls.find((c) => c.url.endsWith("/auth/set-password"))!;
    expect(sent.body).toMatchObject({ token: "t".repeat(43), password: "a long enough password", signIn: true, acceptTerms: true, termsVersion: 2 });
    host.remove();
  });
  it("D-51: an email without a password asks whether its domain signs in with SSO, and goes there when it does", async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    let sso = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : {} });
        if (String(url).endsWith("/auth/sso/start")) {
          return Response.json(sso ? { sso: true, authorizationUrl: "https://idp.example.test/auth?state=s" } : { sso: false });
        }
        return new Response("{}", { status: 401 });
      }),
    );
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.SignInPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    expect(host.querySelector("[data-testid=sso-hint]")!.textContent).toBe(auth.native.ssoHint);
    const submit = host.querySelector<HTMLButtonElement>("[data-testid=auth-submit]")!;
    // ?email=ada@example.test fills the address; no password: the email-first step.
    await act(async () => submit.form!.requestSubmit());
    expect(calls.find((c) => c.url.endsWith("/auth/sso/start"))!.body).toMatchObject({ email: "ada@example.test", returnTo: "/app" });
    expect(calls.some((c) => c.url.endsWith("/auth/sign-in"))).toBe(false);
    expect(host.querySelector('main [role="alert"]')!.textContent).toBe(auth.native.ssoNotUsed);

    sso = true;
    await act(async () => submit.form!.requestSubmit());
    // On its way to the identity provider: the form stays disabled.
    expect(submit.disabled).toBe(true);
    expect(calls.some((c) => c.url.endsWith("/auth/sign-in"))).toBe(false);
    host.remove();
  });

  it("D-51: a password sign-in the organisation refuses (sso_required) goes on to its identity provider", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        if (String(url).endsWith("/auth/sign-in")) return Response.json({ code: "sso_required", message: "SSO" }, { status: 403 });
        if (String(url).endsWith("/auth/sso/start")) return Response.json({ sso: true, authorizationUrl: "https://idp.example.test/auth" });
        return new Response("{}", { status: 401 });
      }),
    );
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.SignInPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    host.querySelector<HTMLInputElement>('input[name="password"]')!.value = "a long password for the test";
    const submit = host.querySelector<HTMLButtonElement>("[data-testid=auth-submit]")!;
    await act(async () => submit.form!.requestSubmit());
    expect(calls.filter((u) => u.endsWith("/auth/sign-in") || u.endsWith("/auth/sso/start")).map((u) => u.split("/auth/")[1]))
      .toEqual(["sign-in", "sso/start"]);
    expect(submit.disabled).toBe(true);
    expect(host.querySelector('main [role="alert"]')).toBeNull();
    host.remove();
  });

  it("E-35: an empty or malformed address is said under the field in the UI language; nothing is sent", async () => {
    search = "";
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        if (String(url).endsWith("/auth/sign-in")) return Response.json({ code: "mfa_required", message: "Code" }, { status: 401 });
        return new Response("{}", { status: 401 });
      }),
    );
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.SignInPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    const form = host.querySelector("form")!;
    expect(form.noValidate).toBe(true);
    await act(async () => form.requestSubmit());
    const email = host.querySelector<HTMLInputElement>("[data-testid=sign-in-email]")!;
    expect(host.querySelector("[data-testid=sign-in-email-error]")!.textContent).toBe(auth.native.emailMissing);
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(email.getAttribute("aria-describedby")).toBe("sign-in-email-error");
    email.value = "ada";
    await act(async () => form.requestSubmit());
    expect(host.querySelector("[data-testid=sign-in-email-error]")!.textContent).toBe(auth.native.emailInvalid);
    expect(calls.some((u) => u.includes("/auth/sign-in") || u.includes("/auth/sso/start"))).toBe(false);

    // The code step: an empty code is said in the hint's place.
    email.value = "ada@example.test";
    host.querySelector<HTMLInputElement>('input[name="password"]')!.value = "a long password for the test";
    await act(async () => form.requestSubmit());
    expect(host.querySelector("[data-testid=sign-in-email-error]")).toBeNull();
    expect(host.querySelector("[data-testid=mfa-code]")).not.toBeNull();
    const before = calls.length;
    await act(async () => form.requestSubmit());
    expect(host.querySelector("[data-testid=sign-in-code-hint]")!.textContent).toBe(auth.native.codeMissing);
    expect(calls.length).toBe(before);
    host.remove();
  });

  it("E-35: the reset link's form checks its address in words too", async () => {
    search = "";
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (calls.push(String(url)), new Response("{}", { status: 202 }))));
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.ResetPasswordPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    const form = host.querySelector("form")!;
    expect(form.noValidate).toBe(true);
    await act(async () => form.requestSubmit());
    expect(host.querySelector("[data-testid=link-email-error]")!.textContent).toBe(auth.native.emailMissing);
    expect(calls.some((u) => u.includes("/auth/password-reset"))).toBe(false);
    host.remove();
  });

  // QA BUG-012: a stale link showed the whole form, and only after a valid password one message for two causes.
  async function openLink(query: string, answers: (url: string, n: number) => Response) {
    search = query;
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        if (String(url).endsWith("/legal/terms")) return Response.json({ kind: "terms", version: 2 });
        return answers(String(url), calls.filter((c) => c === String(url)).length);
      }),
    );
    const { nativeAuthAdapter } = await import("./native");
    const Page = nativeAuthAdapter.SignUpPage!;
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Page />));
    return { host, calls };
  }
  // Contract C124: a stale link is a 200 with a marker (a 400 was a console error on the page, QA-S-003).
  const staleLink = () => Response.json({ stale: true });
  const goodLink = () => Response.json({ stale: false, email: "a@example.test", purpose: "reset" });
  const refused = (code: string) => Response.json({ code, message: "x" }, { status: 400 });

  it("BUG-012: a stale setup link shows no form: it says the link can't be used and offers a new one", async () => {
    const { host } = await openLink(`token=${"t".repeat(43)}`, (url) => (url.endsWith("/auth/setup-link") ? staleLink() : new Response("{}", { status: 401 })));
    expect(host.querySelector("form")).toBeNull();
    expect(host.querySelector("[data-testid=link-stale] [role=alert]")!.textContent).toBe(auth.native.linkStale);
    expect(host.querySelector("[data-testid=link-stale]")!.textContent).toContain(auth.native.linkStaleSetup);
    expect(host.querySelector('[data-testid=link-stale] a[href="/reset-password"]')!.textContent).toBe(auth.native.newLink);
    host.remove();
  });

  it("BUG-012: a stale reset link says the same; a link the API can't check now (throttled) keeps the form", async () => {
    const stale = await openLink(`token=${"t".repeat(43)}&reset=1`, (url) => (url.endsWith("/auth/setup-link") ? staleLink() : new Response("{}", { status: 401 })));
    expect(stale.host.querySelector("form")).toBeNull();
    expect(stale.host.querySelector("[data-testid=link-stale]")!.textContent).toContain(auth.native.linkStaleReset);
    stale.host.remove();
    act(() => root?.unmount());
    const throttled = await openLink(`token=${"t".repeat(43)}`, () => Response.json({ code: "auth_throttled" }, { status: 429 }));
    expect(throttled.host.querySelector("form")).not.toBeNull();
    expect(throttled.host.querySelector("[data-testid=link-stale]")).toBeNull();
    throttled.host.remove();
  });

  it("BUG-012: on submit `invalid_setup` is the link (the notice replaces the form) and `invalid_password` the password, with no second probe", async () => {
    const answers = (code: string) => (url: string) =>
      url.endsWith("/auth/setup-link") ? goodLink() : url.endsWith("/auth/set-password") ? refused(code) : new Response("{}", { status: 401 });
    // the link is good when the page opens and stale by the time the password is sent
    const gone = await openLink(`token=${"t".repeat(43)}&reset=1`, answers("invalid_setup"));
    gone.host.querySelector<HTMLInputElement>('input[name="password"]')!.value = "a long enough password";
    await act(async () => gone.host.querySelector("form")!.requestSubmit());
    expect(gone.host.querySelector("form")).toBeNull();
    expect(gone.host.querySelector("[data-testid=link-stale]")).not.toBeNull();
    expect(gone.calls.filter((c) => c.endsWith("/auth/setup-link"))).toHaveLength(1);
    gone.host.remove();
    act(() => root?.unmount());
    const good = await openLink(`token=${"t".repeat(43)}&reset=1`, answers("invalid_password"));
    good.host.querySelector<HTMLInputElement>('input[name="password"]')!.value = "a long enough password";
    await act(async () => good.host.querySelector("form")!.requestSubmit());
    expect(good.host.querySelector("form [role=alert]")!.textContent).toBe(auth.native.passwordRefused);
    expect(good.calls.filter((c) => c.endsWith("/auth/setup-link"))).toHaveLength(1);
    good.host.remove();
  });
});
