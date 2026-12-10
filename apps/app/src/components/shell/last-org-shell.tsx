"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { useMe } from "@/api/hooks/me";
import { PageLoading } from "@/components/page-loading";
import { lastOrg, OrgProvider } from "@/features/orgs/org-context";
import { ShellFrame } from "./shell-frame";

const noSubscription = () => () => {};

/**
 * Pages outside `/{org}` that belong to the person (account, notifications) inside the app's chrome (review C-48):
 * the org last opened (or the first one), so the left navigation and the top bar stay. Someone in no org gets the
 * page alone, still in a `<main>`.
 */
export function LastOrgShell({ children }: { children: ReactNode }) {
  const me = useMe();
  // The browser's remembered org (localStorage); none while rendering on the server.
  const remembered = useSyncExternalStore(noSubscription, lastOrg, () => null);
  const memberships = me.data?.memberships ?? [];
  const slug = memberships.find((m) => m.org.slug === remembered)?.org.slug ?? memberships[0]?.org.slug;
  if (me.isPending) return <PageLoading />;
  if (!slug) {
    return (
      <main id="main" className="mx-auto max-w-3xl px-6 py-8">
        {children}
      </main>
    );
  }
  return (
    <OrgProvider slug={slug}>
      <ShellFrame org={slug}>{children}</ShellFrame>
    </OrgProvider>
  );
}
