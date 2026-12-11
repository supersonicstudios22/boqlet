"use client";

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { LoadingMark } from "@/components/shell/logo";
import { Panel } from "@/components/ui/panel";

/**
 * P70: a sample project's model, whose it is and under which licence (as the licence asks it to be shown), and while
 * the file is being fetched from its source, that it is; a fetch that gave up says why. Polls the project while
 * fetching, then refreshes the models list.
 */
export function SampleSourcePanel({ projectId }: { projectId: string }) {
  const t = useTranslations("projects.samples");
  const client = useQueryClient();
  const project = useQuery({
    queryKey: keys.project(projectId),
    queryFn: async () => (await api.GET("/projects/{projectId}", { params: { path: { projectId } } })).data!,
    refetchInterval: (query) => (query.state.data?.sampleSource?.status === "fetching" ? 3000 : false),
  });
  const source = project.data?.sampleSource;
  const was = useRef(source?.status);
  useEffect(() => {
    if (was.current === "fetching" && source?.status !== "fetching") void client.invalidateQueries({ queryKey: keys.models(projectId) });
    was.current = source?.status;
  }, [source?.status, client, projectId]);
  if (!source) return null;
  return (
    <Panel title={t("aboutTitle")} className="lg:col-span-2" flush data-testid="sample-source">
      <div className="flex flex-col gap-2 px-3 py-3" data-status={source.status}>
        {source.status === "fetching" && (
          <p role="status" className="flex items-center gap-2" data-testid="sample-fetching">
            <LoadingMark decorative className="size-4" />
            {t("fetching")}
          </p>
        )}
        {source.status === "failed" && (
          <p role="alert" className="text-error" data-testid="sample-failed">
            {t("failed", { reason: source.error ?? "" })}
          </p>
        )}
        <p className="max-w-prose">{t("aboutBody", { name: source.name })}</p>
        <p className="text-muted-foreground">
          {t("credit", { credit: source.credit })}{" "}
          <a href={source.licenceUrl} target="_blank" rel="noreferrer" className="text-link underline underline-offset-2">
            {source.licence}
          </a>
          {" · "}
          <a href={source.sourceUrl} target="_blank" rel="noreferrer" className="text-link underline underline-offset-2">
            {t("source")}
          </a>
        </p>
      </div>
    </Panel>
  );
}
