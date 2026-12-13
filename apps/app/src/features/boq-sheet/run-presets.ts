"use client";

import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import type { Dictionary, ItemRule, RuleSet } from "@ifc-boq/types";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import type { Run } from "@/api/hooks/boqs";

type ClassificationDoc = { codeList?: { id?: string; name?: string }; map?: { rules?: { id: string; note?: string; match?: unknown }[] } };

export interface RunPresetVersion<D> {
  versionId: string;
  presetId: string;
  doc: D;
}

export interface RunPresets {
  ruleSet?: RunPresetVersion<RuleSet> & { flattened?: RuleSet };
  /** By the system id the lines' `codes` use (the code list's own id). */
  classifications: ReadonlyMap<string, RunPresetVersion<ClassificationDoc>>;
  dictionaries: RunPresetVersion<Dictionary>[];
}

/**
 * The preset versions a run used (its rule set, item lists and names), with their preset ids: what "Where this line
 * comes from" names and links to (ease-of-use plan §5.3). Published versions never change, so each is fetched once, under
 * the same keys as the sheet's other readers.
 */
export function useRunPresets(run: Run | undefined): RunPresets {
  const snap = run?.snapshotVersions;
  const ids = [snap?.ruleSetVersionId, ...(snap?.classificationVersionIds ?? []), ...(snap?.dictionaryVersionIds ?? [])].filter((x): x is string => !!x);
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: keys.presetVersion(id),
      staleTime: Infinity,
      queryFn: async () => (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: id } } })).data!,
    })),
  });
  const stamp = results.map((r) => r.dataUpdatedAt).join(",");
  return useMemo(() => {
    const byId = new Map(ids.map((id, i) => [id, results[i]?.data]));
    const ruleSetVersion = snap?.ruleSetVersionId ? byId.get(snap.ruleSetVersionId) : undefined;
    const classifications = new Map<string, RunPresetVersion<ClassificationDoc>>();
    for (const id of snap?.classificationVersionIds ?? []) {
      const v = byId.get(id);
      const doc = v?.doc as ClassificationDoc | undefined;
      if (v && doc?.codeList?.id) classifications.set(doc.codeList.id, { versionId: id, presetId: v.presetId, doc });
    }
    const dictionaries = (snap?.dictionaryVersionIds ?? []).flatMap((id) => {
      const v = byId.get(id);
      return v ? [{ versionId: id, presetId: v.presetId, doc: v.doc as Dictionary }] : [];
    });
    return {
      ruleSet: ruleSetVersion
        ? { versionId: ruleSetVersion.id, presetId: ruleSetVersion.presetId, doc: ruleSetVersion.doc as RuleSet, flattened: (ruleSetVersion as { flattened?: RuleSet }).flattened }
        : undefined,
      classifications,
      dictionaries,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp, snap]);
}

/** A BoQ item of the run's rule set (flattened: a patch's items with its parent's). */
export function ruleItem(presets: RunPresets, ruleId: string): (ItemRule & { label?: string }) | undefined {
  const doc = presets.ruleSet?.flattened ?? presets.ruleSet?.doc;
  return (doc?.items ?? []).find((i) => i.id === ruleId) as (ItemRule & { label?: string }) | undefined;
}

/** A BoQ item's label (calculated lines included), else its id. */
export function ruleLabel(presets: RunPresets, ruleId: string): string {
  const doc = presets.ruleSet?.flattened ?? presets.ruleSet?.doc;
  const all = [...(doc?.items ?? []), ...((doc?.derived ?? []) as { id: string; label?: string }[])];
  return (all.find((i) => i.id === ruleId) as { label?: string } | undefined)?.label ?? ruleId;
}
