"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import type { ApiError } from "@/api/errors";
import { registerGlobalErrorHandler } from "@/api/global-errors";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { orgCan } from "@/lib/permissions";
import { FEATURE_LIMITS, useLimitName } from "@/i18n/limits";

/**
 * Shown when the API answers 402 (a plan limit, F14): which limit, current and maximum, and the way
 * on: "Upgrade" (the owner, to the billing page) or "Ask your owner" (everyone else).
 */
export function LimitDialog() {
  const t = useTranslations();
  const limitName = useLimitName();
  const [error, setError] = useState<ApiError | null>(null);
  // Who may upgrade is asked only when a limit is hit: the dialog lives on every page, sign-in and
  // onboarding included, which must not get an extra request (it raced the sign-out redirect).
  const me = useQuery({ queryKey: keys.me(), enabled: error !== null, queryFn: async () => (await api.GET("/me")).data! });
  // The org is the first path segment of the page the limit was hit on.
  const slug = usePathname().split("/")[1] ?? "";
  const membership = me.data?.memberships.find((m) => m.org.slug === slug);
  // Who may change the plan: through the one role map (src/lib/permissions.ts, TF-024).
  const owner = orgCan(membership?.role, "manageBilling");
  useEffect(() => registerGlobalErrorHandler("limitReached", setError), []);
  // 402 details (conventions.md): which limit, the current count and the plan maximum.
  const limit = error?.details?.limit;
  const current = error?.details?.current;
  const max = error?.details?.max;
  return (
    <Dialog open={error !== null} onOpenChange={(open) => !open && setError(null)}>
      <DialogContent data-testid="limit-dialog">
        <DialogHeader>
          <DialogTitle>{t("errors.limit.title")}</DialogTitle>
          <DialogDescription>{t("errors.limit.body")}</DialogDescription>
        </DialogHeader>
        {limit !== undefined && current !== undefined && max !== undefined && (
          <p className="text-ui" data-testid="limit-detail">
            {limit === "ownedOrgsPerUser" && error?.details?.userId !== undefined && me.data && error.details.userId !== me.data.user.id
              ? // Review D-14: making someone else an owner counts the orgs they own on this org's plan.
                t("errors.limit.ownedOrgsOther", { max: Number(max) })
              : limit === "ownedOrgsPerUser"
              ? // Creating an org (P57): there is no org yet whose plan could be upgraded.
                t("errors.limit.ownedOrgs", { max: Number(max) })
              : limit === "maxModelVersionMb"
              ? // C-40: a file too big, not a limit "in use".
                t("errors.limit.fileSize", { size: Number(current), max: Number(max) })
              : FEATURE_LIMITS.has(String(limit))
              ? t("errors.limit.feature", { limit: limitName(String(limit)) })
              : t("errors.limit.detail", { limit: limitName(String(limit)), current: Number(current), max: Number(max) })}
          </p>
        )}
        {membership && !owner && <p className="text-ui text-muted-foreground" data-testid="limit-ask-owner">{t("errors.limit.askOwner")}</p>}
        <DialogFooter>
          {/* Review C-44: an active project's place is freed by archiving one (plans-and-limits), no upgrade needed. */}
          {limit === "activeProjects" && membership && (
            <Button variant="outline" render={<Link href={`/${slug}/projects`} />} nativeButton={false} onClick={() => setError(null)} data-testid="limit-archive">
              {t("errors.limit.archive")}
            </Button>
          )}
          {owner ? (
            <>
              <DialogClose render={<Button variant="outline" />}>{t("common.cancel")}</DialogClose>
              <Button render={<Link href={`/${slug}/settings/billing`} />} nativeButton={false} onClick={() => setError(null)} data-testid="limit-upgrade">
                {t("errors.limit.upgrade")}
              </Button>
            </>
          ) : (
            <DialogClose render={<Button />}>{t("common.ok")}</DialogClose>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
