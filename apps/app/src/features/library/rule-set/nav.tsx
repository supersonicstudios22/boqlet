"use client";

/**
 * Navigation inside the editor (tabs, "Used by" links, jumps). These are spans with a button or tab
 * role, not buttons: read-only users get the editor inside a `ReadOnlyRegion`, which disables
 * every button in it, and they must still be able to move around (the PoC did the same for the
 * item sentences).
 */
import { Tooltip } from "@/components/ui/tooltip";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CHIP } from "@/components/ui/status-tag";
import { segmentClass, tabClass, tabRowClass } from "@/components/nav-styles";

const onKey = (run: () => void) => (e: KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    run();
  }
};

/** A link-looking control that keeps working in a read-only region. */
export function NavLink({ onClick, children, hint, className, ...rest }: { onClick: () => void; children: ReactNode; hint?: string; className?: string; "data-testid"?: string }) {
  return (
    <Tooltip content={hint}>
      <span role="button" tabIndex={0} className={cn("cursor-pointer text-link hover:underline", className)} onClick={onClick} onKeyDown={onKey(onClick)} {...rest}>
        {children}
      </span>
    </Tooltip>
  );
}

/** A row of tabs. */
export function TabBar<T extends string>({ tabs, value, onChange, label, quiet }: {
  /** `hint`: what the tab's word means, as a tooltip on the (focusable) tab (review C-58b, the glossary). */
  tabs: { id: T; label: ReactNode; testId?: string; hint?: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  /** The smaller, second-level look (Advanced's sub-tabs). */
  quiet?: boolean;
}) {
  return (
    <div role="tablist" aria-label={label} className={quiet ? "flex flex-wrap gap-1" : tabRowClass}>
      {tabs.map((tab) => {
        const on = tab.id === value;
        return (
          <Tooltip key={tab.id} content={tab.hint}>
          <span
            role="tab"
            tabIndex={on ? 0 : -1}
            aria-selected={on}
            data-testid={tab.testId}
            className={quiet ? segmentClass(on, "inline-flex h-control cursor-pointer items-center px-2 text-ui select-none") : tabClass(on, "cursor-pointer select-none")}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => {
              const i = tabs.findIndex((x) => x.id === value);
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                onChange(tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]!.id);
              } else onKey(() => onChange(tab.id))(e);
            }}
          >
            {tab.label}
          </span>
          </Tooltip>
        );
      })}
    </div>
  );
}

/** A small status tag (inherited, changed here, your answer…). */
export function Tag({ children, tone = "quiet" }: { children: ReactNode; tone?: "quiet" | "changed" | "removed" }) {
  return (
    <span
      className={cn(
        CHIP,
        "border",
        tone === "changed" ? "border-change text-change" : tone === "removed" ? "border-error text-error" : "border-border text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}
