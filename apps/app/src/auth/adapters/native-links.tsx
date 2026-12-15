"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_BASE_URL, APP_NAME } from "@/config";
import { useHydrated } from "@/components/hydration";
import { useSignUpOpen } from "../sign-up-open";
import { emailProblem, type EmailProblem } from "../email-check";
import { PageLoading } from "@/components/page-loading";
import { HumanCheckWidget } from "@/features/human-check/human-check-widget";
import { useHumanCheck } from "@/features/human-check/human-check-context";
import { attributionFrom } from "@/lib/attribution";

/**
 * Public sign-up and self-service password reset (P57): the person asks for a link by email, and
 * the link opens the set-password form. The answer is the same whether or not the address has an
 * account, so the page says "if".
 */

function post(path: string, body: object) {
  return fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}


/** The link on the sign-in page to the sign-up form, shown only while sign-up is open. */
export function SignUpLink({ returnTo }: { returnTo: string }) {
  const t = useTranslations("auth.native");
  const open = useSignUpOpen();
  if (!open) return null;
  return (
    <Link className="text-link hover:underline" href={`/sign-up?${new URLSearchParams({ returnTo })}`} data-testid="sign-up-link">
      {t("noAccount")}
    </Link>
  );
}

/** S01 without a link: the public sign-up form, or how accounts are made while sign-up is closed. */
export function SignUpRequest() {
  const t = useTranslations("auth.native");
  const open = useSignUpOpen();
  if (open === null) return <PageLoading className="min-h-48" />;
  // "Request access" on the landing page leads here (P58): say plainly that accounts are by invitation for now.
  if (!open)
    return (
      <Frame title={t("closedTitle")}>
        <p className="prose-text" data-testid="sign-up-closed">
          {t("closedBody", { appName: APP_NAME })}
        </p>
        <BackToSignIn label="haveAccount" />
      </Frame>
    );
  return <LinkRequest kind="sign-up" />;
}

/** `/reset-password`: ask for a reset link. */
export function ResetRequest() {
  return <LinkRequest kind="reset" />;
}

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex flex-col gap-6">
      <h1 className="display text-display-sm">{title}</h1>
      {children}
    </main>
  );
}

function BackToSignIn({ label = "back" }: { label?: "back" | "haveAccount" }) {
  const t = useTranslations("auth.native");
  const returnTo = useSearchParams().get("returnTo");
  const search = returnTo ? new URLSearchParams({ returnTo }).toString() : "";
  return (
    <Link className="text-link hover:underline" href={`/sign-in${search ? `?${search}` : ""}`} data-testid="back-to-sign-in">
      {t(label)}
    </Link>
  );
}

function LinkRequest({ kind }: { kind: "sign-up" | "reset" }) {
  const t = useTranslations("auth.native");
  const te = useTranslations("errors");
  const th = useTranslations("common.humanCheck");
  const locale = useLocale();
  // The human check, when the operator configured one (security.md "Human check"): its answer goes with the sign-up.
  const humanCheck = useHumanCheck().config !== null && kind === "sign-up";
  const [challenge, setChallenge] = useState("");
  const [resetSignal, setResetSignal] = useState(0);
  const hydrated = useHydrated();
  const query = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [emailError, setEmailError] = useState<EmailProblem | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  // Review D-12: the form's token, signed by the server with the time it was issued; the server
  // measures how long the form was open (a form sent within seconds is a bot's, P57).
  const formToken = useRef<string | null>(null);
  useEffect(() => {
    if (kind !== "sign-up") return;
    fetch(`${API_BASE_URL}/auth/sign-up`, { credentials: "same-origin", cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { formToken?: string }).formToken ?? null : null))
      .catch(() => null)
      .then((token) => {
        formToken.current = token;
      });
  }, [kind]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    // Review E-35: in the UI language, not the browser's bubble.
    const problem = emailProblem(email);
    setEmailError(problem);
    if (problem) {
      (form.elements.namedItem("email") as HTMLInputElement | null)?.focus();
      return;
    }
    if (humanCheck && !challenge) {
      setError(th("needed"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response =
        kind === "sign-up"
          ? await post("/auth/sign-up", {
              email,
              locale,
              website: String(data.get("website") ?? ""),
              formToken: formToken.current ?? "",
              ...(humanCheck ? { challengeResponse: challenge } : {}),
              // Where the visitor came from, from this page's own URL (utm_*, ref); no cookies.
              attribution: attributionFrom(query),
            })
          : await post("/auth/password-reset", { email });
      if (response.ok) {
        setSent(email);
        return;
      }
      // Each answer of the human check is good for one submission.
      if (humanCheck) setResetSignal((n) => n + 1);
      const failure = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
      const known = failure.code ? `codes.${failure.code}` : null;
      setError(known && te.has(known) ? te(known) : (failure.message ?? t("retry")));
    } catch {
      setError(t("unavailable"));
    } finally {
      setBusy(false);
    }
  }

  const title = t(kind === "sign-up" ? "createAccount" : "resetTitle");
  if (sent !== null)
    return (
      <Frame title={t("checkEmail")}>
        <p role="status" data-testid="link-sent">
          {t(kind === "sign-up" ? "signUpSent" : "resetSent", { email: sent })}
        </p>
        <BackToSignIn />
      </Frame>
    );
  return (
    <Frame title={title}>
      <p className="text-muted-foreground">{t(kind === "sign-up" ? "createAccountIntro" : "resetIntro")}</p>
      <form method="post" noValidate onSubmit={submit} className="relative flex flex-col gap-4" data-testid={`${kind}-form`}>
        <div className="grid gap-2">
          <label className="grid gap-2">
            {t("email")}
            <Input type="email" name="email" autoComplete="email" defaultValue={query.get("email") ?? ""} maxLength={254} required
              aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? `${kind}-email-error` : undefined}
              onChange={() => setEmailError(null)} data-testid="link-email-input" />
          </label>
          {emailError && <p id={`${kind}-email-error`} role="alert" className="text-error" data-testid="link-email-error">{t(emailError)}</p>}
        </div>
        {kind === "sign-up" && (
          // The honeypot: people don't see or reach it; a bot that fills every field gives itself away.
          <label className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
            {t("website")} <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
          </label>
        )}
        {humanCheck && <HumanCheckWidget onToken={setChallenge} resetSignal={resetSignal} />}
        {error && (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}
        <Button type="submit" className="self-start" disabled={!hydrated} loading={busy} data-testid="link-submit">
          {t("sendLink")}
        </Button>
      </form>
      <BackToSignIn label={kind === "sign-up" ? "haveAccount" : "back"} />
    </Frame>
  );
}
