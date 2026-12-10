import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Every status tag's look, in one map (review C-54, design-guidelines): one meaning per style, so "blocking" never
 * looks like "confirmed".
 * - `blocking`: needs an answer before the work can go on: attention fill, ink text;
 * - `working`: in progress, can still change: ink outline;
 * - `confirmed`: final: filled ink;
 * - `attention`: worth a look (answered after the run, a changed input): attention outline;
 * - `error`: broken (a term that is gone, a failed version): error outline;
 * - `quiet`: information only (not blocking, suggested, archived, promoted): muted outline.
 */
export const STATUS_TAG = {
  blocking: "border-transparent bg-attention text-on-fill",
  working: "border-foreground text-foreground",
  confirmed: "border-foreground bg-foreground text-background",
  attention: "border-[var(--status-attention)] text-foreground",
  error: "border-[var(--status-error)] text-error",
  quiet: "border-muted-foreground text-muted-foreground",
} as const;

export type StatusKind = keyof typeof STATUS_TAG;

export function StatusTag({ kind, children, className, ...rest }: { kind: StatusKind; children: ReactNode; className?: string; "data-testid"?: string }) {
  return (
    <span className={cn(CHIP, "border", STATUS_TAG[kind], className)} data-status-kind={kind} {...rest}>
      {children}
    </span>
  );
}

/** A chip's type (P64): mono 11 px uppercase, 3 px corners, in the signed-in app; the caps label on public pages. */
export const CHIP =
  "label-caps inline-block rounded-[var(--radius)] px-1 technical:font-mono technical:text-[11px] technical:leading-4 technical:font-medium technical:tracking-[0.04em] technical:uppercase";

/**
 * The state of the version you are in, next to the title in the top bar (`A · Working`, P64): on the accent tint,
 * since it marks where you are. Only there; other states keep their `StatusTag`.
 */
export function StateChip({ children, className, ...rest }: { children: ReactNode; className?: string; "data-testid"?: string }) {
  return (
    <span className={cn(CHIP, "bg-accent-tint px-1.5 py-px whitespace-nowrap text-accent-text", className)} {...rest}>
      {children}
    </span>
  );
}
