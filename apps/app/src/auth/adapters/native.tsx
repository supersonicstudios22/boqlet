"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { requestSplash } from "@/components/shell/splash";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_BASE_URL } from "@/config";
import { safeReturnTo, type AuthAdapter, type Session, type SessionNeed } from "../AuthAdapter";
import { hasSignedInHint, setSignedInHint } from "../signed-in-hint";
import { LIMITS } from "@/lib/limits";
import { useHydrated } from "@/components/hydration";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { ResetRequest, SignUpLink, SignUpRequest } from "./native-links";
import { MIN_PASSWORD, passwordLength } from "../password-rule";
import { sessionDevice } from "../session-device";
import { emailProblem, type EmailProblem } from "../email-check";
import { TermsCheckbox, useTermsVersion } from "@/features/legal/terms-checkbox";

const LOADING: Session = { status: "loading" };
const ANONYMOUS: Session = { status: "anonymous" };
/**
 * Signed out by the look of it: this browser has no signed-in hint, and a page that expects signed-out
 * visitors didn't ask the API (QA BUG-053). A page that must know still sees "loading" and asks.
 */
const PRESUMED_ANONYMOUS: Session = { status: "anonymous" };
const UNAVAILABLE: Session = { status: "unavailable" };
/** Asked again this long after the API couldn't be reached. */
const RETRY_MS = 5000;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
/** The API didn't answer (no answer, or a 5xx gateway or server error): not a signed-out session. */
class Unavailable extends Error {}
let state = LOADING;
let sessionId: string | null = null;
let restoring: Promise<void> | undefined;
const listeners = new Set<() => void>();

function publish(next: Session) {
  state = next;
  // The landing page's hint (signed-in-hint.ts); "unavailable" and "loading" say nothing either way.
  if (next.status === "authenticated") setSignedInHint(true);
  else if (next.status === "anonymous") setSignedInHint(false);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function request(path: string, init?: RequestInit) {
  return fetch(`${API_BASE_URL}${path}`, { ...init, credentials: "same-origin", cache: "no-store" });
}

function authPost(path: string, body: object) {
  return request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

/**
 * Restores the session. `GET /auth/session` answers 200 either way (`signedIn` false, or true with the session;
 * QA BUG-117, contract C127), so "nobody is signed in" is not a failed request the browser logs, as the 401 of
 * `/sessions/current` was. No answer, or one that isn't that 200, means the API is away (a restart, a deploy),
 * which must not sign anyone out: "unavailable", asked again shortly (TF-019).
 */
function restore() {
  restoring ??= (async () => {
    const asked = await request("/auth/session").catch(() => null);
    if (!asked || !asked.ok) throw new Unavailable();
    const answer = await asked.json().catch(() => null) as { signedIn?: boolean; session?: { id: string } } | null;
    if (!answer) throw new Unavailable();
    if (!answer.signedIn || !answer.session) return publish(ANONYMOUS);
    const me = await request("/me").catch(() => null);
    if (!me || me.status >= 500) throw new Unavailable();
    if (!me.ok) return publish(ANONYMOUS);
    const { user } = await me.json() as { user: { name: string; email: string } };
    sessionId = answer.session.id;
    publish({ status: "authenticated", email: user.email, name: user.name });
  })().catch((e) => {
    if (!(e instanceof Unavailable)) return publish(ANONYMOUS);
    publish(UNAVAILABLE);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(retrySession, RETRY_MS);
  });
  return restoring;
}

/** For tests: restore once and read the session. */
export const restoreSession = () => restore().then(() => state);

function retrySession() {
  clearTimeout(retryTimer);
  restoring = undefined;
  publish(LOADING);
  void restore();
}

function useNativeSession(need: SessionNeed = "known") {
  const current = useSyncExternalStore(subscribe, () => state, () => LOADING);
  useEffect(() => {
    // No hint of a session in this browser, on a page for signed-out visitors: nobody is asked, so no 401 is
    // logged. Every sign-in here sets the hint (`signedIn`), so a session is not missed.
    if (need === "hinted" && !restoring && !hasSignedInHint()) {
      if (state === LOADING) publish(PRESUMED_ANONYMOUS);
      return;
    }
    void restore();
  }, [need]);
  return need === "known" && current === PRESUMED_ANONYMOUS ? LOADING : current;
}

/** A sign-in just succeeded in this browser: the next page finds the hint and asks for the session. */
export function signedIn() {
  setSignedInHint(true);
}

type ActiveSessionInfo = { deviceLabel: string; place?: string; browser?: string; os?: string; lastSeenAt: string };
type SignInOptions = { returnTo?: string; email?: string; reason?: string };


/**
 * What `POST /auth/setup-link` says of a setup, reset or invitation token: the address it is for (review C-28), or
 * `stale` (expired, used, replaced or unknown; QA BUG-012). A stale link is a `200` with `stale: true` (contract
 * C124), so the browser logs no failed request for it. No answer, or any other one (throttled, the API away), says
 * nothing: the form is shown as for a link not yet checked.
 */
async function probeLink(token: string): Promise<{ email: string | null; stale: boolean }> {
  const response = await authPost("/auth/setup-link", { token }).catch(() => null);
  if (!response || !response.ok) return { email: null, stale: false };
  const link = (await response.json().catch(() => ({}))) as { stale?: boolean; email?: string };
  return link.stale ? { email: null, stale: true } : { email: link.email ?? null, stale: false };
}

/** The link's address (null until known) and whether the link can no longer be used. */
function useLink(token: string | null | undefined) {
  const [link, setLink] = useState<{ email: string | null; stale: boolean }>({ email: null, stale: false });
  useEffect(() => {
    if (!token) return;
    let live = true;
    void probeLink(token).then((value) => { if (live) setLink(value); });
    return () => { live = false; };
  }, [token]);
  return [link, setLink] as const;
}

function localAuthUrl(opts?: SignInOptions, setup = false) {
  const query = new URLSearchParams({ returnTo: safeReturnTo(opts?.returnTo) });
  if (opts?.email) query.set("email", opts.email);
  if (opts?.reason) query.set("reason", opts.reason);
  return `/${setup ? "sign-up" : "sign-in"}?${query}`;
}

export const nativeAuthAdapter: AuthAdapter = {
  id: "native",
  useSession: useNativeSession,
  async getAccessToken() { return null; },
  async signIn(opts) { window.location.assign(localAuthUrl(opts)); },
  async signUp(opts) { window.location.assign(localAuthUrl(opts, true)); },
  async signOut(opts) {
    try {
      setSignedInHint(false);
      if (!opts?.reason) await request("/sessions/current", { method: "DELETE" });
    } finally {
      window.location.assign(localAuthUrl(opts));
    }
  },
  async createAccountFromInvitation(token, name, password, termsVersion) {
    // Review C-31: set the password from the invitation and sign in, in one call (C-28's `signIn`);
    // the person accepted the terms in the form (review D-10).
    const response = await authPost("/auth/set-password", { token, name, password, signIn: true, deviceLabel: "Web browser", acceptTerms: true, termsVersion })
      .catch(() => null);
    if (!response) return { ok: false };
    if (response.ok) {
      signedIn();
      requestSplash();
      return { ok: true };
    }
    const failure = await response.json().catch(() => ({})) as { code?: string };
    return { ok: false, code: failure.code };
  },
  appSession: () => sessionId === null ? null : { id: sessionId },
  bindAppSession(id) { sessionId = id; },
  retrySession,
  SignInPage: NativeSignIn,
  SignUpPage: NativeSetup,
  ResetPasswordPage: ResetRequest,
};

function NativeSignIn() { return <NativeForm setup={false} />; }

/** `/sign-up`: with a link (setup, reset or invitation) the set-password form; without one, public sign-up (P57). */
function NativeSetup() {
  const query = useSearchParams();
  const invite = /^\/invite\/([A-Za-z0-9_-]{43})\/?$/.exec(safeReturnTo(query.get("returnTo")))?.[1];
  return query.get("token") || invite ? <NativeForm setup /> : <SignUpRequest />;
}

function NativeForm({ setup }: { setup: boolean }) {
  const t = useTranslations("auth.native");
  const te = useTranslations("errors");
  const query = useSearchParams();
  const returnTo = safeReturnTo(query.get("returnTo"));
  const email = query.get("email") ?? "";
  const invite = /^\/invite\/([A-Za-z0-9_-]{43})\/?$/.exec(returnTo)?.[1];
  const token = query.get("token") ?? invite;
  // A reset link (`&reset=1`, P57) chooses a new password for an account that has a name already.
  const reset = setup && query.get("reset") === "1";
  const [busy, setBusy] = useState(false);
  // On the way to the organisation's identity provider (review D-51): the form stays disabled.
  const [redirecting, setRedirecting] = useState(false);
  const [conflict, setConflict] = useState(false);
  // The session open elsewhere (409 session_active): where and when, as S31 says it (TF-113).
  const [active, setActive] = useState<{ deviceLabel: string; place?: string; browser?: string; os?: string; lastSeenAt: string } | null>(null);
  const ts = useTranslations("auth.session");
  const relative = useRelativeTime();
  const [error, setError] = useState("");
  // Review C-28: the rule is checked here, in words, not by the browser's bubble (the form is noValidate).
  const [length, setLength] = useState(0);
  const [tooShort, setTooShort] = useState(false);
  // Review D-10: a new account accepts the terms, in the version this form showed.
  const [termsMissing, setTermsMissing] = useState(false);
  // Review D-47: the password was right and the account has two-step sign-in: ask for the authenticator's code.
  const [needsCode, setNeedsCode] = useState(false);
  // Review E-35: the email and the code are checked here too, in the UI language, not by the browser's bubble.
  const [emailError, setEmailError] = useState<EmailProblem | null>(null);
  const [codeMissing, setCodeMissing] = useState(false);
  const newAccount = setup && !reset;
  const terms = useTermsVersion(newAccount);
  const [link, setLink] = useLink(setup ? token : null);
  const linkEmail = link.email;
  const session = useNativeSession("hinted");
  // Until React runs the form, its submit would be a native GET with the password in the URL (TF-188).
  const hydrated = useHydrated();
  useEffect(() => {
    if (!setup && session.status === "authenticated") window.location.replace(returnTo);
  }, [returnTo, session.status, setup]);

  /**
   * Review D-51, email-first: an address in a domain whose organisation signs in with SSO goes to its identity provider
   * (true: on its way, or a refusal shown); false when the address signs in with a password here.
   */
  async function startSso(address: string): Promise<boolean> {
    const response = await authPost("/auth/sso/start", { email: address, returnTo });
    if (!response.ok) {
      const failure = await response.json().catch(() => ({})) as { code?: string; message?: string };
      const known = failure.code ? `codes.${failure.code}` : null;
      setError(known && te.has(known) ? te(known) : (failure.message ?? t("retry")));
      return true;
    }
    const answer = await response.json() as { sso: boolean; authorizationUrl?: string };
    if (!answer.sso || !answer.authorizationUrl) return false;
    setRedirecting(true);
    window.location.assign(answer.authorizationUrl);
    return true;
  }

  async function continueWithSso(address: string) {
    if (!address) {
      setError(t("ssoEmailFirst"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!(await startSso(address))) setError(t("ssoNotUsed"));
    } catch {
      setError(t("unavailable"));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (!setup) {
      const problem = emailProblem(String(data.get("email") ?? ""));
      setEmailError(problem);
      if (problem) {
        (form.elements.namedItem("email") as HTMLInputElement | null)?.focus();
        return;
      }
      if (needsCode && !String(data.get("code") ?? "").trim()) {
        setCodeMissing(true);
        (form.elements.namedItem("code") as HTMLInputElement | null)?.focus();
        return;
      }
    }
    // Email-first (review D-51): an email without a password asks whether the domain signs in with SSO.
    if (!setup && !String(data.get("password") ?? "")) {
      await continueWithSso(String(data.get("email") ?? "").trim());
      return;
    }
    const count = passwordLength(String(data.get("password") ?? ""));
    const accepted = data.get("acceptTerms") === "on";
    if (setup && count < MIN_PASSWORD) {
      setLength(count);
      setTooShort(true);
      if (newAccount && !accepted) setTermsMissing(true);
      return;
    }
    if (newAccount && !accepted) {
      setTermsMissing(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = setup
        ? await authPost("/auth/set-password", {
            token, password: data.get("password"), name: data.get("name"), signIn: true, deviceLabel: "Web browser",
            ...(newAccount ? { acceptTerms: true, termsVersion: terms.version } : {}),
          })
        : await authPost("/auth/sign-in", {
            // `askTakeover`: another active session is a 200 with it, a question and not a failed request (BUG-117).
            email: data.get("email"), password: data.get("password"), takeover: conflict, ...(conflict ? {} : { askTakeover: true }), deviceLabel: "Web browser",
            // `askCode`: the two-step code question is a 200 with `codeRequired` too, not `401 mfa_required` (BUG-132).
            ...(needsCode ? { code: data.get("code") } : { askCode: true }),
          });
      if (setup && response.status === 204) {
        // Review D-47: a link doesn't sign in an account with two-step sign-in; it signs in with its code.
        window.location.replace("/sign-in?reason=password_set_two_step");
        return;
      }
      // Signed in is a 201; a 200 is a question (`SignInQuestion`): `codeRequired` asks for the account's two-step
      // code (contract C128), `activeSession` is the takeover question (contract C127).
      const question = !setup && response.status === 200 ? (await response.clone().json().catch(() => ({})) as { activeSession?: ActiveSessionInfo; codeRequired?: boolean }) : {};
      if (question.codeRequired) {
        setNeedsCode(true);
        setError("");
        return;
      }
      const asks = question.activeSession;
      if (asks) {
        setConflict(true);
        setActive(asks);
        return;
      }
      if (response.ok) {
        // A sign-in opens the app with the splash (the logo's fold); setting a password signs in too (review C-28).
        signedIn();
        requestSplash();
        window.location.replace(returnTo);
        return;
      }
      const failure = await response.json().catch(() => ({})) as { code?: string; message?: string; activeSession?: ActiveSessionInfo };
      // Review D-51: the address's organisation requires SSO: on to its identity provider.
      if (!setup && failure.code === "sso_required" && (await startSso(String(data.get("email") ?? "").trim()))) return;
      setConflict(failure.code === "session_active");
      if (failure.code === "session_active" && failure.activeSession) {
        setActive(failure.activeSession);
        return;
      }
      if (failure.code === "terms_changed") terms.refresh();
      // QA BUG-012, contract C124: `invalid_setup` is the link alone (the notice replaces the form) and the password
      // rule has its own code, so nothing is asked twice.
      if (setup && failure.code === "invalid_setup") {
        setLink({ email: null, stale: true });
        return;
      }
      if (setup && failure.code === "invalid_password") {
        setError(t("passwordRefused"));
        return;
      }
      if (failure.code === "mfa_required") {
        setNeedsCode(true);
        setError("");
        return;
      }
      // By code from the catalogue (api.md, TF-077); the server's English only as a last resort.
      const known = failure.code ? `codes.${failure.code}` : null;
      setError(failure.code === "unauthenticated" ? t("invalidLogin") : known && te.has(known) ? te(known) : (failure.message ?? t("retry")));
    } catch {
      setError(t("unavailable"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-col gap-6">
      <h1 className="display text-display-sm">{t(reset ? "newPassword" : setup ? "setPassword" : "signIn")}</h1>
      {setup && linkEmail && <p className="text-muted-foreground" data-testid="link-email">{t("forEmail", { email: linkEmail })}</p>}
      {/* Why one was signed out (`?reason=`) is shown above the form by the sign-in page. */}
      {setup && !token ? <p>{t("setupLink")}</p> : setup && link.stale ? (
        // QA BUG-012: a link that can't be used says so at once, with the way to a new one, and no form to fill in.
        <div className="flex flex-col gap-3" data-testid="link-stale">
          <p role="alert">{t("linkStale")}</p>
          <p className="text-muted-foreground">{t(invite ? "linkStaleInvite" : reset ? "linkStaleReset" : "linkStaleSetup")}</p>
          {!invite && (
            <Link className="text-link hover:underline" href="/reset-password" data-testid="link-stale-new">
              {t("newLink")}
            </Link>
          )}
        </div>
      ) : (
        <form method="post" noValidate onSubmit={submit} onChange={() => {
          setConflict(false);
          setActive(null);
        }} className="flex flex-col gap-4">
          {setup ? (
            !reset && <label className="grid gap-2">{t("name")} <Input name="name" autoComplete="name" maxLength={LIMITS.personName} /></label>
          ) : (
            <div className="grid gap-2">
              <label className="grid gap-2">
                {t("email")}
                <Input type="email" name="email" autoComplete="username" defaultValue={email} required
                  aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? "sign-in-email-error" : undefined}
                  onChange={() => setEmailError(null)} data-testid="sign-in-email" />
              </label>
              {emailError && <p id="sign-in-email-error" role="alert" className="text-error" data-testid="sign-in-email-error">{t(emailError)}</p>}
            </div>
          )}
          <label className="grid gap-2">
            {t("password")}
            <Input type="password" name="password" autoComplete={setup ? "new-password" : "current-password"}
              maxLength={256} aria-invalid={setup && tooShort ? true : undefined}
              aria-describedby={setup ? "password-rule" : undefined}
              onChange={setup ? (e) => {
                const count = passwordLength(e.currentTarget.value);
                setLength(count);
                if (count >= MIN_PASSWORD) setTooShort(false);
              } : undefined} />
          </label>
          {setup && (
            <p id="password-rule" aria-live="polite" data-testid="password-rule"
              className={tooShort ? "text-error" : "text-muted-foreground"}>
              {tooShort ? t("passwordShort", { min: MIN_PASSWORD, count: length }) : t("passwordCount", { min: MIN_PASSWORD, count: length })}
            </p>
          )}
          {needsCode && !setup && (
            <label className="grid gap-2" data-testid="mfa-code">
              {t("mfaCode")}
              <Input name="code" inputMode="text" autoComplete="one-time-code" maxLength={64} required autoFocus
                aria-invalid={codeMissing ? true : undefined} aria-describedby="sign-in-code-hint"
                onChange={() => setCodeMissing(false)} />
              <span id="sign-in-code-hint" aria-live="polite" className={codeMissing ? "text-error" : "text-muted-foreground"} data-testid="sign-in-code-hint">{t(codeMissing ? "codeMissing" : "mfaCodeHint")}</span>
            </label>
          )}
          {!setup && <p className="text-muted-foreground" data-testid="sso-hint">{t("ssoHint")}</p>}
          {newAccount && <TermsCheckbox invalid={termsMissing} onChange={(checked) => checked && setTermsMissing(false)} />}
          {error && <p role="alert" className="text-error">{error}</p>}
          {conflict && active && (
            <div role="alert" className="flex flex-col gap-2 border-l-2 border-[var(--status-attention)] pl-3" data-testid="takeover-question">
              <p>
                {active.place
                  ? ts("openElsewherePlace", { device: sessionDevice(ts, active), place: active.place, when: relative(active.lastSeenAt) })
                  : ts("openElsewhere", { device: sessionDevice(ts, active), when: relative(active.lastSeenAt) })}
              </p>
              <p className="text-muted-foreground">{ts("explain")}</p>
            </div>
          )}
          <div className="flex gap-3">
            <Button type="submit" className="self-start" disabled={!hydrated} loading={busy || redirecting} data-testid="auth-submit">
              {t(setup ? "setPassword" : conflict ? "takeover" : "signIn")}
            </Button>
            {conflict && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setConflict(false);
                  setActive(null);
                }}
                data-testid="takeover-cancel"
              >
                {ts("cancel")}
              </Button>
            )}
          </div>
        </form>
      )}
      {!setup && invite && <Link className="text-link hover:underline" href={localAuthUrl({ returnTo, email }, true)}>{t("invited")}</Link>}
      {!setup && (
        <Link className="text-link hover:underline" href={`/reset-password${email ? `?${new URLSearchParams({ email })}` : ""}`} data-testid="forgot-password">
          {t("forgot")}
        </Link>
      )}
      {!setup && !invite && <SignUpLink returnTo={returnTo} />}
      {setup && <Link className="text-link hover:underline" href={localAuthUrl({ returnTo, email })}>{t("back")}</Link>}
    </main>
  );
}
