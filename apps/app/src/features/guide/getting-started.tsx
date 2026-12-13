"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Check, Circle } from "lucide-react";
import { useBoqs } from "@/api/hooks/boqs";
import { useLibraryPresets } from "@/api/hooks/library";
import { useModels } from "@/api/hooks/models";
import { useProjects } from "@/api/hooks/projects";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { useOrg } from "@/features/orgs/org-context";
import { cn } from "@/lib/utils";
import { checklistSteps, nextStep, type StepId } from "./checklist";
import { useGuide } from "./use-guide";

/*
 * "Getting started" (DEC-419): the happy path from a model to an Excel, ticked from the project's own data. On the
 * project overview it follows that project; on the dashboard the most recent active project. Hidden from its own
 * "Hide" until Help › Getting started shows it again; it hides itself once every step is done.
 */
export function GettingStarted({ projectId, force = false, className }: { projectId?: string; force?: boolean; className?: string }) {
  const t = useTranslations("guide.checklist");
  const { org, can } = useOrg();
  const guide = useGuide();
  const projects = useProjects(org.id, { status: "active" });
  const project = projectId ? { id: projectId } : (projects.data ?? [])[0];
  const models = useModels(project?.id ?? "");
  const boqs = useBoqs(project?.id ?? "");
  const editor = can("editLibrary");
  const own = useLibraryPresets(org.id, undefined, { layer: "org" });

  const boq = (boqs.data ?? []).filter((b) => !b.archived).find((b) => b.currentRevision.currentRun) ?? (boqs.data ?? [])[0];
  const run = boq?.currentRevision.currentRun;
  const finished = run?.status === "complete" || run?.status === "needs_input";
  const published = (kind: string) => (own.data ?? []).some((p) => p.kind === kind && !p.archived && !!p.latestPublishedVersion);
  const steps = checklistSteps({
    hasReadyModel: (models.data ?? []).some((m) => !!m.latestVersion),
    hasRun: finished,
    blocking: finished ? (run?.stats?.blockingQuestions ?? 0) : null,
    lineOpened: guide.lineOpened,
    renamedOrItems: guide.seen("done.lineEdit") || published("classification"),
    savedOrExported: !!boq?.latestIssuedRevisionId || guide.seen("done.export"),
    standard: editor ? published("rule_set") && published("classification") && published("dictionary") : null,
  });
  const next = nextStep(steps);
  if (!guide.ready || (guide.checklistHidden && !force) || (next === null && !force)) return null;

  const base = `/${org.slug}`;
  const boqHref = (tab: string) => (project && boq ? `${base}/projects/${project.id}/boqs/${boq.id}?tab=${tab}` : null);
  const href: Record<StepId, string | null> = {
    model: project ? `${base}/projects/${project.id}/models` : `${base}/projects/new`,
    generate: project ? `${base}/projects/${project.id}/boqs` : null,
    answer: boqHref("questions"),
    openLine: boqHref("sheet"),
    rename: boqHref("sheet"),
    share: boqHref("exports"),
    standard: `${base}/library`,
  };
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <Panel
      title={t("title")}
      end={
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">{t("progress", { done: doneCount, total: steps.length })}</span>
          {!force && (
            <Button size="sm" variant="ghost" onClick={() => guide.setChecklistHidden(true)} data-testid="getting-started-hide">
              {t("hide")}
            </Button>
          )}
        </span>
      }
      className={className}
      data-testid="getting-started"
    >
      <p className="mb-2 max-w-prose text-muted-foreground">{t("intro")}</p>
      <ol className="flex flex-col">
        {steps.map((step, i) => {
          const link = href[step.id];
          const isNext = step.id === next;
          return (
            <li key={step.id} className={cn("flex items-start gap-2 border-b border-divider py-1.5 last:border-b-0", step.done && "text-muted-foreground")} data-testid="getting-started-step" data-step={step.id} data-done={step.done}>
              {step.done ? <Check aria-hidden className="mt-0.5 size-4 shrink-0" /> : <Circle aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={cn(isNext && "font-semibold text-foreground-strong")}>
                  {t("stepNumber", { n: i + 1 })} {t(`steps.${step.id}.title`)}
                  <span className="sr-only"> {step.done ? t("done") : t("notDone")}</span>
                </span>
                {isNext && <span className="text-muted-foreground">{t(`steps.${step.id}.body`)}</span>}
              </span>
              {isNext && link && (
                <Link href={link} className="shrink-0 text-link hover:underline" data-testid="getting-started-go">
                  {t(`steps.${step.id}.go`)}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
