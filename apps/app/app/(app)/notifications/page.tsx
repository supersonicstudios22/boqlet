"use client";

import { useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useMarkAllRead, useMarkRead, useNotificationPages } from "@/api/hooks/notifications";
import { LastOrgShell } from "@/components/shell/last-org-shell";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/ui/panel";
import { PageActions, PageTitle } from "@/components/shell/page-chrome";
import { projectPrefix } from "@/features/notifications/notification-project";
import { useNotificationText } from "@/features/notifications/use-notification-text";
import { cn } from "@/lib/utils";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { usePageTitle } from "@/lib/page-title";

/** S26 inside the app's chrome, with its main landmark (review C-48, N-26). */
export default function NotificationsRoute() {
  return (
    <LastOrgShell>
      <NotificationsPage />
    </LastOrgShell>
  );
}

/** S26: every notification, newest first; unread only on request; mark one or all read (F13). */
function NotificationsPage() {
  const t = useTranslations("notifications");
  usePageTitle(2, t("title"));
  const format = useFormatter();
  const text = useNotificationText();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const pages = useNotificationPages(unreadOnly);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const items = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = pages.data?.pages[0]?.unreadCount ?? 0;

  // P64: the title in the top bar and "Mark all read" its one (secondary) action; "Unread only" filters the list, so it
  // stays above it as the toolbar row; the list is a table-like panel.
  return (
    <div className="flex max-w-4xl flex-col gap-3" data-testid="notifications-page">
      <PageTitle>{t("title")}</PageTitle>
      <PageActions>
        <Button variant="outline" disabled={unread === 0 || markAll.isPending} reason={unread === 0 && t("nothingUnread")} onClick={() => markAll.mutate()} data-testid="notifications-page-read-all">
          {t("markAllRead")}
        </Button>
      </PageActions>
      <label className="flex items-center gap-2 self-start">
        <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} data-testid="notifications-unread-only" />
        {t("unreadOnly")}
      </label>
      {pages.isError && <InlineError error={pages.error} onRetry={() => pages.refetch()} />}
      {pages.isPending && <LoadingLines />}
      {pages.data && (
        <Panel flush>
          {items.length === 0 && <EmptyState>{t("empty")}</EmptyState>}
          <ul className="flex flex-col divide-y divide-divider">
            {items.map((n) => (
              <li key={n.id} className="flex min-h-[30px] items-start gap-3 px-3 py-1.5 hover:bg-hover" data-testid="notification-row" data-read={n.readAt ? "true" : "false"}>
                <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-foreground-strong")} aria-hidden />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Link href={n.url} className={cn("[overflow-wrap:anywhere] hover:underline", n.readAt ? "text-foreground" : "font-semibold text-foreground-strong")} onClick={() => !n.readAt && markRead.mutate(n.id)}>
                    {text(n)}
                  </Link>
                  <span className="text-muted-foreground" data-testid="notification-meta">
                    {/* Review C-49 (G-009): which project, as the bell shows it. */}
                    {projectPrefix(n)}
                    <span className="font-mono text-data">{format.dateTime(new Date(n.createdAt), { dateStyle: "medium", timeStyle: "short" })}</span>
                  </span>
                </div>
                {!n.readAt && (
                  <Button variant="ghost" size="sm" className="shrink-0" onClick={() => markRead.mutate(n.id)} data-testid="notification-mark-read">
                    {t("markRead")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {pages.hasNextPage && (
            <div className="border-t border-divider px-3 py-1.5">
              <Button variant="outline" size="sm" onClick={() => void pages.fetchNextPage()} disabled={pages.isFetchingNextPage}>
                {t("more")}
              </Button>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
