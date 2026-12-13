"use client";

import Link from "next/link";
import { noticeRowClass } from "@/components/ui/notice";
import { useTranslations } from "next-intl";
import type { RunWarning } from "@/api/hooks/sheet";
import { useEngineMessage, withSystemName } from "@/i18n/engine-message";

/**
 * The open list of the run's warnings (F06 §8), each with its affected elements: a notice row above the table. The
 * outline's Sources panel has its toggle ("Warnings 1", P64). A warning about elements shows them in 3D; a blank in an
 * item text links to that code's item text in the item list (ease-of-use plan §6).
 */
export function WarningsList({
  warnings,
  systemNames,
  showIn3d,
  itemTextHref,
}: {
  warnings: readonly RunWarning[];
  systemNames?: ReadonlyMap<string, string>;
  /** The Viewer on these elements; absent when the run has no model. */
  showIn3d?: (guids: readonly string[]) => string;
  /** The item text of the code an `item_text_blank` warning is about, in the Library. */
  itemTextHref?: (warning: RunWarning) => string | undefined;
}) {
  const t = useTranslations("boqs.warnings");
  const message = useEngineMessage();
  return (
    <ul id="sheet-warnings" className={noticeRowClass("warning", "max-h-48 shrink-0 overflow-y-auto")} aria-label={t("title", { count: warnings.length })} data-testid="warnings-list">
      {warnings.map((w, i) => {
        // The classification by its name, not its id (TF-110).
        const shown = message(systemNames ? withSystemName(w, systemNames) : w);
        const itemText = w.code === "item_text_blank" ? itemTextHref?.(w) : undefined;
        return (
          <li key={`${w.code}-${i}`} className="flex flex-wrap gap-x-3">
            <span className="flex-1" data-testid="warning-message" data-message={shown.source}>{shown.text}</span>
            {itemText && (
              <Link href={itemText} className="text-link hover:underline" data-testid="warning-item-text">
                {t("itemText")}
              </Link>
            )}
            {w.guids?.length ? <span className="text-muted-foreground tabular-nums">{t("elements", { count: w.guids.length })}</span> : null}
            {w.guids?.length && showIn3d ? (
              <Link href={showIn3d(w.guids)} className="text-link hover:underline" data-testid="warning-show-in-3d">
                {t("showIn3d")}
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
