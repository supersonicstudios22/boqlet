"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { ApiError } from "@/api/errors";
import { idempotencyHeaders } from "@/api/idempotency";
import { keys } from "@/api/keys";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { useOrg } from "@/features/orgs/org-context";
import { useFileSize } from "@/lib/file-size";

type OrgDataExport = Schemas["OrgDataExport"];

const inProgress = (e: OrgDataExport) => e.status === "queued" || e.status === "running";

/**
 * Review D-48: the organisation's data as one zip (presets, projects, models' files, BoQs, decisions, audit),
 * for owners and admins, also while the organisation is suspended. The API writes it in the background; the list
 * is asked about every few seconds while one is being written, and a finished one downloads through a signed URL.
 */
export function DataExport() {
  const t = useTranslations("settings.general.dataExport");
  const message = useErrorMessage();
  const format = useFormatter();
  const fileSize = useFileSize();
  const { org } = useOrg();
  const client = useQueryClient();
  const exports = useQuery({
    queryKey: keys.orgDataExports(org.id),
    queryFn: async () => (await api.GET("/orgs/{orgId}/data-exports", { params: { path: { orgId: org.id } } })).data!,
    refetchInterval: (query) => (query.state.data?.some(inProgress) ? 3_000 : false),
  });
  const start = useMutation({
    mutationFn: async () =>
      (await api.POST("/orgs/{orgId}/data-exports", { params: { path: { orgId: org.id } }, headers: idempotencyHeaders(`startOrgDataExport:${org.id}`) })).data!,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.orgDataExports(org.id) }),
    onError: () => {},
  });
  const download = useMutation({
    mutationFn: async (exportId: string) =>
      (await api.GET("/orgs/{orgId}/data-exports/{exportId}/download", { params: { path: { orgId: org.id, exportId } } })).data!,
    // The signed URL answers the zip as an attachment: the browser downloads it and the page stays.
    onSuccess: ({ url }) => window.location.assign(url),
    onError: () => {},
  });
  const busy = exports.data?.some(inProgress) ?? false;
  const error = start.error ?? download.error;

  return (
    <Panel title={t("title")} bodyClassName="flex flex-col gap-3" data-testid="org-data-export">
      <p className="max-w-prose text-muted-foreground">{t("body")}</p>
      <div>
        <Button variant="outline" loading={busy || start.isPending} onClick={() => start.mutate()} data-testid="org-data-export-start">
          {busy ? t("writing") : t("start")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-error">
          {message(error)}
        </p>
      )}
      {exports.data && exports.data.length > 0 && (
        <ul className="-mx-3 flex flex-col divide-y divide-divider border-t border-divider" aria-label={t("listLabel")}>
          {exports.data.map((e) => (
            <li key={e.id} className="flex min-h-[30px] flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1" data-testid={`org-data-export-${e.status}`}>
              <span className="flex-1">
                {t("startedBy", {
                  date: format.dateTime(new Date(e.createdAt), { dateStyle: "medium", timeStyle: "short" }),
                  name: e.createdBy?.name ?? "",
                })}
              </span>
              <span className="text-muted-foreground" role={inProgress(e) ? "status" : undefined}>
                {e.status === "succeeded" && e.sizeBytes != null ? t("readySize", { size: fileSize(e.sizeBytes) }) : t(`status.${e.status}`)}
              </span>
              {e.status === "succeeded" && (
                <Button variant="ghost" size="sm" disabled={download.isPending} loading={download.isPending && download.variables === e.id} onClick={() => download.mutate(e.id)} data-testid="org-data-export-download">
                  {t("download")}
                </Button>
              )}
              {e.status === "succeeded" && e.expiresAt && (
                <span className="w-full text-muted-foreground">{t("keptUntil", { date: format.dateTime(new Date(e.expiresAt), { dateStyle: "medium" }) })}</span>
              )}
              {e.status === "failed" && e.error && <span className="w-full text-error">{message(new ApiError(409, e.error.code, e.error.message))}</span>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
