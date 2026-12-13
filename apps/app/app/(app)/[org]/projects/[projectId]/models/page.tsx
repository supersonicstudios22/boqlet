"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useFederationDisciplines, useModels } from "@/api/hooks/models";
import { useBoqs } from "@/api/hooks/boqs";
import { LazyCreateBoqDialog as CreateBoqDialog } from "@/features/boqs/lazy-create-boq-dialog";
import { readyToGenerate } from "@/features/models/ready-to-generate";
import { isApiError } from "@/api/errors";
import { disciplineOptions, useDisciplineLabel } from "@/features/models/disciplines";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { filesOf, ModelDropZone } from "@/features/models/drop-zone";
import { VersionFileName } from "@/features/models/version-file-name";
import { EmptyState, Panel } from "@/components/ui/panel";
import { IconButton } from "@/components/ui/icon-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Ellipsis } from "lucide-react";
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
 * secondary path. P64: the drop zone is a one-line row and the whole page takes the drop; "Upload IFC" is the top
 * bar's primary and "Add an empty model" sits in its ⋯ menu; the models are a table panel.
 */
export default function ModelsPage() {
  const t = useTranslations("models");
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  const models = useModels(project.id);
  const router = useRouter();
  const base = `/${org.slug}/projects/${project.id}/models`;
  const [adding, setAdding] = useState(false);
  // Plan §6 (Models): a ready model no BoQ uses yet says so on its row and opens "Generate a BoQ" from that version.
  const boqs = useBoqs(project.id);
  const ready = new Set(can("editBoqs") && boqs.data ? readyToGenerate(models.data ?? [], boqs.data).map((m) => m.id) : []);
  const [generateModel, setGenerateModel] = useState<{ modelId: string; versionId: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const generateFrom = useRef<HTMLElement | null>(null);

  const content = (
    <>
      {adding && (
        <Panel title={t("list.addEmptyTitle")}>
          <AddEmptyModel onDone={() => setAdding(false)} />
        </Panel>
      )}
      {models.isError && <InlineError error={models.error} onRetry={() => models.refetch()} />}
      <Panel title={t("list.heading")} end={models.data ? <span className="data tabular-nums">{models.data.length}</span> : undefined} flush data-testid="models-list">
        {models.isPending && <LoadingLines />}
        {models.data?.length === 0 && <EmptyState>{t(can("editModels") ? "list.empty" : "list.emptyViewer")}</EmptyState>}
        <Table>
          {!!models.data?.length && (
            <TableHeader>
              <TableRow>
                <TableHead>{t("list.model")}</TableHead>
                <TableHead>{t("list.discipline")}</TableHead>
                <TableHead>{t("versions.number")}</TableHead>
                <TableHead>{t("versions.file")}</TableHead>
                <TableHead>{t("list.state")}</TableHead>
                {can("editModels") && (
                  <TableHead>
                    <span className="sr-only">{t("list.actions")}</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
          )}
          <TableBody>
            {models.data?.map((m) => (
              <ModelRow
                key={m.id}
                model={m}
                base={base}
                canUpload={can("editModels")}
                onGenerate={
                  ready.has(m.id) && m.latestVersion
                    ? (from) => {
                        generateFrom.current = from;
                        setGenerateModel({ modelId: m.id, versionId: m.latestVersion!.id });
                        setGenerating(true);
                      }
                    : undefined
                }
              />
            ))}
          </TableBody>
        </Table>
      </Panel>
      {can("editBoqs") && generateModel && (
        <CreateBoqDialog
          key={generateModel.versionId}
          orgSlug={org.slug}
          orgId={org.id}
          project={project}
          open={generating}
          onOpenChange={setGenerating}
          fromModel={generateModel}
          returnFocus={generateFrom}
        />
      )}
    </>
  );

  if (!can("editModels")) return <div className="flex flex-col gap-4">{content}</div>;
  return (
    <ModelDropZone
      projectId={project.id}
      onOne={(modelId, version) => router.push(`${base}/${modelId}/versions/${version.id}`)}
      more={
        <DropdownMenu>
          <DropdownMenuTrigger render={<IconButton label={t("list.more")} icon={<Ellipsis aria-hidden />} data-testid="models-menu" />} />
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setAdding(true)} data-testid="add-empty-model">
              {t("list.addEmpty")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      {content}
    </ModelDropZone>
  );
}

/** One model: its latest version, a newer attempt (C-39), and its next version by button or by dropping a file on it. */
function ModelRow({
  model: m,
  base,
  canUpload,
  onGenerate,
}: {
  model: Schemas["Model"];
  base: string;
  canUpload: boolean;
  /** Set when the model's ready version can start a BoQ (no BoQ uses the model yet). */
  onGenerate?: (from: HTMLElement) => void;
}) {
  const t = useTranslations("models");
  const failure = useFailureShort();
  const discipline = useDisciplineLabel();
  const router = useRouter();
  const upload = useVersionUpload(m.id, (v) => router.push(`${base}/${m.id}/versions/${v.id}`));
  const [over, setOver] = useState(false);
  // The row's drop stops at the row: the page around it takes a dropped file as a new model (C-38).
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
          e.stopPropagation();
          setOver(false);
          const [file] = filesOf(e.dataTransfer.files);
          if (file) void upload.upload(file);
        },
      }
    : {};
  const shown = m.latestVersion ?? m.latestAttempt;
  return (
    <TableRow className={cn("align-top", over && "bg-accent-tint")} data-testid={`model-${m.name}`} {...drop}>
      <TableCell className="max-w-72 [overflow-wrap:anywhere]">
        <Link href={`${base}/${m.id}`} className="font-medium text-foreground-strong hover:underline">
          {m.name}
        </Link>
      </TableCell>
      <TableCell className="text-muted-foreground">{discipline(m.discipline, m.latestVersion?.summary?.disciplineGuess)}</TableCell>
      <TableCell className="data">
        {shown ? (
          <Link href={`${base}/${m.id}/versions/${shown.id}`} className="hover:underline">
            {t("versions.v", { number: shown.number })}
          </Link>
        ) : null}
      </TableCell>
      <TableCell>{shown ? <VersionFileName name={shown.fileName} /> : null}</TableCell>
      <TableCell>
        <div className="flex flex-col gap-1.5">
          {m.latestVersion && <VersionStatus version={m.latestVersion} detailed />}
          {/* C-39: a newer attempt that isn't ready: "v2 failed — file damaged", or its processing. */}
          {m.latestAttempt &&
            (m.latestAttempt.status === "failed" ? (
              <Link href={`${base}/${m.id}/versions/${m.latestAttempt.id}`} className="self-start text-error hover:underline" data-testid={`model-attempt-${m.name}`}>
                {t("list.attemptFailed", { number: m.latestAttempt.number, reason: failure(m.latestAttempt) })}
              </Link>
            ) : (
              <>
                {m.latestVersion && (
                  <Link href={`${base}/${m.id}/versions/${m.latestAttempt.id}`} className="text-muted-foreground hover:underline">
                    {t("list.latest", { number: m.latestAttempt.number, file: m.latestAttempt.fileName })}
                  </Link>
                )}
                <VersionStatus version={m.latestAttempt} detailed />
              </>
            ))}
          {!m.latestVersion && !m.latestAttempt && <span className="text-muted-foreground">{t("list.noVersion")}</span>}
          {onGenerate && (
            <p className="flex flex-wrap items-baseline gap-x-1 text-foreground" data-testid={`model-ready-${m.name}`}>
              <span>{t("list.ready", { model: m.name })} ·</span>
              <Button variant="link" size="sm" className="h-auto px-0" onClick={(e) => onGenerate(e.currentTarget)} data-testid="model-generate-boq">
                {t("list.generateBoq")}
              </Button>
            </p>
          )}
        </div>
      </TableCell>
      {canUpload && (
        <TableCell className="text-right">
          {/* Review C-53 (G-020): the top bar's "Upload IFC" is the page's one primary; a row's upload is secondary. */}
          <UploadButton modelId={m.id} variant="outline" size="sm" label={m.latestVersion ? t("list.uploadNew") : t("list.upload")} state={upload} className="items-end" />
        </TableCell>
      )}
    </TableRow>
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
      className="flex max-w-3xl flex-wrap items-end gap-3"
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
