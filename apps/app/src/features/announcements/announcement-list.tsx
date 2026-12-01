"use client";

import Link from "next/link";
import { XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useDismissAnnouncement, type Announcement } from "@/api/hooks/support";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The level shows as the left edge: information plain, a warning in the attention colour, critical in the error colour. */
const EDGE: Record<Announcement["level"], string> = {
  info: "border-l-foreground",
  warning: "border-l-[var(--status-attention)]",
  critical: "border-l-[var(--status-error)]",
};

/** Review D-57: each announcement with its level, its text, its link and a dismiss button (per person, every device). */
export function AnnouncementList({ announcements }: { announcements: Announcement[] }) {
  const t = useTranslations("shell.announcements");
  const dismiss = useDismissAnnouncement();
  return (
    <section aria-label={t("label")} className="mb-6 flex flex-col gap-2" data-testid="announcements">
      {announcements.map((a) => (
        <div
          key={a.id}
          role={a.level === "critical" ? "alert" : "status"}
          className={cn("flex items-start gap-3 rounded-[var(--radius)] border border-l-4 border-border bg-muted px-3 py-2", EDGE[a.level])}
          data-testid="announcement"
          data-level={a.level}
        >
          <p className="min-w-0 flex-1 break-words">
            <span className="label-caps mr-2 text-muted-foreground">{t(`levels.${a.level}`)}</span>
            {a.text}
            {a.link && (
              <>
                {" "}
                {a.link.startsWith("/") ? (
                  <Link className="text-link underline" href={a.link}>
                    {t("more")}
                  </Link>
                ) : (
                  <a className="text-link underline" href={a.link} target="_blank" rel="noopener noreferrer">
                    {t("more")}
                  </a>
                )}
              </>
            )}
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("dismiss")}
            title={t("dismiss")}
            onClick={() => dismiss.mutate(a.id)}
            data-testid="announcement-dismiss"
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      ))}
    </section>
  );
}
