"use client";

import { use, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { api } from "@/api/client";
import { useFederationDisciplines, useModel, useModelVersions } from "@/api/hooks/models";
import { isApiError } from "@/api/errors";
import { disciplineOptions, useDisciplineLabel } from "@/features/models/disciplines";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RemoveModel } from "@/features/models/remove-model";
import { RemoveVersion } from "@/features/models/remove-version";
import { VersionComparePanel } from "@/features/models/version-compare-panel";
import { FILE_COLUMN, VersionFileName } from "@/features/models/version-file-name";
import { UsedBy } from "@/features/models/version-usage";
import dynamic from "next/dynamic";
import { scopeCount } from "@/features/models/scope-count";
import { UploadButton, UploadProgress, useVersionUpload } from "@/features/models/upload-button";
import { useFailureShort, VersionStatus } from "@/features/models/version-status";
import { ArchiveVersion } from "@/features/models/version-usage";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { LIMITS } from "@/lib/limits";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Crumb, PageActions, PageTitle } from "@/components/shell/page-chrome";
import { EmptyState, Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { usePageTitle } from "@/lib/page-title";

// The selector editor is the Library's; loaded only when a scope is edited (bundle budgets, DEC-197).
const ScopeDialog = dynamic(() => import("@/features/models/scope-dialog").then((m) => m.ScopeDialog), { ssr: false });

/**
 * S09: a model's versions and settings (F03 §6, §7; the scope new BoQs take, review D-34). Review D-32: each version says where it is used and can be removed
 * when nothing uses it; two ready versions can be compared by their input-check summaries.
 */
export default function ModelPage({ params }: { params: Promise<{ modelId: string }> }) {
  const { modelId } = use(params);
  const t = useTranslations("models");
  const format = useFormatter();
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  const model = useModel(modelId);
  const versions = useModelVersions(modelId);
  const failure = useFailureShort();
  const tp = useTranslations("projects.header.sections");
  // Review C-47: "Duplex architecture · Models · Duplex (sample) · boqlet".
  usePageTitle(3, model.data?.name, tp("models"), project.name);
  const discipline = useDisciplineLabel();
  const router = useRouter();
  const base = `/${org.slug}/projects/${project.id}/models/${modelId}`;
  const upload = useVersionUpload(modelId, (v) => router.push(`${base}/versions/${v.id}`));
  const boqHref = (boqId: string) => `/${org.slug}/projects/${project.id}/boqs/${boqId}`;
  const [picked, setPicked] = useState<string[]>([]);
  const pick = (id: string, on: boolean) => setPicked((now) => (on ? [...now.filter((p) => p !== id), id].slice(-2) : now.filter((p) => p !== id)));
  const compared = picked.map((id) => versions.data?.find((v) => v.id === id)).filter((v): v is NonNullable<typeof v> => !!v?.summary);

  if (model.isError) return <InlineError error={model.error} onRetry={() => model.refetch()} />;
  if (!model.data) return <LoadingLines />;
  return (
    // P64: "Models / name" and the discipline in the top bar, Remove and "Upload new version" (the primary) at its
    // right; the versions, the model's settings and its scope as panels.
    <div className="flex flex-col gap-4">
      <Crumb level={2} href={`/${org.slug}/projects/${project.id}/models`}>
        {tp("models")}
      </Crumb>
      <PageTitle
        data-testid="model-title"
        chip={
          <StatusTag kind="quiet" data-testid="model-discipline-label">
            {discipline(model.data.discipline, model.data.latestVersion?.summary?.disciplineGuess)}
          </StatusTag>
        }
      >
        {model.data.name}
      </PageTitle>
      {can("editModels") && (
        <PageActions>
          <RemoveModel modelId={modelId} name={model.data.name} projectId={project.id} listHref={`/${org.slug}/projects/${project.id}/models`} />
          <UploadButton modelId={modelId} label={t("list.uploadNew")} state={upload} progress={false} />
        </PageActions>
      )}
      {can("editModels") && <UploadProgress upload={upload} />}
      <Panel title={t("versions.heading")} end={versions.data ? <span className="data tabular-nums">{versions.data.length}</span> : undefined} flush>
        <Table data-testid="versions-table">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <span className="sr-only">{t("compare.pick")}</span>
              </TableHead>
              <TableHead>{t("versions.number")}</TableHead>
              <TableHead>{t("versions.file")}</TableHead>
              <TableHead>{t("versions.uploaded")}</TableHead>
              <TableHead>{t("versions.by")}</TableHead>
              <TableHead>{t("versions.status")}</TableHead>
              <TableHead>{t("versions.usedBy")}</TableHead>
              <TableHead className="text-right">{t("versions.elements")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {versions.data?.map((v) => (
              <TableRow key={v.id} data-testid={`version-row-${v.number}`}>
                <TableCell>
                  {v.status === "ready" && v.summary && (
                    <input
                      type="checkbox"
                      checked={picked.includes(v.id)}
                      onChange={(e) => pick(v.id, e.target.checked)}
                      aria-label={t("compare.pickVersion", { number: v.number })}
                      data-testid={`compare-pick-${v.number}`}
                    />
                  )}
                </TableCell>
                <TableCell>
                  <Link href={`${base}/versions/${v.id}`} className="hover:underline">
                    {t("versions.v", { number: v.number })}
                  </Link>
                  {/* C-39 (DEC-51): a failed version keeps its number and says what it was. */}
                  {v.status === "failed" && <span className="ml-2 text-muted-foreground">{t("versions.failedAttempt")}</span>}
                  {/* Review E-26: archived, so in no version picker. */}
                  {v.archived && (
                    <span className="ml-2 text-muted-foreground" data-testid={`version-archived-${v.number}`}>
                      {t("versions.archived")}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <VersionFileName name={v.fileName} testId={`version-file-${v.number}`} />
                  {v.identicalToVersion && <span className="ml-2 text-muted-foreground">{t("versions.identical", { number: v.identicalToVersion })}</span>}
                  {v.note && (
                    <p className={`truncate text-muted-foreground ${FILE_COLUMN}`} title={v.note} data-testid={`version-note-${v.number}`}>
                      {v.note}
                    </p>
                  )}
                </TableCell>
                <TableCell className="tabular-nums">{format.dateTime(new Date(v.uploadedAt), { dateStyle: "medium", timeStyle: "short" })}</TableCell>
                <TableCell>{v.uploadedBy?.name}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <VersionStatus version={v} />
                    {v.status === "failed" && <span className="text-muted-foreground">{failure(v)}</span>}
                    {v.status !== "queued" && v.status !== "processing" && can("editModels") && !v.usedBy?.length && (
                      <RemoveVersion
                        versionId={v.id}
                        modelId={modelId}
                        number={v.number}
                        failed={v.status === "failed"}
                        onRemoved={() => setPicked((now) => now.filter((p) => p !== v.id))}
                        variant="ghost"
                      />
                    )}
                    {can("editModels") && <ArchiveVersion version={v} modelId={modelId} latest={v.id === model.data.latestVersion?.id} variant="ghost" />}
                  </div>
                </TableCell>
                <TableCell>
                  <UsedBy version={v} boqHref={boqHref} compact />
                </TableCell>
                <TableCell className="text-right tabular-nums">{v.summary ? format.number(v.summary.elementCount) : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {versions.isError && <InlineError error={versions.error} onRetry={() => versions.refetch()} />}
        {versions.isPending && <LoadingLines />}
        {versions.data?.length === 0 && <EmptyState>{t("versions.none")}</EmptyState>}
        {compared.length === 1 && (
          <p className="border-t border-divider px-3 py-1.5 text-muted-foreground" data-testid="compare-pick-another">
            {t("compare.pickAnother")}
          </p>
        )}
      </Panel>
      {compared.length === 2 && <VersionComparePanel from={compared[0]!} to={compared[1]!} onClose={() => setPicked([])} />}
      {can("editModels") && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel title={t("versions.settings")}>
            <ModelSettings key={model.data.name + model.data.discipline} modelId={modelId} name={model.data.name} discipline={model.data.discipline} />
          </Panel>
          <ModelScopeSetting modelId={modelId} name={model.data.name} scope={model.data.scope} version={model.data.latestVersion?.status === "ready" ? model.data.latestVersion : null} />
        </div>
      )}
    </div>
  );
}

function ModelSettings({ modelId, name: initialName, discipline: initialDiscipline }: { modelId: string; name: string; discipline: string }) {
  const t = useTranslations("models");
  const tc = useTranslations("common");
  const message = useErrorMessage();
  const client = useQueryClient();
  const [name, setName] = useState(initialName);
  const [discipline, setDiscipline] = useState(initialDiscipline);
  const save = useMutation({
    mutationFn: async () => api.PATCH("/models/{modelId}", { params: { path: { modelId } }, body: { name: name.trim(), discipline } }),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: ["model", modelId] }), client.invalidateQueries({ queryKey: ["models"] })]),
    onError: () => {},
  });
  const { org } = useOrg();
  const federation = useFederationDisciplines(org.id);
  const options = disciplineOptions({ allowed: isApiError(save.error) ? save.error.details?.allowed : undefined, federation: federation.data, current: initialDiscipline });
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field id="m-name" label={t("list.name")} className="flex-1" error={save.error ? message(save.error) : undefined}>
        <Input id="m-name" maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field id="m-discipline" label={t("list.discipline")}>
        <NativeSelect id="m-discipline" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
          {discipline === "detect" && <option value="detect">{t("disciplines.detect")}</option>}
          {options.map((d) => (
            <option key={d} value={d}>
              {t.has(`disciplines.${d}`) ? t(`disciplines.${d}`) : d}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Button type="submit" variant="outline" disabled={!name.trim() || save.isPending} reason={!name.trim() && tc("nameNeeded")} data-testid="model-settings-save">
        {t("versions.save")}
      </Button>
    </form>
  );
}

/** Review D-34 (F03 §7): the scope new BoQs take for this model; a BoQ's own copy is edited in its Setup tab. */
function ModelScopeSetting({ modelId, name, scope, version }: { modelId: string; name: string; scope: Record<string, unknown> | undefined; version: { id: string; number: number } | null }) {
  const t = useTranslations("models.scope");
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const count = scopeCount(scope);
  return (
    <Panel title={t("forNewBoqs")} data-testid="model-scope" bodyClassName="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span data-testid="model-scope-summary">{count ? t("rules", { count }) : t("wholeModel")}</span>
        <Button variant="outline" onClick={() => setOpen(true)} data-testid="edit-model-scope">
          {t("edit")}
        </Button>
      </div>
      <p className="text-muted-foreground">{t("forNewBoqsHint")}</p>
      {open && (
        <ScopeDialog
          open
          onOpenChange={setOpen}
          modelName={name}
          scope={scope}
          description={t("modelHint")}
          version={version}
          onSave={async (next) => {
            // `{}` would leave the scope unchanged (the API's PATCH); empty lists clear it.
            await api.PATCH("/models/{modelId}", { params: { path: { modelId } }, body: { scope: scopeCount(next) ? next : { exclude: [] } } });
            await Promise.all([client.invalidateQueries({ queryKey: ["model", modelId] }), client.invalidateQueries({ queryKey: ["models"] })]);
          }}
        />
      )}
    </Panel>
  );
}
