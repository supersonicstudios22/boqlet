"use client";

import { noticeRowClass } from "@/components/ui/notice";
import { useTranslations } from "next-intl";
import type { RunWarning } from "@/api/hooks/sheet";
import { useEngineMessage, withSystemName } from "@/i18n/engine-message";

/**
 * The open list of the run's warnings (F06 §8), each with its affected elements: a notice row above the table. The
 * outline's Sources panel has its toggle ("Warnings 1", P64).
 */
export function WarningsList({ warnings, systemNames }: { warnings: readonly RunWarning[]; systemNames?: ReadonlyMap<string, string> }) {
  const t = useTranslations("boqs.warnings");
  const message = useEngineMessage();
  return (
    <ul id="sheet-warnings" className={noticeRowClass("warning", "max-h-48 shrink-0 overflow-y-auto")} aria-label={t("title", { count: warnings.length })} data-testid="warnings-list">
      {warnings.map((w, i) => {
        // The classification by its name, not its id (TF-110).
        const shown = message(systemNames ? withSystemName(w, systemNames) : w);
        return (
          <li key={`${w.code}-${i}`} className="flex gap-3">
            <span className="flex-1" data-testid="warning-message" data-message={shown.source}>{shown.text}</span>
            {w.guids?.length ? <span className="text-muted-foreground tabular-nums">{t("elements", { count: w.guids.length })}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
