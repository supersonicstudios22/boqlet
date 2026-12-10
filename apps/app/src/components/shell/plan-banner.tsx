"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEntitlements } from "@/api/hooks/billing";
import { useOrgScope } from "@/features/orgs/org-context";

/**
 * Review D-17: an org over its plan says so on every page, with what to do. Projects beyond `activeProjects` are
 * read-only (`lockedByPlan`): archive one and make a read-only one writable, or move to a larger plan. Over its seats,
 * invitations that need a seat wait. The owner gets the link to the plans.
 */
export function PlanBanner() {
  const t = useTranslations("shell.plan");
  const scope = useOrgScope();
  const entitlements = useEntitlements(scope?.org.id);
  if (!scope || !entitlements.data) return null;
  const limits = entitlements.data.limits as Record<string, unknown>;
  const usage = entitlements.data.usage;
  const locked = usage.lockedProjects ?? 0;
  const seats = typeof limits.seats === "number" ? limits.seats : null;
  const seatsOver = seats !== null && (usage.seats ?? 0) > seats;
  if (locked === 0 && !seatsOver) return null;
  return (
    <div role="status" className="mb-6 flex flex-col gap-1 rounded-[var(--radius)] border border-border bg-muted px-3 py-2" data-testid="plan-banner">
      {locked > 0 && (
        <p data-testid="plan-banner-projects">
          {t("projectsLocked", { count: locked, max: typeof limits.activeProjects === "number" ? limits.activeProjects : 0 })} {t("projectsWhat")}
        </p>
      )}
      {seatsOver && (
        <p data-testid="plan-banner-seats">
          {t("seatsOver", { used: usage.seats ?? 0, max: seats })} {t("seatsWhat")}
        </p>
      )}
      {scope.can("manageBilling") && (
        <Link href={`/${scope.org.slug}/settings/billing`} className="self-start underline">
          {t("billing")}
        </Link>
      )}
    </div>
  );
}
