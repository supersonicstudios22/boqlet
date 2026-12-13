"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { useAttention, useProjects } from "@/api/hooks/projects";
import { useMe, useUpdatePreferences } from "@/api/hooks/me";
import { useLeadsProjects } from "@/features/team/leads";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel, PanelHeading } from "@/components/ui/panel";
import { Notice } from "@/components/ui/notice";
import { PageNotices, PageTitle } from "@/components/shell/page-chrome";
import { useOrg } from "@/features/orgs/org-context";
import { GettingStarted } from "@/features/guide/getting-started";
import { ProjectCard } from "@/features/projects/project-card";
import { ExploreSample, ProjectsActions } from "@/features/projects/sample";
import { useCanCreateProjects } from "@/features/projects/project-creation";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { usePageTitle } from "@/lib/page-title";
import { orgCan } from "@/lib/permissions";

/**
 * S05: what needs me, and my projects (F02 §5). Until the org's setup is finished (F16, P18) the
 * people who can finish it are sent to the wizard; members see that it isn't finished yet.
 */
export default function DashboardPage() {
  const { org, can } = useOrg();
  const router = useRouter();
  const unfinished = org.setup?.status !== "done";
  const gate = unfinished && can("finishSetup");
  useEffect(() => {
    if (gate) router.replace(`/${org.slug}/setup`);
  }, [gate, org.slug, router]);
  if (gate) return <div aria-busy="true" className="min-h-40" />;
  return <Dashboard unfinished={unfinished} />;
}

function Dashboard({ unfinished }: { unfinished: boolean }) {
  const tn = useTranslations("shell.nav");
  usePageTitle(2, tn("dashboard"), useOrg().org.name);
  const ts = useTranslations("setup");
  const t = useTranslations("projects.dashboard");
  const relativeTime = useRelativeTime();
  const { org, can } = useOrg();
  // Review D-17: the projects the plan made read-only stay on the dashboard, marked, beside the active ones.
  const listed = useProjects(org.id);
  const projects = { ...listed, data: listed.data?.filter((p) => p.status === "active" || p.lockedByPlan) };
  const attention = useAttention(org.id);
  const canCreate = useCanCreateProjects();
  // Review C-32: someone who sees only their own projects and has none yet hasn't been added to one.
  const waiting = !can("seeAllProjects");
  // Until the firm has a project of its own the welcome stays (samples, P70, don't count).
  const own = (projects.data ?? []).filter((p) => !p.sample);

  const needsYou = (
    <section className="border border-border bg-panel" data-testid="needs-you" aria-labelledby="needs-you-heading">
      {/* The 390 px fix (P64): the heading keeps its width and the lead's controls wrap under it, never into it. */}
      <PanelHeading id="needs-you-heading" className="flex-wrap gap-y-1 [&>:first-child]:flex-none [&>:last-child]:min-w-0 [&>:last-child]:shrink [&>:last-child]:flex-wrap" end={<ProjectWide orgSlug={org.slug} />}>
        {t("needsYou")}
      </PanelHeading>
      {attention.isError && (
        <div className="px-3 py-3">
          <InlineError error={attention.error} onRetry={() => attention.refetch()} />
        </div>
      )}
      {attention.isPending && <LoadingLines lines={2} className="px-3 py-3" />}
      {attention.data?.length === 0 && <EmptyState>{t("nothingNeedsYou")}</EmptyState>}
      {!!attention.data?.length && (
        <ul className="flex flex-col">
          {attention.data.map((item) => (
            <li key={`${item.kind}-${item.url}`} className="flex min-h-row flex-wrap items-center gap-x-4 gap-y-1 border-b border-divider px-3 py-1 last:border-b-0">
              {/* Review C-50 (WCAG 2.4.9): the row's title is its link, so every link says where it goes. */}
              <Link href={item.url} className="min-w-0 flex-1 text-foreground-strong hover:underline" data-testid="needs-you-item" data-kind={item.kind}>
                {t.has(`attention.${item.kind}`) ? t(`attention.${item.kind}`, (item.params ?? {}) as Record<string, string | number>) : item.title}
              </Link>
              <span className="text-muted-foreground">{item.projectName}</span>
              {item.at && <span className="tabular-nums text-muted-foreground">{relativeTime(item.at)}</span>}
              {/* C-39 (DEC-51): a failed job can be taken off the list; the job and its error stay. */}
              {item.jobId && <DismissJob jobId={item.jobId} orgId={org.id} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  const projectsPanel = (
    <Panel title={t("projects")}>
      <div className="flex flex-col gap-3">
        {projects.isError && <InlineError error={projects.error} onRetry={() => projects.refetch()} />}
        {projects.isPending && <LoadingLines />}
        {projects.data && own.length === 0 && waiting && <NotAddedYet canCreate={canCreate} />}
        {projects.data && own.length === 0 && !waiting && (
          // The empty dashboard: a title, one line and the first actions; no poster since P66.
          <div className="flex flex-col p-3" data-testid="empty-dashboard">
            <div className="flex flex-col gap-4">
              <h3 className="text-[20px] font-semibold text-foreground-strong">{t("emptyTitle")}</h3>
              <p className="prose-text max-w-prose text-muted-foreground">{t("emptyBody")}</p>
              <div className="flex flex-wrap gap-3">
                {canCreate && (
                  <Button render={<Link href={`/${org.slug}/projects/new`} />} nativeButton={false}>
                    {t("createFirst")}
                  </Button>
                )}
                <ExploreSample org={org} />
              </div>
            </div>
          </div>
        )}
        {!!projects.data?.length && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3" data-testid="project-cards">
            {projects.data.map((p) => (
              <ProjectCard key={p.id} org={org.slug} project={p} />
            ))}
          </div>
        )}
      </div>
    </Panel>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>{tn("dashboard")}</PageTitle>
      {/* P64: "New project" is the top bar's primary once the firm has a project; while the empty card shows, its
          "Create your first project" is the one primary (review C-53). The sample sits beside it, in ⋯ when narrow. */}
      <ProjectsActions org={org} canCreate={canCreate && own.length > 0} sample={own.length > 0} />
      {unfinished && (
        <PageNotices>
          <Notice row data-testid="setup-not-finished">
            <span title={ts("notFinished")}>{ts("notFinished")}</span>
          </Notice>
        </PageNotices>
      )}
      {/* DEC-419: "Getting started" once there is a project to follow; before that the empty card leads. */}
      {(projects.data?.length ?? 0) > 0 && <GettingStarted />}
      {/* Plan §6: until the firm has a project of its own, "Start your first project" comes before "Needs you". */}
      {projects.data && own.length === 0 ? (
        <>
          {projectsPanel}
          {needsYou}
        </>
      ) : (
        <>
          {needsYou}
          {projectsPanel}
        </>
      )}
    </div>
  );
}

/**
 * A member with no project yet (review C-32, LEAD-013): who to ask to be added, by name, and the private
 * sample for training. Creating a project is offered after that only when the member may.
 */
function NotAddedYet({ canCreate }: { canCreate: boolean }) {
  const t = useTranslations("projects.dashboard");
  const { org } = useOrg();
  const members = useQuery({
    queryKey: keys.members(org.id),
    queryFn: async () => (await api.GET("/orgs/{orgId}/members", { params: { path: { orgId: org.id } } })).data!,
  });
  // Those who can add someone to any project (owners and admins act as lead everywhere).
  const admins = (members.data ?? []).filter((m) => orgCan(m.role, "seeAllProjects")).map((m) => m.user.name).slice(0, 3);
  return (
    <div className="flex flex-col p-3" data-testid="not-added-yet">
      <div className="flex flex-col gap-4">
        <h3 className="text-[20px] font-semibold text-foreground-strong">{t("notAddedTitle")}</h3>
        <p className="prose-text max-w-prose text-muted-foreground">
          {admins.length ? t("notAddedAsk", { names: admins.join(", "), count: admins.length }) : t("notAddedAskAnyone", { org: org.name })}
        </p>
        <p className="prose-text max-w-prose text-muted-foreground">{t("notAddedSample")}</p>
        <div className="flex flex-wrap gap-3">
          <ExploreSample org={org} />
          {canCreate && (
            <Button variant="outline" render={<Link href={`/${org.slug}/projects/new`} />} nativeButton={false}>
              {t("createFirst")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Review D-30 (LEAD-010): a lead may have "Needs you" list every review waiting and every run needing answers in the
 * projects they lead (a preference, `needsYouProjectWide`), and open the team view.
 */
function ProjectWide({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations("projects.dashboard");
  const client = useQueryClient();
  const me = useMe();
  const save = useUpdatePreferences();
  const leads = useLeadsProjects();
  if (!leads) return null;
  const on = me.data?.preferences?.needsYouProjectWide === true;
  return (
    <>
      <label className="flex min-w-0 items-center gap-2 text-muted-foreground">
        <input
          type="checkbox"
          className="size-3.5 shrink-0 accent-[var(--foreground)]"
          checked={on}
          disabled={save.isPending || !me.data}
          onChange={(e) => save.mutate({ needsYouProjectWide: e.target.checked }, { onSettled: () => client.invalidateQueries({ queryKey: ["attention"] }) })}
          data-testid="needs-you-project-wide"
        />
        {t("projectWide")}
      </label>
      <Link href={`/${orgSlug}/team`} className="shrink-0 text-link hover:underline" data-testid="open-team">
        {t("teamView")}
      </Link>
    </>
  );
}

/** "Dismiss" on a failed job in Needs you (review C-39, DEC-51): `POST /jobs/{jobId}/dismiss`. */
function DismissJob({ jobId, orgId }: { jobId: string; orgId: string }) {
  const t = useTranslations("projects.dashboard");
  const client = useQueryClient();
  const dismiss = useMutation({
    mutationFn: async () => api.POST("/jobs/{jobId}/dismiss", { params: { path: { jobId } } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["attention", orgId] }),
  });
  return (
    <Button variant="ghost" size="sm" onClick={() => dismiss.mutate()} loading={dismiss.isPending} data-testid="needs-you-dismiss">
      {t("dismiss")}
    </Button>
  );
}
