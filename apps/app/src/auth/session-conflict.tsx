"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { safeReturnTo } from "@/auth/AuthAdapter";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { usePageTitle } from "@/lib/page-title";
import { authAdapter, useSession } from "./index";
import { openAppSession, type AppSession } from "./app-session";
import { sessionDevice } from "./session-device";
import { PageLoading } from "@/components/page-loading";

/**
 * S31 (F01 §10): "You're signed in on Chrome on Windows, last active 3 minutes ago.
 * Continue here and sign out there?" Continue takes the session over (the other device is signed
 * out); Cancel signs out here and leaves the other device as it is.
 */
export function SessionConflict() {
  const t = useTranslations("auth.session");
  usePageTitle(1, t("title"));
  const message = useErrorMessage();
  const relative = useRelativeTime();
  const router = useRouter();
  const returnTo = safeReturnTo(useSearchParams().get("returnTo"));
  const { status } = useSession();
  const [active, setActive] = useState<AppSession | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === "anonymous") router.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
    if (status !== "authenticated") return;
    if (authAdapter.appSession() !== null) {
      router.replace(returnTo);
      return;
    }
    let alive = true;
    // Asked again here: the other session may have ended meanwhile.
    openAppSession()
      .then((r) => {
        if (!alive) return;
        if (r.kind === "open") router.replace(returnTo);
        else setActive(r.active);
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [status, returnTo, router]);

  async function takeOver() {
    setBusy(true);
    try {
      await openAppSession(true);
      router.replace(returnTo);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-col gap-6" data-testid="session-conflict-page">
      {active && (
        <div className="flex flex-col gap-4" data-testid="session-conflict">
          <h1 className="text-title">{t("title")}</h1>
          <p className="prose-text" data-testid="session-conflict-text">
            {active.place
              ? t("openElsewherePlace", { device: sessionDevice(t, active), place: active.place, when: relative(active.lastSeenAt) })
              : t("openElsewhere", { device: sessionDevice(t, active), when: relative(active.lastSeenAt) })}
          </p>
          <p className="text-muted-foreground">{t("explain")}</p>
          <div className="flex gap-3">
            <Button onClick={takeOver} loading={busy} data-testid="session-continue">
              {t("continue")}
            </Button>
            <Button variant="outline" onClick={() => void authAdapter.signOut({ returnTo })} disabled={busy} data-testid="session-cancel">
              {t("cancel")}
            </Button>
          </div>
        </div>
      )}
      {!active && !error && <PageLoading className="min-h-24" />}
      {error ? (
        <p role="alert" className="text-error">
          {message(error)}
        </p>
      ) : null}
    </main>
  );
}
