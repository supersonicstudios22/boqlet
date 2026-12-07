"use client";

import { useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useMarkAllRead, useMarkRead, useNotificationPages } from "@/api/hooks/notifications";
import { LastOrgShell } from "@/components/shell/last-org-shell";
import { Button } from "@/components/ui/button";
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

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6" data-testid="notifications-page">
      <div className="flex flex-wrap items-center gap-4">
        {/* BUG-097: below `sm` the heading has a line of its own, so it isn't squeezed into breaking mid-word. */}
        <h1 className="text-title basis-full sm:flex-1 sm:basis-0">{t("title")}</h1>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} data-testid="notifications-unread-only" />
          {t("unreadOnly")}
        </label>
        <Button variant="outline" disabled={unread === 0 || markAll.isPending} reason={unread === 0 && t("nothingUnread")} onClick={() => markAll.mutate()} data-testid="notifications-page-read-all">
          {t("markAllRead")}
        </Button>
      </div>
      {pages.isError && (
        <InlineError error={pages.error} onRetry={() => pages.refetch()} />
      )}
      {pages.isPending && <LoadingLines />}
      {pages.data && items.length === 0 && <p className="text-muted-foreground">{t("empty")}</p>}
      <ul className="flex flex-col divide-y divide-border border-y border-border">
        {items.map((n) => (
          <li key={n.id} className="flex items-start gap-3 py-3" data-testid="notification-row" data-read={n.readAt ? "true" : "false"}>
            <span className={cn("mt-2 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-foreground")} aria-hidden />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Link href={n.url} className={cn("[overflow-wrap:anywhere] hover:underline", !n.readAt && "font-semibold")} onClick={() => !n.readAt && markRead.mutate(n.id)}>
                {text(n)}
              </Link>
              <span className="text-muted-foreground" data-testid="notification-meta">
                {/* Review C-49 (G-009): which project, as the bell shows it. */}
                {projectPrefix(n)}
                {format.dateTime(new Date(n.createdAt), { dateStyle: "medium", timeStyle: "short" })}
              </span>
            </div>
            {!n.readAt && (
              <button className="shrink-0 text-link hover:underline" onClick={() => markRead.mutate(n.id)} data-testid="notification-mark-read">
                {t("markRead")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {pages.hasNextPage && (
        <Button variant="outline" className="self-start" onClick={() => void pages.fetchNextPage()} disabled={pages.isFetchingNextPage}>
          {t("more")}
        </Button>
      )}
    </div>
  );
}
