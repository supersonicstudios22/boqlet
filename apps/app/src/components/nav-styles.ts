import { cn } from "@/lib/utils";

/*
 * "You are here", one look everywhere (P55, P64, design.md "Actions and place"): the active tab has the page
 * background, a 2 px accent line on top and strong text; the active rail or nav item the accent tint and a 2 px
 * accent bar on the left; a toggle that is on is selected. The rest is muted and gets the hover tint.
 */

/**
 * A tab in the shell's tab row (32 px, `TabRow`) or a tab row inside a page. The row is a strip on the tab-bar
 * colour; the active tab takes the page background and the accent line on top. A count goes inside the label.
 */
export function tabClass(active: boolean, className?: string) {
  return cn(
    "relative inline-flex h-bar-tabs shrink-0 items-center gap-1.5 border-x border-transparent px-3 text-ui whitespace-nowrap transition-colors",
    "before:absolute before:inset-x-0 before:top-0 before:h-0.5",
    active
      ? "border-border bg-background font-medium text-foreground-strong before:bg-[var(--selection-bar)]"
      : "text-muted-foreground hover:bg-hover hover:text-foreground",
    className,
  );
}

/** A row of tabs (`tabClass`) on the tab-bar colour, with a rule below; scrolls sideways when it doesn't fit. */
export const tabRowClass = "flex h-bar-tabs min-w-0 items-stretch overflow-x-auto overflow-y-hidden border-b border-border bg-tabbar [scrollbar-width:none]";

/** An item of the side rail: a 16 px icon in a 34 px square (44 px on touch); its label when the rail is open. */
export function railItemClass(active: boolean, className?: string) {
  return cn(
    "relative flex h-[34px] min-w-[34px] items-center gap-3 rounded-[var(--radius)] px-[9px] text-ui whitespace-nowrap transition-colors pointer-coarse:h-11",
    "before:absolute before:inset-y-1 before:-left-2 before:w-0.5",
    "[&_svg]:size-4 [&_svg]:shrink-0",
    active
      ? "bg-selection font-medium text-foreground-strong before:bg-[var(--selection-bar)] [&_svg]:text-link"
      : "text-muted-foreground hover:bg-hover hover:text-foreground [&_svg]:text-faint hover:[&_svg]:text-foreground",
    className,
  );
}

/** An item of a vertical nav inside a page (settings sections, an editor's outline). */
export function navItemClass(active: boolean, className?: string) {
  return cn(
    "flex min-h-7 items-center border-l-2 px-3 py-1 text-ui transition-colors",
    active ? "border-[var(--selection-bar)] bg-selection font-medium text-foreground-strong" : "border-transparent text-muted-foreground hover:bg-hover hover:text-foreground",
    className,
  );
}

/** One option of a small toggle group or a chip that is on or off: on is selected, never primary. */
export function segmentClass(active: boolean, className?: string) {
  return cn(
    "rounded-[var(--radius)] border transition-colors",
    active ? "border-link bg-selection font-semibold text-link" : "border-border text-muted-foreground hover:bg-hover hover:text-foreground",
    className,
  );
}
