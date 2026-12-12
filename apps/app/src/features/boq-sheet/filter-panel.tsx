"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { useRevisions } from "@/api/hooks/diffs";
import { NativeSelect } from "@/components/native-select";
import { UNCLASSIFIED, type SheetFilters, type SourceFilter } from "./model";
import { sinceOptions } from "./shared-filter";
import type { FilterOptions, SetFilter } from "./filter-bar";
import { LoadingText } from "@/components/loading";

const SOURCES: SourceFilter[] = ["measured", "derived", "manual", "flagged", "edited", "excluded"];

/**
 * The filter popover's fields (review C-01, D-54), loaded when the popover first opens (the BoQ page's bundle budget):
 * source, storey, code group, measured as, model, and the filters the 3D view shares: IFC class, type, material and
 * "changed since" a saved version. A field shows when there is something to choose.
 */
export function FilterPanel({ filters, setFilter, options, modelNames, since }: { filters: SheetFilters; setFilter: SetFilter; options: FilterOptions; modelNames: ReadonlyMap<string, string>; since: { boqId: string; runId: string } | null }) {
  const t = useTranslations("boqs.sheet");
  const revisions = useRevisions(since?.boqId ?? "", !!since);
  const saved = useMemo(() => (since ? sinceOptions(revisions.data ?? [], since.runId) : []), [revisions.data, since]);
  const select = (label: string, testId: string, value: string, onChange: (v: string) => void, items: { value: string; label: string }[], hint?: string) => (
    <label className="flex flex-col gap-1">
      <span className="label-caps text-muted-foreground">{label}</span>
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
        <option value="">{t("all")}</option>
        {items.map((i) => (
          <option key={i.value} value={i.value}>
            {i.label}
          </option>
        ))}
      </NativeSelect>
      {hint && <span className="text-muted-foreground">{hint}</span>}
    </label>
  );
  const plain = (values: readonly string[]) => values.map((v) => ({ value: v, label: v }));
  return (
    <>
      {select(t("source"), "filter-source", filters.source ?? "", (v) => setFilter("source", v as SourceFilter), SOURCES.map((s) => ({ value: s, label: t(`sources.${s}`) })))}
      {options.storeys.length > 0 && select(t("storey"), "filter-storey", filters.storey ?? "", (v) => setFilter("storey", v), plain(options.storeys))}
      {options.codeSystem &&
        options.groups.length > 1 &&
        select(t("codeGroup"), "filter-group", filters.group ?? "", (v) => setFilter("group", v), options.groups.map((g) => ({ value: g.code, label: g.code === UNCLASSIFIED ? t("unclassified") : g.label })))}
      {options.families.length > 1 &&
        select(t("family"), "filter-family", filters.family ?? "", (v) => setFilter("family", v), options.families.map((s) => ({ value: s, label: t.has(`families.${s}`) ? t(`families.${s}`) : s })))}
      {options.models.length > 1 && select(t("model"), "filter-model", filters.model ?? "", (v) => setFilter("model", v), options.models.map((m) => ({ value: m, label: modelNames.get(m) ?? m.slice(0, 8) })))}
      {options.classes.length > 0 && select(t("ifcClass"), "filter-class", filters.ifcClass ?? "", (v) => setFilter("ifcClass", v), plain(options.classes))}
      {options.types.length > 0 && select(t("typeName"), "filter-type", filters.typeName ?? "", (v) => setFilter("typeName", v), plain(options.types))}
      {options.materials.length > 0 && select(t("material"), "filter-material", filters.material ?? "", (v) => setFilter("material", v), plain(options.materials), t("materialHint"))}
      {options.loadingFacts && (
        <LoadingText data-testid="filter-facts-loading">
          {t("filterFactsLoading")}
        </LoadingText>
      )}
      {since &&
        (saved.length > 0 || filters.changedSince) &&
        select(
          t("changedSince"),
          "filter-changed-since",
          filters.changedSince?.runId ?? "",
          (v) => setFilter("changedSince", v ? { runId: v, label: saved.find((s) => s.runId === v)?.label ?? v.slice(0, 8) } : ""),
          [...saved.map((s) => ({ value: s.runId, label: s.label })), ...(filters.changedSince && !saved.some((s) => s.runId === filters.changedSince!.runId) ? [{ value: filters.changedSince.runId, label: filters.changedSince.label }] : [])],
        )}
    </>
  );
}
