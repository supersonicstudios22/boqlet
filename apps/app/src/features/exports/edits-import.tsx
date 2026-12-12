"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import type { Boq } from "@/api/hooks/boqs";
import { useLinesByKeys } from "@/api/hooks/sheet";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Panel, PanelHeading } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { localJobs } from "@/realtime/local-jobs";
import { useUnit } from "@/i18n/units";
import { shownInOtherUnit } from "@/features/boq-sheet/model";
import { idempotencyHeaders } from "@/api/idempotency";
import { waitForJob } from "@/api/jobs";

type Report = Schemas["EditsImportReport"];
type Proposal = Report["overrides"][number];

/** Proposals listed at a time (review E-30b): their lines are read for them, never every line of the run. */
export const PROPOSALS_PAGE = 200;

/** F06 §6: quantities and exclusions need a reason. */
const needsReason = (p: Proposal) => p.edit.quantity !== undefined || p.edit.excluded === true;

/** Uploads the edited workbook, waits for the `import_boq_edits` job, and fetches its report. */
async function readWorkbook(revisionId: string, file: File): Promise<Report & { jobId: string }> {
  const form = new FormData();
  form.append("file", file);
  const job = (await api.POST("/revisions/{revisionId}/edits-import", { params: { path: { revisionId } }, body: form as never, bodySerializer: (b) => b as unknown as FormData, headers: idempotencyHeaders(`importBoqEdits:${revisionId}`, [file.name, file.size, file.lastModified]) })).data!;
  localJobs.add(job.id);
  await waitForJob(job, { what: "import" });
  return { ...(await api.GET("/jobs/{jobId}/edits-import-report", { params: { path: { jobId: job.id } } })).data!, jobId: job.id };
}

/**
 * F12 "Editing in Excel and importing back" (P20): upload the edited BoQ workbook; the review list shows
 * every change it found (quantity, text, unit, a move to another section, a deleted row as an exclusion,
 * a new row as a manual line) and what it couldn't read. The person ticks what to apply and gives a
 * reason where F06 §6 asks; the ticked ones become line edits and manual lines in one go.
 */
export function EditsImport({ boq }: { boq: Boq }) {
  const unitLabel = useUnit();
  const t = useTranslations("boqs.exports.import");
  const te = useTranslations("boqs.exports");
  const format = useFormatter();
  const message = useErrorMessage();
  const client = useQueryClient();
  const revision = boq.currentRevision;
  const file = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<(Report & { jobId: string }) | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [applied, setApplied] = useState<number | null>(null);
  // The proposals listed so far, a page at a time, and their lines only (review E-30b).
  const [shownCount, setShownCount] = useState(PROPOSALS_PAGE);
  const shownProposals = useMemo(() => (report?.overrides ?? []).slice(0, shownCount), [report, shownCount]);
  const shownKeys = useMemo(() => [...new Set(shownProposals.map((o) => o.edit.lineKey))], [shownProposals]);
  const lines = useLinesByKeys(revision.currentRun?.id, shownKeys);
  const byKey = useMemo(() => new Map((lines.data ?? []).map((l) => [l.key, l])), [lines.data]);

  const read = useMutation({
    mutationFn: (file: File) => readWorkbook(revision.id, file),
    meta: { ownConflicts: true },
    onSuccess: (r) => {
      setReport(r);
      setShownCount(PROPOSALS_PAGE);
      setApplied(null);
      setReasons({});
      setTicked(new Set([...r.overrides.map((o) => `o:${o.edit.lineKey}`), ...r.manualItems.map((_, i) => `m:${i}`)]));
    },
    onError: () => {},
  });
  const apply = useMutation({
    mutationFn: async () => {
      const overrides = report!.overrides
        .filter((o) => ticked.has(`o:${o.edit.lineKey}`))
        .map((o) => ({ ...o.edit, ...(needsReason(o) ? { reason: reasons[o.edit.lineKey]!.trim() } : {}) }));
      const manualItems = report!.manualItems.filter((_, i) => ticked.has(`m:${i}`)).map((m) => m.item!);
      // review D-25: audited as an import (`edits.imported`), with the job it came from
      await api.POST("/boqs/{boqId}/overrides/batch", { params: { path: { boqId: boq.id } }, body: { overrides, manualItems, importJobId: report!.jobId } });
      return overrides.length + manualItems.length;
    },
    meta: { ownConflicts: true },
    onSuccess: async (n) => {
      setApplied(n);
      setReport(null);
      await Promise.all([client.invalidateQueries({ queryKey: keys.overrides(boq.id) }), client.invalidateQueries({ queryKey: keys.manualItems(boq.id) }), client.invalidateQueries({ queryKey: keys.boq(boq.id) })]);
    },
    onError: () => {},
  });

  const missingReason = report?.overrides.some((o) => ticked.has(`o:${o.edit.lineKey}`) && needsReason(o) && !reasons[o.edit.lineKey]?.trim());
  const toggle = (id: string, on: boolean) =>
    setTicked((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const qty = (v: number | null | undefined) => (v === null || v === undefined ? "—" : format.number(v, { maximumFractionDigits: 3 }));
  const describe = (p: Proposal) => {
    const line = byKey.get(p.edit.lineKey);
    const parts: string[] = [];
    if (p.edit.excluded) parts.push(t("whatExcluded"));
    // Edits are in the line's own unit (review D-09): when the sheet shows the line in imperial units, say which.
    const other = !!line && shownInOtherUnit(line);
    const withUnit = (v: number | null | undefined, unit: string) => (other && v !== null && v !== undefined ? `${qty(v)} ${unitLabel(unit)}` : qty(v));
    if (p.edit.quantity !== undefined) parts.push(t("whatQuantity", { from: withUnit(line?.quantity, line?.unit ?? ""), to: withUnit(p.edit.quantity, p.edit.unit ?? line?.unit ?? "") }));
    if (p.edit.unit !== undefined) parts.push(t("whatUnit", { to: unitLabel(p.edit.unit) }));
    if (p.edit.description !== undefined) parts.push(t("whatDescription", { to: p.edit.description }));
    if (p.edit.codes) parts.push(t("whatMoved", { to: Object.values(p.edit.codes).join(", ") }));
    return parts.join(" · ");
  };
  const count = (report?.overrides.length ?? 0) + (report?.manualItems.length ?? 0);

  return (
    <Panel
      title={t("title")}
      end={
        // P64: the shared secondary button opens the (hidden) file input; it was a hand-rolled bordered label.
        <Button variant="outline" size="sm" onClick={() => file.current?.click()} disabled={read.isPending} loading={read.isPending}>
          <Upload aria-hidden />
          {read.isPending ? t("reading") : t("upload")}
        </Button>
      }
      bodyClassName="flex flex-col gap-3"
      data-testid="edits-import"
    >
      <p className="max-w-3xl text-muted-foreground">{t("intro")}</p>
      <input
        ref={file}
        type="file"
        accept=".xlsx"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        disabled={read.isPending}
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          if (chosen) read.mutate(chosen);
          e.target.value = "";
        }}
        data-testid="edits-import-file"
      />
      {(read.error ?? apply.error) ? (
        <p role="alert" className="text-error">
          {message(read.error ?? apply.error)}
        </p>
      ) : null}
      {applied !== null && (
        <Notice data-testid="edits-import-applied">{t("applied", { count: applied })}</Notice>
      )}
      {report && (
        <div className="flex flex-col gap-4" data-testid="edits-import-review">
          <p>{count === 0 && report.problems.length === 0 ? t("nothing") : t("found", { count })}</p>
          {report.overrides.length > 0 && (
            <div className="-mx-3 border-y border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead className="label-caps">{t("line")}</TableHead>
                  <TableHead className="label-caps">{t("change")}</TableHead>
                  <TableHead className="label-caps">{t("reason")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownProposals.map((o) => {
                  const id = `o:${o.edit.lineKey}`;
                  return (
                    <TableRow key={id} data-testid="edits-import-edit" data-change={o.change}>
                      <TableCell>
                        <input type="checkbox" aria-label={t("apply")} checked={ticked.has(id)} onChange={(e) => toggle(id, e.target.checked)} />
                      </TableCell>
                      <TableCell className="max-w-[360px]">
                        {byKey.get(o.edit.lineKey)?.description ?? o.edit.lineKey}
                        {o.row ? <span className="block text-muted-foreground">{t("row", { row: o.row })}</span> : null}
                      </TableCell>
                      <TableCell>
                        <span className="mr-2 font-medium text-foreground-strong">{t(`changes.${o.change}`)}</span>
                        {describe(o)}
                      </TableCell>
                      <TableCell>
                        {needsReason(o) && ticked.has(id) && (
                          <Input
                            value={reasons[o.edit.lineKey] ?? ""}
                            onChange={(e) => setReasons((r) => ({ ...r, [o.edit.lineKey]: e.target.value }))}
                            placeholder={t("reasonPlaceholder")}
                            aria-label={t("reason")}
                            data-testid="edits-import-reason"
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </div>
          )}
          {report.overrides.length > shownCount && (
            <Button variant="outline" size="sm" className="self-start" onClick={() => setShownCount((n) => n + PROPOSALS_PAGE)} data-testid="edits-import-more">
              {t("more", { count: report.overrides.length - shownCount })}
            </Button>
          )}
          {report.manualItems.length > 0 && (
            <div className="flex flex-col gap-1">
              <PanelHeading as="h3" className="-mx-3">{t("newLines")}</PanelHeading>
              {report.manualItems.map((m, i) => (
                <label key={i} className="flex items-center gap-2" data-testid="edits-import-manual">
                  <input type="checkbox" checked={ticked.has(`m:${i}`)} onChange={(e) => toggle(`m:${i}`, e.target.checked)} />
                  <span>
                    {String(m.item?.item.description ?? "")} · {qty(typeof m.item?.item.quantity === "number" ? m.item.item.quantity : null)} {unitLabel(String(m.item?.item.unit ?? ""))}
                    {m.item?.codes ? <span className="text-muted-foreground"> · {Object.values(m.item.codes).join(", ")}</span> : null}
                    {m.row ? <span className="text-muted-foreground"> · {t("row", { row: m.row })}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          )}
          {report.problems.length > 0 && (
            <div className="flex flex-col gap-1" data-testid="edits-import-problems">
              <PanelHeading as="h3" className="-mx-3">{t("problems")}</PanelHeading>
              <ul className="flex flex-col gap-1">
                {report.problems.map((p, i) => (
                  <li key={i} className="pl-3 shadow-[inset_2px_0_0_var(--warning)]">
                    {p.row ? `${t("cell", { sheet: p.sheet ?? "BoQ", row: p.row, column: p.column ?? "" })}: ` : ""}
                    {p.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex gap-2">
            <Button onClick={() => apply.mutate()} disabled={ticked.size === 0 || missingReason} loading={apply.isPending} data-testid="edits-import-apply">
              {t("applyTicked", { count: ticked.size })}
            </Button>
            <Button variant="ghost" onClick={() => setReport(null)}>
              {te("cancel")}
            </Button>
          </div>
          {missingReason && <p className="text-muted-foreground">{t("reasonNeeded")}</p>}
        </div>
      )}
    </Panel>
  );
}
