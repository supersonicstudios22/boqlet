"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRelativeTime } from "@/i18n/use-relative-time";
import type { Schemas } from "@ifc-boq/api";
import { StatusTag } from "@/components/ui/status-tag";
import { PlanThumb } from "./plan-thumb";

/** A stable small number from an id, so each project keeps its drawing (design guidelines). */
export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return Math.abs(h);
}

/** A dashboard card: a generated plan drawing (P68), then name, code, status, counts, last activity (F02 §5). */
export function ProjectCard({ org, project }: { org: string; project: Schemas["ProjectListItem"] }) {
  const t = useTranslations("projects.card");
  const relativeTime = useRelativeTime();
  const counts = project.counts ?? {};
  return (
    <Link
      href={`/${org}/projects/${project.id}`}
      className="group flex flex-col gap-3 rounded-[var(--radius)] border border-border bg-background p-3 hover:border-border-strong hover:bg-hover"
      data-testid={`project-card-${project.name}`}
    >
      <PlanThumb seed={hashId(project.id)} className="h-[72px]" />
      <div className="flex flex-col gap-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="truncate font-semibold text-foreground-strong">{project.name}</span>
          {project.code && <span className="data shrink-0 text-muted-foreground">{project.code}</span>}
        </div>
        {(project.sample || project.status === "archived") && (
          <div className="flex flex-wrap gap-2">
            {project.sample && <StatusTag kind="quiet">{t("sample")}</StatusTag>}
            {project.status === "archived" && (
              <StatusTag kind="quiet" data-testid="project-card-status">
                {project.lockedByPlan ? t("lockedByPlan") : t("archived")}
              </StatusTag>
            )}
          </div>
        )}
      </div>
      {/* Review C-50: one label and value per row (they ran together in three columns), with the BoQ tabs' counts. */}
      <dl className="flex flex-col gap-1" data-testid="project-card-counts">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">{t("boqs")}</dt>
          <dd className="whitespace-nowrap tabular-nums text-foreground-strong" data-testid="card-boqs">
            {t("boqsValue", { n: counts.boqs ?? 0, confirmed: counts.confirmedBoqs ?? 0 })}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">{t("questions")}</dt>
          <dd className="whitespace-nowrap tabular-nums text-foreground-strong" data-testid="card-questions">
            {t("questionsValue", { n: counts.openQuestions ?? counts.blockingQuestions ?? 0, blocking: counts.blockingQuestions ?? 0 })}
          </dd>
        </div>
        {(counts.revisionsInReview ?? 0) > 0 && (
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t("inReview")}</dt>
            <dd className="tabular-nums text-foreground-strong">{counts.revisionsInReview}</dd>
          </div>
        )}
      </dl>
      {project.lastActivityAt && (
        <p className="text-muted-foreground">{t("lastActivity", { when: relativeTime(project.lastActivityAt) })}</p>
      )}
    </Link>
  );
}
