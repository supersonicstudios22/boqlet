"use client";

import { Tooltip } from "@/components/ui/tooltip";
import Link from "next/link";
import { Info, TriangleAlert, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { PanelHeading } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import type { SheetLine } from "./edits";
import { countsBySource, type Source } from "./model";

/** The "not in the models" paragraph (P15, BR-12): the notice, the empty sheet and the "Add line" help say the same. */
export function NotInModelsText({ className }: { className?: string }) {
  const t = useTranslations("boqs.notInModels");
  return <p className={className}>{t("text")}</p>;
}

/**
 * F06 §12, P64: the outline's Sources panel. The app measures only what the models contain, and says so on every
 * sheet: the panel counts the lines by source, each count a filter on the table (pressed while it filters), then the
 * optional questions (a link to them) and the run's warnings (a toggle for their list). Its info button shows or hides
 * the "not in the models" paragraph, under the heading; the collapse is the user's server-side preference
 * (`GET /me` preferences, F06-AC8, Q55).
 */
export function SourcesPanel({
  lines,
  collapsed,
  onCollapsedChange,
  filter,
  onFilter,
  optional = 0,
  questionsHref,
  warnings = 0,
  warningsOpen = false,
  onWarnings,
}: {
  lines: readonly SheetLine[];
  /** The user's saved preference: the same in every browser. */
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  /** The source the table is filtered to, if any. */
  filter?: string;
  onFilter?: (source: Source | null) => void;
  optional?: number;
  questionsHref?: string;
  warnings?: number;
  warningsOpen?: boolean;
  onWarnings?: () => void;
}) {
  const t = useTranslations("boqs.notInModels");
  const ts = useTranslations("boqs.sheet.sources");
  const counts = countsBySource(lines);
  const row = "flex h-7 w-full min-w-0 items-center gap-2 px-3 text-left text-ui";
  return (
    <section aria-labelledby="sheet-sources-title" data-testid="not-in-models" data-collapsed={collapsed ? "true" : "false"}>
      <PanelHeading
        as="h3"
        id="sheet-sources-title"
        end={
          // The save updates the cached preference at once (useUpdatePreferences), so the toggle shows immediately.
          <Tooltip content={collapsed ? t("expand") : t("collapse")}>
            <button
              type="button"
              className="grid size-6 place-items-center rounded-[var(--radius)] text-faint hover:bg-hover hover:text-foreground"
              aria-expanded={!collapsed}
              aria-controls="not-in-models-text"
              onClick={() => onCollapsedChange(!collapsed)}
              data-testid="not-in-models-toggle"
            >
              <Info className="size-3.5" aria-hidden />
              <span className="sr-only">{collapsed ? t("expand") : t("collapse")}</span>
            </button>
          </Tooltip>
        }
      >
        {t("sources")}
      </PanelHeading>
      {!collapsed && <NotInModelsPanel onCollapse={() => onCollapsedChange(true)} />}
      <p className="sr-only" data-testid="source-counts" data-measured={counts.measured} data-derived={counts.derived} data-manual={counts.manual} data-flagged={counts.flagged}>
        {t("counts", counts)}
      </p>
      <ul className="py-1">
        {(["measured", "derived", "manual", "flagged"] as const).map((source) => (
          <li key={source}>
            <button
              type="button"
              aria-pressed={filter === source}
              onClick={() => onFilter?.(filter === source ? null : source)}
              disabled={!onFilter}
              className={cn(row, "hover:bg-hover disabled:hover:bg-transparent", filter === source && "bg-accent-tint text-foreground-strong", source === "flagged" && counts.flagged > 0 && "text-warning")}
              data-testid={`source-filter-${source}`}
            >
              {source === "flagged" && counts.flagged > 0 && <TriangleAlert aria-hidden className="size-3.5 shrink-0" />}
              <span className="min-w-0 flex-1 truncate">{ts(source)}</span>
              <span className="font-mono text-data tabular-nums">{counts[source]}</span>
            </button>
          </li>
        ))}
        {optional > 0 && questionsHref && (
          <li>
            <Link href={questionsHref} className={cn(row, "text-link hover:bg-hover")} data-testid="sources-optional">
              <span className="min-w-0 flex-1 truncate">{t("optional")}</span>
              <span className="font-mono text-data tabular-nums">{optional}</span>
            </Link>
          </li>
        )}
        {warnings > 0 && onWarnings && (
          <li>
            <button type="button" className={cn(row, "text-warning hover:bg-hover")} aria-expanded={warningsOpen} aria-controls="sheet-warnings" onClick={onWarnings} data-testid="warnings-bar">
              <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t("warnings")}</span>
              <span className="font-mono text-data tabular-nums">{warnings}</span>
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

/** The paragraph itself, under the bar while the notice is open. */
export function NotInModelsPanel({ onCollapse }: { onCollapse: () => void }) {
  const t = useTranslations("boqs.notInModels");
  return (
    <div id="not-in-models-text" className="flex items-start gap-2 border-b border-divider px-3 py-2" data-testid="not-in-models-text">
      <NotInModelsText className="min-w-0 flex-1 text-ui text-muted-foreground" />
      <Tooltip content={t("collapse")}><button type="button" className="shrink-0 text-muted-foreground hover:text-foreground" aria-label={t("collapse")} onClick={onCollapse} data-testid="not-in-models-hide">
        <X className="size-3.5" aria-hidden />
      </button></Tooltip>
    </div>
  );
}
