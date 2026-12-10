"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A folded panel (P64): what is set once ("About this list", "More options") stays shut under a one-line
 * heading with a chevron; open, its sections show under a rule. A native <details>, so it opens for people
 * who may only view (a read-only editor disables form controls, not this).
 */
export function Fold({ summary, extra, children, className, ...rest }: {
  summary: ReactNode;
  /** Muted text after the summary on the same line (what is set, in short). */
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <details className={cn("group border border-border bg-panel", className)} {...rest}>
      <summary className="flex min-h-row cursor-pointer list-none items-center gap-2 px-3 py-1.5 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 text-faint transition-transform group-open:rotate-90" aria-hidden />
        <span className="font-medium text-foreground-strong">{summary}</span>
        {extra && <span className="min-w-0 truncate text-muted-foreground">{extra}</span>}
      </summary>
      <div className="flex flex-col gap-3 border-t border-divider p-3">{children}</div>
    </details>
  );
}
