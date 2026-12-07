"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Boq, Run } from "@/api/hooks/boqs";
import { useLines } from "@/api/hooks/sheet";
import { useManualItems, useOverrides, type LineOverride, type ManualItemRecord } from "@/api/hooks/edits";
import { linkedLines, shownLines } from "@/features/boq-sheet/edits";
import { useCodeLists } from "@/features/boq-sheet/use-code-lists";
import { useQuestions } from "@/api/hooks/decisions";
import { RovingToolbar } from "@/components/roving-toolbar";
import { FilterBar, useFilterContext } from "@/features/boq-sheet/filter-bar";
import { useSharedFilters } from "@/features/boq-sheet/filter-store";
import { facets, filterLines, topGroups, type SheetFilters } from "@/features/boq-sheet/model";
import { factOptions } from "@/features/boq-sheet/shared-filter";
import type { ViewerModel } from "./model-viewer";
import { LazyModelViewer } from "./lazy-viewer";
import { InlineError } from "@/components/errors/inline-error";

/** Most GlobalIds a "Show in 3D" link carries in its URL (F07 §7). */
export const MAX_LINK_GUIDS = 300;

/**
 * The link that opens the Viewer tab on a line or on elements ("Show in 3D", F07 §7). Up to `MAX_LINK_GUIDS` elements
 * travel in the URL; a question's larger selection (review D-55) travels as the question's id, and the Viewer tab reads
 * its GlobalIds from the run's questions (deterministic ids, rule 9, so the link holds across runs).
 */
export function showIn3dHref(base: string, target: { line: string } | { guids: readonly string[]; question?: string }) {
  const q = new URLSearchParams({ tab: "viewer" });
  if ("line" in target) q.set("line", target.line);
  else if (target.question && target.guids.length > MAX_LINK_GUIDS) q.set("question", target.question);
  else q.set("guids", target.guids.slice(0, MAX_LINK_GUIDS).join(","));
  return `${base}?${q.toString()}`;
}

/** The run's model versions for the viewer, named by their file. */
export function viewerModels(run: Run | undefined): ViewerModel[] {
  return (run?.snapshotVersions?.models ?? []).map((m) => ({
    versionId: m.modelVersionId,
    traceId: m.traceId,
    label: run?.models?.find((r) => r.id === m.traceId)?.fileName ?? m.discipline,
  }));
}

/**
 * The BoQ workspace's Viewer tab (F07): the current run's models, linked to its lines, under the filter bar the sheet
 * shares (review D-54): the same filters, set here or in the sheet, show only their lines' elements.
 *
 * The lines are the sheet's (`shownLines`, QA BUG-035): the run's with the edits saved since laid over, so "Edited",
 * "Code" and the shared filter agree with the sheet before the next Generate. `frozen` and `asRun` are the sheet's too:
 * a saved version shows the edits it was saved with, an earlier run its own.
 */
export function ViewerTab({
  run,
  boq,
  base,
  frozen,
  asRun = false,
}: {
  run: Run | undefined;
  boq?: Boq;
  base: string;
  frozen?: { overrides?: LineOverride[]; manualItems?: ManualItemRecord[] };
  asRun?: boolean;
}) {
  const t = useTranslations("boqs.sheet");
  const search = useSearchParams();
  const router = useRouter();
  const lines = useLines(run?.id);
  const models = useMemo(() => viewerModels(run), [run]);
  const working = !!boq && !frozen && !asRun;
  const overrides = useOverrides(boq?.id ?? "", working);
  const manual = useManualItems(boq?.id ?? "", working);
  const lists = useCodeLists(run);
  const frozenOverrides = frozen?.overrides;
  const frozenManual = frozen?.manualItems;
  const hasFrozen = !!frozen;
  // `frozen` is a new object on every render of the page: its two lists are what counts.
  const frozenView = useMemo(() => (hasFrozen ? { overrides: frozenOverrides, manualItems: frozenManual } : undefined), [hasFrozen, frozenOverrides, frozenManual]);
  const linkLines = useMemo(
    () =>
      linkedLines(
        shownLines(
          lines.data ?? [],
          { boqId: boq?.id ?? "", at: run?.createdAt ?? "", asRun, ...(frozenView ? { frozen: frozenView } : {}) },
          { overrides: overrides.data, manual: manual.data },
          lists,
        ),
      ),
    [lines.data, boq?.id, run?.createdAt, asRun, frozenView, overrides.data, manual.data, lists],
  );
  // A question's elements, however many (review D-55): by its id, from the run's questions.
  const questionId = search.get("question");
  const questions = useQuestions(questionId ? run?.id : undefined);
  const guids = useMemo(() => {
    if (questionId) return questions.data?.find((q) => q.id === questionId)?.guids ?? null;
    return search.get("guids")?.split(",").filter(Boolean) ?? null;
  }, [search, questionId, questions.data]);
  const systems = useMemo(() => run?.classifications ?? [], [run]);
  const [filters, setFilters, chosenIn] = useSharedFilters(run?.id ?? "", undefined);
  const system = chosenIn ?? systems[0]?.id ?? null;
  const [wantFacts, setWantFacts] = useState(false);
  const filterData = useFilterContext(run, linkLines, filters, wantFacts);
  const options = useMemo(() => ({ ...facets(linkLines), ...factOptions(linkLines, filterData.context.facts ?? null), codeSystem: system, groups: topGroups(linkLines, system) }), [linkLines, filterData.context.facts, system]);
  const filtered = useMemo(() => filterLines(linkLines, filters, system, filterData.context), [linkLines, filters, system, filterData.context]);
  const modelNames = useMemo(() => new Map((run?.models ?? []).map((m) => [m.id, m.fileName])), [run]);
  const filtering = filtered.length !== linkLines.length;
  const scopeKeys = useMemo(() => (filtering ? filtered.map((l) => l.key) : null), [filtering, filtered]);
  const setFilter = <K extends keyof SheetFilters>(key: K, value: SheetFilters[K] | "") => setFilters((f) => ({ ...f, [key]: value || undefined }));

  if (!run) return <p className="text-muted-foreground">{t("empty")}</p>;
  if (lines.isError) return <InlineError error={lines.error} onRetry={() => lines.refetch()} />;
  return (
    <div className="flex flex-col gap-2">
      <RovingToolbar label={t("filterBar")} className="flex flex-wrap items-center gap-2" data-testid="viewer-filter-bar">
        <FilterBar
          filters={filters}
          setFilter={setFilter}
          clear={() => setFilters({})}
          options={{ ...options, loadingFacts: filterData.loadingFacts }}
          modelNames={modelNames}
          since={boq ? { boqId: boq.id, runId: run.id } : null}
          counts={filtering ? { shown: filtered.length, total: linkLines.length } : null}
          comparing={filterData.comparing}
          compareFailed={filterData.compareFailed}
          onOpen={() => setWantFacts(true)}
        />
      </RovingToolbar>
      <LazyModelViewer
        key={run.id}
        models={models}
        runId={run.id}
        lines={linkLines}
        systems={systems}
        focusLine={search.get("line")}
        focusGuids={guids}
        scope={scopeKeys}
        elementFilter={filters.ifcClass || filters.typeName ? { ifcClass: filters.ifcClass, typeName: filters.typeName } : null}
        filter={filters}
        onFilter={(patch) => setFilters((f) => ({ ...f, ...patch }))}
        onOpenLine={(key) => router.push(`${base}?${new URLSearchParams({ tab: "sheet", line: key }).toString()}`)}
        className="h-[calc(100vh-300px)]"
      />
    </div>
  );
}
