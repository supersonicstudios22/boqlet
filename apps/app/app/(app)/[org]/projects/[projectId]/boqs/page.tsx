"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useBoqs } from "@/api/hooks/boqs";
import { useModels } from "@/api/hooks/models";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusTag } from "@/components/ui/status-tag";
import { EmptyState, Panel } from "@/components/ui/panel";
import { PageActions } from "@/components/shell/page-chrome";
import { LazyCreateBoqDialog as CreateBoqDialog } from "@/features/boqs/lazy-create-boq-dialog";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";

/** S11: the project's BoQs with their working version and current run (F04). Archived ones on request. */
export default function BoqsPage() {
  const t = useTranslations("boqs");
  const relative = useRelativeTime();
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  // The archived ones too (QA BUG-007): hidden until "Show archived", which is offered when there is one.
  const boqs = useBoqs(project.id, { includeArchived: true });
  const models = useModels(project.id);
  const [creating, setCreating] = useState(false);
  const newBoq = useRef<HTMLButtonElement>(null);
  const [showArchived, setShowArchived] = useState(false);
  const base = `/${org.slug}/projects/${project.id}/boqs`;
  const all = boqs.data ?? [];
  const shown = all.filter((b) => showArchived || !b.archived);
  const hasReadyModel = (models.data ?? []).some((m) => m.latestVersion?.status === "ready");

  return (
    // P64: the project's "BoQs" is the top bar's title, New BoQ its primary; "Show archived" filters the list, so it
    // is a toolbar row over the table panel, not an action.
    <div className="flex flex-col gap-4">
      {can("editBoqs") && (
        <PageActions>
          <Button ref={newBoq} onClick={() => setCreating(true)} data-testid="new-boq">
            {t("list.new")}
          </Button>
        </PageActions>
      )}
      {all.some((b) => b.archived) && (
        <div className="flex min-h-8 items-center gap-3">
          <label className="flex items-center gap-2 text-muted-foreground">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} data-testid="show-archived" />
            {t("list.showArchived")}
          </label>
        </div>
      )}
      {boqs.isError && <InlineError error={boqs.error} onRetry={() => boqs.refetch()} />}
      <Panel title={t("list.title")} end={boqs.data ? <span className="data tabular-nums">{shown.length}</span> : undefined} flush>
        {boqs.isPending && <LoadingLines />}
        {/* An empty list says what comes first and offers it (ease-of-use plan §6). */}
        {boqs.data && shown.length === 0 && (
          <EmptyState
            data-testid="boqs-empty"
            action={
              hasReadyModel || all.length ? (
                can("editBoqs") && !all.length ? (
                  <Button variant="outline" size="sm" onClick={() => setCreating(true)} data-testid="boqs-empty-new">
                    {t("list.new")}
                  </Button>
                ) : null
              ) : (
                <Button variant="outline" size="sm" render={<Link href={`/${org.slug}/projects/${project.id}/models`} />} nativeButton={false} data-testid="boqs-empty-models">
                  {t("list.goToModels")}
                </Button>
              )
            }
          >
            {hasReadyModel || all.length ? t("list.empty") : t("list.emptyNoModels")}
          </EmptyState>
        )}
        {shown.length > 0 && (
          <Table data-testid="boqs-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t("list.name")}</TableHead>
                <TableHead>{t("list.version")}</TableHead>
                <TableHead>{t("list.state")}</TableHead>
                <TableHead className="text-right">{t("list.lines")}</TableHead>
                <TableHead>{t("list.updated")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((b) => {
                const run = b.currentRevision.currentRun;
                return (
                  <TableRow key={b.id} data-testid={`boq-row-${b.name}`}>
                    <TableCell>
                      <Link href={`${base}/${b.id}`} className="font-medium text-foreground-strong hover:underline">
                        {b.name}
                      </Link>
                      {b.archived && (
                        <StatusTag kind="quiet" className="ml-2">
                          {t("list.archived")}
                        </StatusTag>
                      )}
                      {b.newModelVersionsAvailable && !b.archived && (
                        <StatusTag kind="attention" className="ml-2" data-testid="boq-new-version">
                          {t("newVersion.listBadge")}
                        </StatusTag>
                      )}
                    </TableCell>
                    <TableCell>
                      {b.currentRevision.label} · {t(`status.${b.status === "confirmed" ? "confirmed" : b.currentRevision.status}`)}
                    </TableCell>
                    <TableCell>
                      {run ? (
                        run.status === "needs_input" ? (
                          <span className="text-warning">{t("run.needsInput", { count: run.stats?.blockingQuestions ?? 0 })}</span>
                        ) : (
                          t(`run.status.${run.status}`)
                        )
                      ) : (
                        <span className="text-muted-foreground">{t("list.notGenerated")}</span>
                      )}
                    </TableCell>
                    <TableCell className="data text-right tabular-nums">{run?.stats?.lines ?? "—"}</TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{b.updatedAt ? relative(b.updatedAt) : ""}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Panel>
      {can("editBoqs") && <CreateBoqDialog orgSlug={org.slug} orgId={org.id} project={project} open={creating} onOpenChange={setCreating} returnFocus={newBoq} />}
    </div>
  );
}
