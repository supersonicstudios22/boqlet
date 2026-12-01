"use client";

/**
 * The sheet of a BoQ with more than `SERVER_GROUPED_ABOVE` lines (F06 edge cases, review B-19): the server groups
 * it, so it opens with the groups collapsed, each with its line count and subtotal (BR-63); opening a group loads its
 * lines a page at a time. Group by a classification, by storey or by "measured as" (`~storey` / `~rule` on the
 * server, review E-30), or list the lines page by page. A line opens its detail as in the sheet.
 *
 * Edits (review E-30): the working version's edits lie over each loaded page by line key (`effectiveLines`), so an
 * edit, here or by someone else (the realtime stream refreshes the BoQ's edits), shows in every open group at once.
 * The quantity is edited in its cell, with a reason; the line's other edits and actions (exclude, restore, mark to
 * confirm, add a line below, a manual line's edit and delete) are in its detail; "Add line" adds a manual line,
 * listed on top until the next run places it. Moves, ticking several lines, the positions column and the shared 3D
 * filter stay in the full sheet (known limitations).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { LoadingLines } from "@/components/loading";
import { useTranslations } from "next-intl";
import { useLineGroups, useLinePages, usePresetVersion, type LineGroup, type RunLine } from "@/api/hooks/sheet";
import type { Boq, Run } from "@/api/hooks/boqs";
import { useEditLines, useManualItems, useOverrides, useRemoveManualItem, useSaveManualItem, type LineOverride, type LineOverrideInput, type ManualItemRecord } from "@/api/hooks/edits";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { InlineError } from "@/components/errors/inline-error";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import { useUnit } from "@/i18n/units";
import { cn } from "@/lib/utils";
import { batchFor, effectiveLines, restoreField, withChange, type CodeLists, type SheetLine } from "./edits";
import { LineEdits, type LineActions } from "./line-edits";
import { codeSystemOf, GROUP_RULE, GROUP_STOREY, MANUAL_LINES, SEVERAL_STOREYS, shown, shownDescription, shownGroup } from "./model";
import { SourceTag } from "./source-tag";
import { useCodeLists } from "./use-code-lists";

const LineDetailPanel = dynamic(() => import("./line-detail").then((m) => m.LineDetailPanel), { ssr: false, loading: () => <LoadingLines /> });
const ReasonDialog = dynamic(() => import("./edit-dialogs").then((m) => m.ReasonDialog), { ssr: false });
const ManualLineDialog = dynamic(() => import("./edit-dialogs").then((m) => m.ManualLineDialog), { ssr: false });

const NO_OVERRIDES: LineOverride[] = [];
const NO_MANUAL: ManualItemRecord[] = [];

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

/** A quantity typed in a cell: empty is "to confirm" (null); a negative or unreadable number is no edit (undefined). */
export function typedQuantity(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

type Prompt = { title: string; summary: string; initial?: string; apply: (reason: string) => void };

interface Editing {
  overrides: readonly LineOverride[];
  lists: CodeLists;
  editable: boolean;
  editQuantity: (line: SheetLine, value: string) => void;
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
  const message = useErrorMessage();
  const unitLabel = useUnit();
  const boqFormat = useBoqFormat();
  const systems = useMemo(() => run.classifications ?? [], [run.classifications]);
  const systemNames = useMemo(() => new Map(systems.map((s) => [s.id, s.name])), [systems]);
  const modelNames = useMemo(() => new Map((run.models ?? []).map((m) => [m.id, m.fileName])), [run.models]);
  const [grouping, setGrouping] = useState<string | null>(systems[0]?.id ?? GROUP_STOREY);
  const codeSystem = codeSystemOf(grouping, systems);
  const ruleSet = usePresetVersion(grouping === GROUP_RULE ? run.snapshotVersions?.ruleSetVersionId : undefined);
  const ruleLabels = useMemo(() => {
    const doc = (ruleSet.data?.flattened ?? ruleSet.data?.doc) as { items?: { id: string; label?: string }[]; derived?: { id: string; label?: string }[] } | undefined;
    return new Map([...(doc?.items ?? []), ...(doc?.derived ?? [])].flatMap((r) => (r.label ? [[r.id, r.label] as const] : [])));
  }, [ruleSet.data]);
  // A line opened from elsewhere (the palette's search, review E-31) arrives as `?line=`: its detail opens, read on its own.
  const searchParams = useSearchParams();
  const [selected, setSelected] = useState<string | null>(() => searchParams.get("line"));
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

  // ───────── edits (review E-30) ─────────
  // The edits' data loads once the first rows have (the same queries as Groups and Lines, so no extra request): started
  // together, they took the browser's connections from the rows and slowed the first paint by about a third
  const firstGroups = useLineGroups(run.id, grouping);
  const firstPage = useLinePages(run.id, null, null, !grouping);
  const rowsShown = grouping ? firstGroups.isFetched : firstPage.isFetched;
  const overrides = useOverrides(boq.id, rowsShown);
  const manual = useManualItems(boq.id, rowsShown);
  const lists = useCodeLists(run, rowsShown);
  const editLines = useEditLines(boq.id);
  const saveManual = useSaveManualItem(boq.id);
  const removeManual = useRemoveManualItem(boq.id);
  const shownOverrides = showEdits ? (overrides.data ?? NO_OVERRIDES) : NO_OVERRIDES;
  const records = showEdits ? (manual.data ?? NO_MANUAL) : NO_MANUAL;
  const current = useMemo(() => new Map(shownOverrides.map((o) => [o.lineKey, o])), [shownOverrides]);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [manualDialog, setManualDialog] = useState<{ record?: ManualItemRecord; defaults?: { codes?: Record<string, string>; sortHint?: string } } | null>(null);
  const toConfirm = te("toConfirm");

  /** One edit (any number of lines) as one request, keyed by line key: the loaded pages show it once it is saved. */
  const commit = (changes: Map<string, LineOverrideInput | null>) => {
    if (!changes.size) return;
    editLines.mutateAsync(batchFor(changes, current).apply).catch((error: unknown) => toast.error(message(error)));
  };
  const change = (key: string, patch: Partial<LineOverrideInput>) => commit(new Map([[key, withChange(current.get(key), key, patch)]]));
  const askReason = (title: string, summary: string, initial: string | undefined, apply: (reason: string) => void) => setPrompt({ title, summary, initial, apply });
  const editQuantity = (line: SheetLine, value: string) => {
    const quantity = typedQuantity(value);
    if (quantity === undefined || quantity === line.quantity) return;
    const shownValue = quantity === null ? toConfirm : `${boqFormat.quantity(quantity)} ${unitLabel(line.unit)}`;
    askReason(te("quantityTitle"), te("quantitySummary", { line: line.description, value: shownValue }), current.get(line.key)?.reason, (reason) => change(line.key, { quantity, reason }));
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
  };
  const editing: Editing = { overrides: shownOverrides, lists, editable, editQuantity };

  // The manual lines the run doesn't have yet, on top; the selected line as it shows, edits included.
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
          {t("large.note", { count: total })}
        </p>
        <div className="flex flex-wrap items-center gap-3">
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
          {editable && (
            <Button variant="outline" className="ml-auto" onClick={() => setManualDialog({})} data-testid="add-line">
              <Plus aria-hidden />
              {te("addLine")}
            </Button>
          )}
        </div>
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
          <Groups key={grouping} run={run} grouping={grouping} codeSystem={codeSystem} ruleLabels={ruleLabels} onSelect={setSelected} selected={selected} remember={remember} editing={editing} />
        ) : (
          <Lines run={run} grouping={null} codeSystem={null} path={null} onSelect={setSelected} selected={selected} remember={remember} editing={editing} />
        )}
      </div>
      {selected && (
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

type RowProps = { run: Run; codeSystem: string | null; onSelect: (key: string) => void; selected: string | null; remember: (lines: RunLine[]) => void; editing: Editing };

function Groups({ run, grouping, ruleLabels, ...rest }: RowProps & { grouping: string; ruleLabels: ReadonlyMap<string, string> }) {
  const t = useTranslations("boqs.sheet");
  const groups = useLineGroups(run.id, grouping);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const ordered = useMemo(() => orderGroups(groups.data ?? [], grouping), [groups.data, grouping]);
  if (groups.isError) return <InlineError error={groups.error} onRetry={() => groups.refetch()} />;
  if (!groups.data) return <p className="text-muted-foreground" aria-busy="true">{t("loading")}</p>;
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
        return (
          <li key={g.path} className="flex flex-col" data-testid="sheet-group" data-path={g.path} data-open={isOpen ? "true" : "false"}>
            <button
              type="button"
              className="flex items-center gap-2 py-2 text-left hover:bg-muted"
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => (o.has(g.path) ? new Set([...o].filter((p) => p !== g.path)) : new Set([...o, g.path])))}
              data-testid="sheet-group-toggle"
            >
              {isOpen ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
              <GroupHeading group={g} {...heading(g)} />
            </button>
            {isOpen && <Lines run={run} grouping={grouping} path={g.path} {...rest} />}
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

function Lines({ run, grouping, codeSystem, path, onSelect, selected, remember, editing }: RowProps & { grouping: string | null; path: string | null }) {
  const t = useTranslations("boqs.sheet");
  const pages = useLinePages(run.id, grouping, path);
  const raw = useMemo(() => (pages.data?.pages ?? []).flatMap((p) => p.items), [pages.data]);
  useEffect(() => remember(raw), [raw, remember]);
  // The edits by line key over the loaded lines: a saved edit (anyone's) shows here at once (review E-30).
  const lines = useMemo(() => effectiveLines(raw, editing.overrides, [], editing.lists), [raw, editing.overrides, editing.lists]);
  if (pages.isError && !pages.data) return <InlineError error={pages.error} onRetry={() => pages.refetch()} />;
  if (!pages.data) return <p className="py-2 text-muted-foreground" aria-busy="true">{t("loading")}</p>;
  return (
    <div className="flex flex-col gap-2 pb-3">
      <LineTable lines={lines} codeSystem={codeSystem} selected={selected} onSelect={onSelect} editing={editing} />
      {pages.hasNextPage && (
        <Button variant="outline" className="self-start" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()} data-testid="sheet-more-lines">
          {t("large.more")}
        </Button>
      )}
    </div>
  );
}

function LineTable({ lines, codeSystem, selected, onSelect, editing }: { lines: readonly SheetLine[]; codeSystem: string | null; selected: string | null; onSelect: (key: string) => void; editing: Editing }) {
  const t = useTranslations("boqs.sheet");
  const unitLabel = useUnit();
  const boqFormat = useBoqFormat();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  return (
    <Table>
      <TableHeader>
        <TableRow>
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
          return (
            <TableRow
              key={l.key}
              className={cn("cursor-pointer", selected === l.key && "bg-muted", l.excluded && "text-muted-foreground line-through")}
              onClick={() => onSelect(l.key)}
              data-testid="sheet-line"
              data-key={l.key}
              data-edited={l.edit ? "true" : undefined}
            >
              <TableCell className="font-mono">{codeSystem ? (l.codes[codeSystem]?.code ?? "") : ""}</TableCell>
              <TableCell>
                <button type="button" className="text-left hover:underline" onClick={() => onSelect(l.key)}>
                  {shownDescription(l, codeSystem)}
                </button>
              </TableCell>
              <TableCell>{unitLabel(own.unit)}</TableCell>
              <TableCell className="text-right tabular-nums" onClick={(e) => editing.editable && !l.pending && e.stopPropagation()}>
                {editingKey === l.key ? (
                  <QuantityInput
                    initial={l.quantity === null ? "" : String(l.quantity)}
                    label={t("large.editQuantity", { line: l.description })}
                    onCommit={(value) => {
                      setEditingKey(null);
                      editing.editQuantity(l, value);
                    }}
                    onCancel={() => setEditingKey(null)}
                  />
                ) : editing.editable && !l.pending ? (
                  <button type="button" className="tabular-nums hover:underline" aria-label={t("large.editQuantity", { line: l.description })} onClick={() => setEditingKey(l.key)} data-testid="large-quantity">
                    {quantityText}
                  </button>
                ) : (
                  quantityText
                )}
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

/** The quantity cell while it is edited: Enter or leaving it commits, Escape cancels. */
function QuantityInput({ initial, label, onCommit, onCancel }: { initial: string; label: string; onCommit: (value: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  // Once: Enter commits and the input goes, which blurs it.
  const done = useRef(false);
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit) onCommit(value);
    else onCancel();
  };
  return (
    <input
      autoFocus
      inputMode="decimal"
      aria-label={label}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      }}
      onBlur={() => finish(true)}
      className="h-7 w-28 rounded-[var(--radius)] border border-border bg-background px-1.5 text-right tabular-nums"
      data-testid="large-quantity-input"
    />
  );
}
