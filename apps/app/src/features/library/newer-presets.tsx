"use client";

import { noticeRowClass } from "@/components/ui/notice";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { Button } from "@/components/ui/button";

export type PresetInputInfo = Schemas["PresetInputInfo"];

/** The preset inputs (or project defaults) that have a newer published version or whose preset is archived (review A-44). */
export const presetNotices = (list: PresetInputInfo[] | undefined) => (list ?? []).filter((p) => p.archived || (p.newerVersionAvailable ?? null) !== null);

type Ids = { ruleSetVersionId?: string | null; classificationVersionIds?: string[]; dictionaryVersionIds?: string[]; federationVersionId?: string | null; resolutionVersionId?: string | null };

/**
 * The change that gives one input its preset's latest version: only the field that holds it, as a Setup or
 * project-settings edit would (BR-07: nothing moves until someone asks).
 */
export function newerPatch(ids: Ids, info: PresetInputInfo): Partial<Ids> {
  const latest = info.latestVersionId;
  if (!latest) return {};
  const swap = (list: string[] | undefined) => [...new Set((list ?? []).map((id) => (id === info.versionId ? latest : id)))];
  switch (info.kind) {
    case "rule_set":
      return { ruleSetVersionId: latest };
    case "classification":
      return { classificationVersionIds: swap(ids.classificationVersionIds) };
    case "dictionary":
      return { dictionaryVersionIds: swap(ids.dictionaryVersionIds) };
    case "federation":
      return { federationVersionId: latest };
    case "resolution":
      return { resolutionVersionId: latest };
  }
}

/**
 * Review A-44 (DEC-44): "v2 available" per preset, with "Use version n" for someone who may change the inputs,
 * and a warning on an archived preset (it keeps working; choose another). `compact` (the BoQ header, review E-36,
 * N-42): two or more notices take one line, their count and a "Review" disclosure that opens the list.
 */
export function NewerPresets({
  list,
  ids,
  editable,
  pending,
  onUse,
  testId,
  compact = false,
}: {
  list: PresetInputInfo[] | undefined;
  ids: Ids;
  editable: boolean;
  pending?: boolean;
  onUse: (patch: Partial<Ids>) => void;
  testId: string;
  compact?: boolean;
}) {
  const t = useTranslations("library.newer");
  const rows = presetNotices(list);
  if (!rows.length) return null;
  const folded = compact && rows.length > 1;
  const items = (
    <ul className={folded ? "flex flex-col gap-1 pt-1" : "flex flex-col gap-1"} data-testid={`${testId}-list`}>
      {rows.map((p) => (
        <li key={p.versionId} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`${testId}-row`} data-preset={p.presetId}>
          {p.archived ? (
            <span>{t("archived", { name: p.name, kind: t(`kinds.${p.kind}`) })}</span>
          ) : (
            <>
              <span>{t("available", { name: p.name, kind: t(`kinds.${p.kind}`), newer: p.newerVersionAvailable ?? 0, current: p.number ?? 0 })}</span>
              {editable && p.latestVersionId && (
                <Button variant="outline" size="sm" disabled={pending} onClick={() => onUse(newerPatch(ids, p))} data-testid={`${testId}-use`}>
                  {t("use", { n: p.newerVersionAvailable ?? 0 })}
                </Button>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  );
  // The status role is the wrapper's: on the list itself it replaced the list's own role and left its items without a
  // list (axe `listitem`, QA BUG-125).
  if (!folded)
    return (
      <div className={noticeRowClass("warning")} role="status" data-testid={testId}>
        {items}
      </div>
    );
  return (
    <details className={noticeRowClass("warning", "block")} role="status" data-testid={testId}>
      <summary className="cursor-pointer text-warning" data-testid={`${testId}-summary`}>
        {t("summary", { count: rows.length })} <span className="text-link">{t("review")}</span>
      </summary>
      {items}
    </details>
  );
}
