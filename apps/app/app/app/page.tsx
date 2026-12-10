"use client";

import { useEffect, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMe } from "@/api/hooks/me";
import { makeQueryClient } from "@/api/query-client";
import { useSession } from "@/auth";
import { AuthGate } from "@/auth/auth-gate";
import { Wordmark } from "@/components/shell/wordmark";
import { lastOrg } from "@/features/orgs/org-context";
import { InlineError } from "@/components/errors/inline-error";
import { accountHome } from "@/extensions";

/**
 * Where people land after sign-in (F01 §3): their only org, the last one they used, a picker when
 * there are several, or onboarding when there are none (a module's account kind, e.g. a partner, goes to its own
 * home instead: `account.kinds`). Invitations come back through `returnTo`.
 */
export default function Home() {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      {/* Signed in means a session first (F01 §10), here too. */}
      <AuthGate>
        <StartRedirect />
      </AuthGate>
    </QueryClientProvider>
  );
}

function StartRedirect() {
  const t = useTranslations("orgs.start");
  const router = useRouter();
  const session = useSession();
  const me = useMe();
  const memberships = me.data?.memberships ?? [];
  const last = typeof window === "undefined" ? null : lastOrg();
  const kindHome = accountHome(me.data?.modules as Readonly<Record<string, unknown>> | undefined);
  const target =
    memberships.length === 1 ? memberships[0]!.org.slug : memberships.find((m) => m.org.slug === last)?.org.slug ?? null;

  useEffect(() => {
    if (session.status === "anonymous") router.replace("/sign-in");
    // A platform admin outside any org works in the console (F19).
    else if (me.data && memberships.length === 0 && me.data.user.platformRole === "admin") router.replace("/admin");
    else if (me.data && memberships.length === 0 && kindHome) router.replace(kindHome);
    else if (me.data && memberships.length === 0) router.replace("/onboarding");
    else if (target) router.replace(`/${target}`);
  }, [session.status, me.data, memberships.length, target, router, kindHome]);

  const pick = me.data && memberships.length > 1 && !target;
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-6 px-8" aria-busy={!pick && !me.isError}>
      <Wordmark className="text-display" />
      {me.isError && !me.data && <InlineError error={me.error} onRetry={() => me.refetch()} />}
      {pick && (
        <nav aria-label={t("pick")} className="flex flex-col gap-2" data-testid="org-picker">
          <p className="label-caps text-muted-foreground">{t("pick")}</p>
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {memberships.map((m) => (
              <li key={m.org.id}>
                <Link href={`/${m.org.slug}`} className="flex h-10 items-center hover:bg-accent">
                  {m.org.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </main>
  );
}
