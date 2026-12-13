"use client";

import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useBoqFormat } from "@/i18n/boq-format";
import { api } from "@/api/client";
import type { Boq, Run } from "@/api/hooks/boqs";
import { useRevisions } from "@/api/hooks/diffs";
import { saveFile } from "@/api/hooks/exports";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { EmptyState, Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RunHistory } from "@/features/boqs/run-history";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines, LoadingText } from "@/components/loading";
import { VersionExcel } from "./version-excel";

/**
 * S12h (F09 §3): the saved versions (label, note, who, when, lines, open questions; open read-only,
 * the Excel frozen with it, compare with the working version), then the runs of the working version.
 */
export function VersionsTab({ boq, runs, base, canCompare }: { boq: Boq; runs: Run[] | undefined; base: string; canCompare: boolean }) {
  const t = useTranslations("boqs.versions");
  const format = useFormatter();
  // A version's date in the firm's date format (TF-021); counts stay in the UI's.
  const boqFormat = useBoqFormat();
  const message = useErrorMessage();
  const revisions = useRevisions(boq.id);
  const saved = (revisions.data ?? []).filter((r) => r.status === "issued");
  const current = boq.currentRevision.currentRun?.id;
  const download = useMutation({
    mutationFn: async (exportId: string) => {
      const meta = (await api.GET("/exports/{exportId}", { params: { path: { exportId } } })).data!;
      const blob = (await api.GET("/exports/{exportId}/download", { params: { path: { exportId } }, parseAs: "blob" })).data as unknown as Blob;
      saveFile(blob, meta.fileName);
    },
    onError: () => {},
  });

  return (
    // P64: the saved versions and the runs as two table panels.
    <div className="flex flex-col gap-3">
      {/* The three verbs in one sentence (ease-of-use plan §6). */}
      <p className="max-w-prose text-muted-foreground" data-testid="versions-intro">{t("intro")}</p>
      <Panel flush title={t("saved")} data-testid="saved-versions">
        {revisions.isError && <InlineError error={revisions.error} onRetry={() => revisions.refetch()} />}
        {revisions.isPending && <LoadingLines />}
        {revisions.data && saved.length === 0 && <EmptyState>{t("noSaved")}</EmptyState>}
        {saved.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="label-caps">{t("label")}</TableHead>
                <TableHead className="label-caps">{t("note")}</TableHead>
                <TableHead className="label-caps">{t("savedBy")}</TableHead>
                <TableHead className="label-caps">{t("savedAt")}</TableHead>
                <TableHead className="label-caps text-right">{t("linesCol")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {saved.map((r) => {
                const exportId = r.frozen?.exportIds?.[0];
                const open = r.openQuestionsAtSave ?? 0;
                return (
                  <TableRow key={r.id} data-testid="saved-version" data-label={r.label}>
                    <TableCell>
                      <span className="font-semibold text-foreground-strong">{r.label}</span>
                      {open > 0 && (
                        <StatusTag kind="attention" className="ml-2" data-testid="saved-open-questions">
                          {t("openQuestions", { count: open })}
                        </StatusTag>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[320px] truncate" title={r.issueNote}>
                      {r.issueNote ?? ""}
                    </TableCell>
                    <TableCell>{r.issuedBy?.name}</TableCell>
                    <TableCell className="tabular-nums">{r.issuedAt ? boqFormat.dateTime(new Date(r.issuedAt), { dateStyle: "medium", timeStyle: "short" }) : ""}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.currentRun?.stats ? format.number(r.currentRun.stats.lines ?? 0) : "—"}</TableCell>
                    <TableCell className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                      <Link href={`${base}?${new URLSearchParams({ tab: "sheet", version: r.id }).toString()}`} className="text-link hover:underline" data-testid="open-version">
                        {t("open")}
                      </Link>
                      {exportId ? (
                        // "Writing the Excel…" until the export's job has written the file (QA BUG-118).
                        <VersionExcel exportId={exportId} issuedAt={r.issuedAt} busy={download.isPending} downloading={download.isPending && download.variables === exportId} onDownload={(id) => download.mutate(id)} />
                      ) : (
                        <LoadingText as="span">{t("noExcel")}</LoadingText>
                      )}
                      {canCompare && r.frozen?.runId && current && r.frozen.runId !== current && (
                        <Link href={`${base}?${new URLSearchParams({ tab: "changes", from: r.frozen.runId }).toString()}`} className="text-link hover:underline" data-testid="compare-version">
                          {t("compareWith")}
                        </Link>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {download.error ? (
          <p role="alert" className="px-3 py-2 text-error">
            {message(download.error)}
          </p>
        ) : null}
      </Panel>
      <RunHistory runs={runs} currentRunId={current} base={base} canCompare={canCompare} />
    </div>
  );
}
