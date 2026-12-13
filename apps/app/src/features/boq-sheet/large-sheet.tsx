"use client";

/**
 * The sheet of a BoQ with more than `SERVER_GROUPED_ABOVE` lines (F06 edge cases, review B-19): the server groups
 * it, so it opens with the groups collapsed, each with its line count and subtotal (BR-63); opening a group loads its
 * lines a page at a time. Group by a classification, by storey or by "measured as" (`~storey` / `~rule` on the
 * server, review E-30), or list the lines page by page. A line opens its detail as in the sheet.
 *
 * Edits (review E-30, E-30b): the working version's edits lie over each loaded page by line key (`effectiveLines`), so
 * an edit, here or by someone else (the realtime stream refreshes the BoQ's edits), shows in every open group at once.
 * Item (a move to another code), description, unit and quantity are edited in their cells (a quantity with a reason): a
 * double-click or Enter on the cell edits it, a click opens the line's detail, as in the sheet (TF-104, review G-003);
 * a line is dragged onto another (placed after it, and moved to its code) or onto a group of the Group-by
 * classification (moved there). Lines are ticked one by one (shift-click: a range of the loaded lines), a whole group
 * or every line the filters leave, by key, without loading them (`/lines/keys`); the bulk bar moves, excludes and
 * restores them. The line's other edits and actions are in its detail; "Add line" adds a manual line, listed on top
 * until the next run places it. No. is the run's position number (`positionNo`, `BoqExports.numbers` per page).
 *
 * Filters (review E-30b): the filters the sheet shares with the 3D view (`useSharedFilters`, review D-54), applied by
 * the server through `/lines`: source, storey, family, model, search, code group, material and "changed since". IFC
 * class, type and "only these lines" need every line's elements against the models' scene index; they are named as
 * not applied here (the Viewer tab applies them).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import { useLineParam } from "./line-param";
import { toast } from "sonner";
import { LoadingLines, LoadingText } from "@/components/loading";
import { useFormatter, useTranslations } from "next-intl";
import { fetchLineKeys, useLineGroups, useLinePages, usePresetVersion, type LineFilterQuery, type LineGroup, type RunLine } from "@/api/hooks/sheet";
import type { Boq, Run } from "@/api/hooks/boqs";
import { useDiff } from "@/api/hooks/diffs";
import { useManualItems, useOverrides, useRemoveManualItem, type LineOverride, type LineOverrideInput, type ManualItemRecord } from "@/api/hooks/edits";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { InlineError } from "@/components/errors/inline-error";
import { NativeSelect } from "@/components/native-select";
import { RovingToolbar } from "@/components/roving-toolbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { extensions } from "@/extensions";
import { SearchPicker } from "@/features/questions/search-picker";
import { useBoqFormat } from "@/i18n/boq-format";
import { useNumberProblem } from "@/i18n/use-number-problem";
import { UnitCellPicker } from "./unit-picker";
import { useUnit } from "@/i18n/units";
import { LIMITS } from "@/lib/limits";
import { useCutPaste } from "@/lib/cut-paste";
import { cn } from "@/lib/utils";
import { BulkBar } from "./bulk-bar";
import { batchFor, cellEdit, DOUBLE_CLICK_MS, effectiveLines, restoreField, typedQuantity, withChange, type CodeLists, type EditableCell, type SheetLine } from "./edits";
import { FilterBar } from "./filter-bar";
import { useSharedFilters } from "./filter-store";
import { LineEdits, PendingLineDetail, type LineActions } from "./line-edits";
import { takeKeptEdits, useKeptEditLines, useKeptSaveManualItem, type KeptEdit } from "./kept-edits";
import { codeSystemOf, GROUP_RULE, GROUP_STOREY, isBuiltInGrouping, MANUAL_LINES, SEVERAL_STOREYS, shown, shownDescription, shownGroup, UNCLASSIFIED, type SheetFilters } from "./model";
import { SourceTag } from "./source-tag";
import { useSectionTicks } from "./section-ticks";
import { useCodeLists } from "./use-code-lists";

export { typedQuantity };

const LineDetailPanel = dynamic(() => import("./line-detail").then((m) => m.LineDetailPanel), { ssr: false, loading: () => <LoadingLines /> });
const ReasonDialog = dynamic(() => import("./edit-dialogs").then((m) => m.ReasonDialog), { ssr: false });
const ManualLineDialog = dynamic(() => import("./edit-dialogs").then((m) => m.ManualLineDialog), { ssr: false });

const NO_OVERRIDES: LineOverride[] = [];
const NO_MANUAL: ManualItemRecord[] = [];
const NO_FILTER: LineFilterQuery = {};
/** One edit request at most (`applyLineEdits` takes 20,000 overrides): a larger bulk edit goes as several. */
export const EDIT_BATCH = 20_000;
const DRAG_TYPE = "application/x-boqlet-line";

/** Built-in sections last: several storeys or lines added by hand, then none ("No storey"). */
const sectionRank = (path: string) => (path === "" ? 2 : path.startsWith("~") ? 1 : 0);

/**
 * The groups as listed (review E-30): storeys in natural order ("Level 2" before "Level 10"), rules and codes in the
 * server's order; the built-in sections last either way.
 */
export function orderGroups(groups: readonly LineGroup[], grouping: string): LineGroup[] {
  if (grouping !== GROUP_STOREY) return [...groups];
  return [...groups].sort((a, b) => sectionRank(a.path) - sectionRank(b.path) || a.path.localeCompare(b.path, undefined, { numeric: true }));
}

/** The manual lines saved after the run started: the run doesn't have them yet (they show on top until the next run). */
export function pendingManual(records: readonly ManualItemRecord[], runCreatedAt: string): ManualItemRecord[] {
  const ran = Date.parse(runCreatedAt);
  return records.filter((r) => Date.parse(r.createdAt) > ran);
}

/** The shared filters `/lines` can't apply: they read every line's elements against the models' scene index. */
const CLIENT_ONLY = ["ifcClass", "typeName", "keys"] as const satisfies readonly (keyof SheetFilters)[];

/**
 * The shared filters as `/lines` query parameters (review E-30b), and those it can't apply (named in the sheet).
 * "Edited" is a line the run applied an edit to (`overridden`); the code group reads `codeSystem` (none without a
 * classification, as in the sheet); "changed since" needs its change report (`changedIn`, `waiting` until it is in).
 */
export function serverFilters(f: SheetFilters, codeSystem: string | null, changedIn: string | undefined): { query: LineFilterQuery; notApplied: (keyof SheetFilters)[]; waiting: boolean } {
  const query: LineFilterQuery = {};
  if (f.source) query.source = f.source === "edited" ? "overridden" : f.source;
  if (f.storey) query.storey = f.storey;
  if (f.family) query.family = f.family;
  if (f.model) query.modelId = f.model;
  if (f.q?.trim()) query.q = f.q.trim();
  if (f.group && codeSystem) {
    query.codeSystem = codeSystem;
    query.code = f.group === UNCLASSIFIED ? "" : f.group;
  }
  if (f.material) query.material = f.material;
  if (f.changedSince && changedIn) query.changedIn = changedIn;
  return { query, notApplied: CLIENT_ONLY.filter((k) => f[k] !== undefined), waiting: !!f.changedSince && !changedIn };
}

/** The keys from `from` to `to` in `keys` (a shift-click: the range between the last ticked line and this one). */
export function keyRange(keys: readonly string[], from: string | null, to: string): string[] {
  const a = from === null ? -1 : keys.indexOf(from);
  const b = keys.indexOf(to);
  if (b < 0) return [];
  if (a < 0) return [to];
  return keys.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** Splits an edit into requests of at most `size` lines, in order (a bulk edit of more lines than one batch takes). */
export function chunks<T>(entries: readonly T[], size = EDIT_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < entries.length; i += size) out.push(entries.slice(i, i + size));
  return out;
}

type Prompt = { title: string; summary: string; initial?: string; apply: (reason: string) => void };

interface Editing {
  overrides: readonly LineOverride[];
  lists: CodeLists;
  editable: boolean;
  /** The classification a line is moved in (Item, a drop): the grouping or, under a built-in one, the first. */
  codeSystem: string | null;
  /** Answers why the value is refused (the editor then stays open and says so, BUG-002); nothing when it is taken. */
  editCell: (line: SheetLine, column: EditableCell, value: string) => string | undefined;
  /** A line dropped onto another line (placed after it) or onto a group of the Group-by classification. */
  drop: (from: string, target: { line?: SheetLine; group?: LineGroup }) => void;
  checked: ReadonlySet<string>;
  check: (keys: readonly string[], on: boolean) => void;
}

export function LargeSheet({
  run,
  boq,
  total,
  showIn3d,
  editable = false,
  showEdits = false,
}: {
  run: Run;
  boq: Boq;
  total: number;
  showIn3d?: (key: string) => string | undefined;
  /** Lines can be edited here: the working version's current run, by a lead or an estimator (F06 §6, §11). */
  editable?: boolean;
  /** The working version's edits lie over the lines (not on a saved version or an earlier run). */
  showEdits?: boolean;
}) {
  const t = useTranslations("boqs.sheet");
  const te = useTranslations("boqs.edits");
  const format = useFormatter();
  const message = useErrorMessage();
  const unitLabel = useUnit();
  const boqFormat = useBoqFormat();
  const numberProblem = useNumberProblem();
  const systems = useMemo(() => run.classifications ?? [], [run.classifications]);
  const systemNames = useMemo(() => new Map(systems.map((s) => [s.id, s.name])), [systems]);
  const modelNames = useMemo(() => new Map((run.models ?? []).map((m) => [m.id, m.fileName])), [run.models]);
  const [grouping, setGrouping] = useState<string | null>(systems[0]?.id ?? GROUP_STOREY);
  const codeSystem = codeSystemOf(grouping, systems);
  // Moves onto a group only while grouping by a classification: a storey is no code (as in the sheet).
  const moveSystem = isBuiltInGrouping(grouping) ? null : grouping;
  const ruleSet = usePresetVersion(grouping === GROUP_RULE ? run.snapshotVersions?.ruleSetVersionId : undefined);
  const ruleLabels = useMemo(() => {
    const doc = (ruleSet.data?.flattened ?? ruleSet.data?.doc) as { items?: { id: string; label?: string }[]; derived?: { id: string; label?: string }[] } | undefined;
    return new Map([...(doc?.items ?? []), ...(doc?.derived ?? [])].flatMap((r) => (r.label ? [[r.id, r.label] as const] : [])));
  }, [ruleSet.data]);
  // A line opened from elsewhere (the palette's search, review E-31) arrives as `?line=`, followed while open (QA BUG-139): its detail opens, read on its own.
  const [selected, setSelected] = useLineParam();
  // Lines seen so far, for the detail's links to other lines and its edits (it never loads every line here).
  const [seen] = useState(() => new Map<string, RunLine>());
  const [seenCount, setSeenCount] = useState(0);
  const remember = useCallback(
    (lines: RunLine[]) => {
      lines.forEach((l) => seen.set(l.key, l));
      setSeenCount(seen.size);
    },
    [seen],
  );

  // ───────── filters shared with the 3D view (review D-54), applied on the server (review E-30b) ─────────
  const [filters, setFilters] = useSharedFilters(run.id, codeSystem);
  const since = useDiff(run.id, filters.changedSince?.runId);
  const { query, notApplied, waiting } = useMemo(() => serverFilters(filters, codeSystem, since.data?.id), [filters, codeSystem, since.data?.id]);
  const filtering = Object.keys(query).length > 0;
  const [wantOptions, setWantOptions] = useState(false);
  const storeyGroups = useLineGroups(run.id, GROUP_STOREY, NO_FILTER, wantOptions);
  const codeGroups = useLineGroups(run.id, codeSystem, NO_FILTER, wantOptions);
  const options = useMemo(
    () => ({
      storeys: (storeyGroups.data?.groups ?? []).map((g) => g.path).filter((p) => p !== "" && p !== SEVERAL_STOREYS),
      families: [] as string[],
      models: (run.snapshotVersions?.models ?? []).map((m) => m.traceId).filter((id): id is string => !!id),
      codeSystem,
      groups: (codeGroups.data?.groups ?? []).map((g) => (g.path ? { code: g.path, label: `${g.code ?? g.path} ${g.title}`.trim() } : { code: UNCLASSIFIED, label: "" })),
      classes: [] as string[],
      types: [] as string[],
      materials: [] as string[],
    }),
    [storeyGroups.data, codeGroups.data, run.snapshotVersions?.models, codeSystem],
  );
  const setFilter = <K extends keyof SheetFilters>(key: K, value: SheetFilters[K] | "") => setFilters((f) => ({ ...f, [key]: value || undefined }));
  const notAppliedNames = notApplied.map((k) => (k === "keys" ? t("onlyTheseLines") : t(k)));

  // ───────── edits (review E-30) ─────────
  // The edits' data loads once the first rows have (the same queries as Groups and Lines, so no extra request): started
  // together, they took the browser's connections from the rows and slowed the first paint by about a third
  const firstGroups = useLineGroups(run.id, grouping, query);
  const firstPage = useLinePages(run.id, null, null, !grouping, query);
  const rowsShown = grouping ? firstGroups.isFetched : firstPage.isFetched;
  const shownTotal = grouping ? firstGroups.data?.total : firstPage.data?.pages[0]?.total;
  const overrides = useOverrides(boq.id, rowsShown);
  const manual = useManualItems(boq.id, rowsShown);
  const lists = useCodeLists(run, rowsShown);
  // An edit refused because the session ended is kept in the tab the moment the 401 arrives (BUG-005).
  const editLines = useKeptEditLines(boq.id);
  const saveManual = useKeptSaveManualItem(boq.id);
  const removeManual = useRemoveManualItem(boq.id);
  const shownOverrides = showEdits ? (overrides.data ?? NO_OVERRIDES) : NO_OVERRIDES;
  const records = showEdits ? (manual.data ?? NO_MANUAL) : NO_MANUAL;
  const current = useMemo(() => new Map(shownOverrides.map((o) => [o.lineKey, o])), [shownOverrides]);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [manualDialog, setManualDialog] = useState<{ record?: ManualItemRecord; defaults?: { codes?: Record<string, string>; sortHint?: string } } | null>(null);
  const toConfirm = te("toConfirm");

  /** One edit (any number of lines) by line key, at most `EDIT_BATCH` lines a request: the loaded pages show it once saved. */
  const commit = (changes: Map<string, LineOverrideInput | null>) => {
    for (const part of chunks([...changes])) {
      editLines.mutateAsync(batchFor(new Map(part), current).apply).catch((error: unknown) => toast.error(message(error)));
    }
  };
  // The edits kept when the person was signed out, offered again after signing in (TF-146): saved in order, or discarded.
  const [kept, setKept] = useState<KeptEdit[]>(() => (typeof window === "undefined" || !editable ? [] : takeKeptEdits(boq.id)));
  const sendKept = async () => {
    const batches = kept;
    setKept([]);
    for (const b of batches) await (b.manual ? saveManual.mutateAsync(b.manual) : editLines.mutateAsync(b.apply)).catch((error: unknown) => toast.error(message(error)));
  };
  const change = (key: string, patch: Partial<LineOverrideInput>) => commit(new Map([[key, withChange(current.get(key), key, patch)]]));
  const changeMany = (keys: readonly string[], patch: (key: string) => Partial<LineOverrideInput>) => commit(new Map(keys.map((k) => [k, withChange(current.get(k), k, patch(k))])));
  const askReason = (title: string, summary: string, initial: string | undefined, apply: (reason: string) => void) => setPrompt({ title, summary, initial, apply });
  const editCell = (line: SheetLine, column: EditableCell, value: string): string | undefined => {
    const edit = cellEdit(line, column, value, current.get(line.key), codeSystem, boqFormat.marks);
    // A quantity that can't be read in the firm's number format is never guessed or dropped: the editor stays open.
    // The same for a unit outside the unit registry (QA BUG-031).
    if (edit.kind === "invalid") return edit.problem === "unit" ? te("unknownUnit", { unit: value.trim().slice(0, 40) }) : numberProblem(edit.problem, value);
    if (edit.kind === "change") change(line.key, edit.patch);
    else if (edit.kind === "send") commit(new Map([[line.key, edit.override]]));
    else if (edit.kind === "quantity") {
      const { quantity } = edit;
      const shownValue = quantity === null ? toConfirm : `${boqFormat.quantity(quantity)} ${unitLabel(line.unit)}`;
      askReason(te("quantityTitle"), te("quantitySummary", { line: line.description, value: shownValue }), current.get(line.key)?.reason, (reason) => change(line.key, { quantity, reason }));
    }
  };
  const drop = (from: string, target: { line?: SheetLine; group?: LineGroup }) => {
    const line = seen.get(from);
    if (!editable || !line) return;
    const o = current.get(from);
    const codeOf = (codes: RunLine["codes"]) => (moveSystem ? codes[moveSystem]?.code : undefined);
    if (target.line && target.line.key !== from) {
      const code = codeOf(target.line.codes);
      const moves = moveSystem && code && code !== codeOf(line.codes);
      change(from, { sortAfter: target.line.key, ...(moves ? { codes: { ...(o?.codes ?? {}), [moveSystem]: code } } : {}) });
    } else if (target.group && moveSystem && target.group.path && target.group.code && target.group.code !== codeOf(line.codes)) {
      change(from, { codes: { ...(o?.codes ?? {}), [moveSystem]: target.group.code } });
    }
  };
  const actions: LineActions = {
    restore: (line, field) => {
      const o = current.get(line.key);
      if (o) commit(new Map([[line.key, field === "all" ? null : restoreField(o, field)]]));
    },
    exclude: (line) => askReason(te("excludeTitle", { count: 1 }), line.description, undefined, (reason) => change(line.key, { excluded: true, reason })),
    include: (line) => {
      const o = current.get(line.key);
      if (o) commit(new Map([[line.key, restoreField(o, "excluded")]]));
    },
    markToConfirm: (line) => askReason(te("quantityTitle"), te("quantitySummary", { line: line.description, value: toConfirm }), current.get(line.key)?.reason, (reason) => change(line.key, { quantity: null, reason })),
    addBelow: (line) => setManualDialog({ defaults: { codes: Object.fromEntries(Object.entries(line.codes).map(([s, c]) => [s, c.code])), sortHint: line.key } }),
    editManual: (line) => line.manual && setManualDialog({ record: line.manual }),
    removeManual: (line) => {
      if (!line.manual) return;
      removeManual.mutate(line.manual.id);
      setSelected(null);
    },
    commitCell: (line, column, value) => editCell(line, column, value),
  };

  // ───────── ticks by line key (review E-30b) ─────────
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const check = (keys: readonly string[], on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      for (const k of keys) if (on) next.add(k);
      else next.delete(k);
      return next;
    });
  /**
   * A group's lines (or every line the filters leave, `path` null), ticked or unticked by key without loading them. The
   * box answers at once while the keys are read (review G-004, `useSectionTicks`).
   */
  const ticks = useSectionTicks(checked, check);
  const sectionKeys = (path: string | null, on: boolean): Promise<string[] | null> =>
    fetchLineKeys(run.id, path === null ? null : grouping, path, query).then(
      (page) => {
        if (on && page.truncated) toast(t("large.keysTruncated", { count: page.keys.length }));
        return page.keys;
      },
      (error: unknown) => {
        toast.error(message(error));
        return null;
      },
    );
  const sectionId = (path: string | null) => `${grouping ?? ""}|${JSON.stringify(query)}|${path === null ? "*" : `=${path}`}`;
  const sections: Sections = {
    isTicked: (path) => ticks.isTicked(sectionId(path)),
    isLoading: (path) => ticks.isLoading(sectionId(path)),
    tick: (path, on) => ticks.tick(sectionId(path), on, () => sectionKeys(path, on)),
  };
  const checkedKeys = useMemo(() => [...checked], [checked]);
  const showBulk = editable && checkedKeys.length > 0;
  const editing: Editing = { overrides: shownOverrides, lists, editable, codeSystem, editCell, drop, checked, check };

  // The manual lines the run doesn't have yet, on top; the selected line as it shows, edits included (a pending one
  // from the manual lines, which `saveManual` has read again before it selects the line it saved).
  const pending = useMemo(() => effectiveLines([], [], pendingManual(records, run.createdAt), lists), [records, run.createdAt, lists]);
  const selectedLine = useMemo(() => {
    if (!selected) return undefined;
    const fromPending = pending.find((l) => l.key === selected);
    if (fromPending) return fromPending;
    const line = seen.get(selected);
    return line ? effectiveLines([line], shownOverrides, records, lists)[0] : undefined;
    // `seenCount` changes when a page brings the selected line
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, pending, seen, seenCount, shownOverrides, records, lists]);

  return (
    <div className="flex min-w-0 gap-5" data-testid="large-sheet" data-total={total} data-editable={editable ? "true" : "false"}>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="max-w-[72ch] text-muted-foreground" role="note" data-testid="large-sheet-note">
          {t("large.note", { count: total })} {t("large.positionsNote")}
        </p>
        {kept.length > 0 && (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-l-2 border-[var(--status-error)] pl-3" data-testid="edit-unsaved" data-count={kept.length}>
            <span>{te("notSavedSignedOut", { count: kept.length })}</span>
            <Button variant="outline" onClick={() => void sendKept()} loading={editLines.isPending} data-testid="edit-unsaved-retry">
              {te("retry")}
            </Button>
            <Button variant="ghost" onClick={() => setKept([])} data-testid="edit-unsaved-discard">
              {te("discard")}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <RovingToolbar label={t("filterBar")} className="flex flex-wrap items-center gap-2" data-testid="sheet-filter-bar">
            <label className="flex items-center gap-2">
              <span className="label-caps text-muted-foreground">{t("groupBy")}</span>
              <NativeSelect value={grouping ?? ""} onChange={(e) => setGrouping(e.target.value || null)} data-testid="group-by">
                {systems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value={GROUP_STOREY}>{t("groupStorey")}</option>
                <option value={GROUP_RULE}>{t("groupRule")}</option>
                <option value="">{t("noGrouping")}</option>
              </NativeSelect>
            </label>
            <FilterBar
              filters={filters}
              setFilter={setFilter}
              clear={() => setFilters({})}
              options={options}
              modelNames={modelNames}
              since={{ boqId: boq.id, runId: run.id }}
              counts={filtering && shownTotal !== undefined ? { shown: shownTotal, total } : null}
              comparing={waiting && !since.isError}
              compareFailed={!!filters.changedSince && since.isError}
              onOpen={() => setWantOptions(true)}
            />
          </RovingToolbar>
          <Input type="search" value={filters.q ?? ""} aria-label={t("search")} placeholder={t("searchHint")} onChange={(e) => setFilter("q", e.target.value)} className="w-56 min-w-40" data-testid="sheet-search" />
          {editable && (
            <Button variant="outline" className="ml-auto" onClick={() => setManualDialog({})} data-testid="add-line">
              <Plus aria-hidden />
              {te("addLine")}
            </Button>
          )}
        </div>
        {notAppliedNames.length > 0 && (
          <p className="text-muted-foreground" role="status" data-testid="large-filters-not-applied">
            {t("large.notApplied", { filters: format.list(notAppliedNames, { type: "conjunction" }) })}
          </p>
        )}
        {pending.length > 0 && (
          <section className="flex flex-col gap-1" data-testid="large-sheet-pending" aria-label={t("manualLines")}>
            <h3 className="flex items-baseline gap-3 font-medium">
              {t("manualLines")}
              <span className="font-normal text-muted-foreground">{te("pending")}</span>
            </h3>
            <LineTable lines={pending} codeSystem={codeSystem} selected={selected} onSelect={setSelected} editing={{ ...editing, editable: false }} />
          </section>
        )}
        {grouping ? (
          <Groups key={grouping} run={run} grouping={grouping} codeSystem={codeSystem} ruleLabels={ruleLabels} onSelect={setSelected} selected={selected} remember={remember} editing={editing} query={query} sections={sections} />
        ) : (
          <Lines run={run} grouping={null} codeSystem={codeSystem} path={null} onSelect={setSelected} selected={selected} remember={remember} editing={editing} query={query} onCheckAll={(on) => sections.tick(null, on)} allChecked={sections.isTicked(null)} />
        )}
        {showBulk && (
          <div className="sticky bottom-3 z-20 flex justify-center">
            <BulkBar
              count={checkedKeys.length}
              lists={lists}
              system={codeSystem}
              systemName={codeSystem ? (systemNames.get(codeSystem) ?? codeSystem) : ""}
              onMove={(code) => changeMany(checkedKeys, (k) => ({ codes: { ...(current.get(k)?.codes ?? {}), [codeSystem!]: code } }))}
              onExclude={() =>
                askReason(te("excludeTitle", { count: checkedKeys.length }), te("excludeSummary", { count: checkedKeys.length }), undefined, (reason) => changeMany(checkedKeys, () => ({ excluded: true, reason })))
              }
              onRestore={() => commit(new Map(checkedKeys.filter((k) => current.has(k)).map((k) => [k, null])))}
              onClear={() => setChecked(new Set())}
              actions={extensions("sheet.selectionActions").map((a) => (
                <a.Action key={a.id} boqId={boq.id} runId={run.id} lineKeys={checkedKeys} />
              ))}
            />
          </div>
        )}
      </div>
      {/* A manual line saved since the run (just saved, or picked from the list on top) has no line in the run until the
          next run places it: its own detail, no `/lines/by-key` read (review G-057). */}
      {selectedLine?.pending ? (
        <PendingLineDetail line={selectedLine} editable={editable} systemNames={systemNames} actions={actions} onClose={() => setSelected(null)} />
      ) : selected && (
        <LineDetailPanel
          run={run}
          lineKey={selected}
          groupBy={codeSystem}
          showIn3dHref={showIn3d?.(selected)}
          modelNames={modelNames}
          systemNames={systemNames}
          onSelect={setSelected}
          onClose={() => setSelected(null)}
          describe={(key) => seen.get(key)?.description}
          sheetLine={selectedLine}
          boq={boq}
          actions={actions}
          editable={editable}
        >
          {selectedLine && (editable || selectedLine.edit || selectedLine.excluded) && <LineEdits line={selectedLine} editable={editable} systemNames={systemNames} actions={actions} />}
        </LineDetailPanel>
      )}
      {prompt && (
        <ReasonDialog
          title={prompt.title}
          summary={prompt.summary}
          initial={prompt.initial}
          onClose={() => setPrompt(null)}
          onConfirm={(reason) => {
            prompt.apply(reason);
            setPrompt(null);
          }}
        />
      )}
      {manualDialog && (
        <ManualLineDialog
          run={run}
          systems={systems}
          lists={lists}
          record={manualDialog.record}
          defaults={manualDialog.defaults}
          lines={[...seen.values()].filter((l) => l.key !== manualDialog.record?.item.id)}
          saving={saveManual.isPending}
          error={saveManual.error}
          onClose={() => {
            saveManual.reset();
            setManualDialog(null);
          }}
          onSave={(input) =>
            saveManual.mutate(
              { id: manualDialog.record?.id, input },
              {
                onSuccess: (rec) => {
                  setManualDialog(null);
                  setSelected(rec.item.id);
                },
              },
            )
          }
        />
      )}
    </div>
  );
}

/** The whole-section ticks (review E-30b, G-004): `path` names a group, null every line the filters leave. */
type Sections = { isTicked: (path: string | null) => boolean; isLoading: (path: string | null) => boolean; tick: (path: string | null, on: boolean) => void };

type RowProps = { run: Run; codeSystem: string | null; onSelect: (key: string) => void; selected: string | null; remember: (lines: RunLine[]) => void; editing: Editing; query: LineFilterQuery };

function Groups({
  run,
  grouping,
  ruleLabels,
  sections,
  ...rest
}: RowProps & { grouping: string; ruleLabels: ReadonlyMap<string, string>; sections: Sections }) {
  const t = useTranslations("boqs.sheet");
  const groups = useLineGroups(run.id, grouping, rest.query);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [over, setOver] = useState<string | null>(null);
  const ordered = useMemo(() => orderGroups(groups.data?.groups ?? [], grouping), [groups.data, grouping]);
  const { editing } = rest;
  // A group dropped onto moves the line to its code (the grouping's classification only: a storey is no code).
  const droppable = (g: LineGroup) => editing.editable && !isBuiltInGrouping(grouping) && g.path !== "";
  if (groups.isError) return <InlineError error={groups.error} onRetry={() => groups.refetch()} />;
  if (!groups.data) return <LoadingText>{t("loading")}</LoadingText>;
  // A section's name (review E-30): a code and its title, a storey, a rule's label, or a built-in section.
  const heading = (g: LineGroup): { code: string; title: string } => {
    if (grouping === GROUP_STOREY) return { code: "", title: g.path === "" ? t("noStorey") : g.path === SEVERAL_STOREYS ? t("severalStoreys") : g.path };
    if (grouping === GROUP_RULE) return { code: "", title: g.path === MANUAL_LINES ? t("manualLines") : (ruleLabels.get(g.path) ?? g.path) };
    return { code: g.path ? (g.code ?? "") : "", title: g.path ? g.title : t("unclassified") };
  };
  return (
    <ul className="flex flex-col divide-y divide-border border-y border-border" aria-label={t("tableLabel")}>
      {ordered.map((g) => {
        const isOpen = open.has(g.path);
        const name = heading(g);
        return (
          <li key={g.path} className="flex flex-col" data-testid="sheet-group" data-path={g.path} data-open={isOpen ? "true" : "false"}>
            <div
              className={cn("flex items-center gap-2", over === g.path && "bg-muted outline-2 -outline-offset-2 outline-[var(--link)]")}
              onDragOver={(e) => {
                if (!droppable(g) || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
                e.preventDefault();
                setOver(g.path);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                setOver(null);
                const from = e.dataTransfer.getData(DRAG_TYPE);
                if (from) editing.drop(from, { group: g });
              }}
              data-testid="sheet-group-row"
            >
              {editing.editable && (
                <input
                  type="checkbox"
                  aria-label={t("large.selectGroup", { group: `${name.code} ${name.title}`.trim() })}
                  checked={sections.isTicked(g.path)}
                  aria-busy={sections.isLoading(g.path) || undefined}
                  onChange={(e) => sections.tick(g.path, e.target.checked)}
                  data-testid="group-check"
                />
              )}
              <button
                type="button"
                className="flex flex-1 items-center gap-2 py-2 text-left hover:bg-muted"
                aria-expanded={isOpen}
                onClick={() => setOpen((o) => (o.has(g.path) ? new Set([...o].filter((p) => p !== g.path)) : new Set([...o, g.path])))}
                data-testid="sheet-group-toggle"
              >
                {isOpen ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                <GroupHeading group={g} {...name} />
              </button>
            </div>
            {isOpen && <Lines run={run} grouping={grouping} path={g.path} {...rest} onCheckAll={(on) => sections.tick(g.path, on)} allChecked={sections.isTicked(g.path)} />}
          </li>
        );
      })}
    </ul>
  );
}

function GroupHeading({ group, code, title }: { group: LineGroup; code: string; title: string }) {
  const t = useTranslations("boqs.sheet");
  const unitLabel = useUnit();
  const boqFormat = useBoqFormat();
  // The server's subtotal as shown (review D-09): in the project's imperial units when the engine converted the lines.
  const { unit, quantity } = shownGroup(group);
  return (
    <span className="flex flex-1 flex-wrap items-baseline gap-x-3 font-medium">
      <span className="font-mono">{code}</span>
      <span className="flex-1">{title}</span>
      <span className="font-normal text-muted-foreground">{t("groupLines", { count: group.lineCount })}</span>
      {unit && quantity !== null && (
        <span className="tabular-nums" data-testid="sheet-group-subtotal">
          {boqFormat.quantity(quantity)} {unitLabel(unit)}
        </span>
      )}
    </span>
  );
}

function Lines({
  run,
  grouping,
  codeSystem,
  path,
  onSelect,
  selected,
  remember,
  editing,
  query,
  onCheckAll,
  allChecked,
}: RowProps & { grouping: string | null; path: string | null; onCheckAll: (on: boolean) => void; allChecked?: boolean }) {
  const t = useTranslations("boqs.sheet");
  const pages = useLinePages(run.id, grouping, path, true, query);
  const raw = useMemo(() => (pages.data?.pages ?? []).flatMap((p) => p.items), [pages.data]);
  useEffect(() => remember(raw), [raw, remember]);
  // The edits by line key over the loaded lines: a saved edit (anyone's) shows here at once (review E-30).
  const lines = useMemo(() => effectiveLines(raw, editing.overrides, [], editing.lists), [raw, editing.overrides, editing.lists]);
  if (pages.isError && !pages.data) return <InlineError error={pages.error} onRetry={() => pages.refetch()} />;
  if (!pages.data) return <LoadingText className="py-2">{t("loading")}</LoadingText>;
  return (
    <div className="flex flex-col gap-2 pb-3">
      <LineTable lines={lines} codeSystem={codeSystem} selected={selected} onSelect={onSelect} editing={editing} onCheckAll={onCheckAll} allChecked={allChecked} checkAllLabel={path === null ? t("large.selectFiltered") : undefined} />
      {pages.hasNextPage && (
        <Button variant="outline" className="self-start" loading={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()} data-testid="sheet-more-lines">
          {t("large.more")}
        </Button>
      )}
    </div>
  );
}

/** The lines of a page (exported for its tests): a click selects a line, a double-click or Enter on a cell edits it. */
export function LineTable({
  lines,
  codeSystem,
  selected,
  onSelect,
  editing,
  onCheckAll,
  allChecked,
  checkAllLabel,
}: {
  lines: readonly SheetLine[];
  codeSystem: string | null;
  selected: string | null;
  onSelect: (key: string) => void;
  editing: Editing;
  onCheckAll?: (on: boolean) => void;
  allChecked?: boolean;
  checkAllLabel?: string;
}) {
  const t = useTranslations("boqs.sheet");
  const te = useTranslations("boqs.edits");
  const unitLabel = useUnit();
  const boqFormat = useBoqFormat();
  const [cell, setCell] = useState<{ key: string; column: EditableCell } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);
  const list = codeSystem ? editing.lists.get(codeSystem) : undefined;
  const codeItems = useMemo(() => (list ? [...list.values()].map((c) => ({ value: c.code, label: c.code, hint: c.title })) : []), [list]);
  const keys = useMemo(() => lines.filter((l) => !l.pending).map((l) => l.key), [lines]);
  const tickable = editing.editable;
  // A click selects the line, which opens its detail and narrows the table, as in the sheet (TF-104, review G-003). On
  // an editable cell of a line not selected yet it waits out the double-click time, so the second click of a
  // double-click lands on the same cell and edits it; the cell is the one the first click was on.
  const firstCell = useRef<EditableCell | null>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (clickTimer.current) clearTimeout(clickTimer.current);
    },
    [],
  );
  const canEditCell = (l: SheetLine, column: EditableCell) => editing.editable && !l.pending && (column !== "item" || !!list);
  const isEdited = (l: SheetLine, column: EditableCell) => cell?.key === l.key && cell.column === column;
  /** A cell's props: editable ones are marked for the row's click; the one being edited keeps its clicks (its picker's too). */
  const cellProps = (l: SheetLine, column: EditableCell) => ({
    "data-editable-column": canEditCell(l, column) ? column : undefined,
    onClick: (e: React.MouseEvent) => isEdited(l, column) && e.stopPropagation(),
    onDoubleClick: (e: React.MouseEvent) => isEdited(l, column) && e.stopPropagation(),
  });
  const commitCell = (line: SheetLine, column: EditableCell, value: string): string | undefined => {
    const refused = editing.editCell(line, column, value);
    if (!refused) setCell(null);
    return refused;
  };
  /**
   * A cell: its editor while edited, else (on a line that can be edited) a button that the keyboard edits it with (Enter
   * or Space; a mouse click goes on to the row, which selects the line, and a double-click edits), else its text.
   */
  const editableCell = (l: SheetLine, column: EditableCell, text: string, label: string, testId: string) => {
    if (isEdited(l, column)) {
      if (column === "item")
        return <SearchPicker items={codeItems} value={undefined} onPick={(v) => commitCell(l, "item", v)} onDismiss={() => setCell(null)} autoFocus portal label={label} empty="—" className="min-w-40" data-testid="large-cell-input" />;
      // The registry's units, not free text (QA BUG-031).
      if (column === "unit")
        return <UnitCellPicker unitLabel={unitLabel} label={label} onCommit={(v) => commitCell(l, "unit", v)} onCancel={() => setCell(null)} className="min-w-24" data-testid="large-cell-input" />;
      return (
        <CellInput
          initial={column === "quantity" ? (l.quantity === null ? "" : boqFormat.plain(l.quantity)) : l.description}
          label={label}
          align={column === "quantity" ? "right" : undefined}
          maxLength={column === "description" ? LIMITS.lineText : undefined}
          onCommit={(value) => commitCell(l, column, value)}
          onCancel={() => setCell(null)}
          testId={column === "quantity" ? "large-quantity-input" : "large-cell-input"}
        />
      );
    }
    if (!canEditCell(l, column)) return text;
    return (
      <button
        type="button"
        className={cn("text-left hover:underline", column === "quantity" && "tabular-nums")}
        aria-label={label}
        onClick={(e) => {
          if (e.detail !== 0) return;
          e.stopPropagation();
          setCell({ key: l.key, column });
        }}
        data-testid={testId}
      >
        {text}
      </button>
    );
  };
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {tickable && (
            <TableHead className="w-8">
              {onCheckAll && <input type="checkbox" aria-label={checkAllLabel ?? te("selectAll")} checked={!!allChecked || (keys.length > 0 && keys.every((k) => editing.checked.has(k)))} onChange={(e) => onCheckAll(e.target.checked)} data-testid="check-all" />}
            </TableHead>
          )}
          <TableHead>{t("col.positionNo")}</TableHead>
          <TableHead>{t("col.item")}</TableHead>
          <TableHead>{t("col.description")}</TableHead>
          <TableHead>{t("col.unit")}</TableHead>
          <TableHead className="text-right">{t("col.quantity")}</TableHead>
          <TableHead>{t("col.source")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((l) => {
          const own = shown(l);
          const quantityText = own.quantity === null ? "—" : boqFormat.quantity(own.quantity);
          const description = shownDescription(l, codeSystem);
          const canDrag = editing.editable && !l.pending && !cell;
          return (
            <TableRow
              key={l.key}
              className={cn("cursor-pointer", selected === l.key && "bg-muted", l.excluded && "text-muted-foreground line-through", over === l.key && "outline-2 -outline-offset-2 outline-[var(--link)]")}
              onMouseDown={(e) => {
                if (e.detail <= 1) firstCell.current = ((e.target as HTMLElement).closest<HTMLElement>("[data-editable-column]")?.dataset.editableColumn as EditableCell | undefined) ?? null;
              }}
              onClick={(e) => {
                if (e.detail > 1) return;
                if (clickTimer.current) clearTimeout(clickTimer.current);
                clickTimer.current = null;
                if (selected === l.key || !firstCell.current) return onSelect(l.key);
                clickTimer.current = setTimeout(() => onSelect(l.key), DOUBLE_CLICK_MS);
              }}
              onDoubleClick={() => {
                if (clickTimer.current) clearTimeout(clickTimer.current);
                clickTimer.current = null;
                const column = firstCell.current;
                onSelect(l.key);
                if (column && canEditCell(l, column)) setCell({ key: l.key, column });
              }}
              draggable={canDrag}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPE, l.key);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                if (!editing.editable || l.pending || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
                e.preventDefault();
                setOver(l.key);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                setOver(null);
                const from = e.dataTransfer.getData(DRAG_TYPE);
                if (from) editing.drop(from, { line: l });
              }}
              data-testid="sheet-line"
              data-key={l.key}
              data-edited={l.edit ? "true" : undefined}
              data-excluded={l.excluded ? "true" : undefined}
            >
              {tickable && (
                <TableCell onClick={(e) => e.stopPropagation()}>
                  {!l.pending && (
                    <input
                      type="checkbox"
                      aria-label={te("selectLine", { line: l.description })}
                      checked={editing.checked.has(l.key)}
                      onChange={() => {}}
                      onClick={(e) => {
                        const on = !editing.checked.has(l.key);
                        editing.check(e.shiftKey ? keyRange(keys, anchor.current, l.key) : [l.key], on);
                        anchor.current = l.key;
                      }}
                      data-testid="line-check"
                    />
                  )}
                </TableCell>
              )}
              <TableCell className="tabular-nums" data-testid="position-no">
                {l.positionNo ?? ""}
              </TableCell>
              <TableCell className="font-mono" {...cellProps(l, "item")}>
                {codeSystem ? editableCell(l, "item", l.codes[codeSystem]?.code ?? "", t("large.editItem", { line: l.description }), "large-item") : ""}
              </TableCell>
              <TableCell {...cellProps(l, "description")}>
                {editing.editable && !l.pending ? (
                  editableCell(l, "description", description, t("large.editDescription", { line: l.description }), "large-description")
                ) : (
                  <button type="button" className="text-left hover:underline" onClick={() => onSelect(l.key)}>
                    {description}
                  </button>
                )}
              </TableCell>
              <TableCell {...cellProps(l, "unit")}>{editableCell(l, "unit", unitLabel(own.unit), t("large.editUnit", { line: l.description }), "large-unit")}</TableCell>
              <TableCell className="text-right tabular-nums" {...cellProps(l, "quantity")}>
                {editableCell(l, "quantity", quantityText, t("large.editQuantity", { line: l.description }), "large-quantity")}
              </TableCell>
              <TableCell>
                <SourceTag source={l.source} toConfirm={l.toConfirm} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * A cell while it is edited: Enter or leaving it commits, Escape cancels. A value that is refused (`onCommit` answers
 * why, BUG-002) keeps the editor open with what was typed, marked invalid, and the reason is shown.
 */
function CellInput({ initial, label, align, maxLength, onCommit, onCancel, testId }: { initial: string; label: string; align?: "right"; maxLength?: number; onCommit: (value: string) => string | undefined; onCancel: () => void; testId: string }) {
  const [value, setValue] = useState(initial);
  const [problem, setProblem] = useState<string>();
  // One toast per editor: refusing again replaces the message instead of stacking another.
  const problemToast = useId();
  const problemId = useId();
  // A paste longer than the limit is cut by the input: said here and in a toast that outlives the editor (QA BUG-075).
  const te = useTranslations("boqs.edits");
  const paste = useCutPaste(maxLength);
  const cutId = useId();
  // Once: Enter commits and the input goes, which blurs it.
  const done = useRef(false);
  const finish = (commit: boolean) => {
    if (done.current) return;
    if (!commit) {
      done.current = true;
      toast.dismiss(problemToast);
      return onCancel();
    }
    const refused = onCommit(value);
    setProblem(refused);
    if (refused) toast.error(refused, { id: problemToast });
    else {
      done.current = true;
      toast.dismiss(problemToast);
    }
  };
  return (
    <>
      <input
        autoFocus
        inputMode={align === "right" ? "decimal" : undefined}
        aria-label={label}
        aria-invalid={problem ? true : undefined}
        aria-describedby={[problem ? problemId : "", paste.cut ? cutId : ""].join(" ").trim() || undefined}
        maxLength={maxLength}
        value={value}
        onPaste={paste.onPaste}
        onChange={(e) => {
          setValue(e.target.value);
          setProblem(undefined);
          if (paste.changed(e.target.value)) toast.warning(te("pasteCut", { max: maxLength ?? 0 }), { id: cutId });
        }}
        onKeyDown={(e) => {
          // preventDefault: the same Enter must not submit the reason dialog that opens.
          if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
          } else if (e.key === "Escape") finish(false);
        }}
        onBlur={() => finish(true)}
        className={cn("h-7 w-full min-w-24 rounded-[var(--radius)] border border-border bg-background px-1.5", align === "right" && "w-28 text-right tabular-nums", problem && "border-error")}
        data-testid={testId}
      />
      {problem && <span id={problemId} className="sr-only" data-testid="large-cell-problem">{problem}</span>}
      {paste.cut && <span id={cutId} role="alert" className="sr-only" data-testid="large-cell-cut">{te("pasteCut", { max: maxLength ?? 0 })}</span>}
    </>
  );
}
