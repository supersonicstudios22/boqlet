"use client";

import { useGuide } from "@/features/guide/use-guide";
import { Tooltip } from "@/components/ui/tooltip";
import { memo, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { getCoreRowModel, useReactTable, type ColumnDef, type VisibilityState } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, BookOpen, Box, ChevronDown, ChevronRight, Columns3, Download, Ellipsis, FileUp, GripVertical, PanelRightClose, Pencil, Plus, Undo2 } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { PanelHeading } from "@/components/ui/panel";
import { noticeRowClass } from "@/components/ui/notice";
import { StatusEnd } from "@/components/shell/page-chrome";
import { useOpenQuestions } from "@/features/questions/use-open-questions";
import { OutlinePanel } from "./outline-panel";
import { toast } from "sonner";
import { useLineParam } from "./line-param";
import { useFormatter, useTranslations } from "next-intl";
import type { Boq, Run } from "@/api/hooks/boqs";
import { useQueryClient } from "@tanstack/react-query";
import { useManualItems, useOverrides, useRemoveManualItem, type EditBatch, type LineOverride, type LineOverrideInput, type ManualItemRecord } from "@/api/hooks/edits";
import { isUnavailable } from "@/api/errors";
import { keys as queryKeys } from "@/api/keys";
import { useBoqPresence } from "@/features/boqs/presence";
import { onApiResumed, onLineEdited } from "@/realtime/boq-events";
import { generateAndExport, useExportRun } from "@/api/hooks/exports";
import { useMe, useUpdatePreferences } from "@/api/hooks/me";
import { SERVER_GROUPED_ABOVE, useLines, usePresetVersion, useWarnings } from "@/api/hooks/sheet";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SHEET_GRID_ID, takeGridFocusRequest } from "@/features/boqs/workspace-shortcuts";
import { RovingToolbar } from "@/components/roving-toolbar";
import { createPortal } from "react-dom";
import { Input } from "@/components/ui/input";
import { useOrg } from "@/features/orgs/org-context";
import { SearchPicker } from "@/features/questions/search-picker";
import { LazyModelViewer } from "@/features/viewer/lazy-viewer";
import { showIn3dHref, viewerModels } from "@/features/viewer/viewer-tab";
import { cn } from "@/lib/utils";
import { useHeldWhileTyping } from "@/lib/held-while-typing";
import dynamic from "next/dynamic";
// Opened on demand: kept out of the workspace's first load (the page's bundle budget, DEC-197).
/** The 3D view beside the sheet, re-rendered only when its own inputs change: not on every key typed in the search (review E-33). */
const SideModelViewer = memo(LazyModelViewer);
// The line detail loads with the first line opened (review E-33): the workspace's first load is the grid.
const LineDetailPanel = dynamic(() => import("./line-detail").then((m) => m.LineDetailPanel), { ssr: false, loading: () => <LoadingLines /> });
const ReasonDialog = dynamic(() => import("./edit-dialogs").then((m) => m.ReasonDialog), { ssr: false });
const ManualLineDialog = dynamic(() => import("./edit-dialogs").then((m) => m.ManualLineDialog), { ssr: false });
const LineImportDialog = dynamic(() => import("./line-import-dialog").then((m) => m.LineImportDialog), { ssr: false });
import { exportChoice } from "./export-choice";
import { ExportStaleDialog } from "./export-dialog";
import { inFlightEdits, landedAfterMine } from "./in-flight";
import { batchFor, cellEdit, DOUBLE_CLICK_MS, linkedLines, restoreField, shownLines, takeLinesFromUndo, withChange, type CodeLists, type EditField, type SheetLine, type UndoBatch } from "./edits";
import { LargeSheet } from "./large-sheet";
import { LineTotalGate } from "./line-total-gate";
import { LineEdits, PendingLineDetail, type LineActions } from "./line-edits";
import { SystemRulesHint } from "@/features/setup/system-rules-hint";
import { buildRows, codeSystemOf, facets, filterLines, GROUP_RULE, GROUP_STOREY, isBuiltInGrouping, linesInGroup, MANUAL_LINES, nextSort, SEVERAL_STOREYS, topGroups, UNCLASSIFIED, type GroupRow, type Row, type SheetFilters, type SheetSort, type SortColumn, shownDescription, shown, shownInOtherUnit, storeysOf } from "./model";
import { columnTrack, DENSITIES, fitWidth, readColumnWidths, rowHeight, saveColumnWidths, clampWidth, selectedRowHeight, type ColumnWidths, type Density } from "./sheet-layout";
import { SourceLegend, SourceWord } from "./status-mark";
import { textOrigin } from "./line-origin";
import { useRunPresets } from "./run-presets";
import { libraryHref } from "@/features/library/links";
import { FilterBar, useFilterContext } from "./filter-bar";
import { useSharedFilters } from "./filter-store";
import { factOptions } from "./shared-filter";
import { useCodeLists, useCodeListSeparators } from "./use-code-lists";
import { positionNumbers } from "./positions";
import { SourcesPanel } from "./not-in-models";
import { WarningsList } from "./warnings-bar";
import { extensions } from "@/extensions";
import { useUnit } from "@/i18n/units";
import { UnitCellPicker } from "./unit-picker";
import { useBoqFormat } from "@/i18n/boq-format";
import { useNumberProblem } from "@/i18n/use-number-problem";
import { LIMITS } from "@/lib/limits";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines, LoadingText } from "@/components/loading";
import { rememberUndo, takeKeptEdits, useKeptEditLines, useKeptSaveManualItem, type KeptEdit } from "./kept-edits";
import { keepFocusIn, useRefocusWhenLost } from "@/lib/focus";
import { useCutPaste } from "@/lib/cut-paste";
import { useRegisterCommands } from "@/features/command-palette/commands";
import { ColumnWidthsDialog } from "./column-widths-dialog";
import { BulkBar } from "./bulk-bar";

/** Screens where the sheet has room for every default column and opens the model beside it (F07 §9). */
const WIDE = "(min-width: 1280px)";

/** Screens where the model and the line detail sit beside the table; narrower, they lie over it (P64). */
const ROOMY = "(min-width: 1024px)";

/** Whether the screen matches a media query, following resizes (true while rendering on the server). */
function useMedia(media: string): boolean {
  return useSyncExternalStore(
    (change) => {
      const query = window.matchMedia(media);
      query.addEventListener("change", change);
      return () => query.removeEventListener("change", change);
    },
    () => window.matchMedia(media).matches,
    () => true,
  );
}

/** Whether the screen is at least 1280 px wide, following resizes. */
function useWide(): boolean {
  return useMedia(WIDE);
}

/**
 * Row heights follow the density switch (review C-06: 28 / 32 / 36 px, `sheet-layout.ts`); rows are virtualised at that
 * fixed height (architecture.md performance budget) unless "Wrap text" is on, when the virtualiser measures each row.
 */
/** The sheet's share of the width beside the model on a first visit (%): the model opens narrow (review C-03). */
const DEFAULT_SPLIT = 68;
/** The line detail drawer's width (px): default, least and most. */
const DRAWER = { initial: 440, min: 320, max: 960 } as const;
/** Room under the last row while the bulk bar floats over the grid's foot, so it never hides a line (review C-01). */
const BULK_SPACE = 64;
/** F06 §6: the last 20 edits can be undone. */
const UNDO_DEPTH = 20;
const DRAG_TYPE = "application/x-boqlet-line";

type EditableColumn = "item" | "description" | "unit" | "quantity";
const FIELD_OF: Record<EditableColumn, EditField> = { item: "codes", description: "description", unit: "unit", quantity: "quantity" };

interface ColumnMeta {
  id: string;
  width: string;
  align?: "right";
  /** Columns that can be switched off. */
  optional?: boolean;
  /** A cell the sheet edits in place (F06 §6). */
  editable?: EditableColumn;
  cell: (line: SheetLine) => React.ReactNode;
  /** The engine's value, shown on hover over an edited cell. */
  engine?: (line: SheetLine) => string | undefined;
  /** The header's text is for screen readers only (the status gutter). */
  srHeader?: boolean;
  /** Replaces the cell's usual padding and alignment. */
  cellClass?: string;
  /** A header click sorts the lines by this (review C-06). */
  sort?: SortColumn;
  /** What the header means, on hover (the Source marks' legend). */
  headerHint?: React.ReactNode;
  /** A small mark before the cell's text, with its hint (where a description comes from, ease-of-use plan §5.3). */
  mark?: (line: SheetLine) => React.ReactNode;
}

interface GroupLabels {
  unclassified: string;
  /** The built-in sections (review C-07). */
  noStorey: string;
  severalStoreys: string;
  manualLines: string;
  lines: (count: number) => string;
  addLine: (name: string) => string;
}

/** What a row can ask the sheet to do. One stable object, so memoised rows don't re-render. */
interface RowApi {
  click: (key: string) => void;
  check: (key: string, range: boolean) => void;
  startEdit: (key: string, column: EditableColumn) => void;
  /** Answers why the value is refused (the editor then stays open and says so, BUG-002); nothing when it is taken. */
  commitEdit: (key: string, column: EditableColumn, value: string) => string | undefined;
  cancelEdit: () => void;
  drop: (from: string, target: { line?: string; group?: GroupRow }) => void;
  addToGroup: (group: GroupRow) => void;
  toggleGroup: (id: string) => void;
  /** Selects a group row: the model highlights the elements of its lines (F07 §9). */
  selectGroup: (id: string) => void;
}

type UndoEntry = ({ kind: "batch" } & UndoBatch) | { kind: "manualAdded"; recordId: string };
type Prompt = { title: string; summary: string; initial?: string; apply: (reason: string) => void };

/**
 * The BoQ sheet (F06 §1–4, §6–7, §10, §11): every line of the run, grouped by any attached
 * classification with subtotals, filters that never change the data, toggleable columns, the line
 * detail beside it. On the working version, leads and estimators edit it like a spreadsheet:
 * double-click a description, unit, quantity or Item cell, or by keyboard pick the line (arrows up and
 * down), its cell (arrows left and right) and press F2 or Enter; drag a line onto another to
 * reorder it, or onto a group to move it there; tick lines for bulk moves and exclusions; Ctrl+Z
 * undoes the last 20 edits; "Add line" adds a manual line. Edits show at once (the BoQ's current
 * edits laid over the run's lines, `edits.ts`) and apply on the next run.
 *
 * Performance (F06-AC11, 20,000 lines): rows are virtualised at a fixed height in `SheetGrid`, so a
 * scroll re-renders neither the toolbar nor the rows already on screen (`LineRowView` is memoised
 * and gets only stable props).
 */

type SheetProps = {
  run: Run;
  boq: Boq;
  readOnly?: boolean;
  frozen?: { overrides?: LineOverride[]; manualItems?: ManualItemRecord[] };
  /** An earlier run opened read-only (review D-33): its lines with the edits it ran with, none of today's. */
  asRun?: boolean;
};

/**
 * The BoQ sheet: every line in the browser up to `SERVER_GROUPED_ABOVE` lines (F06 §1); above that, grouped on the
 * server and loaded a group at a time (`LargeSheet`, review B-19), so a very large BoQ never downloads at once.
 */
export function Sheet(props: SheetProps) {
  const { org } = useOrg();
  return <LineTotalGate runId={props.run.id}>{(total) => <SheetOf {...props} total={total} org={org.slug} />}</LineTotalGate>;
}

function SheetOf({ total, org, ...props }: SheetProps & { total: number; org: string }) {
  if (total > SERVER_GROUPED_ABOVE) {
    const base = `/${org}/projects/${props.boq.projectId}/boqs/${props.boq.id}`;
    const hasModels = (props.run.snapshotVersions?.models?.length ?? 0) > 0;
    // The working version's current run shows its edits and, for leads and estimators, takes new ones (review E-30).
    const working = !props.readOnly && !props.frozen && !props.asRun && props.boq.currentRevision.currentRun?.id === props.run.id;
    return (
      <LargeSheet
        run={props.run}
        boq={props.boq}
        total={total}
        showIn3d={hasModels ? (key) => showIn3dHref(base, { line: key }) : undefined}
        showEdits={working}
        editable={working && props.boq.currentRevision.permissions.editLines === true}
      />
    );
  }
  return <FullSheet {...props} />;
}

function FullSheet({ run, boq, readOnly = false, frozen, asRun = false }: SheetProps) {
  const unitLabel = useUnit();
  const t = useTranslations("boqs.sheet");
  const te = useTranslations("boqs.edits");
  const tn = useTranslations("boqs.notInModels");
  const message = useErrorMessage();
  const lines = useLines(run.id);
  // The run's warnings (F06 §8): one button in the tabs row, the list above the sheet while it is open (review C-01).
  const warnings = useWarnings(run.id);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const me = useMe();
  const savePreferences = useUpdatePreferences();
  const exporting = useExportRun(run.id);
  // The first-run checklist's "Save a version or export Excel" (DEC-419).
  const { markSeen: markGuide } = useGuide();
  useEffect(() => {
    if (exporting.isSuccess) markGuide("done.export");
  }, [exporting.isSuccess, markGuide]);
  // F12: the run's Excel, grouped as the sheet is; a toast while the job runs, then the download.
  const exportLastRun = () => {
    setStaleExport(null);
    const id = toast.loading(t("exporting"));
    exporting.mutate(
      { groupBy },
      {
        onSuccess: (e) => toast.success(t("exported", { file: e.fileName }), { id }),
        onError: (err) => toast.error(message(err), { id }),
      },
    );
  };
  // A-41 (DEC-38): with edits or answers waiting for the next run, ask first; the default generates, then exports.
  const [staleExport, setStaleExport] = useState<{ pending: string[]; canGenerate: boolean } | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const exportExcel = () => {
    const choice = exportChoice(boq, run, !!frozen || readOnly);
    if (choice.ask) setStaleExport({ pending: choice.pending, canGenerate: choice.canGenerate });
    else exportLastRun();
  };
  const exportAfterGenerating = () => {
    setStaleExport(null);
    setRegenerating(true);
    const id = toast.loading(t("exportStale.generating"));
    const revisionId = boq.currentRevision.id;
    void generateAndExport(revisionId, groupBy ?? null, () =>
      Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.boq(boq.id) }), queryClient.invalidateQueries({ queryKey: queryKeys.runs(revisionId) })]),
    )
      .then((e) => toast.success(t("exported", { file: e.fileName }), { id }))
      .catch((err: unknown) =>
        toast.error((err as { generateFailed?: boolean }).generateFailed ? t("exportStale.generateFailed", { message: (err as Error).message }) : message(err), { id }),
      )
      .finally(() => setRegenerating(false));
  };
  const { org } = useOrg();
  const base = `/${org.slug}/projects/${boq.projectId}/boqs/${boq.id}`;
  const overrides = useOverrides(boq.id);
  const manual = useManualItems(boq.id);
  const lists = useCodeLists(run);
  // The rule set and item lists the run used, for the warnings' links into the Library (ease-of-use plan §6).
  const runPresets = useRunPresets(run);
  const editLines = useKeptEditLines(boq.id);
  const saveManual = useKeptSaveManualItem(boq.id);
  const removeManual = useRemoveManualItem(boq.id);
  // Edits are for the working version's current run, by leads and estimators (F06 §6, §11).
  // A saved version opened read-only (F09 §3) shares its run with the next working version: `readOnly` wins.
  const editable = !readOnly && boq.currentRevision.permissions.editLines === true && boq.currentRevision.currentRun?.id === run.id;

  const systems = useMemo(() => run.classifications ?? [], [run.classifications]);
  const systemNames = useMemo(() => new Map(systems.map((s) => [s.id, s.name])), [systems]);
  const modelNames = useMemo(() => new Map((run.models ?? []).map((m) => [m.id, m.fileName])), [run.models]);
  // "Group by": a classification, or by storey or "measured as" (review C-07, DEC-58). Without a classification the
  // sheet opens by storey when its lines have storeys, so it reads in sections rather than as one flat list.
  const [groupChoice, setGroupChoice] = useState<string | null | undefined>(undefined);
  const hasStoreys = useMemo(() => (lines.data ?? []).some((l) => storeysOf(l.location).length > 0), [lines.data]);
  const groupBy = groupChoice !== undefined ? groupChoice : (systems[0]?.id ?? (hasStoreys ? GROUP_STOREY : null));
  // Codes, item texts and position numbers come from a classification: the grouping one, or the first under a built-in grouping.
  const codeSystem = codeSystemOf(groupBy, systems);
  // Code moves (drag onto a group, a group's "Add line") only while grouping by a classification: a storey is no code.
  const moveSystem = isBuiltInGrouping(groupBy) ? null : groupBy;
  const ruleSet = usePresetVersion(groupBy === GROUP_RULE ? run.snapshotVersions?.ruleSetVersionId : undefined);
  const ruleLabels = useMemo(() => {
    const doc = (ruleSet.data?.flattened ?? ruleSet.data?.doc) as { items?: { id: string; label?: string }[]; derived?: { id: string; label?: string }[] } | undefined;
    return new Map([...(doc?.items ?? []), ...(doc?.derived ?? [])].flatMap((r) => (r.label ? [[r.id, r.label] as const] : [])));
  }, [ruleSet.data]);
  // Shared with the 3D view beside the sheet and the Viewer tab (review D-54, F07 §9).
  const [filters, setFilters] = useSharedFilters(run.id, codeSystem);
  const [wantFacts, setWantFacts] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  // Review C-06 (DEC-46): a header sorts the lines inside their groups; the sheet's own order is the default.
  const [sort, setSort] = useState<SheetSort | null>(null);
  // Column widths are per BoQ in this browser (dragged or auto-fitted); density and "Wrap text" are the user's.
  const [widths, setWidths] = useState<ColumnWidths>(() => (typeof window === "undefined" ? {} : readColumnWidths(boq.id)));
  const resizeColumn = useCallback(
    (id: string, width: number | null, save: boolean) =>
      setWidths((w) => {
        const next = { ...w };
        if (width === null) delete next[id];
        else next[id] = clampWidth(width);
        if (save) saveColumnWidths(boq.id, next);
        return next;
      }),
    [boq.id],
  );
  // "Open in the sheet" from the viewer (F07 §4) and the palette's line hits arrive as `?line=`, followed while open (QA BUG-139).
  const [selected, setSelected] = useLineParam();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const badges = useModuleLineBadges(boq.id, run.id);
  const [editing, setEditing] = useState<{ key: string; column: EditableColumn } | null>(null);
  // The selected line's active cell (TF-159): ArrowLeft/Right move it, F2 or Enter edit it.
  const [activeColumn, setActiveColumn] = useState<EditableColumn>("description");
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  // An in-cell edit or its reason dialog closes: focus goes back to the grid, so the arrows go on working (TF-160).
  const gridRef = useRef<HTMLDivElement>(null);
  useRefocusWhenLost(gridRef, [editing, prompt]);
  const [lineImport, setLineImport] = useState(false);
  // Review E-34: the columns' widths by keyboard (Columns › Column widths…).
  const [widthsDialog, setWidthsDialog] = useState(false);
  const [manualDialog, setManualDialog] = useState<{ record?: ManualItemRecord; defaults?: { codes?: Record<string, string>; sortHint?: string } } | null>(null);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  // Edits the API never answered (a restart or deploy, TF-183): kept here and sent again, never dropped.
  // An edit refused because the session ended is kept in the tab and offered again here after signing in (TF-146).
  const [unsaved, setUnsaved] = useState<KeptEdit[]>(() => (typeof window === "undefined" || readOnly ? [] : takeKeptEdits(boq.id)));
  const [unsavedSignedOut, setUnsavedSignedOut] = useState(() => unsaved.length > 0);
  const undoRef = useRef(undoStack);
  useLayoutEffect(() => {
    undoRef.current = undoStack;
  }, [undoStack]);
  // F07 §9: on screens 1280 px and wider the sheet and the model open side by side (resizable, collapsible).
  const hasModels = (run.snapshotVersions?.models?.length ?? 0) > 0;
  const wide = useWide();
  const roomy = useMedia(ROOMY);
  // "Model open" and the sheet's share of the width are the user's (server-side preferences, review C-03): the same
  // in every browser. Until they choose, the model opens on screens 1280 px and wider, narrow.
  const preferences = me.data?.preferences;
  const [splitChoice, setSplitChoice] = useState<boolean | null>(null);
  const split = splitChoice ?? preferences?.sheetModelOpen ?? (typeof window !== "undefined" && window.matchMedia(WIDE).matches);
  const setSplit = (open: boolean) => {
    setSplitChoice(open);
    savePreferences.mutate({ sheetModelOpen: open });
  };
  const [widthChoice, setWidthChoice] = useState<number | null>(null);
  const sheetWidth = widthChoice ?? preferences?.sheetSplit ?? DEFAULT_SPLIT;
  const saveSheetWidth = (width: number) => savePreferences.mutate({ sheetSplit: Math.round(width) });
  const [densityChoice, setDensityChoice] = useState<Density | null>(null);
  const density: Density = densityChoice ?? preferences?.sheetDensity ?? "default";
  const setDensity = (d: Density) => {
    setDensityChoice(d);
    savePreferences.mutate({ sheetDensity: d });
  };
  const [wrapChoice, setWrapChoice] = useState<boolean | null>(null);
  const wrap = wrapChoice ?? preferences?.sheetWrapText ?? false;
  const setWrap = (on: boolean) => {
    setWrapChoice(on);
    savePreferences.mutate({ sheetWrapText: on });
  };
  // The line detail is a drawer over the model, or beside the grid without it (review C-03).
  const [drawerWidth, setDrawerWidth] = useState<number>(DRAWER.initial);
  const drawer = useRef<HTMLDivElement>(null);
  // The outline (P64): open beside the table on wide screens unless closed (this browser), over it on narrower ones.
  const [outlineChoice, setOutlineChoice] = useState<boolean | null>(() => (typeof window === "undefined" ? null : readOutline()));
  const outlineOpen = outlineChoice ?? wide;
  const setOutline = (open: boolean) => {
    setOutlineChoice(open);
    if (wide) saveOutline(open);
  };
  const [jump, setJump] = useState<{ id: string; seq: number } | null>(null);
  const [groupInView, setGroupInView] = useState<string | null>(null);
  const questionCounts = useOpenQuestions(readOnly ? undefined : run.id);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [modelSelection, setModelSelection] = useState<{ elements: string[]; lines: string[] }>({ elements: [], lines: [] });
  const splitBox = useRef<HTMLDivElement>(null);
  const [visibility, setVisibility] = useState<VisibilityState>({ family: false, tags: false, notes: false });
  const search = useRef<HTMLInputElement>(null);
  const anchor = useRef<string | null>(null);

  const current = useMemo(() => new Map((overrides.data ?? []).map((o) => [o.lineKey, o])), [overrides.data]);
  // A saved version shows the edits it was saved with (BR-25), never the working version's; an earlier run the edits
  // it ran with (review D-33). The Viewer tab reads the same lines (`shownLines`, QA BUG-035).
  const frozenOverrides = frozen?.overrides;
  const frozenManual = frozen?.manualItems;
  const hasFrozen = !!frozen;
  // `frozen` is a new object on every render of the page: its two lists are what counts.
  const frozenView = useMemo(() => (hasFrozen ? { overrides: frozenOverrides, manualItems: frozenManual } : undefined), [hasFrozen, frozenOverrides, frozenManual]);
  const all = useMemo(
    () =>
      shownLines(
        lines.data ?? [],
        { boqId: boq.id, at: run.createdAt, asRun, ...(frozenView ? { frozen: frozenView } : {}) },
        { overrides: overrides.data, manual: manual.data },
        lists,
      ),
    [lines.data, boq.id, run.createdAt, asRun, frozenView, overrides.data, manual.data, lists],
  );
  const byKey = useMemo(() => new Map(all.map((l) => [l.key, l])), [all]);
  const byKeyRef = useRef(byKey);
  useLayoutEffect(() => {
    byKeyRef.current = byKey;
  }, [byKey]);
  // F06 §13: numbers follow what the sheet shows, so they renumber at once as lines are edited.
  const separators = useCodeListSeparators(run);
  const positions = useMemo(() => positionNumbers(all, codeSystem, codeSystem ? separators.get(codeSystem) : undefined), [all, codeSystem, separators]);
  const filterData = useFilterContext(run, all, filters, wantFacts);
  const options = useMemo(() => facets(all), [all]);
  const factValues = useMemo(() => factOptions(all, filterData.context.facts ?? null), [all, filterData.context.facts]);
  // Review G-005: the lines follow the filters in a deferred render, so a key press in the search answers at once (the
  // box and the chips) and the grid's filter, rows and commit come after it, interruptible by the next key.
  const listFilters = useDeferredValue(filters);
  const filtered = useMemo(() => filterLines(all, listFilters, codeSystem, filterData.context), [all, listFilters, codeSystem, filterData.context]);
  const groups = useMemo(() => topGroups(all, codeSystem), [all, codeSystem]);
  const models3d = useMemo(() => viewerModels(run), [run]);
  // The viewer colours "edited" from the sheet's current edits (F07 §5).
  const linkLines = useMemo(() => linkedLines(all), [all]);
  const startResize = (e: React.PointerEvent) => {
    const box = splitBox.current;
    if (!box) return;
    e.preventDefault();
    let last: number | null = null;
    const move = (ev: PointerEvent) => {
      const r = box.getBoundingClientRect();
      last = Math.min(75, Math.max(30, ((ev.clientX - r.left) / r.width) * 100));
      setWidthChoice(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (last !== null) saveSheetWidth(last);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  /** Drags the drawer's left edge: as wide as the person wants, within the pane it covers. */
  const startDrawerResize = (e: React.PointerEvent) => {
    const el = drawer.current;
    if (!el) return;
    e.preventDefault();
    const right = el.getBoundingClientRect().right;
    const move = (ev: PointerEvent) => setDrawerWidth(Math.round(Math.min(DRAWER.max, Math.max(DRAWER.min, right - ev.clientX))));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const rows = useMemo(() => buildRows(filtered, groupBy, collapsed, sort, { system: codeSystem, ruleLabels }), [filtered, groupBy, collapsed, sort, codeSystem, ruleLabels]);
  const filtering = filtered.length !== all.length;
  // Stable between renders, so the 3D view converts a scope or group only when it changes (review D-55).
  const scopeKeys = useMemo(() => (filtering ? filtered.map((l) => l.key) : null), [filtering, filtered]);
  const groupKeys = useMemo(() => (selectedGroup ? linesInGroup(filtered, groupBy, selectedGroup) : null), [selectedGroup, filtered, groupBy]);
  // Review E-33: the model beside the sheet follows the search once typing pauses (its repaint over every element
  // took a share of each key press); a filter chip, a group or a line chosen reaches it at once.
  const searchText = filters.q ?? "";
  const viewerScope = useHeldWhileTyping(scopeKeys, searchText);
  const viewerFocus = useHeldWhileTyping(groupKeys, searchText);
  const viewerFilters = useHeldWhileTyping(filters, searchText);
  const viewerElementFilter = useMemo(
    () => (viewerFilters.ifcClass || viewerFilters.typeName ? { ifcClass: viewerFilters.ifcClass, typeName: viewerFilters.typeName } : null),
    [viewerFilters.ifcClass, viewerFilters.typeName],
  );
  const onViewerFilter = useCallback((patch: Partial<SheetFilters>) => setFilters((f) => ({ ...f, ...patch })), [setFilters]);
  // One formatter for every cell (the rule set's rounding is already applied by the engine), in the
  // firm's number format and the project's locale (F15 §6, §11, TF-021).
  const boqFormat = useBoqFormat();
  const num = useMemo(() => (v: number) => boqFormat.quantity(v), [boqFormat]);
  const numberProblem = useNumberProblem();
  // Review D-36: the stale mark's title, with the engine's quantity at the edit and now.
  const staleTitle = useCallback(
    (stale: NonNullable<SheetLine["stale"]>) => te("staleTitle", { atEdit: stale.atEdit === null ? "—" : num(stale.atEdit), now: stale.now === null ? "—" : num(stale.now) }),
    [te, num],
  );
  // Lists in a cell (storeys, tags) in the person's language, not a literal ", " (TF-023).
  const format = useFormatter();
  const list = useCallback((items: string[]) => format.list(items, { type: "unit" }), [format]);
  const toConfirm = t("toConfirm");

  const columns = useMemo<ColumnDef<SheetLine>[]>(() => {
    const col = (id: string, header: string, meta: Omit<ColumnMeta, "id">): ColumnDef<SheetLine> => ({ id, header, meta: { id, ...meta }, enableHiding: !!meta.optional });
    const engine = (l: SheetLine, field: EditField, text: string) => (l.edit?.fields.includes(field) ? te("engineHover", { value: text }) : undefined);
    // Where the description comes from (ease-of-use plan §5.3): an item text says so, which is why Group by changes it.
    // An edited description has the edit mark already.
    const itemTextMark = (l: SheetLine) => {
      if (textOrigin(l, codeSystem) !== "itemText") return null;
      const hint = t("textOrigin.itemText", { code: l.codes[codeSystem!]?.code ?? "" });
      return (
        <Tooltip content={hint}>
          <span role="img" aria-label={hint} className="mr-1 inline-flex shrink-0 text-muted-foreground" data-testid="text-origin" data-origin="itemText">
            <BookOpen aria-hidden className="size-3" />
          </span>
        </Tooltip>
      );
    };
    return [
      col("positionNo", t("col.positionNo"), { width: "5rem", cellClass: "font-mono text-data text-muted-foreground", cell: (l) => <span className="tabular-nums" data-testid="position-no">{positions.get(l.key) ?? ""}</span> }),
      // The Item (code) column only while grouping by a classification: empty otherwise, it took room
      // from Quantity on narrow screens (TF-171).
      ...(codeSystem
        ? [
            col("item", t("col.item"), {
              width: "8rem",
              optional: true,
              editable: "item",
              sort: "item",
              cell: (l) => l.codes[codeSystem]?.code,
              engine: (l) => (l.edit?.override.codes?.[codeSystem] ? engine(l, "codes", l.edit.engine.codes[codeSystem] ?? te("noCode")) : undefined),
            }),
          ]
        : []),
      // The item text of the Group-by system when its code has one (P14, F06 §2); an edited description wins.
      // Beside the model the description gives way first, so Quantity stays in view (TF-107).
      col("description", t("col.description"), { width: split && hasModels ? "minmax(10rem, 1fr)" : "minmax(16rem, 1fr)", editable: "description", sort: "description", mark: (l) => itemTextMark(l), cell: (l) => (badges[l.key] ? <>{shownDescription(l, codeSystem)} {badges[l.key]}</> : shownDescription(l, codeSystem)), engine: (l) => engine(l, "description", l.edit?.engine.description ?? "") }),
      // Shown in the project's display units when the engine converted the line (review D-09); edited in the line's own.
      col("unit", t("col.unit"), { width: "4.5rem", cellClass: "font-mono text-data", editable: "unit", sort: "unit", cell: (l) => unitLabel(shown(l).unit), engine: (l) => engine(l, "unit", unitLabel(l.edit?.engine.unit ?? "")) }),
      col("quantity", t("col.quantity"), {
        width: "8rem",
        align: "right",
        cellClass: "font-mono text-data font-medium text-foreground-strong",
        editable: "quantity",
        sort: "quantity",
        cell: (l) => {
          const { quantity } = shown(l);
          if (quantity === null) return <Tooltip content={l.notes[0] ?? toConfirm}><span>—</span></Tooltip>;
          // In another unit than measured (D-09): the measured value on hover.
          return shownInOtherUnit(l) && l.quantity !== null ? <Tooltip content={t("asMeasured", { value: `${num(l.quantity)} ${unitLabel(l.unit)}` })}><span>{num(quantity)}</span></Tooltip> : num(quantity);
        },
        engine: (l) => engine(l, "quantity", l.edit?.engine.quantity === null || l.edit?.engine.quantity === undefined ? toConfirm : shownInOtherUnit(l) ? `${num(l.edit.engine.quantity)} ${unitLabel(l.edit.engine.unit)}` : num(l.edit.engine.quantity)),
      }),
      // The Source cell (P64; the status gutter of review C-02, DEC-47, as a word): always shown, right after Quantity,
      // so derived, manual and to-confirm lines stay marked beside the model and on narrow screens.
      col("status", t("col.source"), { width: "4rem", headerHint: <SourceLegend />, cell: (l) => <SourceWord source={l.source} toConfirm={l.toConfirm} /> }),
      col("storey", t("col.storey"), { width: "8rem", optional: true, sort: "storey", cell: (l) => { const s = storeysOf(l.location); return s.length ? (s.length === 1 ? s[0] : list(s)) : undefined; } }),
      col("family", t("col.family"), { width: "7rem", optional: true, sort: "family", cell: (l) => (l.family && t.has(`families.${l.family}`) ? t(`families.${l.family}`) : l.family) }),
      col("tags", t("col.tags"), { width: "8rem", optional: true, cell: (l) => list(l.tags) }),
      col("notes", t("col.notes"), { width: "12rem", optional: true, cell: (l) => l.notes.join(" ") }),
      // One column per extra classification (F06 §2), off by default.
      ...systems.filter((s) => s.id !== codeSystem).map((s) => col(`code:${s.id}`, s.name, { width: "8rem", optional: true, cell: (l) => l.codes[s.id]?.code })),
    ];
  }, [codeSystem, systems, num, t, te, toConfirm, badges, positions, unitLabel, list, split, hasModels]);

  // TanStack Table owns the columns and their visibility; the rows are the sheet's own (groups + lines).
  // It returns functions the React Compiler can't memoise, so this component is left uncompiled.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: [] as SheetLine[],
    columns,
    // When room is short Storey goes first (beside the model); Item repeats the group's code, so it is off unless
    // switched on (P64). No., Description, Unit, Quantity and Source stay (review C-02). A column the person switched
    // on or off keeps their choice.
    state: { columnVisibility: { ...Object.fromEntries(systems.map((s) => [`code:${s.id}`, false])), ...((split && hasModels) || !wide ? { storey: false } : {}), item: false, ...visibility } },
    onColumnVisibilityChange: setVisibility,
    getCoreRowModel: getCoreRowModel(),
  });
  const visibleIds = table
    .getVisibleLeafColumns()
    .map((c) => c.id)
    .join("|");
  // Stable while the visible columns don't change, so the memoised rows don't re-render.
  const visibleMetas = useMemo(
    () =>
      visibleIds.split("|").map((id) => {
        const meta = columns.find((c) => c.id === id)!.meta as ColumnMeta;
        return widths[id] === undefined ? meta : { ...meta, width: columnTrack(id, meta.width, widths) };
      }),
    [visibleIds, columns, widths],
  );
  const headers = useMemo(() => new Map(columns.map((c) => [c.id!, String(c.header)])), [columns]);

  const sortLabels = useMemo(() => ({ resize: (name: string) => t("resizeColumn", { name }), sortBy: (name: string) => t("sortBy", { name }) }), [t]);
  const groupLabels = useMemo<GroupLabels>(
    () => ({
      unclassified: t("unclassified"),
      noStorey: t("noStorey"),
      severalStoreys: t("severalStoreys"),
      manualLines: t("manualLines"),
      lines: (count) => t("groupLines", { count }),
      addLine: (name) => te("addToGroup", { name }),
    }),
    [t, te],
  );

  // ───────── live co-editing (F06 §14, BR-29) ─────────

  const tp = useTranslations("boqs.presence");
  const presence = useBoqPresence();
  const setPresenceLine = presence?.setLineKey;
  // The line I'm editing goes to the others; theirs get a marker here.
  useEffect(() => setPresenceLine?.(editing?.key ?? null), [editing?.key, setPresenceLine]);
  const markers = useMemo(() => new Map((presence?.others ?? []).flatMap((u) => (u.lineKey ? [[u.lineKey, tp("marker", { name: u.name })] as const] : []))), [presence?.others, tp]);
  const queryClient = useQueryClient();
  const myId = me.data?.user.id;
  const keepMineRef = useRef<(key: string, mine: LineOverrideInput | null) => void>(() => {});
  // My batches that are sent and not answered yet, with what others saved to their lines meanwhile (QA BUG-033).
  const [inFlight] = useState(inFlightEdits);
  /** The line's override as it is now, read again from the server. */
  const overridesNow = async () => {
    await queryClient.refetchQueries({ queryKey: queryKeys.overrides(boq.id) });
    return new Map((queryClient.getQueryData<LineOverride[]>(queryKeys.overrides(boq.id)) ?? []).map((o) => [o.lineKey, o]));
  };
  /** Told: `name` changed this line after me; their value, and "Keep mine" puts mine back. */
  const tellChanged = (key: string, name: string, theirs: LineOverride | undefined, my: LineOverrideInput | null) => {
    const value =
      theirs === undefined
        ? te("theirRestored")
        : theirs.excluded
          ? te("theirExcluded")
          : theirs.quantity !== undefined && theirs.quantity !== null
            ? te("theirValue", { value: `${num(theirs.quantity)} ${unitLabel(theirs.unit ?? byKeyRef.current.get(key)?.unit ?? "")}`.trim() })
            : theirs.description
              ? te("theirValue", { value: theirs.description })
              : te("theirValue", { value: list(Object.values(theirs.codes ?? {})) });
    toast(te("changedBy", { name }), {
      id: `coedit-${key}`,
      description: value,
      duration: 15_000,
      action: { label: te("keepMine"), onClick: () => keepMineRef.current(key, my) },
    });
  };
  // Someone else saved a line I had edited: the later edit wins; I'm told, with their value, and may put mine back.
  useEffect(
    () =>
      onLineEdited(async (e) => {
        if (e.boqId !== boq.id || e.by.id === myId || readOnly) return;
        // A line whose edit of mine is still out: which save landed last is known when mine resolves (`send`).
        inFlight.noticed(e);
        if (!takeLinesFromUndo(undoRef.current, new Set(e.lineKeys)).mine.size) return;
        // Their event can also come after my own save of the line that landed later than theirs: then nothing is said.
        const now = await overridesNow();
        const { mine } = takeLinesFromUndo(undoRef.current, new Set(e.lineKeys));
        const theirs = [...mine].filter(([key, my]) => landedAfterMine(now.get(key), my, myId));
        if (!theirs.length) return;
        const keys = new Set(theirs.map(([key]) => key));
        setUndoStack((stack) => takeLinesFromUndo(stack, keys).stack as UndoEntry[]);
        for (const [key, my] of theirs) tellChanged(key, e.by.name, now.get(key), my);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boq.id, myId, readOnly, queryClient],
  );
  /**
   * My batch resolved, and someone else's save of one of its lines was noticed while it was out: the override's
   * last writer says whose landed last. Theirs: my undo lets go of the line and I'm told, as for a later event.
   */
  const settleInFlight = async (noticed: ReturnType<typeof inFlight.finish>) => {
    if (!noticed.size) return;
    const now = await overridesNow();
    const theirs = [...noticed].filter(([key, { mine }]) => landedAfterMine(now.get(key), mine, myId));
    if (!theirs.length) return;
    const keys = new Set(theirs.map(([key]) => key));
    setUndoStack((stack) => takeLinesFromUndo(stack, keys).stack as UndoEntry[]);
    for (const [key, { by, mine }] of theirs) tellChanged(key, by.name, now.get(key), mine);
  };

  // ───────── edits ─────────

  const pushUndo = (entry: UndoEntry) => setUndoStack((s) => [...s.slice(-(UNDO_DEPTH - 1)), entry]);

  /**
   * Sends one edit batch; once saved, its inverse (if any) goes on the undo stack. A batch the API
   * never answered, after the hook's retries, is kept as not saved (TF-183). mutateAsync, so every
   * batch gets its outcome, not only the latest. One refused because the session ended (expired or taken
   * over) is kept in the tab by `useKeptEditLines` the moment the 401 arrives, before the app goes to sign-in
   * (BUG-005): by the time this promise rejects the page is usually gone.
   */
  const send = (apply: EditBatch, undo: EditBatch | null) => {
    rememberUndo(apply, undo);
    const flight = inFlight.start(apply);
    return editLines.mutateAsync(apply).then(
      () => {
        if (undo) pushUndo({ kind: "batch", apply, undo });
        void settleInFlight(inFlight.finish(flight));
      },
      (error: unknown) => {
        inFlight.finish(flight);
        if (isUnavailable(error)) setUnsaved((u) => [...u, { apply, undo }]);
      },
    );
  };
  const sendUnsaved = async () => {
    const batches = unsaved;
    setUnsaved([]);
    setUnsavedSignedOut(false);
    // In order: a later edit of the same line must win.
    // A kept change to a manual line that exists goes as that change (BUG-113); the sheet shows it if it is refused.
    for (const b of batches) await (b.manual ? saveManual.mutateAsync(b.manual).catch((error: unknown) => void (isUnavailable(error) && setUnsaved((u) => [...u, b]))) : send(b.apply, b.undo));
  };
  const sendUnsavedRef = useRef(sendUnsaved);
  useLayoutEffect(() => {
    sendUnsavedRef.current = sendUnsaved;
  });
  const hasUnsaved = unsaved.length > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    // Sent again as soon as the API answers (the event stream is back) or the browser is online again.
    const again = () => void sendUnsavedRef.current();
    const off = onApiResumed(again);
    window.addEventListener("online", again);
    // Leaving the page would lose them.
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      off();
      window.removeEventListener("online", again);
      window.removeEventListener("beforeunload", warn);
    };
  }, [hasUnsaved]);

  /** One edit (any number of lines) as one request; its inverse goes on the undo stack. */
  const commit = (changes: Map<string, LineOverrideInput | null>) => {
    if (!changes.size) return;
    const { apply, undo } = batchFor(changes, current);
    void send(apply, undo);
  };
  useLayoutEffect(() => {
    keepMineRef.current = (key, mine) => commit(new Map([[key, mine]]));
  });
  const change = (key: string, patch: Partial<LineOverrideInput>) => commit(new Map([[key, withChange(current.get(key), key, patch)]]));
  const changeMany = (keys: Iterable<string>, patch: (key: string) => Partial<LineOverrideInput>) => commit(new Map([...keys].map((k) => [k, withChange(current.get(k), k, patch(k))])));

  const undoLast = () => {
    const entry = undoStack[undoStack.length - 1];
    if (!entry) return;
    setUndoStack((s) => s.slice(0, -1));
    if (entry.kind === "batch") void send(entry.undo, null);
    else removeManual.mutate(entry.recordId);
  };

  const askReason = (title: string, summary: string, initial: string | undefined, apply: (reason: string) => void) => setPrompt({ title, summary, initial, apply });

  const commitCell = (key: string, column: EditableColumn, value: string): string | undefined => {
    const line = byKey.get(key);
    const o = current.get(key);
    const edit = line ? cellEdit(line, column, value, o, codeSystem, boqFormat.marks) : null;
    // A quantity that can't be read in the firm's number format is never guessed or dropped: the editor stays open.
    // The same for a unit outside the unit registry (QA BUG-031).
    if (edit?.kind === "invalid") return edit.problem === "unit" ? te("unknownUnit", { unit: value.trim().slice(0, 40) }) : numberProblem(edit.problem, value);
    setEditing(null);
    if (!line || !edit) return;
    if (edit.kind === "change") change(key, edit.patch);
    else if (edit.kind === "send") {
      const { apply, undo } = batchFor(new Map([[key, edit.override]]), current);
      void send(apply, undo);
    } else if (edit.kind === "quantity") {
      const { quantity } = edit;
      askReason(te("quantityTitle"), te("quantitySummary", { line: line.description, value: quantity === null ? toConfirm : `${num(quantity)} ${unitLabel(line.unit)}` }), o?.reason, (reason) => change(key, { quantity, reason }));
    }
  };

  const exclude = (keys: string[]) =>
    askReason(te("excludeTitle", { count: keys.length }), keys.length === 1 ? (byKey.get(keys[0]!)?.description ?? "") : te("excludeSummary", { count: keys.length }), undefined, (reason) => changeMany(keys, () => ({ excluded: true, reason })));

  const lastLineOf = (group: GroupRow) => {
    const at = rows.indexOf(group);
    let last: string | undefined;
    for (let i = at + 1; i < rows.length && !(rows[i]!.kind === "group" && rows[i]!.depth <= group.depth); i++) if (rows[i]!.kind === "line") last = rows[i]!.id;
    return last;
  };

  const actions: LineActions = {
    restore: (line, field) => {
      const o = current.get(line.key);
      if (!o) return;
      commit(new Map([[line.key, field === "all" ? null : restoreField(o, field)]]));
    },
    exclude: (line) => exclude([line.key]),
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
    commitCell: (line, column, value) => commitCell(line.key, column, value),
    editCell: (line, column) => editable && !line.pending && setEditing({ key: line.key, column }),
  };

  // The rows call the latest handlers through one stable object.
  const live = useRef<RowApi | null>(null);
  useLayoutEffect(() => {
    live.current = {
      // Clicking selects (Escape or the close button closes the detail): a click on the selected line
      // must not close it, or the first click of a double-click (editing a cell) would move the cells.
      click: (key) => setSelected(key),
      check: (key, range) => {
        setChecked((prev) => {
          const next = new Set(prev);
          const keys = rows.filter((r) => r.kind === "line").map((r) => r.id);
          if (range && anchor.current && keys.includes(anchor.current)) {
            const [a, b] = [keys.indexOf(anchor.current), keys.indexOf(key)].sort((x, y) => x - y);
            for (const k of keys.slice(a!, b! + 1)) next.add(k);
          } else if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
        anchor.current = key;
      },
      startEdit: (key, column) => editable && !byKey.get(key)?.pending && setEditing({ key, column }),
      commitEdit: commitCell,
      // Escape in the editor: focus goes back to the grid before the editor leaves the page (QA BUG-123).
      cancelEdit: () => {
        keepFocusIn(gridRef.current);
        setEditing(null);
      },
      drop: (from, target) => {
        const line = byKey.get(from);
        if (!editable || !line || line.pending) return;
        const o = current.get(from);
        if (target.line && target.line !== from) {
          const onto = byKey.get(target.line);
          const code = moveSystem ? onto?.codes[moveSystem]?.code : undefined;
          const moves = moveSystem && code && code !== line.codes[moveSystem]?.code;
          change(from, { sortAfter: target.line, ...(moves ? { codes: { ...(o?.codes ?? {}), [moveSystem!]: code } } : {}) });
        } else if (target.group && moveSystem && target.group.title !== null && target.group.code !== line.codes[moveSystem]?.code) {
          change(from, { codes: { ...(o?.codes ?? {}), [moveSystem]: target.group.code } });
        }
      },
      addToGroup: (group) => setManualDialog({ defaults: { ...(moveSystem && group.title !== null ? { codes: { [moveSystem]: group.code } } : {}), ...(lastLineOf(group) ? { sortHint: lastLineOf(group) } : {}) } }),
      toggleGroup: (id) =>
        setCollapsed((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        }),
      selectGroup: (id) => {
        setSelectedGroup((g) => (g === id ? null : id));
        setSelected(null);
      },
    };
  });
  const rowApi = useMemo<RowApi>(
    () => ({
      click: (k) => live.current?.click(k),
      check: (k, r) => live.current?.check(k, r),
      startEdit: (k, c) => live.current?.startEdit(k, c),
      commitEdit: (k, c, v) => live.current?.commitEdit(k, c, v),
      cancelEdit: () => live.current?.cancelEdit(),
      drop: (f, target) => live.current?.drop(f, target),
      addToGroup: (g) => live.current?.addToGroup(g),
      toggleGroup: (id) => live.current?.toggleGroup(id),
      selectGroup: (id) => live.current?.selectGroup(id),
    }),
    [],
  );

  // The editable columns on screen, left to right (Item only while grouping by a classification).
  const editableColumns = visibleMetas.flatMap((c) => (c.editable ? [c.editable] : []));
  const shownActive = editableColumns.includes(activeColumn) ? activeColumn : "description";
  const editActive = () => selected && rowApi.startEdit(selected, shownActive);
  // "/" focuses the search (F06 §10); Ctrl+Z undoes the last edit (F06 §6); F2 edits the selected line's active cell.
  const keys = useRef({ undo: undoLast, edit: editActive });
  useLayoutEffect(() => {
    keys.current = { undo: undoLast, edit: editActive };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        keys.current.undo();
      } else if (e.key === "F2") {
        e.preventDefault();
        keys.current.edit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setFilter = <K extends keyof SheetFilters>(key: K, value: SheetFilters[K] | "") => setFilters((f) => ({ ...f, [key]: value || undefined }));
  const checkedKeys = [...checked].filter((k) => byKey.has(k) && !byKey.get(k)!.pending);
  const shownKeys = rows.filter((r) => r.kind === "line" && !(r as { line: SheetLine }).line.pending).map((r) => r.id);
  // An edit the API didn't answer is shown as not saved (below), not as an error.
  const editError = (editLines.error && !isUnavailable(editLines.error) ? editLines.error : null) ?? saveManual.error ?? removeManual.error;
  const retrying = editLines.isPending && editLines.failureCount > 0;

  // The command palette's action on the sheet (review C-09): its Excel, asking first when inputs wait (A-41).
  useRegisterCommands("sheet", [{ id: "export", label: t("exportExcel"), disabledReason: exporting.isPending || regenerating ? t("exporting") : undefined, run: exportExcel }]);

  if (lines.isError) return <InlineError error={lines.error} onRetry={() => lines.refetch()} />;
  if (!lines.data) return <LoadingText>{t("loading")}</LoadingText>;

  const selectedLine = selected ? byKey.get(selected) : undefined;
  const renderDetail = (detailClass: string | undefined) =>
    selectedLine &&
          (selectedLine.pending ? (
            <PendingLineDetail line={selectedLine} editable={editable} systemNames={systemNames} actions={actions} onClose={() => setSelected(null)} className={detailClass} />
          ) : (
            <LineDetailPanel run={run} lineKey={selectedLine.key} groupBy={codeSystem} sheetLine={selectedLine} boq={boq} actions={actions} editable={editable} showIn3dHref={(run.snapshotVersions?.models?.length ?? 0) > 0 ? showIn3dHref(base, { line: selectedLine.key }) : undefined} modelNames={modelNames} systemNames={systemNames} onSelect={setSelected} onClose={() => setSelected(null)} className={detailClass}>
              {(editable || selectedLine.edit || selectedLine.excluded) && <LineEdits line={selectedLine} editable={editable} systemNames={systemNames} actions={actions} />}
            </LineDetailPanel>
          ));
  const modelPane = split && hasModels;
  const detail = renderDetail("w-full border-l-0 pl-0 lg:w-full");
  const warningList = warnings.data ?? [];
  const notInModelsCollapsed = me.data?.preferences?.notInModelsCollapsed ?? false;
  const setNotInModelsCollapsed = (notInModelsCollapsed: boolean) => savePreferences.mutate({ notInModelsCollapsed });
  const showBulk = editable && checkedKeys.length > 0;
  const columnItems = table
    .getAllLeafColumns()
    .filter((c) => c.getCanHide())
    .map((c) => (
      <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)} data-testid={`column-${c.id}`}>
        {String(c.columnDef.header)}
      </DropdownMenuCheckboxItem>
    ));
  // The layout choices under the columns (review C-06): density, "Wrap text", and putting the widths back.
  const sortable = visibleMetas.filter((c) => c.sort);
  const layoutItems = (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger data-testid="sort-menu">{t("sort.label")}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuRadioGroup value={sort ? `${sort.column}:${sort.dir}` : ""} onValueChange={(v) => setSort(v ? { column: (v as string).split(":")[0] as SortColumn, dir: (v as string).split(":")[1] as SheetSort["dir"] } : null)}>
            <DropdownMenuRadioItem value="">{t("sort.none")}</DropdownMenuRadioItem>
            {sortable.flatMap((c) =>
              (["asc", "desc"] as const).map((dir) => (
                <DropdownMenuRadioItem key={`${c.id}:${dir}`} value={`${c.sort}:${dir}`} data-testid={`sort-${c.id}-${dir}`}>
                  {t(`sort.${dir}`, { name: headers.get(c.id) ?? c.id })}
                </DropdownMenuRadioItem>
              )),
            )}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t("density.label")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={density} onValueChange={(v) => setDensity(v as Density)}>
          {DENSITIES.map((d) => (
            <DropdownMenuRadioItem key={d} value={d} data-testid={`density-${d}`}>
              {t(`density.${d}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem checked={wrap} onCheckedChange={(v) => setWrap(!!v)} data-testid="wrap-text">
        {t("wrapText")}
      </DropdownMenuCheckboxItem>
      <DropdownMenuItem onClick={() => setWidthsDialog(true)} data-testid="column-widths">
        {t("columnWidths.open")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => {
          setWidths({});
          saveColumnWidths(boq.id, {});
        }} disabled={Object.keys(widths).length === 0} data-testid="reset-widths">
        {t("resetWidths")}
      </DropdownMenuItem>
    </>
  );
  const grid = (
    <SheetGrid
      rows={rows}
      columns={visibleMetas}
      headers={headers}
      selected={selected}
      onSelect={setSelected}
      checked={checked}
      editing={editing}
      editable={editable}
      allChecked={shownKeys.length > 0 && shownKeys.every((k) => checked.has(k))}
      onCheckAll={(on) => setChecked(on ? new Set(shownKeys) : new Set())}
      api={rowApi}
      groupBy={codeSystem}
      selectedGroup={selectedGroup}
      lists={lists}
      num={num}
      labels={groupLabels}
      emptyText={filtering ? t("noMatches") : tn("text")}
      label={t("tableLabel")}
      checkAllLabel={te("selectAll")}
      pendingLabel={te("pending")}
      staleTitle={staleTitle}
      editingBy={markers}
      activeColumn={editable ? shownActive : null}
      editableColumns={editable ? editableColumns : []}
      onActiveColumn={setActiveColumn}
      onEditActive={editActive}
      gridRef={gridRef}
      endSpace={showBulk ? BULK_SPACE : 0}
      rowHeight={rowHeight(density)}
      selectedHeight={selectedRowHeight(density)}
      wrap={wrap}
      sort={sort}
      onSort={(column) => setSort((s) => nextSort(s, column))}
      sortLabels={sortLabels}
      onResize={resizeColumn}
      jumpTo={jump}
      onGroupInView={setGroupInView}
    />
  );
  const outlineGroups = rows.filter((r): r is GroupRow => r.kind === "group" && r.depth === 0);
  const sideOpen = modelPane || !!detail;
  const modelHeading =
    models3d.length === 1 ? (models3d[0]!.label ?? t("side.model")) : t("side.models", { count: models3d.length });
  const modelToggle = hasModels && (
    <IconButton
      label={modelPane ? t("side.hide") : t("side.show")}
      icon={modelPane ? <PanelRightClose aria-hidden /> : <Box aria-hidden />}
      onClick={() => setSplit(!split)}
      aria-expanded={modelPane}
      side="left"
      className="size-6"
      data-testid="toggle-model"
    />
  );
  return (
    // `data-workspace-fill`: the workspace fills the screen and the grid takes the rest of it, the one scroll container
    // (review C-01). P64: outline (240) | toolbar and table | model and line detail (resizable), each side collapsible.
    <div className="flex min-h-0 flex-1 flex-col" data-testid="sheet" data-editable={editable ? "true" : "false"} data-workspace-fill="">
      <SkipToSheet label={t("skipToSheet")} onSkip={() => gridRef.current?.focus()} />
      <div className="relative flex min-h-0 flex-1">
        <OutlinePanel
          heading={groupBy === null ? null : groupBy === GROUP_STOREY ? t("groupStorey") : groupBy === GROUP_RULE ? t("groupRule") : (systemNames.get(groupBy) ?? groupBy)}
          groups={outlineGroups}
          nameOf={(g) => groupName(g, groupLabels)}
          inView={groupInView}
          onJump={(id) => {
            setJump((j) => ({ id, seq: (j?.seq ?? 0) + 1 }));
            if (!wide) setOutline(false);
          }}
          open={outlineOpen}
          onToggle={() => setOutline(!outlineOpen)}
          overlay={!wide}
          sources={
            <SourcesPanel
              lines={all}
              collapsed={notInModelsCollapsed}
              onCollapsedChange={setNotInModelsCollapsed}
              filter={filters.source}
              onFilter={(source) => setFilter("source", source ?? "")}
              optional={readOnly ? 0 : questionCounts.open - questionCounts.blocking}
              questionsHref={`${base}?tab=questions`}
              warnings={warningList.length}
              warningsOpen={warningsOpen}
              onWarnings={() => setWarningsOpen((o) => !o)}
            />
          }
        />
        <div ref={splitBox} className="flex min-h-0 min-w-0 flex-1" data-testid={modelPane ? "sheet-split" : undefined}>
          <div className="flex min-h-0 min-w-0 flex-col" style={modelPane && roomy ? { width: `${sheetWidth}%`, flexShrink: 0 } : { flex: "1 1 0%" }}>
            <SystemRulesHint run={run} userId={me.data?.user.id} />
            {warningsOpen && warningList.length > 0 && (
              <WarningsList
                warnings={warningList}
                systemNames={systemNames}
                showIn3d={hasModels ? (guids) => showIn3dHref(base, { guids }) : undefined}
                itemTextHref={(w) => {
                  const p = (w.params ?? {}) as { system?: string; lineKey?: string };
                  const code = p.system && p.lineKey ? byKey.get(p.lineKey)?.codes[p.system]?.code : undefined;
                  const list = p.system ? runPresets.classifications.get(p.system) : undefined;
                  return code && list ? libraryHref(org.slug, "classification", list.presetId, { code }) : undefined;
                }}
              />
            )}
            {split && hasModels && modelSelection.elements.length > 0 && (
              <div className={noticeRowClass("info", "flex-row flex-wrap items-center gap-x-3")} role="status" data-testid="model-selection">
                <span>{t("fromModel", { lines: modelSelection.lines.length, elements: modelSelection.elements.length })}</span>
                {editable && modelSelection.lines.length > 0 && (
                  <button className="text-link hover:underline" onClick={() => setChecked(new Set(modelSelection.lines.filter((k) => byKey.has(k))))} data-testid="model-selection-check">
                    {t("selectTheseLines")}
                  </button>
                )}
                {modelSelection.lines.length > 0 && (
                  <button className="text-link hover:underline" onClick={() => setFilters((f) => ({ ...f, keys: new Set(modelSelection.lines) }))} data-testid="model-selection-only">
                    {t("onlyTheseLines")}
                  </button>
                )}
              </div>
            )}
            {editError ? (
              <p role="alert" className={noticeRowClass("error", "text-error")} data-testid="edit-error">
                {message(editError)}
              </p>
            ) : null}
            {retrying && (
              <p role="status" className={noticeRowClass("info", "text-muted-foreground")} data-testid="edit-retrying">
                {te("retrying")}
              </p>
            )}
            {hasUnsaved && (
              <div role="alert" className={noticeRowClass("error", "flex-row flex-wrap items-center gap-x-3")} data-testid="edit-unsaved" data-count={unsaved.length}>
                <span>{unsavedSignedOut ? te("notSavedSignedOut", { count: unsaved.length }) : te("notSaved", { count: unsaved.length })}</span>
                <Button variant="outline" size="sm" onClick={() => void sendUnsaved()} loading={editLines.isPending} data-testid="edit-unsaved-retry">
                  {te("retry")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setUnsaved([]);
                    setUnsavedSignedOut(false);
                  }}
                  data-testid="edit-unsaved-discard"
                >
                  {te("discard")}
                </Button>
              </div>
            )}
            {/* One row, never wrapped (P64): Group, Filter, search on the left; Undo, + Line, Import / export, Columns on
                the right. Below 1280 px the right side folds into ⋯. */}
            <div className="flex h-10 shrink-0 items-center gap-2 overflow-x-auto border-b border-border px-3 [scrollbar-width:none]" data-testid="sheet-toolbar">
              {/* Each toolbar is one Tab stop; the arrows move inside it (review C-04). The search is a stop of its own. */}
              <RovingToolbar label={t("filterBar")} className="flex shrink-0 items-center gap-2" data-testid="sheet-filter-bar">
                <label className="flex items-center gap-1.5">
                  <span className="text-muted-foreground max-md:sr-only">{t("group")}</span>
                  <NativeSelect value={groupBy ?? ""} onChange={(e) => setGroupChoice(e.target.value || null)} className="max-w-32 md:max-w-44" data-testid="group-by">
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
                {/* The filter bar the 3D view shares (review C-01 chips, D-54). */}
                <FilterBar
                  filters={filters}
                  setFilter={setFilter}
                  clear={() => setFilters({})}
                  options={{ ...options, ...factValues, codeSystem, groups, loadingFacts: filterData.loadingFacts }}
                  modelNames={modelNames}
                  since={{ boqId: boq.id, runId: run.id }}
                  counts={filtering ? { shown: filtered.length, total: all.length } : null}
                  comparing={filterData.comparing}
                  compareFailed={filterData.compareFailed}
                  onOpen={() => setWantFacts(true)}
                />
              </RovingToolbar>
              <Input ref={search} type="search" value={filters.q ?? ""} aria-label={t("search")} placeholder={t("searchHint")} onChange={(e) => setFilter("q", e.target.value)} className="w-44 min-w-20 flex-1 md:min-w-32 xl:max-w-64" data-testid="sheet-search" />
              <RovingToolbar label={t("actionsBar")} className="ml-auto flex shrink-0 items-center gap-1.5" data-testid="sheet-actions">
                <div className="hidden items-center gap-1.5 xl:flex">
                  {editable && (
                    <>
                      <IconButton
                        variant="outline"
                        label={te("undoHint")}
                        icon={<Undo2 aria-hidden />}
                        onClick={undoLast}
                        disabled={undoStack.length === 0 || editLines.isPending}
                        reason={undoStack.length === 0 && te("undoNothing")}
                        data-testid="undo-edit"
                      />
                      <Button variant="outline" onClick={() => setManualDialog({})} data-testid="add-line">
                        <Plus aria-hidden />
                        {te("addLineShort")}
                      </Button>
                    </>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="outline" data-testid="import-export" />}>
                      {t("importExport")}
                      <ChevronDown aria-hidden />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {editable && (
                        <DropdownMenuItem onClick={() => setLineImport(true)} data-testid="import-lines">
                          <FileUp aria-hidden />
                          {te("importLines")}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={exportExcel} disabled={exporting.isPending || regenerating} data-testid="export-xlsx">
                        <Download aria-hidden />
                        {t("exportExcelLong")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="outline" data-testid="columns-menu" />}>
                      <Columns3 aria-hidden />
                      {t("columns")}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {columnItems}
                      {layoutItems}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="outline" size="icon" className="xl:hidden" aria-label={t("moreActions")} data-testid="sheet-more" />}>
                    <Ellipsis aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {editable && (
                      <>
                        <DropdownMenuItem onClick={undoLast} disabled={undoStack.length === 0 || editLines.isPending} data-testid="more-undo">
                          <Undo2 aria-hidden />
                          {te("undo")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setManualDialog({})} data-testid="more-add-line">
                          <Plus aria-hidden />
                          {te("addLine")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setLineImport(true)} data-testid="more-import-lines">
                          <FileUp aria-hidden />
                          {te("importLines")}
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuItem onClick={exportExcel} disabled={exporting.isPending || regenerating} data-testid="more-export-xlsx">
                      <Download aria-hidden />
                      {t("exportExcelLong")}
                    </DropdownMenuItem>
                    {hasModels && (
                      <DropdownMenuCheckboxItem checked={split} onCheckedChange={(v) => setSplit(!!v)} data-testid="more-toggle-model">
                        {t("model3d")}
                      </DropdownMenuCheckboxItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>{t("columns")}</DropdownMenuLabel>
                      {columnItems}
                    </DropdownMenuGroup>
                    {layoutItems}
                  </DropdownMenuContent>
                </DropdownMenu>
              </RovingToolbar>
            </div>
            {/* The ticked-lines count, read out as it changes; the bar itself floats over the grid's foot (no layout shift). */}
            <p className="sr-only" aria-live="polite">
              {showBulk ? te("selected", { count: checkedKeys.length }) : ""}
            </p>
            <div className="relative flex min-h-0 flex-1 flex-col">
              {grid}
              {showBulk && (
                <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center">
                  <BulkBar
                    count={checkedKeys.length}
                    lists={lists}
                    system={codeSystem}
                    systemName={codeSystem ? (systemNames.get(codeSystem) ?? codeSystem) : ""}
                    onMove={(code) => changeMany(checkedKeys, (k) => ({ codes: { ...(current.get(k)?.codes ?? {}), [codeSystem!]: code } }))}
                    onExclude={() => exclude(checkedKeys)}
                    onRestore={() => commit(new Map(checkedKeys.filter((k) => current.has(k)).map((k) => [k, null])))}
                    onClear={() => setChecked(new Set())}
                    actions={extensions("sheet.selectionActions").map((a) => (
                      <a.Action key={a.id} boqId={boq.id} runId={run.id} lineKeys={checkedKeys} />
                    ))}
                  />
                </div>
              )}
            </div>
          </div>
          {modelPane && roomy && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("resize")}
              aria-valuenow={Math.round(sheetWidth)}
              aria-valuemin={30}
              aria-valuemax={75}
              tabIndex={0}
              className="relative z-10 -mx-[3px] w-[7px] shrink-0 cursor-col-resize self-stretch bg-clip-content px-[3px] hover:bg-[var(--selection-bar)] focus-visible:bg-[var(--selection-bar)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              onPointerDown={startResize}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  const next = Math.min(75, Math.max(30, sheetWidth + (e.key === "ArrowLeft" ? -5 : 5)));
                  setWidthChoice(next);
                  saveSheetWidth(next);
                }
              }}
              data-testid="split-handle"
            />
          )}
          {sideOpen ? (
            // The model on top, the selected line's detail under it (P64; it was a drawer over the model, review C-03):
            // no third column, so the grid keeps its width when a line opens.
            <aside
              aria-label={t("side.label")}
              className={cn("flex min-h-0 min-w-0 flex-col border-l border-border bg-panel", roomy ? "relative" : "absolute inset-y-0 right-0 z-30 w-[min(var(--spacing-panel-model),100%)] shadow-menu")}
              style={!roomy ? undefined : modelPane ? { flex: "1 1 0%" } : { flex: `0 0 min(${drawerWidth}px, 45%)` }}
              data-testid="sheet-side"
            >
              {modelPane && (
                <>
                  <PanelHeading
                    as="h2"
                    end={
                      <>
                        {modelSelection.elements.length > 0 && <span className="font-mono text-data text-muted-foreground">{t("side.selected", { count: modelSelection.elements.length })}</span>}
                        {modelToggle}
                      </>
                    }
                  >
                    {t("side.model")} · <span className="normal-case">{modelHeading}</span>
                  </PanelHeading>
                  <div className={cn("min-h-0 overflow-y-auto", detail ? "max-h-[50%] shrink-0 border-b border-border" : "flex-1")}>
                    <SideModelViewer
                      key={run.id}
                      stacked
                      models={models3d}
                      runId={run.id}
                      lines={linkLines}
                      systems={systems}
                      focusLine={selected}
                      focusKeys={viewerFocus}
                      scope={viewerScope}
                      elementFilter={viewerElementFilter}
                      filter={viewerFilters}
                      onFilter={onViewerFilter}
                      onOpenLine={setSelected}
                      onSelectionChange={setModelSelection}
                    />
                  </div>
                </>
              )}
              {detail ? (
                <section ref={drawer} className="relative flex min-h-0 flex-1" aria-label={t("side.line")} data-testid="detail-drawer">
                  {!modelPane && roomy && (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={t("resizeDetail")}
                      aria-valuenow={drawerWidth}
                      aria-valuemin={DRAWER.min}
                      aria-valuemax={DRAWER.max}
                      tabIndex={0}
                      className="absolute inset-y-0 -left-[3px] z-10 w-[7px] cursor-col-resize bg-clip-content px-[3px] hover:bg-[var(--selection-bar)] focus-visible:bg-[var(--selection-bar)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      onPointerDown={startDrawerResize}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                          e.preventDefault();
                          setDrawerWidth((w) => Math.min(DRAWER.max, Math.max(DRAWER.min, w + (e.key === "ArrowLeft" ? 40 : -40))));
                        }
                      }}
                      data-testid="detail-handle"
                    />
                  )}
                  <div className="min-w-0 flex-1 overflow-y-auto px-3 py-2" data-testid="detail-scroll">
                    {detail}
                  </div>
                </section>
              ) : (
                <p className="shrink-0 px-3 py-2 text-muted-foreground" data-testid="detail-empty">
                  {t("side.empty")}
                </p>
              )}
            </aside>
          ) : (
            hasModels && <div className="flex w-8 shrink-0 flex-col items-center border-l border-border bg-panel py-1.5">{modelToggle}</div>
          )}
        </div>
      </div>
      {/* The status bar's right: the ticked lines' sum per unit (P64; the left has the run's figures). */}
      {checkedKeys.length > 0 && (
        <StatusEnd>
          <span data-testid="selection-sum">
            {t("selectionSum")}{" "}
            {selectionSums(checkedKeys.map((k) => byKey.get(k)!).filter((l) => !l.excluded))
              .map(([unit, q]) => `${num(q)} ${unitLabel(unit)}`)
              .join(" · ")}
          </span>
        </StatusEnd>
      )}

      <ExportStaleDialog
        pending={staleExport?.pending ?? null}
        canGenerate={staleExport?.canGenerate ?? false}
        onGenerate={exportAfterGenerating}
        onLastRun={exportLastRun}
        onClose={() => setStaleExport(null)}
      />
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
      <ColumnWidthsDialog
        open={widthsDialog}
        onOpenChange={setWidthsDialog}
        columns={visibleMetas.filter((c) => !c.srHeader).map((c) => ({ id: c.id, name: headers.get(c.id) ?? c.id }))}
        widths={widths}
        measured={(id) => document.querySelector(`#${SHEET_GRID_ID} [data-header="${CSS.escape(id)}"]`)?.getBoundingClientRect().width}
        onResize={resizeColumn}
      />
      {lineImport && (
        <LineImportDialog
          boqId={boq.id}
          system={systems[0] ? { id: systems[0].id, name: systems[0].name } : undefined}
          onClose={() => setLineImport(false)}
          onAdded={(n) => {
            setLineImport(false);
            toast.success(te("importedLines", { n }));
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
          lines={all.filter((l) => !l.pending && l.key !== manualDialog.record?.item.id)}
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
                  if (!manualDialog.record) pushUndo({ kind: "manualAdded", recordId: rec.id });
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

/** Bulk actions on the ticked lines (F06 §6): move to a section, exclude, restore. It floats over the foot of the grid (review C-01). */
const noSubscribe = () => () => {};

/**
 * "Skip to the sheet" (review C-04): the second skip link, right after "Skip to content" in the shell's slot, so the
 * grid is three Tab stops from the top of the page.
 */
function SkipToSheet({ label, onSkip }: { label: string; onSkip: () => void }) {
  const slot = useSyncExternalStore(noSubscribe, () => document.getElementById("skip-links"), () => null);
  if (!slot) return null;
  return createPortal(
    <a
      href={`#${SHEET_GRID_ID}`}
      onClick={(e) => {
        e.preventDefault();
        onSkip();
      }}
      className="sr-only focus:not-sr-only focus:absolute focus:top-1 focus:left-2 focus:z-50 focus:inline-flex focus:min-h-10 focus:items-center focus:border focus:border-border focus:bg-background focus:px-3 focus:shadow-sm"
      data-testid="skip-to-sheet"
    >
      {label}
    </a>,
    slot,
  );
}

const NO_BADGES: Readonly<Record<string, ReactNode>> = {};

/**
 * Badges modules put on lines (`sheet.lineBadges`, P36): each module's hook, in registration order
 * (fixed after startup, so the hooks are called in the same order on every render).
 */
function useModuleLineBadges(boqId: string, runId: string): Readonly<Record<string, ReactNode>> {
  const all = extensions("sheet.lineBadges").map((b) => b.useBadges({ boqId, runId }));
  if (all.length === 0) return NO_BADGES;
  if (all.length === 1) return all[0]!;
  const merged: Record<string, ReactNode> = {};
  for (const map of all) for (const [key, badge] of Object.entries(map)) merged[key] = merged[key] ? <>{merged[key]} {badge}</> : badge;
  return merged;
}

/** The virtualised body: header, rows, keyboard (arrows move the selection, Escape clears it). */
function SheetGrid({
  rows,
  columns,
  headers,
  selected,
  onSelect,
  checked,
  editing,
  editable,
  allChecked,
  onCheckAll,
  api,
  groupBy,
  selectedGroup,
  lists,
  num,
  labels,
  emptyText,
  label,
  checkAllLabel,
  pendingLabel,
  staleTitle,
  editingBy,
  activeColumn,
  editableColumns,
  onActiveColumn,
  onEditActive,
  gridRef,
  endSpace = 0,
  rowHeight: ROW,
  selectedHeight,
  wrap,
  sort,
  onSort,
  sortLabels,
  onResize,
  jumpTo,
  onGroupInView,
}: {
  rows: Row[];
  columns: ColumnMeta[];
  headers: Map<string, string>;
  selected: string | null;
  onSelect: React.Dispatch<React.SetStateAction<string | null>>;
  checked: ReadonlySet<string>;
  editing: { key: string; column: EditableColumn } | null;
  editable: boolean;
  allChecked: boolean;
  onCheckAll: (on: boolean) => void;
  api: RowApi;
  groupBy: string | null;
  selectedGroup: string | null;
  lists: CodeLists;
  num: (v: number) => string;
  labels: GroupLabels;
  emptyText: string;
  label: string;
  checkAllLabel: string;
  pendingLabel: string;
  staleTitle: (stale: NonNullable<SheetLine["stale"]>) => string;
  /** Lines others are editing (F06 §14), line key → the marker's text. */
  editingBy: ReadonlyMap<string, string>;
  /** The selected line's active cell (TF-159), null when the sheet can't be edited. */
  activeColumn: EditableColumn | null;
  editableColumns: EditableColumn[];
  onActiveColumn: (column: EditableColumn) => void;
  onEditActive: () => void;
  /** The grid element, for the sheet to give focus back to it (TF-160). */
  gridRef?: RefObject<HTMLDivElement | null>;
  /** Extra room under the last row (px), while something floats over the grid's foot. */
  endSpace?: number;
  /** The density's row height and the selected row's (review C-06). */
  rowHeight: number;
  selectedHeight: number;
  /** "Wrap text": descriptions clamp at three lines and the virtualiser measures each row. */
  wrap: boolean;
  sort: SheetSort | null;
  onSort: (column: SortColumn) => void;
  sortLabels: { resize: (name: string) => string; sortBy: (name: string) => string };
  /** A column's new width (null: back to its default); `save` once the drag ends. */
  onResize: (id: string, width: number | null, save: boolean) => void;
  /** The outline's jump (P64): scroll the group to the top; `seq` repeats a jump to the same group. */
  jumpTo?: { id: string; seq: number } | null;
  /** The top-level group whose rows are at the top of the view, for the outline. */
  onGroupInView?: (id: string | null) => void;
}) {
  const ownScroller = useRef<HTMLDivElement>(null);
  const scroller = gridRef ?? ownScroller;
  // Like TanStack Table, the virtualizer returns functions the React Compiler can't memoise.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    // The selected line is taller: its description wraps to two lines (review C-03). With "Wrap text" each row is
    // measured as it renders (`measureElement`); the estimate only places the rows not drawn yet.
    estimateSize: (i) => (rows[i]?.kind === "line" && (wrap || rows[i]!.id === selected) ? selectedHeight : ROW),
    overscan: 12,
    paddingEnd: endSpace,
  });
  const lineIndexes = useMemo(() => rows.flatMap((r, i) => (r.kind === "line" ? [i] : [])), [rows]);
  const lead = editable ? "2rem " : "";
  const template = useMemo(() => lead + columns.map((c) => c.width).join(" "), [columns, lead]);
  const unitIndex = columns.findIndex((c) => c.id === "unit");
  const quantityIndex = columns.findIndex((c) => c.id === "quantity");
  const codeItems = useMemo(() => {
    const list = groupBy ? lists.get(groupBy) : undefined;
    return list ? [...list.values()].map((c) => ({ value: c.code, label: c.code, hint: c.title })) : [];
  }, [groupBy, lists]);

  // `g s` from another tab: the grid takes focus once it is on the page (review C-04).
  useEffect(() => {
    if (takeGridFocusRequest()) scroller.current?.focus();
  }, [scroller]);
  // The selected row changes height (two lines), or the density or wrapping did: the virtualizer measures the rows again.
  useEffect(() => {
    virtualizer.measure();
  }, [selected, virtualizer, ROW, wrap]);
  const measureRow = wrap ? virtualizer.measureElement : undefined;
  /** Drags a column's right edge; a double-click fits it to the widest cell on screen (review C-06). */
  const startColumnResize = (e: React.PointerEvent, id: string) => {
    const cell = (e.currentTarget as HTMLElement).closest<HTMLElement>("[role=columnheader]");
    if (!cell) return;
    e.preventDefault();
    e.stopPropagation();
    const left = cell.getBoundingClientRect().left;
    let last: number | null = null;
    const move = (ev: PointerEvent) => {
      last = ev.clientX - left;
      onResize(id, last, false);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (last !== null) onResize(id, last, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const fitColumn = (id: string) => {
    const box = scroller.current;
    if (!box) return;
    // The content's own width: each cell's first child (the text), not the cell, which is as wide as the column.
    const selector = `[data-column="${CSS.escape(id)}"] > :first-child, [data-header="${CSS.escape(id)}"] > :first-child`;
    const contents = [...box.querySelectorAll<HTMLElement>(selector)].map((el) => el.scrollWidth);
    onResize(id, fitWidth(contents, 24), true);
  };
  // Keep the selected line in view (also when it was chosen elsewhere: the viewer, `?line=`).
  const selectedIndex = selected ? rows.findIndex((r) => r.id === selected) : -1;
  useEffect(() => {
    if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex, { align: "auto" });
  }, [selectedIndex, virtualizer]);

  // The outline's jump to a group, and the group in view for it (P64).
  useEffect(() => {
    if (!jumpTo) return;
    const at = rows.findIndex((r) => r.kind === "group" && r.id === jumpTo.id);
    if (at >= 0) virtualizer.scrollToIndex(at, { align: "start" });
    // Only a new jump scrolls, not new rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpTo]);
  const firstInView = virtualizer.range?.startIndex ?? 0;
  let groupInView: string | null = null;
  for (let i = Math.min(firstInView, rows.length - 1); i >= 0; i--) {
    const r = rows[i]!;
    if (r.kind === "group" && r.depth === 0) {
      groupInView = r.id;
      break;
    }
  }
  useEffect(() => {
    onGroupInView?.(groupInView);
  }, [groupInView, onGroupInView]);

  // The arrows walk every row, group headings included (treegrid): the grid is one Tab stop (TF-161),
  // so a heading is reached, opened and closed by keyboard here rather than by Tab.
  const groupRow = selectedGroup && !selected ? rows.find((r) => r.kind === "group" && r.id === selectedGroup) : undefined;
  const move = (by: number) => {
    if (!rows.length) return;
    const at = selected ? rows.findIndex((r) => r.kind === "line" && r.id === selected) : groupRow ? rows.indexOf(groupRow) : -1;
    const next = Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + by));
    const row = rows[next]!;
    if (row.kind === "line") {
      if (selectedGroup) api.selectGroup(selectedGroup); // deselects the heading
      onSelect(row.id);
    } else if (selectedGroup !== row.id) api.selectGroup(row.id);
    virtualizer.scrollToIndex(next, { align: "auto" });
  };

  return (
    <div
      ref={scroller}
      id={SHEET_GRID_ID}
      role="treegrid"
      aria-label={label}
      aria-rowcount={rows.length + 1}
      tabIndex={0}
      className="group/grid relative min-h-64 flex-1 overflow-auto bg-background text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest("input")) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          move(e.key === "ArrowDown" ? 1 : -1);
        } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Enter") && groupRow?.kind === "group") {
          // On a heading: Right opens it, Left closes it, Enter toggles.
          e.preventDefault();
          const open = !groupRow.collapsed;
          if (e.key === "Enter" || (e.key === "ArrowRight" ? !open : open)) api.toggleGroup(groupRow.id);
        } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && selected && activeColumn && editableColumns.length) {
          // Between the editable cells of the selected line (TF-159).
          e.preventDefault();
          const at = Math.max(0, editableColumns.indexOf(activeColumn));
          onActiveColumn(editableColumns[Math.max(0, Math.min(editableColumns.length - 1, at + (e.key === "ArrowRight" ? 1 : -1)))]!);
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && editable) {
          // Ctrl+A ticks every shown line, or none when all are ticked (the header box isn't a Tab stop either).
          e.preventDefault();
          onCheckAll(!allChecked);
        } else if (e.key === " " && selected && editable) {
          // Space ticks the selected line (its box is not a Tab stop, TF-161).
          e.preventDefault();
          api.check(selected, e.shiftKey);
        } else if (e.key === "Escape") onSelect(null);
        else if (e.key === "Enter" && !selected) move(0);
        else if (e.key === "Enter" && activeColumn) {
          e.preventDefault();
          onEditActive();
        }
      }}
      data-testid="sheet-grid"
      data-any-checked={checked.size > 0 ? "" : undefined}
      data-rows={rows.length}
      data-lines={lineIndexes.length}
    >
      <div role="row" className="sticky top-0 z-10 grid min-w-fit border-b border-border bg-panel" style={{ gridTemplateColumns: template, height: ROW }} data-row-height={ROW}>
        {editable && (
          <div role="columnheader" className="flex items-center justify-center">
            <input type="checkbox" tabIndex={-1} aria-label={checkAllLabel} aria-keyshortcuts="Control+A" checked={allChecked} onChange={(e) => onCheckAll(e.target.checked)} data-testid="check-all" />
          </div>
        )}
        {columns.map((c) => {
          const name = headers.get(c.id) ?? c.id;
          const dir = c.sort && sort?.column === c.sort ? sort.dir : null;
          return (
            <div
              key={c.id}
              role="columnheader"
              aria-sort={c.sort ? (dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none") : undefined}
              className={cn("relative flex min-w-0 items-center px-2 text-ui font-medium text-muted-foreground", c.align === "right" && "justify-end")}
              data-header={c.id}
            >
              {c.srHeader ? (
                <span className="sr-only">{name}</span>
              ) : c.sort ? (
                // The grid is one Tab stop (TF-161): a click sorts; by keyboard the same choice is in the Columns menu.
                <Tooltip content={sortLabels.sortBy(name)}><button type="button" tabIndex={-1} className={cn("flex min-w-0 items-center gap-1 hover:text-foreground", dir && "text-foreground")} onClick={() => onSort(c.sort!)} data-testid={`sort-${c.id}`}>
                  <span className="truncate">{name}</span>
                  {dir === "asc" ? <ArrowUp aria-hidden className="size-3 shrink-0" /> : dir === "desc" ? <ArrowDown aria-hidden className="size-3 shrink-0" /> : null}
                </button></Tooltip>
              ) : c.headerHint ? (
                // The header's meaning on hover (the grid is one Tab stop, TF-161; the line detail says each line's source in words).
                <Tooltip content={c.headerHint}>
                  <span className="truncate underline decoration-dotted underline-offset-2" data-testid={`header-hint-${c.id}`}>{name}</span>
                </Tooltip>
              ) : (
                <span className="truncate">{name}</span>
              )}
              {!c.srHeader && (
                <span
                  aria-hidden
                  title={sortLabels.resize(name)}
                  className="absolute inset-y-1 -right-1 z-10 w-2 cursor-col-resize border-x-[3px] border-transparent bg-clip-content hover:bg-[var(--link)]"
                  onPointerDown={(e) => startColumnResize(e, c.id)}
                  onDoubleClick={() => fitColumn(c.id)}
                  onClick={(e) => e.stopPropagation()}
                  data-testid={`resize-${c.id}`}
                />
              )}
            </div>
          );
        })}
      </div>
      {rows.length === 0 && <p className="p-4 text-muted-foreground">{emptyText}</p>}
      <div className="relative min-w-fit" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((v) => {
          const row = rows[v.index]!;
          return row.kind === "group" ? (
            <GroupRowView key={`g:${row.id}`} row={row} selected={selectedGroup === row.id} top={v.start} index={v.index} height={ROW} measureRef={measureRow} template={template} lead={editable} unitIndex={unitIndex} quantityIndex={quantityIndex} columnCount={columns.length} api={api} editable={editable} num={num} labels={labels} />
          ) : (
            <LineRowView
              key={`l:${row.id}`}
              line={row.line}
              depth={row.depth}
              top={v.start}
              index={v.index}
              height={row.id === selected ? selectedHeight : ROW}
              wrap={wrap}
              measureRef={measureRow}
              template={template}
              columns={columns}
              selected={row.id === selected}
              checked={checked.has(row.id)}
              editingColumn={editing?.key === row.id ? editing.column : null}
              activeColumn={row.id === selected ? activeColumn : null}
              editable={editable}
              codeItems={codeItems}
              api={api}
              pendingLabel={pendingLabel}
              staleTitle={staleTitle}
              editingBy={editingBy.get(row.id)}
            />
          );
        })}
      </div>
    </div>
  );
}

/** A storey or rule section shows its name alone; the built-in extra sections and "none" are named here (C-07). Null for a coded group. */
function builtInName(row: GroupRow, labels: GroupLabels): string | null {
  return row.title === null
    ? row.builtIn
      ? row.id === UNCLASSIFIED
        ? labels.noStorey
        : row.code === SEVERAL_STOREYS
          ? labels.severalStoreys
          : row.code === MANUAL_LINES
            ? labels.manualLines
            : row.code
      : labels.unclassified
    : row.builtIn
      ? row.title
      : null;
}

/** A group's name in words: its code and title, or the built-in section's name. */
function groupName(row: GroupRow, labels: GroupLabels): string {
  return builtInName(row, labels) ?? `${row.code} ${row.title}`;
}

/** The ticked lines' sum per unit, as shown (P64 status bar). Lines without a quantity are left out. */
function selectionSums(lines: readonly SheetLine[]): [string, number][] {
  const sums = new Map<string, number>();
  for (const l of lines) {
    const { unit, quantity } = shown(l);
    if (quantity !== null) sums.set(unit, (sums.get(unit) ?? 0) + quantity);
  }
  return [...sums];
}

const OUTLINE_KEY = "boqlet-outline";
function readOutline(): boolean | null {
  try {
    const v = window.localStorage.getItem(OUTLINE_KEY);
    return v === "open" ? true : v === "closed" ? false : null;
  } catch {
    return null;
  }
}
function saveOutline(open: boolean) {
  try {
    window.localStorage.setItem(OUTLINE_KEY, open ? "open" : "closed");
  } catch {
    // private mode: the choice lasts for the page
  }
}

const GroupRowView = memo(function GroupRowView({
  row,
  selected,
  top,
  index,
  height,
  measureRef,
  template,
  lead,
  unitIndex,
  quantityIndex,
  columnCount,
  api,
  editable,
  num,
  labels,
}: {
  row: GroupRow;
  /** Selected: the model highlights the elements of the group's lines (F07 §9). */
  selected: boolean;
  top: number;
  index: number;
  height: number;
  /** "Wrap text": the virtualiser measures the row. */
  measureRef?: (el: Element | null) => void;
  template: string;
  lead: boolean;
  unitIndex: number;
  quantityIndex: number;
  columnCount: number;
  api: RowApi;
  editable: boolean;
  num: (v: number) => string;
  labels: GroupLabels;
}) {
  const unitLabel = useUnit();
  const [over, setOver] = useState(false);
  const name = builtInName(row, labels);
  const label = groupName(row, labels);
  // The group spans the columns before Unit; the subtotal sits under Unit and Quantity when the unit is shared.
  const span = Math.max(1, unitIndex >= 0 ? unitIndex : columnCount);
  return (
    <div
      ref={measureRef}
      data-index={index}
      role="row"
      aria-rowindex={index + 2}
      aria-level={row.depth + 1}
      aria-expanded={!row.collapsed}
      aria-selected={selected}
      className={cn("group/row absolute top-0 left-0 grid w-full min-w-fit cursor-default border-b border-divider bg-panel font-semibold text-foreground-strong", selected && "bg-selection shadow-[inset_2px_0_0_var(--selection-bar)]", over && "outline-2 -outline-offset-2 outline-[var(--link)]")}
      onClick={(e) => {
        // The name toggles the group; the rest of the row selects it.
        if (!(e.target as HTMLElement).closest("button")) api.selectGroup(row.id);
      }}
      style={{ gridTemplateColumns: template, height, transform: `translateY(${top}px)` }}
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer.types.includes(DRAG_TYPE) || row.title === null || row.builtIn) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const from = e.dataTransfer.getData(DRAG_TYPE);
        if (from) api.drop(from, { group: row });
      }}
      data-testid="sheet-group"
      data-group={row.id}
    >
      {lead && <div role="gridcell" />}
      <div role="gridcell" className="flex min-w-0 items-center" style={{ gridColumn: `span ${span}` }}>
        <button
          className="flex min-w-0 items-center gap-1 truncate text-left"
          style={{ paddingLeft: `${0.5 + row.depth}rem` }}
          onClick={() => api.toggleGroup(row.id)}
          aria-expanded={!row.collapsed}
          tabIndex={-1}
        >
          {row.collapsed ? <ChevronRight aria-hidden className="size-3.5 shrink-0" /> : <ChevronDown aria-hidden className="size-3.5 shrink-0" />}
          <span className="truncate">
            {name ?? (
              <>
                <span className="font-mono text-data">{row.code}</span> {row.title}
              </>
            )}
          </span>
          <span className="ml-2 font-mono text-data font-normal text-muted-foreground">{labels.lines(row.lineCount)}</span>
        </button>
        {editable && (
          <Tooltip content={labels.addLine(label)}><button
            className="ml-2 flex size-6 shrink-0 items-center justify-center rounded-[var(--radius)] font-normal text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
            aria-label={labels.addLine(label)}
           
            onClick={() => api.addToGroup(row)}
            tabIndex={-1}
            data-testid="group-add-line"
          >
            <Plus aria-hidden className="size-3.5" />
          </button></Tooltip>
        )}
      </div>
      {unitIndex >= 0 && <div role="gridcell" className="flex items-center px-2 font-mono text-data font-normal">{row.unit ? unitLabel(row.unit) : null}</div>}
      {quantityIndex >= 0 && (
        <div role="gridcell" className="flex items-center justify-end px-2 font-mono text-data tabular-nums" data-testid="group-subtotal">
          {row.quantity !== null ? num(row.quantity) : null}
        </div>
      )}
    </div>
  );
});

const LineRowView = memo(function LineRowView({
  line,
  depth,
  top,
  index,
  height,
  wrap,
  measureRef,
  template,
  columns,
  selected,
  checked,
  editingColumn,
  editable,
  codeItems,
  api,
  pendingLabel,
  staleTitle,
  editingBy,
  activeColumn,
}: {
  line: SheetLine;
  depth: number;
  top: number;
  index: number;
  /** The row's height; with "Wrap text" its least height, the virtualiser measuring the rest. */
  height: number;
  wrap: boolean;
  measureRef?: (el: Element | null) => void;
  template: string;
  columns: ColumnMeta[];
  selected: boolean;
  checked: boolean;
  editingColumn: EditableColumn | null;
  editable: boolean;
  codeItems: { value: string; label: string; hint?: string }[];
  api: RowApi;
  pendingLabel: string;
  staleTitle: (stale: NonNullable<SheetLine["stale"]>) => string;
  editingBy?: string;
  /** This (selected) line's active cell, edited by F2 or Enter. */
  activeColumn: EditableColumn | null;
}) {
  const [over, setOver] = useState(false);
  const canEdit = editable && !line.pending;
  const te = useTranslations("boqs.edits");
  const unitLabel = useUnit();
  const boqFormat = useBoqFormat();
  const codeEditorLabel = te("codeCell");
  // Shown in the project's imperial units (D-09), the line is still edited in its own unit: the editor says so.
  const editUnit = shownInOtherUnit(line) ? te("editUnit", { unit: unitLabel(line.unit) }) : undefined;
  const firstCell = useRef<EditableColumn | null>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (clickTimer.current) clearTimeout(clickTimer.current);
  }, []);
  return (
    <div
      ref={measureRef}
      data-index={index}
      role="row"
      aria-rowindex={index + 2}
      aria-level={depth + 1}
      aria-selected={selected}
      className={cn(
        "group/line absolute top-0 left-0 grid w-full min-w-fit cursor-pointer border-b border-divider hover:bg-hover",
        selected && "bg-selection shadow-[inset_2px_0_0_var(--selection-bar)] hover:bg-selection",
        line.excluded && "text-muted-foreground line-through",
        line.pending && "italic",
        over && "shadow-[inset_0_-2px_0_var(--link)]",
        // Someone else is editing this line (F06 §14): an ink marker, with the name on hover (orange is for "to confirm", P43).
        editingBy && "shadow-[inset_3px_0_0_var(--foreground)]",
      )}
      title={editingBy}
      data-editing-by={editingBy}
      style={{ gridTemplateColumns: template, ...(wrap ? { minHeight: height } : { height }), transform: `translateY(${top}px)` }}
      // A click selects the line, which opens its detail and narrows the grid. On a line not selected yet
      // that waits out the double-click time, so the second click of a double-click lands on the same cell
      // and edits it (TF-104); the cell is the one the first click was on.
      onMouseDown={(e) => {
        if (e.detail <= 1) firstCell.current = ((e.target as HTMLElement).closest<HTMLElement>("[data-editable-column]")?.dataset.editableColumn as EditableColumn | undefined) ?? null;
      }}
      onClick={(e) => {
        if (e.detail > 1) return;
        if (selected || !canEdit || !firstCell.current) return api.click(line.key);
        if (clickTimer.current) clearTimeout(clickTimer.current);
        clickTimer.current = setTimeout(() => api.click(line.key), DOUBLE_CLICK_MS);
      }}
      onDoubleClick={() => {
        if (clickTimer.current) clearTimeout(clickTimer.current);
        clickTimer.current = null;
        const column = firstCell.current;
        api.click(line.key);
        if (canEdit && column) api.startEdit(line.key, column);
      }}
      draggable={canEdit && !editingColumn}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, line.key);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const from = e.dataTransfer.getData(DRAG_TYPE);
        if (from) api.drop(from, { line: line.key });
      }}
      data-testid="sheet-line"
      data-key={line.key}
      data-source={line.source}
      data-edited={line.edit ? line.edit.fields.join(" ") : undefined}
      data-excluded={line.excluded ? "true" : undefined}
      data-pending={line.pending ? "true" : undefined}
      data-stale={line.stale ? "true" : undefined}
    >
      {editable && (
        // The drag handle and the box show on hover, on the selected line and while any line is ticked (P64).
        <div
          role="gridcell"
          className={cn("flex items-center justify-center gap-0.5 opacity-0 group-hover/line:opacity-100 group-data-[any-checked]/grid:opacity-100 focus-within:opacity-100", (checked || selected) && "opacity-100")}
          onClick={(e) => e.stopPropagation()}
        >
          {canEdit && <GripVertical aria-hidden className="size-3 shrink-0 cursor-grab text-muted-foreground" />}
          <input
            type="checkbox"
            // One Tab stop for the grid (TF-161): Space ticks the selected line; each box is named by its line.
            tabIndex={-1}
            aria-label={te("selectLine", { line: line.description })}
            checked={checked}
            disabled={line.pending}
            onChange={() => {}}
            onClick={(e) => api.check(line.key, e.shiftKey)}
           
            data-testid="line-check"
          />
        </div>
      )}
      {columns.map((c) => {
        const field = c.editable ? FIELD_OF[c.editable] : undefined;
        const edited = !!field && !!line.edit?.fields.includes(field) && (field !== "codes" || !!c.engine?.(line));
        // Review D-36: an edited quantity the model has moved since: the mark turns to the attention colour and says so.
        const stale = edited && field === "quantity" && !!line.stale;
        const active = canEdit && !!c.editable && c.editable === activeColumn;
        if (editingColumn && c.editable === editingColumn) {
          return (
            <div key={c.id} role="gridcell" className="flex items-center px-0.5" onClick={(e) => e.stopPropagation()}>
              {c.editable === "item" ? (
                <SearchPicker items={codeItems} value={undefined} onPick={(v) => api.commitEdit(line.key, "item", v)} onDismiss={api.cancelEdit} autoFocus portal label={codeEditorLabel} empty="—" className="min-w-0 flex-1" data-testid="cell-editor" />
              ) : c.editable === "unit" ? (
                // The registry's units, not free text (QA BUG-031).
                <UnitCellPicker unitLabel={unitLabel} label={editUnit ?? te("unitCell")} onCommit={(v) => api.commitEdit(line.key, "unit", v)} onCancel={api.cancelEdit} className="min-w-0 flex-1" data-testid="cell-editor" />
              ) : (
                <CellInput initial={c.editable === "quantity" ? (line.quantity === null ? "" : boqFormat.plain(line.quantity)) : line.description} align={c.align} maxLength={c.editable === "description" ? LIMITS.lineText : undefined} note={c.editable === "quantity" ? editUnit : undefined} suffix={c.editable === "quantity" && editUnit ? unitLabel(line.unit) : undefined} onCommit={(v) => api.commitEdit(line.key, c.editable!, v)} onCancel={api.cancelEdit} />
              )}
            </div>
          );
        }
        return (
          <div
            key={c.id}
            role="gridcell"
            className={cn("group/cell relative flex items-center truncate px-2", c.align === "right" && "justify-end tabular-nums", c.cellClass, active && "outline-2 -outline-offset-2 outline-[var(--link)]", edited && "after:absolute after:top-1 after:right-1 after:size-1.5 after:rounded-full after:bg-change", stale && "after:bg-attention")}
            style={c.id === "description" ? { paddingLeft: `${0.5 + depth}rem` } : undefined}
            title={stale ? staleTitle(line.stale!) : edited ? c.engine?.(line) : undefined}
            data-editable-column={canEdit ? c.editable : undefined}
            data-edited={edited ? "true" : undefined}
            data-stale={stale ? "true" : undefined}
            data-active={active ? "true" : undefined}
            aria-selected={c.editable ? active : undefined}
            data-column={c.id}
          >
            {/* The selected line's description wraps to two lines, so it can be read without the detail (review C-03); with
                "Wrap text" every description wraps to at most three (F06 §2, review C-06). */}
            {c.mark?.(line)}
            <span className={c.id === "description" && wrap ? "line-clamp-3 whitespace-normal break-words py-1" : selected && c.id === "description" ? "line-clamp-2 whitespace-normal break-words" : "truncate"} title={c.id === "description" ? String(c.cell(line) ?? "") : undefined}>
              {c.cell(line)}
            </span>
            {/* An edit pencil on hover over a cell that edits in place (ease-of-use plan §6): double-click or Enter edits it. */}
            {canEdit && c.editable && !edited && (
              <Pencil aria-hidden className={cn("pointer-events-none absolute top-1/2 size-3 -translate-y-1/2 text-muted-foreground opacity-0 group-hover/cell:opacity-100", c.align === "right" ? "left-1" : "right-1")} data-testid="edit-pencil" />
            )}
            {c.id === "description" && line.pending && <span className="label-caps ml-2 shrink-0 not-italic text-muted-foreground">{pendingLabel}</span>}
          </div>
        );
      })}
    </div>
  );
});

/**
 * An in-place cell editor: Enter or leaving the cell saves, Escape cancels. A value that is refused (`onCommit` answers
 * why: a quantity that is not a number in the firm's format, BUG-002) keeps the editor open with what was typed, marked
 * invalid, and the reason is shown.
 */
/** `note` (review D-09): why the value is in another unit than the cell showed, as the input's description; `suffix`: that unit, after the input. */
function CellInput({ initial, align, maxLength, note, suffix, onCommit, onCancel }: { initial: string; align?: "right"; maxLength?: number; note?: string; suffix?: string; onCommit: (value: string) => string | undefined; onCancel: () => void }) {
  const te = useTranslations("boqs.edits");
  const [value, setValue] = useState(initial);
  const [problem, setProblem] = useState<string>();
  // A paste longer than the limit is cut by the input: said here and in a toast that outlives the editor (QA BUG-075).
  const paste = useCutPaste(maxLength);
  const cutId = useId();
  // One toast per editor: refusing again replaces the message instead of stacking another.
  const problemToast = useId();
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    if (!save) {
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
  const noteId = useId();
  const problemId = useId();
  const input = (
    <input
      autoFocus
      maxLength={maxLength}
      value={value}
      onPaste={paste.onPaste}
      onChange={(e) => {
        setValue(e.target.value);
        setProblem(undefined);
        if (paste.changed(e.target.value)) toast.warning(te("pasteCut", { max: maxLength ?? 0 }), { id: cutId });
      }}
      onFocus={(e) => e.target.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        // preventDefault: the same Enter must not submit the reason dialog that opens (it has the old reason).
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") finish(false);
        e.stopPropagation();
      }}
      title={note}
      aria-invalid={problem ? true : undefined}
      aria-describedby={[problem ? problemId : "", note ? noteId : "", paste.cut ? cutId : ""].join(" ").trim() || undefined}
      className={cn("h-7 w-full min-w-0 rounded-[var(--radius)] border border-[var(--link)] bg-background px-1.5 outline-none", align === "right" && "text-right tabular-nums", problem && "border-error")}
      data-testid="cell-editor"
    />
  );
  // Always the same tree: the input must not be made anew (and lose its focus) when a problem shows.
  return (
    <span className="flex w-full min-w-0 items-center gap-1">
      {input}
      {note && suffix && <span className="shrink-0 text-xs text-muted-foreground" data-testid="cell-editor-unit">{suffix}</span>}
      {note && <span id={noteId} className="sr-only" data-testid="cell-editor-note">{note}</span>}
      {problem && <span id={problemId} className="sr-only" data-testid="cell-editor-problem">{problem}</span>}
      {paste.cut && <span id={cutId} role="alert" className="sr-only" data-testid="cell-editor-cut">{te("pasteCut", { max: maxLength ?? 0 })}</span>}
    </span>
  );
}
