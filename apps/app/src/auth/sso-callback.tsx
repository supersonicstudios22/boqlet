"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { requestSplash } from "@/components/shell/splash";
import { setSignedInHint } from "./signed-in-hint";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_BASE_URL } from "@/config";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { safeReturnTo } from "./AuthAdapter";
import { sessionDevice } from "./session-device";
import { LoadingText } from "@/components/loading";

type ActiveSession = { deviceLabel: string; place?: string; browser?: string; os?: string; lastSeenAt: string };
type Outcome =
  | { kind: "working" }
  | { kind: "conflict"; active: ActiveSession }
  | { kind: "code"; error?: string }
  | { kind: "failed"; message: string };

/**
 * Review D-51: where an organisation's identity provider sends the person back (`/sso/callback?code=…&state=…`). The
 * code and state go to the API once (`POST /auth/sso/callback`, from this browser, which holds the sign-in's cookie);
 * the session opens as a password sign-in does, so an account open elsewhere gets the takeover question (P22), answered
 * with the same state. An account with two-step sign-in is asked for its code first (gap G-007, D300: the identity
 * provider proves who the person is, not the account's second factor), sent with the same state.
 */
export function SsoCallback() {
  const t = useTranslations("auth.sso");
  const te = useTranslations("errors");
  const ts = useTranslations("auth.session");
  const tn = useTranslations("auth.native");
  const relative = useRelativeTime();
  const query = useSearchParams();
  const [outcome, setOutcome] = useState<Outcome>({ kind: "working" });
  const started = useRef(false);
  // The provider's code is exchanged on the first call; every retry (the second factor, a takeover) sends the state.
  const exchanged = useRef(false);
  const secondFactor = useRef<string | undefined>(undefined);
  const [codeMissing, setCodeMissing] = useState(false);
  const state = query.get("state");
  const code = query.get("code");
  const providerError = query.get("error");

  async function complete(takeover: boolean) {
    setOutcome({ kind: "working" });
    const mfaCode = secondFactor.current;
    try {
      const first = !exchanged.current;
      exchanged.current = true;
      const response = await fetch(`${API_BASE_URL}/auth/sso/callback`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        // The code is used once: a retry sends the state only (and the second factor's code once asked for).
        body: JSON.stringify({
          state,
          ...(first ? { code } : {}),
          // `askTakeover`: another active session is a 200 with it, a question and not a failed request (BUG-117).
          ...(takeover ? { takeover: true } : { askTakeover: true }),
          // `askCode`: the two-step code question is a 200 with `codeRequired` too, not `401 mfa_required` (BUG-132).
          ...(mfaCode ? { mfaCode } : { askCode: true }),
          deviceLabel: "Web browser",
        }),
      });
      if (response.ok) {
        const { returnTo, activeSession, codeRequired } = (await response.json()) as { returnTo?: string; activeSession?: ActiveSession; codeRequired?: boolean };
        // Signed in is a 201; a 200 is a question (`SignInQuestion`): the account's two-step code (contract C128) or
        // the takeover (contract C127).
        if (response.status === 200 && codeRequired) {
          secondFactor.current = undefined;
          setOutcome({ kind: "code" });
          return;
        }
        if (response.status === 200 && activeSession) {
          setOutcome({ kind: "conflict", active: activeSession });
          return;
        }
        setSignedInHint(true);
        requestSplash();
        window.location.replace(safeReturnTo(returnTo));
        return;
      }
      const failure = (await response.json().catch(() => ({}))) as { code?: string; activeSession?: ActiveSession };
      if (failure.code === "session_active" && failure.activeSession) {
        setOutcome({ kind: "conflict", active: failure.activeSession });
        return;
      }
      if (failure.code === "mfa_required" || failure.code === "mfa_invalid") {
        secondFactor.current = undefined;
        setOutcome({ kind: "code", error: failure.code === "mfa_invalid" ? te("codes.mfa_invalid") : undefined });
        return;
      }
      const known = failure.code ? `codes.${failure.code}` : null;
      setOutcome({ kind: "failed", message: known && te.has(known) ? te(known) : t("failed") });
    } catch {
      setOutcome({ kind: "failed", message: t("unavailable") });
    }
  }

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    if (!value) {
      setCodeMissing(true);
      return;
    }
    secondFactor.current = value;
    void complete(false);
  }

  useEffect(() => {
    // Once: a second exchange of the same code would fail (and React runs effects twice in development).
    if (started.current || providerError || !state || !code) return;
    started.current = true;
    void complete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the URL the provider sent
  }, []);

  const failed = providerError ? t("providerError") : !state || !code ? t("missing") : outcome.kind === "failed" ? outcome.message : null;
  return (
    <main className="flex flex-col gap-6" data-testid="sso-callback">
      <h1 className="display text-display-sm">{t("title")}</h1>
      {failed ? (
        <p role="alert" className="text-error" data-testid="sso-callback-error">{failed}</p>
      ) : outcome.kind === "conflict" ? (
        <div role="alert" className="flex flex-col gap-3 border-l-2 border-[var(--status-attention)] pl-3" data-testid="takeover-question">
          <p>
            {outcome.active.place
              ? ts("openElsewherePlace", { device: sessionDevice(ts, outcome.active), place: outcome.active.place, when: relative(outcome.active.lastSeenAt) })
              : ts("openElsewhere", { device: sessionDevice(ts, outcome.active), when: relative(outcome.active.lastSeenAt) })}
          </p>
          <p className="text-muted-foreground">{ts("explain")}</p>
          <div className="flex gap-3">
            <Button type="button" onClick={() => void complete(true)} data-testid="auth-submit">{ts("continue")}</Button>
            <Link className="text-link self-center hover:underline" href="/sign-in" data-testid="takeover-cancel">{ts("cancel")}</Link>
          </div>
        </div>
      ) : outcome.kind === "code" ? (
        <form method="post" noValidate onSubmit={submitCode} className="flex flex-col gap-4" data-testid="sso-mfa">
          <p className="text-muted-foreground">{t("mfa")}</p>
          <label className="grid gap-2" data-testid="mfa-code">
            {tn("mfaCode")}
            <Input name="code" inputMode="text" autoComplete="one-time-code" maxLength={64} required autoFocus
              aria-invalid={codeMissing ? true : undefined} aria-describedby="sso-code-hint"
              onChange={() => setCodeMissing(false)} />
            <span id="sso-code-hint" aria-live="polite" className={codeMissing ? "text-error" : "text-muted-foreground"} data-testid="sso-code-hint">
              {tn(codeMissing ? "codeMissing" : "mfaCodeHint")}
            </span>
          </label>
          {outcome.error && <p role="alert" className="text-error" data-testid="sso-mfa-error">{outcome.error}</p>}
          <Button type="submit" className="self-start" data-testid="auth-submit">{tn("signIn")}</Button>
        </form>
      ) : (
        <LoadingText>{t("working")}</LoadingText>
      )}
      {failed && <Link className="text-link hover:underline" href="/sign-in">{t("back")}</Link>}
    </main>
  );
}
