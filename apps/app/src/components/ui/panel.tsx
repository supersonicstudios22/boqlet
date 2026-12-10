import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/*
 * Panels of the Technical direction (P64, design.md "Components"): flat areas on the panel colour, separated by
 * 1 px rules, no radius and no shadow. Depth comes from the panel and background colours.
 */

/** A panel's heading: 11 px uppercase muted, 8 × 12 px, a rule below; anything after the title sits on the right. */
export function PanelHeading({ children, end, as: As = "h2", className, id }: { children: ReactNode; end?: ReactNode; as?: "h2" | "h3" | "div"; className?: string; id?: string }) {
  return (
    <div className={cn("panel-heading", className)}>
      <As id={id} className="min-w-0 flex-1 truncate font-medium">
        {children}
      </As>
      {end && <div className="flex shrink-0 items-center gap-2 tracking-normal normal-case">{end}</div>}
    </div>
  );
}

/** A section of a page as a panel: an optional heading and its body. `flush` drops the body's padding (tables, lists). */
export function Panel({
  title,
  end,
  children,
  flush = false,
  className,
  bodyClassName,
  "aria-labelledby": labelledBy,
  ...rest
}: {
  title?: ReactNode;
  end?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  "aria-labelledby"?: string;
  "data-testid"?: string;
}) {
  return (
    <section className={cn("border border-border bg-panel", className)} aria-labelledby={labelledBy} {...rest}>
      {title !== undefined && <PanelHeading end={end}>{title}</PanelHeading>}
      <div className={cn(!flush && "px-3 py-3", bodyClassName)}>{children}</div>
    </section>
  );
}

/** Label muted on the left, value on the right, a divider below; `mono` for codes and numbers. */
export function KeyValue({ label, children, mono = false, className }: { label: ReactNode; children: ReactNode; mono?: boolean; className?: string }) {
  return (
    <div className={cn("flex min-h-7 items-baseline justify-between gap-4 border-b border-divider px-3 py-1.5", className)}>
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 text-right break-words text-foreground-strong", mono && "data")}>{children}</dd>
    </div>
  );
}

export function KeyValueList({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("flex flex-col", className)}>{children}</dl>;
}

/** An empty panel: one line of muted text and at most one action, inside the panel it belongs to. */
export function EmptyState({ children, action, className, ...rest }: { children: ReactNode; action?: ReactNode; className?: string; "data-testid"?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 text-muted-foreground", className)} {...rest}>
      <p>{children}</p>
      {action}
    </div>
  );
}
