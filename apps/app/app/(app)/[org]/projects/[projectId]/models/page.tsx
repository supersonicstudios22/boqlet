"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useFederationDisciplines, useModels } from "@/api/hooks/models";
import { isApiError } from "@/api/errors";
import { disciplineOptions, useDisciplineLabel } from "@/features/models/disciplines";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { filesOf, ModelDropZone } from "@/features/models/drop-zone";
import { UploadButton, useVersionUpload } from "@/features/models/upload-button";
import { useFailureShort, VersionStatus } from "@/features/models/version-status";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { LIMITS } from "@/lib/limits";
import { cn } from "@/lib/utils";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";

/**
 * S08: the project's models with their latest version (F03). Review C-38: one drop zone (each IFC file becomes a
 * model and its first version), a file dropped on a model's row becomes its next version, an empty model is the
 * secondary path.
 */
export default function ModelsPage() {
  const t = useTranslations("models");
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  const models = useModels(project.id);
  const router = useRouter();
  const base = `/${org.slug}/projects/${project.id}/models`;
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex flex-col gap-8">
      {can("editModels") && (
        <div className="flex flex-col gap-3">
          <ModelDropZone projectId={project.id} onOne={(modelId, version) => router.push(`${base}/${modelId}/versions/${version.id}`)} />
          {adding ? (
            <AddEmptyModel onDone={() => setAdding(false)} />
          ) : (
            <Button variant="ghost" className="self-start" onClick={() => setAdding(true)} data-testid="add-empty-model">
              {t("list.addEmpty")}
            </Button>
          )}
        </div>
      )}
      {models.isError && <InlineError error={models.error} onRetry={() => models.refetch()} />}
      {models.isPending && <LoadingLines />}
      {models.data?.length === 0 && <p className="text-muted-foreground">{t(can("editModels") ? "list.empty" : "list.emptyViewer")}</p>}
      <ul className="flex flex-col divide-y divide-border border-y border-border" data-testid="models-list">
        {models.data?.map((m) => <ModelRow key={m.id} model={m} base={base} canUpload={can("editModels")} />)}
      </ul>
    </div>
  );
}

/** One model: its latest version, a newer attempt (C-39), and its next version by button or by dropping a file on it. */
function ModelRow({ model: m, base, canUpload }: { model: Schemas["Model"]; base: string; canUpload: boolean }) {
  const t = useTranslations("models");
  const failure = useFailureShort();
  const discipline = useDisciplineLabel();
  const router = useRouter();
  const upload = useVersionUpload(m.id, (v) => router.push(`${base}/${m.id}/versions/${v.id}`));
  const [over, setOver] = useState(false);
  const drop = canUpload
    ? {
        onDragOver: (e: React.DragEvent) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: React.DragEvent) => {
          e.preventDefault();
          setOver(false);
          const [file] = filesOf(e.dataTransfer.files);
          if (file) void upload.upload(file);
        },
      }
    : {};
  return (
    // Review C-56 (G-042): below 480 px the upload button goes under the model, and a long file name wraps, so the row
    // never widens the page at 390 px.
    <li
      className={cn("grid grid-cols-1 items-start gap-3 py-4 min-[480px]:grid-cols-[minmax(0,1fr)_auto] min-[480px]:gap-6", over && "bg-muted")}
      data-testid={`model-${m.name}`}
      {...drop}
    >
      <div className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Link href={`${base}/${m.id}`} className="text-title hover:underline">
            {m.name}
          </Link>
          <span className="label-caps text-muted-foreground">{discipline(m.discipline, m.latestVersion?.summary?.disciplineGuess)}</span>
        </div>
        {m.latestVersion && (
          <div className="flex flex-col gap-1">
            <Link href={`${base}/${m.id}/versions/${m.latestVersion.id}`} className="text-muted-foreground hover:underline">
              {t("list.latest", { number: m.latestVersion.number, file: m.latestVersion.fileName })}
            </Link>
            <VersionStatus version={m.latestVersion} detailed />
          </div>
        )}
        {/* C-39: a newer attempt that isn't ready: "v2 failed — file damaged", or its processing. */}
        {m.latestAttempt &&
          (m.latestAttempt.status === "failed" ? (
            <Link href={`${base}/${m.id}/versions/${m.latestAttempt.id}`} className="self-start text-error hover:underline" data-testid={`model-attempt-${m.name}`}>
              {t("list.attemptFailed", { number: m.latestAttempt.number, reason: failure(m.latestAttempt) })}
            </Link>
          ) : (
            <div className="flex flex-col gap-1">
              <Link href={`${base}/${m.id}/versions/${m.latestAttempt.id}`} className="text-muted-foreground hover:underline">
                {t("list.latest", { number: m.latestAttempt.number, file: m.latestAttempt.fileName })}
              </Link>
              <VersionStatus version={m.latestAttempt} detailed />
            </div>
          ))}
        {!m.latestVersion && !m.latestAttempt && <p className="text-muted-foreground">{t("list.noVersion")}</p>}
      </div>
      {canUpload && (
        // Review C-53 (G-020): the drop zone's "Choose files…" is the page's one primary; a row's upload is secondary.
        <UploadButton modelId={m.id} variant="outline" label={m.latestVersion ? t("list.uploadNew") : t("list.upload")} state={upload} className="justify-self-start" />
      )}
    </li>
  );
}

/** "Add an empty model" (C-38: the secondary path): a name and a discipline, the file later. */
function AddEmptyModel({ onDone }: { onDone: () => void }) {
  const t = useTranslations("models");
  const message = useErrorMessage();
  const { org } = useOrg();
  const { project } = useProjectScope();
  const federation = useFederationDisciplines(org.id);
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [discipline, setDiscipline] = useState<string>("detect");
  const create = useMutation({
    mutationFn: async () => (await api.POST("/projects/{projectId}/models", { params: { path: { projectId: project.id } }, body: { name: name.trim(), discipline } })).data!,
    onSuccess: async () => {
      setName("");
      await client.invalidateQueries({ queryKey: keys.models(project.id) });
      onDone();
    },
    onError: () => {},
  });
  return (
    <form
      className="flex max-w-2xl flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) create.mutate();
      }}
      data-testid="add-model"
    >
      <Field id="model-name" label={t("list.name")} className="flex-1" error={create.error ? message(create.error) : undefined}>
        <Input id="model-name" autoFocus maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("list.namePlaceholder")} data-testid="model-name" />
      </Field>
      <Field id="model-discipline" label={t("list.discipline")}>
        <NativeSelect id="model-discipline" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
          <option value="detect">{t("disciplines.detect")}</option>
          {disciplineOptions({ allowed: isApiError(create.error) ? create.error.details?.allowed : undefined, federation: federation.data }).map((d) => (
            <option key={d} value={d}>
              {t.has(`disciplines.${d}`) ? t(`disciplines.${d}`) : d}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Button type="submit" disabled={!name.trim() || create.isPending} aria-describedby={name.trim() ? undefined : "add-model-reason"} data-testid="add-model-submit">
        {t("list.add")}
      </Button>
      <Button type="button" variant="ghost" onClick={onDone}>
        {t("list.cancelAdd")}
      </Button>
      {!name.trim() && <span id="add-model-reason" className="basis-full text-muted-foreground">{t("list.nameNeeded")}</span>}
    </form>
  );
}
