"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { requestSplash } from "@/components/shell/splash";
import { Button } from "@/components/ui/button";
import { API_BASE_URL } from "@/config";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { safeReturnTo } from "./AuthAdapter";
import { sessionDevice } from "./session-device";

type ActiveSession = { deviceLabel: string; place?: string; browser?: string; os?: string; lastSeenAt: string };
type Outcome =
  | { kind: "working" }
  | { kind: "conflict"; active: ActiveSession }
  | { kind: "failed"; message: string };

/**
 * Review D-51: where an organisation's identity provider sends the person back (`/sso/callback?code=…&state=…`). The
 * code and state go to the API once (`POST /auth/sso/callback`, from this browser, which holds the sign-in's cookie);
 * the session opens as a password sign-in does, so an account open elsewhere gets the takeover question (P22), answered
 * with the same state.
 */
export function SsoCallback() {
  const t = useTranslations("auth.sso");
  const te = useTranslations("errors");
  const ts = useTranslations("auth.session");
  const relative = useRelativeTime();
  const query = useSearchParams();
  const [outcome, setOutcome] = useState<Outcome>({ kind: "working" });
  const started = useRef(false);
  const state = query.get("state");
  const code = query.get("code");
  const providerError = query.get("error");

  async function complete(takeover: boolean) {
    setOutcome({ kind: "working" });
    try {
      const response = await fetch(`${API_BASE_URL}/auth/sso/callback`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        // The code is used once: a takeover retry sends the state only.
        body: JSON.stringify({ state, ...(takeover ? { takeover: true } : { code }), deviceLabel: "Web browser" }),
      });
      if (response.ok) {
        const { returnTo } = (await response.json()) as { returnTo?: string };
        requestSplash();
        window.location.replace(safeReturnTo(returnTo));
        return;
      }
      const failure = (await response.json().catch(() => ({}))) as { code?: string; activeSession?: ActiveSession };
      if (failure.code === "session_active" && failure.activeSession) {
        setOutcome({ kind: "conflict", active: failure.activeSession });
        return;
      }
      const known = failure.code ? `codes.${failure.code}` : null;
      setOutcome({ kind: "failed", message: known && te.has(known) ? te(known) : t("failed") });
    } catch {
      setOutcome({ kind: "failed", message: t("unavailable") });
    }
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
      ) : (
        <p role="status" className="text-muted-foreground">{t("working")}</p>
      )}
      {failed && <Link className="text-link hover:underline" href="/sign-in">{t("back")}</Link>}
    </main>
  );
}
