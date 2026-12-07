"use client";

import { use, useRef, useState } from "react";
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
import { Breadcrumb } from "@/components/ui/breadcrumb";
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

  if (version.isError) return <InlineError error={version.error} onRetry={() => version.refetch()} />;
  if (!version.data) return <LoadingLines />;
  const v = version.data;
  return (
    <div className="flex flex-col gap-8" data-testid="version-page">
      <Breadcrumb
        items={[
          { label: project.name, href: `/${org.slug}/projects/${project.id}` },
          { label: tp("models"), href: `/${org.slug}/projects/${project.id}/models` },
          { label: model.data?.name ?? "", href: `/${org.slug}/projects/${project.id}/models/${modelId}` },
          { label: tv("v", { number: v.number }) },
        ]}
      />
      <div className="flex flex-col gap-2">
        {/* C-41: one header row: title · status · View in 3D · Generate a BoQ. */}
        <div className="flex flex-wrap items-center gap-4" data-testid="version-header">
          <h2 className="text-title">{t("title", { model: model.data?.name ?? "", number: v.number })}</h2>
          <VersionStatus version={v} />
          <span className="flex-1" />
          {v.status === "ready" && v.summary && (
            <Button variant="outline" onClick={() => setViewer(viewer ? null : { guids: null })} data-testid="version-view-3d">
              {viewer ? t("close3d") : t("view3d")}
            </Button>
          )}
          {v.status === "ready" && can("editBoqs") && (
            // F04 §1 "From a model": presets are chosen per BoQ, never per upload.
            <Button ref={generate} onClick={() => setGenerating(true)} data-testid="generate-boq-from-model">
              {t("generateBoq")}
            </Button>
          )}
        </div>
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-6 gap-y-2">
          <Meta label={t("file")} value={v.fileName} />
          {model.data && <Meta label={t("discipline")} value={discipline(model.data.discipline, v.summary?.disciplineGuess)} />}
          <Meta label={t("size")} value={fileSize(v.sizeBytes)} />
          {v.summary && <Meta label={t("schema")} value={v.summary.ifcSchema} />}
          {v.summary?.authoringApp && <Meta label={t("app")} value={v.summary.authoringApp} />}
          <Meta label={t("uploaded")} value={`${v.uploadedBy?.name ?? ""} · ${format.dateTime(new Date(v.uploadedAt), { dateStyle: "medium", timeStyle: "short" })}`} />
          {v.summary?.parseMs !== undefined && <Meta label={t("parseTime")} value={t("seconds", { s: format.number(v.summary.parseMs / 1000, { maximumFractionDigits: 1 }) })} />}
          {v.note && !can("editModels") && <Meta label={t("note")} value={v.note} />}
          {v.identicalToVersion && <Meta label={t("identical")} value={t("identicalTo", { number: v.identicalToVersion })} />}
        </dl>
      </div>
      {/* Review D-32: where the version is used, its note, and removing it when nothing uses it. */}
      <div className="flex flex-col gap-1" data-testid="version-used-by">
        <span className="label-caps text-muted-foreground">{tu("usedBy")}</span>
        <UsedBy version={v} boqHref={(boqId) => `/${org.slug}/projects/${project.id}/boqs/${boqId}`} />
      </div>
      {can("editModels") && <VersionNote key={v.note ?? ""} version={v} modelId={modelId} />}
      {/* Review E-26: archive an old version so no picker offers it; its BoQs keep it. */}
      {v.archived && (
        <p className="text-muted-foreground" data-testid="version-archived-note">
          {tu("archivedNote")}
        </p>
      )}
      {can("editModels") && model.data && (
        <div>
          <ArchiveVersion version={v} modelId={modelId} latest={v.id === model.data.latestVersion?.id} />
        </div>
      )}
      {v.status === "ready" && can("editModels") && !v.usedBy?.length && (
        <div>
          <RemoveVersion
            versionId={v.id}
            modelId={modelId}
            number={v.number}
            failed={false}
            onRemoved={() => router.push(`/${org.slug}/projects/${project.id}/models/${modelId}`)}
          />
        </div>
      )}
      {v.status !== "ready" && <VersionStatus version={v} detailed tag={false} />}
      {/* Review E-27: an upload stopped in an earlier page resumes here: the same file, only the missing parts. */}
      {v.status === "awaiting_upload" && can("editModels") && <ResumeUploadButton version={v} onUploaded={() => void version.refetch()} />}
      {v.status === "failed" && can("editModels") && (
        // C-39: a failure has a way on: another file (the model's next version), or remove this attempt.
        <div className="flex flex-wrap items-start gap-3" data-testid="failed-actions">
          <UploadButton
            modelId={modelId}
            label={tf("uploadOther")}
            onUploaded={(next) => router.push(`/${org.slug}/projects/${project.id}/models/${modelId}/versions/${next.id}`)}
          />
          <RemoveVersion
            versionId={v.id}
            modelId={modelId}
            number={v.number}
            onRemoved={() => router.push(`/${org.slug}/projects/${project.id}/models/${modelId}`)}
          />
        </div>
      )}
      {can("editBoqs") && (
        <CreateBoqDialog orgSlug={org.slug} orgId={org.id} project={project} open={generating} onOpenChange={setGenerating} fromModel={{ modelId, versionId: v.id }} returnFocus={generate} />
      )}
      {v.status === "ready" && v.summary && (
        <>
          {viewer && (
            <ModelViewer
              key={viewer.guids?.join(",") ?? "all"}
              models={[{ versionId: v.id, label: v.fileName }]}
              focusGuids={viewer.guids}
              className="h-[640px]"
            />
          )}
          <InputCheckReport
            summary={v.summary}
            onShowIn3d={(guids) => {
              setViewer({ guids });
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
          <NamesPreview versionId={v.id} />
        </>
      )}
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="label-caps text-muted-foreground">{label}</dt>
      <dd className="truncate">{value}</dd>
    </div>
  );
}
