"use client";

import { Tooltip } from "@/components/ui/tooltip";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { useFormatter, useTranslations } from "next-intl";
import { useBoqs, useRun, type Boq, type Run } from "@/api/hooks/boqs";
import { useDiff, useDiffElements, useDiffLineCount, useDiffLinePages, useDiffLines, useDiffLinesFor, useRevisions, type ElementChange, type LineChange } from "@/api/hooks/diffs";
import { useExportDiff } from "@/api/hooks/exports";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { EmptyState, Panel } from "@/components/ui/panel";
import { CHIP } from "@/components/ui/status-tag";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LazyModelViewer } from "@/features/viewer/lazy-viewer";
import { viewerModels } from "@/features/viewer/viewer-tab";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { cn } from "@/lib/utils";
import { SERVER_GROUPED_ABOVE, useLines, useLinesByKeys } from "@/api/hooks/sheet";
import { candidates, DEFAULT_THRESHOLD, diffQuery, lineKeysOf, elementLineChanges, engineChange, groupLines, groupsIn, hiddenByThreshold, passes, shownChange, type ChangeFilters } from "./model";
import { useUnit } from "@/i18n/units";
import { useBoqFormat, type BoqFormatter } from "@/i18n/boq-format";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { HintMark } from "@/components/ui/hint-mark";

const CHANGE_CLASS: Record<string, string> = {
  // Blue and red may be text; orange only a fill, with ink text (design.md, TF-022).
  added: "border-change text-change",
  changed: "border-transparent bg-[var(--status-attention)] text-on-fill",
  removed: "border-[var(--status-error)] text-error",
};

/**
 * A report shown a page at a time (review E-30b): its newer run is over the server-grouped sheet's threshold, or the
 * report itself has that many lines. Then neither its lines nor the run's are loaded whole.
 */
export function isPagedReport(runLines: number | undefined, reportLines: number): boolean {
  return (runLines ?? 0) > SERVER_GROUPED_ABOVE || reportLines > SERVER_GROUPED_ABOVE;
}

/**
 * S12d, the Changes tab (F08 §3–7): the current run (or `?to=`) against the last saved version's run
 * (or `?from=`, or one picked: an earlier run, a saved version, another BoQ). Summary, lines grouped
 * like the sheet with filters, elements, the viewer in the "changes" colour mode, and the export.
 */
export function ChangesTab({ boq, runs, base }: { boq: Boq; runs: Run[] | undefined; base: string }) {
  const t = useTranslations("boqs.changes");
  const relative = useRelativeTime();
  const message = useErrorMessage();
  const search = useSearchParams();
  const revisions = useRevisions(boq.id);
  const boqs = useBoqs(boq.projectId);
  const current = boq.currentRevision.currentRun;
  const toRunId = search.get("to") ?? current?.id;

  const { list, defaultRunId } = useMemo(
    () =>
      candidates({
        currentRunId: toRunId ?? "",
        revisions: (revisions.data ?? []).map((r) => ({ id: r.id, label: r.label, status: r.status, currentRun: r.currentRun ?? null })),
        runs: runs ?? [],
        otherBoqs: (boqs.data ?? []).filter((b) => b.id !== boq.id && !b.archived).map((b) => ({ name: b.name, currentRun: b.currentRevision.currentRun ?? null })),
        basedOnRevisionId: boq.currentRevision.basedOnRevisionId,
      }),
    [toRunId, revisions.data, runs, boqs.data, boq.id, boq.currentRevision.basedOnRevisionId],
  );
  const fromRunId = search.get("from") ?? defaultRunId ?? undefined;
  const choose = (from: string) => {
    const q = new URLSearchParams({ tab: "changes", from });
    if (search.get("to")) q.set("to", search.get("to")!);
    // Native history: the App Router keeps useSearchParams in step without asking the server again.
    window.history.replaceState(null, "", `${base}?${q.toString()}`);
  };

  if (!toRunId)
    return (
      <Panel flush>
        <EmptyState>{t("noRun")}</EmptyState>
      </Panel>
    );
  const label = (c: (typeof list)[number]) => (c.kind === "saved" ? t("pick.saved", { label: c.label }) : c.kind === "boq" ? t("pick.boq", { name: c.label, when: relative(c.at) }) : t("pick.earlier", { when: relative(c.at) }));

  return (
    // P64: what to compare with as the tab's one toolbar row; the report's parts as panels below it.
    <div className="flex flex-col gap-3" data-testid="changes-tab">
      <div className="flex min-h-control flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">{t("compareWith")}</span>
          <NativeSelect value={fromRunId ?? ""} onChange={(e) => e.target.value && choose(e.target.value)} data-testid="changes-from">
            {!fromRunId && <option value="">{t("pick.choose")}</option>}
            {fromRunId && !list.some((c) => c.runId === fromRunId) && <option value={fromRunId}>{t("pick.other")}</option>}
            {list.map((c) => (
              <option key={c.runId} value={c.runId}>
                {label(c)}
              </option>
            ))}
          </NativeSelect>
        </label>
        {search.get("to") && search.get("to") !== current?.id && <p className="text-muted-foreground">{t("olderRun")}</p>}
      </div>
      {!fromRunId ? (
        <Panel flush>
          <EmptyState data-testid="changes-none">{list.length ? t("chooseFirst") : t("nothingToCompare")}</EmptyState>
        </Panel>
      ) : (
        <Report key={`${toRunId}|${fromRunId}`} boq={boq} toRunId={toRunId} fromRunId={fromRunId} runs={runs} message={message} base={base} />
      )}
    </div>
  );
}

function Report({ boq, toRunId, fromRunId, runs, message, base }: { boq: Boq; toRunId: string; fromRunId: string; runs: Run[] | undefined; message: (e: unknown) => string; base: string }) {
  const t = useTranslations("boqs.changes");
  const format = useFormatter();
  // Quantities and deltas in the firm's number format (TF-021); counts stay in the UI's.
  const boqFormat = useBoqFormat();
  const router = useRouter();
  const diff = useDiff(toRunId, fromRunId);
  const toRun = runs?.find((r) => r.id === toRunId) ?? (boq.currentRevision.currentRun?.id === toRunId ? boq.currentRevision.currentRun : undefined);
  // A large report or run (review E-30b): the lines a page at a time, filtered on the server; the viewer reads only
  // a picked element's lines. Otherwise the whole report is in the browser, as before.
  const summary = diff.data?.summary;
  const reportLines = (summary?.linesAdded ?? 0) + (summary?.linesRemoved ?? 0) + (summary?.linesChanged ?? 0);
  const paged = isPagedReport(toRun?.stats?.lines, reportLines);
  const lines = useDiffLines(paged ? undefined : diff.data?.id);
  const elements = useDiffElements(diff.data?.id);
  const exporting = useExportDiff(diff.data?.id);
  const systems = toRun?.classifications ?? [];
  const [system, setSystem] = useState<string | null>(systems[0]?.id ?? null);
  const [filters, setFilters] = useState<ChangeFilters>({ minDeltaPct: DEFAULT_THRESHOLD });
  const [focus, setFocus] = useState<string[] | null>(null);
  const query = useMemo(() => diffQuery(filters, system), [filters, system]);
  const pages = useDiffLinePages(paged ? diff.data?.id : undefined, query);
  // A paged report's 3D view starts once its first lines are on screen (review G-004): loading and drawing the models
  // took the CPU the first lines needed on a loaded runner.
  const viewerShown = useAfterPaint(!paged || !!pages.data || pages.isError);
  // Only a report with changed lines can hide some under the threshold: no request otherwise (review G-004).
  const changedShown = useDiffLineCount(paged && (summary?.linesChanged ?? 0) > 0 ? diff.data?.id : undefined, { change: "changed", minDeltaPct: filters.minDeltaPct });

  const all = useMemo(() => (paged ? (pages.data?.pages ?? []).flatMap((p) => p.items) : (lines.data ?? [])), [paged, pages.data, lines.data]);
  const shown = useMemo(() => (paged ? all : all.filter((l) => passes(l, filters, system))), [paged, all, filters, system]);
  const grouped = useMemo(() => groupLines(shown, system), [shown, system]);
  const groups = useMemo(() => (paged ? (pages.data?.pages[0]?.groups ?? []) : groupsIn(all, system)), [paged, pages.data, all, system]);
  // Changed lines under the threshold, which the table leaves out (review C-12); counted by the server when paged.
  const hidden = useMemo(
    () => (paged ? Math.max(0, (summary?.linesChanged ?? 0) - (changedShown.data ?? summary?.linesChanged ?? 0)) : hiddenByThreshold(all, filters.minDeltaPct)),
    [paged, summary, changedShown.data, all, filters.minDeltaPct],
  );
  const lineState = paged ? pages : lines;
  const anyLines = paged ? reportLines > 0 : all.length > 0;
  const byChange = useMemo(() => {
    const out = { added: [] as string[], changed: [] as string[], removed: [] as string[] };
    for (const e of elements.data ?? []) out[e.change].push(e.guid);
    return out;
  }, [elements.data]);

  if (diff.isError) return <InlineError error={diff.error} onRetry={() => diff.refetch()} />;
  if (!diff.data)
    return (
      <p className="px-3 text-muted-foreground" aria-busy="true" data-testid="changes-loading">
        {t("comparing")}
      </p>
    );
  const s = diff.data.summary;
  const n = (v: number | undefined) => format.number(v ?? 0);
  const qty = (v: number | null | undefined) => (v === null || v === undefined ? "—" : boqFormat.quantity(v));
  const exportExcel = () => {
    const id = toast.loading(t("exporting"));
    exporting.mutate(undefined, { onSuccess: (e) => toast.success(t("exported", { file: e.fileName }), { id }), onError: (err) => toast.error(message(err), { id }) });
  };

  return (
    <div className="flex flex-col gap-3" data-testid="changes-report" data-diff={diff.data.id}>
      <Panel
        title={t("summary.title")}
        end={
          <Button variant="outline" size="sm" onClick={exportExcel} disabled={exporting.isPending} data-testid="changes-export">
            <Download aria-hidden />
            {t("export")}
          </Button>
        }
        bodyClassName="flex flex-col gap-3"
        data-testid="changes-summary"
      >
        {s.guidChurnWarning && (
          <Notice tone="warning" role="alert" data-testid="changes-churn">
            {t("summary.churn")}
          </Notice>
        )}
        <dl className="grid max-w-4xl grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-3">
          {(
            [
              ["linesAdded", s.linesAdded],
              ["linesRemoved", s.linesRemoved],
              ["linesChanged", s.linesChanged],
              ["linesUnchanged", s.linesUnchanged],
              ["elementsAdded", s.elementsAdded],
              ["elementsRemoved", s.elementsRemoved],
              ["elementsChanged", s.elementsChanged],
              ["questionsNew", s.questionsNew],
              ["questionsResolved", s.questionsResolved],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="flex flex-col" data-testid={`summary-${key}`} data-value={value ?? 0}>
              <dt className="text-muted-foreground">{t(`summary.${key}`)}</dt>
              <dd className="font-mono text-data font-medium text-foreground-strong tabular-nums">{n(value)}</dd>
              {key === "linesChanged" && hidden > 0 && (
                <dd className="text-muted-foreground" data-testid="summary-hidden" data-value={hidden}>
                  {t("summary.hidden", { count: hidden, threshold: format.number(filters.minDeltaPct, { maximumFractionDigits: 2 }) })}{" "}
                  <button type="button" className="text-link hover:underline" onClick={() => setFilters((f) => ({ ...f, minDeltaPct: 0 }))} data-testid="summary-show-hidden">
                    {t("summary.showHidden")}
                  </button>
                </dd>
              )}
            </div>
          ))}
        </dl>
        <p data-testid="changes-inputs">
          {s.inputsChanged?.length
            ? t("summary.inputs", { what: s.inputsChanged.map((k) => (t.has(`inputs.${k.replaceAll(".", "_")}`) ? t(`inputs.${k.replaceAll(".", "_")}`) : k)).join(", ") })
            : t("summary.sameInputs")}
        </p>
        {(s.byModel ?? []).map((m) => (
          <p key={m.model} className="text-muted-foreground" data-testid="changes-by-model">
            {t("summary.byModel", { model: m.model, added: m.added, removed: m.removed, changed: m.changed })}
          </p>
        ))}
      </Panel>

      <Panel flush title={t("lines.title")} data-testid="changes-lines">
        <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-1.5">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">{t("lines.change")}</span>
            <NativeSelect value={filters.change ?? ""} onChange={(e) => setFilters((f) => ({ ...f, change: (e.target.value || undefined) as ChangeFilters["change"] }))} data-testid="changes-filter-change">
              <option value="">{t("lines.all")}</option>
              {(["added", "removed", "changed"] as const).map((c) => (
                <option key={c} value={c}>
                  {t(`change.${c}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">{t("lines.threshold")}</span>
            <Input
              type="number"
              min={0}
              step={0.5}
              className="w-24"
              value={filters.minDeltaPct}
              onChange={(e) => setFilters((f) => ({ ...f, minDeltaPct: Math.max(0, Number(e.target.value) || 0) }))}
              data-testid="changes-filter-threshold"
            />
          </label>
          {systems.length > 1 && (
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">{t("lines.groupBy")}</span>
              <NativeSelect value={system ?? ""} onChange={(e) => setSystem(e.target.value || null)}>
                {systems.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          {groups.length > 1 && (
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">{t("lines.group")}</span>
              <NativeSelect value={filters.group ?? "*"} onChange={(e) => setFilters((f) => ({ ...f, group: e.target.value === "*" ? undefined : e.target.value }))} data-testid="changes-filter-group">
                <option value="*">{t("lines.allGroups")}</option>
                {groups.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.code ? `${g.code} ${g.title}` : t("lines.noGroup")}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <Tooltip content={t("lines.legend")}>
            <p className="min-w-0 truncate text-muted-foreground" data-testid="changes-legend">
              {t("lines.legend")}
            </p>
          </Tooltip>
        </div>
        {lineState.isError && <InlineError error={lineState.error} onRetry={() => lineState.refetch()} />}
        {lineState.data && shown.length === 0 && <EmptyState data-testid="changes-no-lines">{anyLines ? t("lines.noneFiltered") : t("lines.none")}</EmptyState>}
        {shown.length > 0 && (
          <Table data-testid="changes-lines-table">
            <TableHeader>
              <TableRow>
                <TableHead className="label-caps">{t("lines.description")}</TableHead>
                <TableHead className="label-caps">{t("lines.change")}</TableHead>
                <TableHead className="label-caps text-right">{t("lines.before")}</TableHead>
                <TableHead className="label-caps text-right">{t("lines.after")}</TableHead>
                <TableHead className="label-caps text-right">{t("lines.delta")}</TableHead>
                <TableHead className="label-caps text-right">{t("lines.deltaPct")}</TableHead>
                <TableHead className="label-caps">{t("lines.unit")}</TableHead>
                <TableHead className="label-caps">{t("lines.causes")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {grouped.map((g) => [
                system && (
                  <TableRow key={`group:${g.code}`} className="bg-background hover:bg-background">
                    <TableCell colSpan={8} className="font-medium text-foreground-strong">
                      {g.code ? `${g.code} ${g.title}` : t("lines.noGroup")}
                    </TableCell>
                  </TableRow>
                ),
                ...g.lines.map((l) => (
                  <LineRow key={l.lineKey} line={l} qty={qty} format={boqFormat} openInSheet={l.change !== "removed" ? () => router.push(`${base}?${new URLSearchParams({ tab: "sheet", line: l.lineKey }).toString()}`) : undefined} />
                )),
              ])}
            </TableBody>
          </Table>
        )}
        {paged && pages.hasNextPage && (
          <div className="border-t border-border px-3 py-2">
            <Button variant="outline" size="sm" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()} data-testid="changes-more-lines">
              {t("lines.more", { count: (pages.data?.pages[0]?.total ?? 0) - all.length })}
            </Button>
          </div>
        )}
      </Panel>

      <Panel flush title={t("elements.title")} data-testid="changes-elements">
        {elements.data && elements.data.length === 0 && <EmptyState data-testid="changes-no-elements">{t("elements.none")}</EmptyState>}
        {elements.data && elements.data.length > 0 && <ElementsTable elements={elements.data} onShow={(g) => setFocus([g])} />}
      </Panel>

      {toRun && viewerShown && (
        <Panel flush title={t("viewer")}>
          <ChangesViewer
            toRun={toRun}
            fromRunId={fromRunId}
            diffId={diff.data.id}
            paged={paged}
            byChange={byChange}
            focus={focus}
            elements={elements.data}
            lineChanges={lines.data}
            onOpenLine={(key) => router.push(`${base}?${new URLSearchParams({ tab: "sheet", line: key }).toString()}`)}
          />
        </Panel>
      )}
    </div>
  );
}

/** True from a frame after `ready` first is (then for good): what waits for it starts once the browser has painted. */
function useAfterPaint(ready: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!ready || shown) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => (timer = setTimeout(() => setShown(true), 0)));
    return () => {
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
  }, [ready, shown]);
  return shown;
}

function LineRow({ line: l, qty, format, openInSheet }: { line: LineChange; qty: (v: number | null | undefined) => string; format: BoqFormatter; openInSheet?: () => void }) {
  const unitLabel = useUnit();
  const t = useTranslations("boqs.changes");
  const side = (l.after ?? l.before)!;
  const renamed = l.before && l.after && l.before.description !== l.after.description;
  // An edited line: the engine's value under the edit, which the models moved (BR-09, TF-093).
  const engine = engineChange(l);
  const shown = shownChange(l);                    // the project's display unit when the lines carry one (E-07)
  const underEdit = (text: string) => (
    <HintMark hint={t("lines.engineHint")} className="block text-muted-foreground" data-testid="change-engine">
      {t("lines.engine", { value: text })}
    </HintMark>
  );
  return (
    <TableRow data-testid="change-line" data-key={l.lineKey} data-change={l.change}>
      <TableCell className="max-w-[420px]">
        {openInSheet ? (
          <Tooltip content={l.lineKey}><button type="button" className="text-left hover:underline" onClick={openInSheet}>
            {side.description}
          </button></Tooltip>
        ) : (
          <span title={l.lineKey}>{side.description}</span>
        )}
        {renamed && <p className="text-muted-foreground">{t("lines.was", { text: l.before!.description! })}</p>}
      </TableCell>
      <TableCell>
        <span className={cn(CHIP, "border", CHANGE_CLASS[l.change])}>{t(`change.${l.change}`)}</span>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {qty(shown.before)}
        {engine && underEdit(qty(engine.before))}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {qty(shown.after)}
        {engine && underEdit(qty(engine.after))}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {shown.delta === null ? "—" : `${shown.delta > 0 ? "+" : ""}${qty(shown.delta)}`}
        {engine && engine.delta !== null && underEdit(`${engine.delta > 0 ? "+" : ""}${qty(engine.delta)}`)}
      </TableCell>
      <TableCell className="text-right tabular-nums">{l.deltaPct === null || l.deltaPct === undefined ? "—" : `${l.deltaPct > 0 ? "+" : ""}${format.number(l.deltaPct, { maximumFractionDigits: 1 })} %`}</TableCell>
      <TableCell>{shown.unit ? unitLabel(shown.unit) : ""}</TableCell>
      <TableCell className="text-muted-foreground" data-testid="change-causes">
        {(l.causes ?? []).map((c) => t(`causes.${c}`)).join(", ")}
      </TableCell>
    </TableRow>
  );
}

function ElementsTable({ elements, onShow }: { elements: ElementChange[]; onShow: (guid: string) => void }) {
  const t = useTranslations("boqs.changes");
  const [limit, setLimit] = useState(100);
  return (
    <>
      <Table data-testid="changes-elements-table">
        <TableHeader>
          <TableRow>
            <TableHead className="label-caps">{t("elements.guid")}</TableHead>
            <TableHead className="label-caps">{t("elements.model")}</TableHead>
            <TableHead className="label-caps">{t("lines.change")}</TableHead>
            <TableHead className="label-caps">{t("elements.fields")}</TableHead>
            <TableHead className="label-caps">{t("elements.lines")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {elements.slice(0, limit).map((e) => (
            <TableRow key={`${e.model}:${e.guid}`} data-testid="change-element" data-change={e.change}>
              <TableCell className="tabular-nums">
                {e.change === "removed" ? (
                  e.guid
                ) : (
                  <button type="button" className="text-link hover:underline" onClick={() => onShow(e.guid)}>
                    {e.guid}
                  </button>
                )}
              </TableCell>
              <TableCell>{e.model}</TableCell>
              <TableCell>
                <span className={cn(CHIP, "border", CHANGE_CLASS[e.change])}>{t(`change.${e.change}`)}</span>
              </TableCell>
              <TableCell>{(e.fields ?? []).map((f) => (t.has(`fields.${f}`) ? t(`fields.${f}`) : f)).join(", ")}</TableCell>
              <TableCell className="text-muted-foreground" title={(e.lineKeys ?? []).join("\n")}>
                {t("elements.lineCount", { count: e.lineKeys?.length ?? 0 })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {elements.length > limit && (
        <div className="border-t border-border px-3 py-2">
          <Button variant="outline" size="sm" onClick={() => setLimit((n) => n + 500)}>
            {t("elements.more", { count: elements.length - limit })}
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * The newer run's models in the "changes" colour mode; removed elements from the older run's other
 * versions as ghosts. With the newer run's lines (the picked elements' lines, the other colour modes)
 * and, for a picked element, its lines before and after with the delta (F07 §9, TF-102).
 */
function ChangesViewer({
  toRun,
  fromRunId,
  diffId,
  paged,
  byChange,
  focus,
  elements,
  lineChanges,
  onOpenLine,
}: {
  toRun: Run;
  fromRunId: string;
  diffId: string;
  /** A large report or run (review E-30b): no line of the run is loaded but the picked elements'. */
  paged: boolean;
  byChange: { added: string[]; changed: string[]; removed: string[] };
  focus: string[] | null;
  elements: ElementChange[] | undefined;
  lineChanges: LineChange[] | undefined;
  onOpenLine: (key: string) => void;
}) {
  const fromRun = useRun(fromRunId).data;
  const toLines = useLines(paged ? undefined : toRun.id).data;
  // Paged (review E-30b): the picked elements' lines, before and after (the report's) and now (the run's), read for them.
  const [picked, setPicked] = useState<readonly string[]>([]);
  const pickedKeys = useMemo(() => (paged ? lineKeysOf(picked, elements ?? []) : []), [paged, picked, elements]);
  const pickedChanges = useDiffLinesFor(diffId, pickedKeys).data;
  const pickedLines = useLinesByKeys(toRun.id, pickedKeys).data;
  const models = useMemo(() => viewerModels(toRun), [toRun]);
  const ghostModels = useMemo(() => viewerModels(fromRun).filter((m) => !models.some((x) => x.versionId === m.versionId)), [fromRun, models]);
  const changes = useMemo(() => {
    const current = new Map(((paged ? pickedLines : toLines) ?? []).map((l) => [l.key, l]));
    const report = (paged ? pickedChanges : lineChanges) ?? [];
    return { ...byChange, ghostModels, linesOf: (guid: string) => elementLineChanges(guid, elements ?? [], report, current) };
  }, [byChange, ghostModels, paged, toLines, pickedLines, elements, lineChanges, pickedChanges]);
  const onSelectionChange = useCallback((selection: { elements: string[] }) => setPicked(selection.elements), []);
  if (byChange.removed.length && !fromRun) return <LoadingLines />;
  return (
    <LazyModelViewer
      key={`${toRun.id}|${fromRunId}|${ghostModels.length}`}
      models={models}
      runId={toRun.id}
      lines={toLines}
      systems={toRun.classifications ?? []}
      changes={changes}
      focusGuids={focus}
      onOpenLine={onOpenLine}
      onSelectionChange={paged ? onSelectionChange : undefined}
      className="h-[560px]"
    />
  );
}
