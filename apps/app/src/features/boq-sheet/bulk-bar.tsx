"use client";

import { useMemo, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { SearchPicker } from "@/features/questions/search-picker";
import type { CodeLists } from "./edits";

/**
 * The ticked lines' actions (F06 §6 "Bulk"), floating over the sheet's foot: move them to a code of the Group-by
 * system, exclude them, restore their edits, and any module's action (`sheet.selectionActions`, P36). The full sheet
 * and the server-grouped sheet (review E-30b) share it.
 */
export function BulkBar({ count, lists, system, systemName, onMove, onExclude, onRestore, onClear, actions }: { count: number; lists: CodeLists; system: string | null; systemName: string; onMove: (code: string) => void; onExclude: () => void; onRestore: () => void; onClear: () => void; actions?: ReactNode }) {
  const t = useTranslations("boqs.edits");
  const list = system ? lists.get(system) : undefined;
  const items = useMemo(() => (list ? [...list.values()].map((c) => ({ value: c.code, label: c.code, hint: c.title })) : []), [list]);
  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-border bg-background px-3 py-2 shadow-lg" role="region" aria-label={t("bulkLabel")} data-testid="sheet-bulk-bar">
      <span className="tabular-nums">{t("selected", { count })}</span>
      {list && <SearchPicker items={items} value={undefined} onPick={onMove} label={t("moveTo", { system: systemName })} placeholder={t("moveTo", { system: systemName })} empty={t("noCode")} className="min-w-64" data-testid="bulk-move" />}
      <Button variant="outline" onClick={onExclude} data-testid="bulk-exclude">
        {t("exclude")}
      </Button>
      <Button variant="outline" onClick={onRestore} data-testid="bulk-restore">
        {t("restoreEdits")}
      </Button>
      {/* Module actions on the ticked lines (`sheet.selectionActions`, P36). */}
      {actions}
      <Button variant="ghost" onClick={onClear}>
        {t("clearSelection")}
      </Button>
    </div>
  );
}

