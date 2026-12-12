import type { HTMLAttributes, ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadingMark } from "@/components/shell/logo";
import { cn } from "@/lib/utils";

/**
 * A screen's or a panel's loading state (screens.md; TF-017): a few grey lines in the shape of what comes, led by the
 * logo's loading mark turning (P69), so a wait shows the brand's loader and not only grey bars.
 */
export function LoadingLines({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)} aria-busy="true" data-testid="loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="flex items-center gap-2">
          {i === 0 ? <LoadingMark decorative className="size-4" /> : <span aria-hidden className="size-4 shrink-0" />}
          <Skeleton className={cn("h-4", i === lines - 1 ? "w-2/3" : "flex-1")} />
        </div>
      ))}
    </div>
  );
}

/**
 * A wait that is told in words ("Loading lines…", "Reading names…"): the loading mark before the text, muted, as a
 * live status (P71). Every wait shows the mark; a bare "Loading…" line does not. `as="span"` for a wait inside a
 * line of text or a toolbar. Other attributes (`data-testid`, `data-state`) pass through.
 */
export function LoadingText({
  as: Tag = "p",
  children,
  className,
  ...rest
}: { as?: "p" | "span"; children: ReactNode; className?: string } & Omit<HTMLAttributes<HTMLElement>, "children" | "className">) {
  return (
    <Tag
      role="status"
      aria-busy="true"
      {...rest}
      className={cn(Tag === "p" ? "flex" : "inline-flex", "items-center gap-2 text-muted-foreground", className)}
    >
      <LoadingMark decorative className="size-4" />
      <span>{children}</span>
    </Tag>
  );
}
