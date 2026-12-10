"use client";

import { use, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useModel, useModelVersion } from "@/api/hooks/models";
import { InputCheckReport } from "@/features/models/input-check-report";
import { LazyModelViewer as ModelViewer } from "@/features/viewer/lazy-viewer";
import { NamesPreview } from "@/features/models/names-preview";
import { RemoveVersion } from "@/features/models/remove-version";
import { ResumeUploadButton, UploadButton } from "@/features/models/upload-button";
import { ArchiveVersion, UsedBy, VersionNote } from "@/features/models/version-usage";
import { VersionStatus } from "@/features/models/version-status";
import { Button } from "@/components/ui/button";
import { LazyCreateBoqDialog as CreateBoqDialog } from "@/features/boqs/lazy-create-boq-dialog";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Crumb, PageActions, PageTitle } from "@/components/shell/page-chrome";
import { KeyValue, KeyValueList, Panel } from "@/components/ui/panel";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import { usePageTitle } from "@/lib/page-title";
import { useFileSize } from "@/lib/file-size";
import { useDisciplineLabel } from "@/features/models/disciplines";

/** S10: one version: live processing, then the input-check report and the names preview (F03 §5). */
export default function ModelVersionPage({ params }: { params: Promise<{ modelId: string; versionId: string }> }) {
  const { modelId, versionId } = use(params);
  const t = useTranslations("models.report");
  const tf = useTranslations("models.failed");
  const router = useRouter();
  const format = useFormatter();
  const fileSize = useFileSize();
  const model = useModel(modelId);
  const version = useModelVersion(versionId);
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  const [generating, setGenerating] = useState(false);
  const generate = useRef<HTMLButtonElement>(null);
  const discipline = useDisciplineLabel();
  const tp = useTranslations("projects.header.sections");
  const tv = useTranslations("models.versions");
  const tu = useTranslations("models.usage");
  // Review C-47: "v1 · Duplex architecture · Duplex (sample) · boqlet".
  usePageTitle(3, version.data ? tv("v", { number: version.data.number }) : null, model.data?.name, project.name);
  // The 3D view of this version (F07 §7: no run, so no coverage), open on a check's elements or on all.
  const [viewer, setViewer] = useState<{ guids: string[] | null } | null>(null);
  const viewerBox = useRef<HTMLDivElement>(null);
  // The app scrolls in the shell's `main`, not the window (P64): bring the 3D view into view where it opens.
  useEffect(() => {
    if (viewer) viewerBox.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [viewer]);

  if (version.isError) return <InlineError error={version.error} onRetry={() => version.refetch()} />;
  if (!version.data) return <LoadingLines />;
  const v = version.data;
  const modelsHref = `/${org.slug}/projects/${project.id}/models`;
  const uploaded = `${v.uploadedBy?.name ?? ""} · ${format.dateTime(new Date(v.uploadedAt), { dateStyle: "medium", timeStyle: "short" })}`;
  return (
    <>
      {/* P64: "Models / model / v1" and the state in the top bar, View in 3D and Generate a BoQ (the primary) at its
          right; the version's facts on the left, the checks and the names in the middle, the 3D view on the right. */}
      <Crumb level={2} href={modelsHref}>
        {tp("models")}
      </Crumb>
      <Crumb level={3} href={`${modelsHref}/${modelId}`}>
        {model.data?.name ?? ""}
      </Crumb>
      <PageTitle chip={<VersionStatus version={v} />}>{tv("v", { number: v.number })}</PageTitle>
      {((v.status === "ready" && v.summary) || (v.status === "ready" && can("editBoqs"))) && (
        <PageActions>
          {/* C-41: the version's two ways on: look at it in 3D, generate a BoQ from it. */}
          {v.status === "ready" && v.summary && (
            <Button variant="outline" onClick={() => setViewer(viewer ? null : { guids: null })} aria-expanded={!!viewer} data-testid="version-view-3d">
              {viewer ? t("close3d") : t("view3d")}
            </Button>
          )}
          {v.status === "ready" && can("editBoqs") && (
            // F04 §1 "From a model": presets are chosen per BoQ, never per upload.
            <Button ref={generate} onClick={() => setGenerating(true)} data-testid="generate-boq-from-model">
              {t("generateBoq")}
            </Button>
          )}
        </PageActions>
      )}
      <div
        className={cn("grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(240px,280px)_minmax(0,1fr)]", viewer && "xl:grid-cols-[minmax(240px,280px)_minmax(0,1fr)_minmax(0,0.9fr)]")}
        data-testid="version-page"
      >
        <aside className="flex min-w-0 flex-col gap-4" data-testid="version-header">
          <Panel title={t("details")} flush>
            <KeyValueList>
              <KeyValue label={t("file")}>{v.fileName}</KeyValue>
              {model.data && <KeyValue label={t("discipline")}>{discipline(model.data.discipline, v.summary?.disciplineGuess)}</KeyValue>}
              <KeyValue label={t("size")} mono>
                {fileSize(v.sizeBytes)}
              </KeyValue>
              {v.summary && (
                <KeyValue label={t("schema")} mono>
                  {v.summary.ifcSchema}
                </KeyValue>
              )}
              {v.summary?.authoringApp && <KeyValue label={t("app")}>{v.summary.authoringApp}</KeyValue>}
              <KeyValue label={t("uploaded")}>{uploaded}</KeyValue>
              {v.summary?.parseMs !== undefined && (
                <KeyValue label={t("parseTime")} mono>
                  {t("seconds", { s: format.number(v.summary.parseMs / 1000, { maximumFractionDigits: 1 }) })}
                </KeyValue>
              )}
              {v.note && !can("editModels") && <KeyValue label={t("note")}>{v.note}</KeyValue>}
              {v.identicalToVersion && <KeyValue label={t("identical")}>{t("identicalTo", { number: v.identicalToVersion })}</KeyValue>}
            </KeyValueList>
          </Panel>
          {/* Review D-32: where the version is used, its note, and removing it when nothing uses it. */}
          <Panel title={tu("usedBy")} data-testid="version-used-by" bodyClassName="flex flex-col gap-3">
            <UsedBy version={v} boqHref={(boqId) => `/${org.slug}/projects/${project.id}/boqs/${boqId}`} />
            {/* Review E-26: archive an old version so no picker offers it; its BoQs keep it. */}
            {v.archived && (
              <p className="text-muted-foreground" data-testid="version-archived-note">
                {tu("archivedNote")}
              </p>
            )}
            {can("editModels") && model.data && (
              <div className="flex flex-wrap items-start gap-2">
                <ArchiveVersion version={v} modelId={modelId} latest={v.id === model.data.latestVersion?.id} />
                {v.status === "ready" && !v.usedBy?.length && (
                  <RemoveVersion
                    versionId={v.id}
                    modelId={modelId}
                    number={v.number}
                    failed={false}
                    onRemoved={() => router.push(`${modelsHref}/${modelId}`)}
                  />
                )}
              </div>
            )}
          </Panel>
          {can("editModels") && (
            <Panel>
              <VersionNote key={v.note ?? ""} version={v} modelId={modelId} />
            </Panel>
          )}
        </aside>
        <div className="flex min-w-0 flex-col gap-4">
          {v.status !== "ready" && (
            <Panel bodyClassName="flex flex-col gap-3">
              <VersionStatus version={v} detailed tag={false} />
              {/* Review E-27: an upload stopped in an earlier page resumes here: the same file, only the missing parts. */}
              {v.status === "awaiting_upload" && can("editModels") && <ResumeUploadButton version={v} onUploaded={() => void version.refetch()} />}
              {v.status === "failed" && can("editModels") && (
                // C-39: a failure has a way on: another file (the model's next version), or remove this attempt.
                <div className="flex flex-wrap items-start gap-3" data-testid="failed-actions">
                  <UploadButton
                    modelId={modelId}
                    label={tf("uploadOther")}
                    onUploaded={(next) => router.push(`${modelsHref}/${modelId}/versions/${next.id}`)}
                  />
                  <RemoveVersion versionId={v.id} modelId={modelId} number={v.number} onRemoved={() => router.push(`${modelsHref}/${modelId}`)} />
                </div>
              )}
            </Panel>
          )}
          {v.status === "ready" && v.summary && (
            <>
              <InputCheckReport summary={v.summary} onShowIn3d={(guids) => setViewer({ guids })} />
              <NamesPreview versionId={v.id} />
            </>
          )}
        </div>
        {v.status === "ready" && v.summary && viewer && (
          // The 3D view as the right panel (P64); below 1280 px it comes after the report. Opening it (or showing a
          // check's elements) scrolls it into view inside the shell's scrolling `main`.
          <div ref={viewerBox} className="min-w-0 scroll-mt-4 lg:col-span-2 xl:sticky xl:top-0 xl:col-span-1">
            <Panel title={t("view3d")} flush end={<IconButton label={t("close3d")} icon={<X aria-hidden />} onClick={() => setViewer(null)} />}>
              <ModelViewer
                key={viewer.guids?.join(",") ?? "all"}
                models={[{ versionId: v.id, label: v.fileName }]}
                focusGuids={viewer.guids}
                className="h-[640px] xl:h-[calc(100dvh-12rem)] xl:min-h-[420px]"
              />
            </Panel>
          </div>
        )}
      </div>
      {can("editBoqs") && (
        <CreateBoqDialog orgSlug={org.slug} orgId={org.id} project={project} open={generating} onOpenChange={setGenerating} fromModel={{ modelId, versionId: v.id }} returnFocus={generate} />
      )}
    </>
  );
}
