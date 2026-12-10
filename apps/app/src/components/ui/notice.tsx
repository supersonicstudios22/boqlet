"use client";

import type { ReactNode } from "react";
import { TriangleAlert, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * A notice row with more than a line of text (a summary with its buttons, a list that opens): full width under the
 * tab row, on the panel colour, with a 2 px bar on the left in the tone's colour (P64). Keep its first line one line.
 */
export function noticeRowClass(tone: "info" | "warning" | "error" = "info", className?: string) {
  return cn(
    "flex flex-col gap-1 border-b border-border bg-panel px-3 py-1.5 text-ui lg:px-4",
    tone === "warning" ? "shadow-[inset_2px_0_0_var(--warning)]" : tone === "error" ? "shadow-[inset_2px_0_0_var(--status-error)]" : "shadow-[inset_2px_0_0_var(--border-strong)]",
    className,
  );
}

/**
 * A one-line notice (P64 "Notices are one line"): in the tab row's end, or as a dismissible row above the content,
 * never a block that pushes the page down. `warning` is in the warning colour with a mark (never colour alone);
 * `info` is muted. A long text is cut with its full text as the native title (design.md "Hints").
 */
export function Notice({
  tone = "info",
  children,
  action,
  onDismiss,
  row = false,
  className,
  ...rest
}: {
  tone?: "info" | "warning";
  children: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  /** A row of its own (above the content) instead of inline in a bar. */
  row?: boolean;
  className?: string;
  "data-testid"?: string;
  role?: "status" | "alert";
}) {
  const t = useTranslations("shell");
  return (
    <div
      role={rest.role ?? "status"}
      data-testid={rest["data-testid"]}
      className={cn(
        "flex min-w-0 items-center gap-2",
        row && "min-h-8 border-b border-border bg-panel px-3",
        tone === "warning" ? "text-warning" : "text-muted-foreground",
        className,
      )}
    >
      {tone === "warning" && <TriangleAlert aria-hidden className="size-3.5 shrink-0" />}
      <span className="min-w-0 truncate">{children}</span>
      {action && <span className="shrink-0">{action}</span>}
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={t("dismiss")} className="ml-auto grid size-6 shrink-0 place-items-center rounded-[var(--radius)] text-faint hover:bg-hover hover:text-foreground">
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  );
}
