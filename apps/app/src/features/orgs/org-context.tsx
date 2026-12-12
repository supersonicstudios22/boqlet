"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import type { Schemas } from "@ifc-boq/api";
import { useTranslations } from "next-intl";
import { useMe } from "@/api/hooks/me";
import { NotFoundView } from "@/components/errors/not-found-view";
import { ORG_READ_ACTIONS, orgCan, type OrgAction, type OrgRole } from "@/lib/permissions";
import { InlineError } from "@/components/errors/inline-error";
import { usePageTitle } from "@/lib/page-title";
import { PageLoading } from "@/components/page-loading";

export interface OrgScope {
  org: Schemas["Org"];
  role: OrgRole;
  can: (action: OrgAction) => boolean;
  /** `GET /me`'s `modules`: each installed module's fields under its key (`me.extensions`, P36). */
  modules?: Readonly<Record<string, unknown>>;
}

const OrgContext = createContext<OrgScope | null>(null);
const LAST_ORG_KEY = "boqlet-last-org";

export function rememberOrg(slug: string) {
  try {
    window.localStorage.setItem(LAST_ORG_KEY, slug);
  } catch {
    /* storage blocked */
  }
}
export function lastOrg(): string | null {
  try {
    return window.localStorage.getItem(LAST_ORG_KEY);
  } catch {
    return null;
  }
}

/**
 * Resolves `/{org}` from `GET /me` (slugs are a frontend routing concern, conventions.md). Every
 * request below uses this org's id, so switching orgs switches every request (F01-AC6).
 */
export function OrgProvider({ slug, children }: { slug: string; children: ReactNode }) {
  const me = useMe();
  const membership = me.data?.memberships.find((m) => m.org.slug === slug);
  usePageTitle(1, membership?.org.name);

  useEffect(() => {
    if (membership) rememberOrg(slug);
  }, [membership, slug]);

  if (me.isPending) return <PageLoading />;
  // `/me` failed (TF-019): not "not found", which is only for an org the person isn't in.
  if (me.isError && !me.data) {
    return (
      <main className="mx-auto max-w-3xl px-8 py-16">
        <InlineError error={me.error} onRetry={() => me.refetch()} />
      </main>
    );
  }
  if (!membership) {
    return (
      <main className="mx-auto max-w-3xl px-8">
        <NotFoundView />
      </main>
    );
  }
  // Review C-46: a suspended org keeps its reads only, so write actions hide as for a role without them.
  const suspended = membership.org.status === "suspended";
  const scope: OrgScope = { org: membership.org, role: membership.role, can: (action) => orgCan(membership.role, action) && (!suspended || ORG_READ_ACTIONS.has(action)), modules: me.data?.modules ?? {} };
  return (
    <OrgContext.Provider value={scope}>
      {membership.org.status === "suspended" && <SuspendedBanner />}
      {children}
    </OrgContext.Provider>
  );
}

/** F19: a suspended org is read-only; every change answers 409 org_suspended. */
function SuspendedBanner() {
  const t = useTranslations("orgs");
  return (
    <p role="status" className="border-b border-border bg-[var(--status-error)] px-4 py-2 text-center text-background" data-testid="org-suspended">
      {t("suspended")}
    </p>
  );
}

/** The org of the route, or null outside an org route (a share page, the account page). */
export function useOrgScope(): OrgScope | null {
  return useContext(OrgContext);
}

export function useOrg(): OrgScope {
  const scope = useContext(OrgContext);
  if (!scope) throw new Error("useOrg outside an org route");
  return scope;
}
