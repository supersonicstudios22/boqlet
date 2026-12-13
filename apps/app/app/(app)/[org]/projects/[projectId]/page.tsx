"use client";

import { GettingStarted } from "@/features/guide/getting-started";
import { useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useBoqs } from "@/api/hooks/boqs";
import { useModels } from "@/api/hooks/models";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { LazyCreateBoqDialog as CreateBoqDialog } from "@/features/boqs/lazy-create-boq-dialog";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { ActivityList } from "@/features/projects/activity-list";
import { SampleSourcePanel } from "@/features/projects/sample-source";
import { extensions } from "@/extensions";
import { beingRead, readyToGenerate } from "@/features/models/ready-to-generate";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";

/** A row of the overview's lists (P64): 30 px, a divider below. */
const ROW = "flex min-h-row items-baseline gap-3 border-b border-divider px-3 py-1.5 last:border-b-0";

/** S07: models, BoQs and recent activity of the project (F02 §6). */
export default function ProjectOverviewPage() {
  const t = useTranslations("projects.overview");
  const tm = useTranslations("models");
  const tb = useTranslations("boqs");
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  const models = useModels(project.id);
  const boqs = useBoqs(project.id);
  const base = `/${org.slug}/projects/${project.id}`;
  const activeBoqs = (boqs.data ?? []).filter((b) => !b.archived);
  const [creating, setCreating] = useState(false);
  const newBoq = useRef<HTMLButtonElement>(null);
  const anyReady = (models.data ?? []).some((m) => m.latestVersion);
  // Plan §6: with no BoQ yet the panel says what comes next: a model still being read, or "Generate a BoQ from {model}"
  // (that version, generated at once) when one model is ready; several ready models go through "Create a BoQ".
  const reading = beingRead(models.data ?? []);
  const ready = readyToGenerate(models.data ?? [], boqs.data ?? []);
  const only = ready.length === 1 && (models.data ?? []).filter((m) => m.latestVersion).length === 1 ? ready[0] : undefined;
  const all = (href: string, label: string) => (
    <Link href={href} className="text-link hover:underline">
      {label}
    </Link>
  );
  return (
    // P64: Models and BoQs as two panels side by side, the recent activity a panel under them; nothing moves to menus.
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* DEC-419: the first-run checklist, following this project, across both columns. */}
      <GettingStarted projectId={project.id} className="lg:col-span-2" />
      {project.sample && <SampleSourcePanel projectId={project.id} />}
      <Panel title={t("models")} end={all(`${base}/models`, t("allModels"))} flush data-testid="overview-models">
        {models.isError ? (
          <div className="px-3 py-3">
            <InlineError error={models.error} onRetry={() => models.refetch()} />
          </div>
        ) : models.isPending ? (
          <LoadingLines className="px-3 py-3" />
        ) : models.data.length ? (
          <ul className="flex flex-col">
            {models.data.map((m) => (
              <li key={m.id} className={ROW}>
                <Link href={`${base}/models/${m.id}`} className="min-w-0 flex-1 truncate text-foreground-strong hover:underline">
                  {m.name}
                </Link>
                {/* C-39: the newest attempt when it isn't ready (a failure shows here, not "no version"). */}
                {(m.latestAttempt ?? m.latestVersion) && (
                  <span className={m.latestAttempt?.status === "failed" ? "text-error" : "text-muted-foreground"}>
                    {tm("versions.v", { number: (m.latestAttempt ?? m.latestVersion)!.number })} · {tm(`status.${(m.latestAttempt ?? m.latestVersion)!.status}`)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          // C-38: the empty state leads on.
          <EmptyState
            action={
              can("editModels") && (
                <Button render={<Link href={`${base}/models`} />} nativeButton={false} data-testid="overview-upload">
                  {t("uploadModels")}
                </Button>
              )
            }
          >
            {t("noModels")}
          </EmptyState>
        )}
      </Panel>
      <Panel title={t("boqs")} end={all(`${base}/boqs`, t("allBoqs"))} flush data-testid="overview-boqs">
        {boqs.isError ? (
          <div className="px-3 py-3">
            <InlineError error={boqs.error} onRetry={() => boqs.refetch()} />
          </div>
        ) : boqs.isPending ? (
          <LoadingLines className="px-3 py-3" />
        ) : activeBoqs.length ? (
          <ul className="flex flex-col">
            {activeBoqs.map((b) => {
              const run = b.currentRevision.currentRun;
              return (
                <li key={b.id} className={ROW}>
                  <Link href={`${base}/boqs/${b.id}`} className="min-w-0 flex-1 truncate text-foreground-strong hover:underline">
                    {b.name}
                  </Link>
                  {b.newModelVersionsAvailable && <StatusTag kind="attention">{tb("newVersion.listBadge")}</StatusTag>}
                  <span className="text-muted-foreground">
                    {tb(`status.${b.status === "confirmed" ? "confirmed" : b.currentRevision.status}`)} ·{" "}
                    {run?.status === "needs_input" ? (
                      // Plan §6: what the BoQ needs, and the way to it (its Questions tab).
                      <Link href={`${base}/boqs/${b.id}?tab=questions`} className="text-warning hover:underline" data-testid="overview-boq-questions">
                        {t("needsAnswers", { count: run.stats?.blockingQuestions ?? 0 })}
                      </Link>
                    ) : run ? (
                      tb(`run.status.${run.status}`)
                    ) : (
                      tb("list.notGenerated")
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            action={
              can("editBoqs") &&
              anyReady && (
                <Button ref={newBoq} onClick={() => setCreating(true)} data-testid="overview-new-boq">
                  {only ? t("generateFrom", { model: only.name }) : t("createBoq")}
                </Button>
              )
            }
          >
            {reading.length > 0 && !anyReady ? (
              <span data-testid="overview-model-reading">{t("modelReading", { model: reading[0]!.name, count: reading.length, more: reading.length - 1 })}</span>
            ) : (
              anyReady ? t("noBoqsReady", { count: (models.data ?? []).filter((m) => m.latestVersion).length }) : t("noBoqs")
            )}
          </EmptyState>
        )}
      </Panel>
      {can("editBoqs") && (
        <CreateBoqDialog
          key={only?.latestVersion?.id ?? "all"}
          orgSlug={org.slug}
          orgId={org.id}
          project={project}
          open={creating}
          onOpenChange={setCreating}
          fromModel={only?.latestVersion ? { modelId: only.id, versionId: only.latestVersion.id } : undefined}
          returnFocus={newBoq}
        />
      )}
      {can("seeAudit") && (
        <Panel title={t("activity")} end={all(`${base}/activity`, t("allActivity"))} flush className="lg:col-span-2">
          <ActivityList projectId={project.id} limit={10} />
        </Panel>
      )}
      {/* Module cards (`project.overviewCards`, P36). */}
      {extensions("project.overviewCards").map((c) => (
        <c.Card key={c.id} projectId={project.id} />
      ))}
    </div>
  );
}
