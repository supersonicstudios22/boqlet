"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { PanelHeading } from "@/components/ui/panel";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import type { GroupRow } from "./model";

/**
 * The sheet's outline (P64, the brief's "Outline panel"): the top-level groups of the active grouping, each a jump to
 * its place in the table, the one in view on the accent tint; the Sources panel under it. 240 px beside the table on
 * wide screens; collapsed it is a strip with its toggle, and opened on a narrower screen it lies over the table.
 */
export function OutlinePanel({
  heading,
  groups,
  nameOf,
  inView,
  onJump,
  open,
  onToggle,
  overlay,
  sources,
}: {
  /** The grouping's name ("ACME cost codes"), or null without grouping. */
  heading: string | null;
  groups: readonly GroupRow[];
  /** A group's name in words (the sheet names its built-in sections). */
  nameOf: (group: GroupRow) => string;
  inView: string | null;
  onJump: (groupId: string) => void;
  open: boolean;
  onToggle: () => void;
  /** Over the table (a narrower screen) rather than beside it. */
  overlay: boolean;
  sources: ReactNode;
}) {
  const t = useTranslations("boqs.sheet.outline");
  const toggle = (
    <IconButton
      label={open ? t("hide") : t("show")}
      icon={open ? <PanelLeftClose aria-hidden /> : <PanelLeftOpen aria-hidden />}
      onClick={onToggle}
      aria-expanded={open}
      aria-controls="sheet-outline"
      side="right"
      className="size-6"
      data-testid="outline-toggle"
    />
  );
  if (!open)
    return (
      <div className="flex w-8 shrink-0 flex-col items-center border-r border-border bg-panel py-1.5">
        {toggle}
      </div>
    );
  return (
    <aside
      id="sheet-outline"
      aria-label={t("label")}
      className={cn("flex w-panel-outline shrink-0 flex-col border-r border-border bg-panel", overlay && "absolute inset-y-0 left-0 z-30 shadow-menu")}
      data-testid="sheet-outline"
    >
      <PanelHeading as="h2" end={toggle}>
        {heading ? t("title", { name: heading }) : t("titleNone")}
      </PanelHeading>
      <nav aria-label={t("groups")} className="min-h-0 flex-1 overflow-y-auto py-1">
        {groups.length === 0 ? (
          <p className="px-3 py-1.5 text-muted-foreground">{t("none")}</p>
        ) : (
          <ul>
            {groups.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => onJump(g.id)}
                  aria-current={inView === g.id ? "location" : undefined}
                  className={cn(
                    "flex h-7 w-full min-w-0 items-center gap-2 px-3 text-left text-ui hover:bg-hover",
                    inView === g.id ? "bg-accent-tint text-foreground-strong" : "text-foreground",
                  )}
                  data-testid="outline-group"
                  data-group={g.id}
                >
                  {g.title !== null && !g.builtIn ? (
                    <>
                      <span className="shrink-0 font-mono text-data text-muted-foreground">{g.code}</span>
                      <span className="min-w-0 flex-1 truncate">{g.title}</span>
                    </>
                  ) : (
                    <span className="min-w-0 flex-1 truncate">{nameOf(g)}</span>
                  )}
                  <span className="shrink-0 font-mono text-data text-muted-foreground tabular-nums">{g.lineCount}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </nav>
      <div className="max-h-[55%] shrink-0 overflow-y-auto border-t border-border">{sources}</div>
    </aside>
  );
}
