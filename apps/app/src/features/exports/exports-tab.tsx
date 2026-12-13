"use client";

import { useGuide } from "@/features/guide/use-guide";
import { useState, useEffect } from "react";
import { useMutation, useQueries } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useBoqFormat } from "@/i18n/boq-format";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import type { Boq } from "@/api/hooks/boqs";
import { useRevisions } from "@/api/hooks/diffs";
import { EXPORT_FORMATS, saveFile, useExportRun, type ExportChoice, type ExportFormat } from "@/api/hooks/exports";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GROUP_RULE, GROUP_STOREY } from "@/features/boq-sheet/model";
import { EditsImport } from "./edits-import";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";

type Export = Schemas["Export"];

/**
 * S12g (F12): exports of this BoQ. The working version's Excel on demand (grouped by a chosen
 * classification, WORKING in its title), and the files frozen with each saved version (BR-25: always
 * the same file), with the change reports written from the Changes tab. Downloads go through the API.
 * Review C-22 (DEC-40): the working version exports the working workbook unless "to send" is chosen; a
 * saved version's file is the one to send, and its working workbook can be written from the same run.
 */
export function ExportsTab({ boq }: { boq: Boq }) {
  const t = useTranslations("boqs.exports");
  const ts = useTranslations("boqs.sheet");
  const boqFormat = useBoqFormat();
  const message = useErrorMessage();
  const revisions = useRevisions(boq.id);
  const list = revisions.data ?? [];
  const lists = useQueries({
    queries: list.map((r) => ({
      queryKey: keys.revisionExports(r.id),
      queryFn: async () => (await api.GET("/revisions/{revisionId}/exports", { params: { path: { revisionId: r.id } } })).data!,
    })),
  });
  const run = boq.currentRevision.currentRun;
  const systems = run?.classifications ?? [];
  const [groupBy, setGroupBy] = useState<string | null>(systems[0]?.id ?? GROUP_STOREY);
  const [choice, setChoice] = useState<ExportChoice>("working");
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const exporting = useExportRun(run?.id ?? "");
  // The first-run checklist's "Save a version or export Excel" (DEC-419).
  const { markSeen: markGuide } = useGuide();
  useEffect(() => {
    if (exporting.isSuccess) markGuide("done.export");
  }, [exporting.isSuccess, markGuide]);
  const download = useMutation({
    mutationFn: async (e: Export) => {
      const blob = (await api.GET("/exports/{exportId}/download", { params: { path: { exportId: e.id } }, parseAs: "blob" })).data as unknown as Blob;
      saveFile(blob, e.fileName);
    },
    onError: () => {},
  });
  const working = boq.status === "working" ? boq.currentRevision : undefined;
  const exportExcel = () => {
    const id = toast.loading(t("exporting"));
    exporting.mutate({ groupBy, choice, format }, { onSuccess: (e) => toast.success(t("exported", { file: e.fileName }), { id }), onError: (err) => toast.error(message(err), { id }) });
  };
  // The saved version is named: the working version after it shares its run until it is generated (QA BUG-108).
  const exportSaved = (revision: string, saved: { id: string; classifications?: { id: string }[] | null }) => {
    const id = toast.loading(t("exporting"));
    exporting.mutate(
      { run: saved.id, revision, groupBy: saved.classifications?.[0]?.id ?? GROUP_STOREY, choice: "working" },
      { onSuccess: (e) => toast.success(t("exported", { file: e.fileName }), { id }), onError: (err) => toast.error(message(err), { id }) },
    );
  };

  return (
    // P64: each version's exports as a panel; the working version's export options as one row in its panel.
    <div className="flex flex-col gap-3" data-testid="exports-tab">
      {working && (
        <Panel title={t("working", { label: working.label })} bodyClassName="flex flex-col gap-2">
          <p className="max-w-prose text-muted-foreground">{t("workingHint")}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {/* As the sheet: a BoQ without a classification reads by storey, and the built-in groupings are always a choice (QA BUG-050). */}
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">{t("groupBy")}</span>
              <NativeSelect value={groupBy ?? ""} onChange={(e) => setGroupBy(e.target.value || null)} data-testid="exports-group-by">
                {systems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value={GROUP_STOREY}>{ts("groupStorey")}</option>
                <option value={GROUP_RULE}>{ts("groupRule")}</option>
                <option value="">{ts("noGrouping")}</option>
              </NativeSelect>
            </label>
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">{t("format")}</span>
              <NativeSelect value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)} data-testid="exports-format">
                {EXPORT_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {t(`formats.${f}`)}
                  </option>
                ))}
              </NativeSelect>
            </label>
            {(format === "xlsx" || format === "pdf") && (
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">{t("profile")}</span>
              <NativeSelect value={choice} onChange={(e) => setChoice(e.target.value as ExportChoice)} data-testid="exports-profile">
                {(["working", "issue", "issueCalculation"] as const).map((c) => (
                  <option key={c} value={c}>
                    {t(`profiles.${c}`)}
                  </option>
                ))}
              </NativeSelect>
            </label>
            )}
            <Button onClick={exportExcel} disabled={!run || exporting.isPending} loading={exporting.isPending && exporting.variables?.revision === undefined} data-testid="exports-new">
              <Download aria-hidden />
              {format === "xlsx" ? t("excel") : t("exportFormat")}
            </Button>
          </div>
          {format !== "xlsx" && <p className="max-w-prose text-muted-foreground">{t(`formatHints.${format}`)}</p>}
        </Panel>
      )}
      {working && working.permissions.editLines && working.currentRun && <EditsImport boq={boq} />}
      {revisions.isError && <InlineError error={revisions.error} onRetry={() => revisions.refetch()} />}
      {revisions.isPending && <LoadingLines />}
      {list.map((r, i) => {
        const files = lists[i]?.data ?? [];
        const filesQuery = lists[i];
        if (filesQuery?.isError)
          return <InlineError key={r.id} error={filesQuery.error} onRetry={() => filesQuery.refetch()} />;
        if (r.status !== "issued" && files.length === 0) return null;
        return (
          <Panel
            key={r.id}
            flush
            title={r.status === "issued" ? t("saved", { label: r.label }) : t("workingFiles", { label: r.label })}
            end={
              r.status === "issued" &&
              r.currentRun && (
                <Button variant="ghost" size="sm" onClick={() => exportSaved(r.id, r.currentRun!)} disabled={exporting.isPending} loading={exporting.isPending && exporting.variables?.revision === r.id} data-testid="exports-saved-working">
                  <Download aria-hidden />
                  {t("savedWorking")}
                </Button>
              )
            }
            data-testid="exports-revision"
            data-label={r.label}
            data-status={r.status}
          >
            {files.length === 0 ? (
              <EmptyState>{t("none")}</EmptyState>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="label-caps">{t("file")}</TableHead>
                    <TableHead className="label-caps">{t("kind")}</TableHead>
                    <TableHead className="label-caps">{t("by")}</TableHead>
                    <TableHead className="label-caps">{t("when")}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {files.map((e) => (
                    <TableRow key={e.id} data-testid="export-row" data-kind={e.kind}>
                      <TableCell className="max-w-[420px] truncate" title={e.fileName}>
                        {e.fileName}
                      </TableCell>
                      <TableCell>{t.has(`kinds.${e.kind}`) ? t(`kinds.${e.kind}`) : e.kind}</TableCell>
                      <TableCell>{e.createdBy?.name}</TableCell>
                      <TableCell className="tabular-nums">{boqFormat.dateTime(new Date(e.createdAt), { dateStyle: "medium", timeStyle: "short" })}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => download.mutate(e)} disabled={download.isPending} loading={download.isPending && download.variables?.id === e.id} data-testid="export-download">
                          <Download aria-hidden />
                          {t("download")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Panel>
        );
      })}
      {download.error ? (
        <p role="alert" className="text-error">
          {message(download.error)}
        </p>
      ) : null}
    </div>
  );
}
