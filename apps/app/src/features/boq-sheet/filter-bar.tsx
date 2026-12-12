"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { ListFilter, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Run } from "@/api/hooks/boqs";
import { useDiff, useDiffLines } from "@/api/hooks/diffs";
import { useSceneIndexes } from "@/api/hooks/viewer";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { UNCLASSIFIED, type FilterContext, type SheetFilters } from "./model";
import { changedKeys, lineFacts, type ElementInfo, type FactLine } from "./shared-filter";
import { LoadingText } from "@/components/loading";

// The popover's fields load when it first opens (the BoQ page's bundle budget, DEC-197).
const FilterPanel = dynamic(() => import("./filter-panel").then((m) => m.FilterPanel), { ssr: false });

export type SetFilter = <K extends keyof SheetFilters>(key: K, value: SheetFilters[K] | "") => void;

/** What the filter popover offers: the values the run's lines have. */
export interface FilterOptions {
  storeys: readonly string[];
  families: readonly string[];
  models: readonly string[];
  codeSystem: string | null;
  groups: readonly { code: string; label: string }[];
  classes: readonly string[];
  types: readonly string[];
  materials: readonly string[];
  /** The class and type values wait for the models' scene index. */
  loadingFacts?: boolean;
}

/**
 * What the shared filters read besides the lines (review D-54): the scene indexes (classes and types), loaded when
 * the filter popover opens or a class or type filter is in force, and the change report's lines for "changed since".
 */
export function useFilterContext(run: Run | undefined, lines: readonly FactLine[], filters: SheetFilters, wanted: boolean) {
  const versionIds = useMemo(() => (run?.snapshotVersions?.models ?? []).map((m) => m.modelVersionId), [run]);
  const needFacts = wanted || !!filters.ifcClass || !!filters.typeName;
  const scenes = useSceneIndexes(versionIds, needFacts && versionIds.length > 0);
  const scenesIn = scenes.map((q) => (q.data ? 1 : 0)).join("");
  const scenesReady = scenes.length > 0 && scenes.every((q) => q.data);
  const elements = useMemo(() => {
    const out: Record<string, ElementInfo> = {};
    for (const q of scenes) for (const [g, e] of Object.entries(q.data?.elements ?? {})) out[g] ??= e;
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scene data never changes once in
  }, [scenesIn]);
  const facts = useMemo(() => (scenesReady ? lineFacts(lines, elements) : undefined), [scenesReady, lines, elements]);
  const diff = useDiff(run?.id, filters.changedSince?.runId);
  const diffLines = useDiffLines(filters.changedSince ? diff.data?.id : undefined);
  const changed = useMemo(() => (filters.changedSince && diffLines.data ? changedKeys(diffLines.data) : undefined), [filters.changedSince, diffLines.data]);
  const context: FilterContext = useMemo(() => ({ facts, changed }), [facts, changed]);
  return {
    context,
    elements,
    loadingFacts: needFacts && versionIds.length > 0 && !scenesReady,
    comparing: !!filters.changedSince && !changed && !diff.isError && !diffLines.isError,
    compareFailed: !!filters.changedSince && (diff.isError || diffLines.isError),
  };
}

/**
 * The filter bar (review C-01 chips, D-54): a "Filters" popover and one chip per filter in force that removes it,
 * the count of lines shown and "Clear filters". The sheet and the 3D view share it (F07 §9): the same filters, set
 * from either pane, narrow the sheet's lines and show only their elements in the model.
 */
export function FilterBar({
  filters,
  setFilter,
  clear,
  options,
  modelNames,
  since,
  counts,
  comparing,
  compareFailed,
  onOpen,
}: {
  filters: SheetFilters;
  setFilter: SetFilter;
  clear: () => void;
  options: FilterOptions;
  modelNames: ReadonlyMap<string, string>;
  /** The BoQ and run the "changed since" filter compares; null where there is no BoQ to compare in. */
  since: { boqId: string; runId: string } | null;
  /** Lines shown of all, while a filter narrows them. */
  counts: { shown: number; total: number } | null;
  comparing?: boolean;
  compareFailed?: boolean;
  onOpen?: () => void;
}) {
  const t = useTranslations("boqs.sheet");
  const [open, setOpen] = useState(false);
  const chips: { key: keyof SheetFilters; name: string; value: string }[] = [
    ...(filters.source ? [{ key: "source" as const, name: t("source"), value: t(`sources.${filters.source}`) }] : []),
    ...(filters.storey ? [{ key: "storey" as const, name: t("storey"), value: filters.storey }] : []),
    ...(filters.group ? [{ key: "group" as const, name: t("codeGroup"), value: filters.group === UNCLASSIFIED ? t("unclassified") : (options.groups.find((g) => g.code === filters.group)?.label ?? filters.group) }] : []),
    ...(filters.family ? [{ key: "family" as const, name: t("family"), value: t.has(`families.${filters.family}`) ? t(`families.${filters.family}`) : filters.family }] : []),
    ...(filters.model ? [{ key: "model" as const, name: t("model"), value: modelNames.get(filters.model) ?? filters.model.slice(0, 8) }] : []),
    ...(filters.ifcClass ? [{ key: "ifcClass" as const, name: t("ifcClass"), value: filters.ifcClass }] : []),
    ...(filters.typeName ? [{ key: "typeName" as const, name: t("typeName"), value: filters.typeName }] : []),
    ...(filters.material ? [{ key: "material" as const, name: t("material"), value: filters.material }] : []),
    ...(filters.changedSince ? [{ key: "changedSince" as const, name: t("changedSince"), value: filters.changedSince.label }] : []),
    ...(filters.keys ? [{ key: "keys" as const, name: t("model3d"), value: t("onlyTheseLines") }] : []),
  ];
  const panelFilters = chips.filter((c) => c.key !== "keys").length;
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) onOpen?.();
        }}
      >
        <PopoverTrigger render={<Button variant="outline" data-testid="sheet-filters" />}>
          <ListFilter aria-hidden />
          <span className="max-md:sr-only">{t("filters")}</span>
          {panelFilters > 0 && (
            <span className="rounded-[var(--radius)] bg-accent-tint px-1 font-mono text-[11px] text-accent-text tabular-nums" aria-label={t("filtersActive", { count: panelFilters })}>
              {panelFilters}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent className="flex w-72 flex-col gap-3" data-testid="sheet-filters-panel">
          <FilterPanel filters={filters} setFilter={setFilter} options={options} modelNames={modelNames} since={since} />
        </PopoverContent>
      </Popover>
      {chips.map((c) => (
        <Button key={c.key} variant="outline" size="sm" onClick={() => setFilter(c.key, "")} aria-label={t("removeFilter", { name: c.name, value: c.value })} data-testid={`filter-chip-${c.key}`}>
          <span className="text-muted-foreground">{c.name}:</span> {c.value}
          <X aria-hidden />
        </Button>
      ))}
      {comparing && filters.changedSince && (
        <LoadingText as="span" data-testid="filter-comparing">
          {t("comparing", { label: filters.changedSince.label })}
        </LoadingText>
      )}
      {compareFailed && filters.changedSince && (
        <span className="text-error" role="alert" data-testid="filter-compare-failed">
          {t("compareFailed", { label: filters.changedSince.label })}
        </span>
      )}
      {counts && (
        <span className="flex items-center gap-2 text-muted-foreground tabular-nums" role="status" data-testid="filtered-count">
          {t("filtered", { shown: counts.shown, total: counts.total })}
          <button type="button" className="text-link hover:underline" onClick={clear} data-testid="clear-filters">
            {t("clearFilters")}
          </button>
        </span>
      )}
    </>
  );
}
