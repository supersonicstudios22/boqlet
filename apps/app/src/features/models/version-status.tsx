"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { useJobProgress } from "@/api/hooks/models";
import { DimensionRule } from "@/components/dimension-rule";
import { Button } from "@/components/ui/button";
import { StatusTag, type StatusKind } from "@/components/ui/status-tag";
import { useOptionalProjectScope } from "@/features/projects/project-context";
import { idempotencyHeaders, scopeAfter } from "@/api/idempotency";

/** A version's state as a status tag (P64: one look per meaning): in progress is working, a failure an error, ready quiet. */
const TAG_KIND: Partial<Record<Schemas["ModelVersion"]["status"], StatusKind>> = {
  awaiting_upload: "attention",
  queued: "working",
  processing: "working",
  failed: "error",
  ready: "quiet",
};

/** Failures a new attempt can't fix: the file itself is wrong. */
const FINAL = new Set(["not_ifc", "archive_entries", "unsupported_schema"]);

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * The values a failure's text names, from `error.details` (C118, QA BUG-020, BUG-062): the line and byte where a file
 * stops or is damaged, an archive's file counts. A version that failed before the API kept them reads without.
 */
export function failureValues(details: unknown) {
  const d = (details ?? {}) as Record<string, unknown>;
  const [line, byte, files, ifcFiles] = [count(d.line), count(d.byte), count(d.files), count(d.ifcFiles)];
  const at = line !== undefined && byte !== undefined;
  const counted = files !== undefined && ifcFiles !== undefined;
  return { at: at ? "yes" : "no", line: line ?? 0, byte: byte ?? 0, counted: counted ? "yes" : "no", files: files ?? 0, ifcFiles: ifcFiles ?? 0 };
}

/**
 * A version's state: a tag, live processing stages as a dimension line, or the failure with its reason, what to do
 * about it (review C-39) and retry (F03 §2.5, §4).
 */
export function VersionStatus({ version, detailed = false, tag = true }: { version: Schemas["ModelVersion"]; detailed?: boolean; tag?: boolean }) {
  const t = useTranslations("models.status");
  const progress = useJobProgress(version.status === "queued" || version.status === "processing" ? version.parseJobId : null);
  const client = useQueryClient();
  const retry = useMutation({
    mutationFn: async () => api.POST("/model-versions/{versionId}/retry", { params: { path: { versionId: version.id } }, headers: idempotencyHeaders(scopeAfter(`retryModelVersion:${version.id}`, version.parseJobId)) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["modelVersion", version.id] }),
  });

  const busy = version.status === "queued" || version.status === "processing";
  // QA BUG-019: whoever may upload stops a queued or processing parse (the wrong file, a very large one). The version
  // then reads "failed: cancelled" and may be tried again. Lists are refreshed whether or not the cancel came in time.
  const cancel = useMutation({
    mutationFn: async () => api.POST("/jobs/{jobId}/cancel", { params: { path: { jobId: version.parseJobId! } } }),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["modelVersion", version.id] }),
        client.invalidateQueries({ queryKey: ["modelVersions"] }),
        client.invalidateQueries({ queryKey: ["models"] }),
      ]),
    onError: () => {},
  });
  // Retry is for those who may upload (`editModels`), and only for a failure the API says can be
  // retried (`error.details.retryable`; until it says, every failure but a wrong file) (TF-020).
  const canRetry = useOptionalProjectScope()?.can("editModels") === true;
  const retryable = (version.error?.details as { retryable?: unknown } | undefined)?.retryable;
  const offerCancel = canRetry && busy && !!version.parseJobId;
  const offerRetry = canRetry && (retryable === true || (retryable === undefined && !FINAL.has(version.error?.code ?? "")));
  const stage = progress.data?.stage;
  const code = version.error?.code;
  return (
    <div className="flex flex-col gap-1.5" data-testid={`version-status-${version.id}`} data-status={version.status}>
      {tag && (
        <StatusTag kind={TAG_KIND[version.status] ?? "quiet"} className="self-start">
          {t(version.status)}
        </StatusTag>
      )}
      {busy && detailed && (
        <DimensionRule
          progress={(progress.data?.pct ?? 0) / 100}
          label={stage && t.has(`stages.${stage}`) ? t(`stages.${stage}`) : t("waiting")}
          className="max-w-md"
        />
      )}
      {offerCancel && detailed && (
        <Button variant="outline" className="self-start" onClick={() => cancel.mutate()} disabled={cancel.isPending} data-testid="version-cancel">
          {t("cancel")}
        </Button>
      )}
      {version.status === "failed" && detailed && (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-error" data-testid="version-error">
            {code && t.has(`errors.${code}`) ? t(`errors.${code}`, failureValues(version.error?.details)) : version.error?.message}
          </p>
          {/* C-39: what to do about it, where the reason alone doesn't say. */}
          {code && t.has(`hints.${code}`) && (
            <p className="max-w-prose text-muted-foreground" data-testid="version-error-hint">
              {t(`hints.${code}`)}
            </p>
          )}
          {offerRetry && (
            <Button variant="outline" className="self-start" onClick={() => retry.mutate()} disabled={retry.isPending} data-testid="version-retry">
              {t("retry")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** A failure in a few words for lists ("file damaged", review C-39): `models.status.short`. */
export function useFailureShort() {
  const t = useTranslations("models.status");
  return (version: Schemas["ModelVersion"]) => t("short", { code: version.error?.code ?? "other" });
}
