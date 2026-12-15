"use client";

import { use, useEffect, useRef } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { usePageTitle } from "@/lib/page-title";

/**
 * F13: the one-click unsubscribe link of the getting-started emails. Opening it turns the email category off (no
 * sign-in: the signed token says who and which category) and says so; mail clients use the same API by the
 * `List-Unsubscribe` header without opening the page.
 */
export default function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const t = useTranslations("notifications.unsubscribe");
  usePageTitle(1, t("title"));
  const unsubscribe = useMutation({
    mutationFn: async () => (await api.POST("/public/email-unsubscribe/{token}", { params: { path: { token } } })).data!,
    // Said on the page, not in a toast.
    onError: () => {},
  });
  // Once per page, also under React's development double effects.
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    unsubscribe.mutate();
  }, [unsubscribe]);

  return (
    <main>
      <div className="flex flex-col gap-3" data-testid="unsubscribe">
        <h1 className="display text-display-sm">{t("title")}</h1>
        {(unsubscribe.isIdle || unsubscribe.isPending) && <p className="text-muted-foreground">{t("working")}</p>}
        {unsubscribe.isSuccess && (
          <>
            <p role="status" className="prose-text" data-testid="unsubscribed">
              {t("done", { category: unsubscribe.data.category })}
            </p>
            <p className="text-muted-foreground">
              {t("undo")}{" "}
              <Link href="/account" className="text-foreground-strong hover:underline">
                {t("account")}
              </Link>
            </p>
          </>
        )}
        {unsubscribe.isError && (
          <p role="alert" className="prose-text">
            {t("invalid")}
          </p>
        )}
      </div>
    </main>
  );
}
