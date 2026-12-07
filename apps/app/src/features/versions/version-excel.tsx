"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { Button } from "@/components/ui/button";

type JobStatus = Schemas["JobStatus"];

/**
 * How long after a version was saved its Excel's job is asked about. The job is queued with the save and written
 * within minutes; a version saved longer ago is not asked about (two requests a row), and its download says why
 * should the file still be missing (`409 export_not_ready`).
 */
export const RECENT_MS = 24 * 60 * 60_000;

/** How often the job is asked about while it works; its `job.*` events refresh it sooner. */
const POLL_MS = 2_000;

export type ExcelState = "writing" | "ready" | "failed";

/** The row's state for the export job's status; unknown (not asked, or it can't be read) counts as ready. */
export function excelState(status: JobStatus | undefined): ExcelState {
  if (status === "queued" || status === "running") return "writing";
  if (status === "failed" || status === "cancelled") return "failed";
  return "ready";
}

/**
 * A saved version's frozen Excel on the Versions tab (F09 §3): "Writing the Excel…" until the export's job has
 * succeeded, then the download (QA BUG-118, contract note C116: before that the download answers
 * `409 export_not_ready`).
 */
export function VersionExcel({ exportId, issuedAt, busy, onDownload }: { exportId: string; issuedAt: string | undefined; busy: boolean; onDownload: (exportId: string) => void }) {
  const t = useTranslations("boqs.versions");
  const [openedAt] = useState(() => Date.now());
  const recent = !!issuedAt && openedAt - new Date(issuedAt).getTime() < RECENT_MS;
  const meta = useQuery({
    queryKey: ["export", exportId] as const,
    enabled: recent,
    queryFn: async () => (await api.GET("/exports/{exportId}", { params: { path: { exportId } } })).data!,
    staleTime: Infinity,
  });
  const jobId = meta.data?.jobId;
  const job = useQuery({
    queryKey: keys.job(jobId ?? "none"),
    enabled: recent && !!jobId,
    queryFn: async () => (await api.GET("/jobs/{jobId}", { params: { path: { jobId: jobId! } } })).data!,
    refetchInterval: (query) => (excelState(query.state.data?.status) === "writing" ? POLL_MS : false),
  });
  // Being read: the export's record, then its job. A record without a job, or one that can't be read, is not waited for.
  const reading = recent && (meta.isPending || (!!jobId && job.isPending)) && !meta.isError && !job.isError;
  const state = excelState(job.data?.status);
  return (
    <span className="inline-flex items-center" data-testid="version-excel-state" data-state={reading ? "reading" : state}>
      {state === "writing" ? (
        <span className="text-muted-foreground" role="status" data-testid="version-excel-writing">
          {t("noExcel")}
        </span>
      ) : state === "failed" ? (
        <span className="text-muted-foreground" data-testid="version-excel-failed">
          {t("excelFailed")}
        </span>
      ) : (
        <Button variant="ghost" size="sm" onClick={() => onDownload(exportId)} disabled={busy || reading} data-testid="version-excel">
          <Download aria-hidden />
          {t("download")}
        </Button>
      )}
    </span>
  );
}
