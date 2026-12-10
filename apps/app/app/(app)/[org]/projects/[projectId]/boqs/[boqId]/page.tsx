"use client";

import { use, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBoqFormat } from "@/i18n/boq-format";
import { useBoq, useRuns } from "@/api/hooks/boqs";
import { NotFoundView } from "@/components/errors/not-found-view";
import { BoqHeader } from "@/features/boqs/boq-header";
import { isUnknownVersion } from "@/features/versions/requested-version";
import { BoqPresenceProvider, PresenceAvatars } from "@/features/boqs/presence";
import { WorkspaceSlotsProvider } from "@/features/boqs/workspace-slots";
import { WorkspaceShortcuts } from "@/features/boqs/workspace-shortcuts";
import { useRevisions } from "@/api/hooks/diffs";
import { Sheet } from "@/features/boq-sheet/sheet";
import { FirstRunPlaceholder } from "@/features/boq-sheet/first-run";
import { useOrg } from "@/features/orgs/org-context";
import { useOpenQuestions } from "@/features/questions/use-open-questions";
import { useProjectScope } from "@/features/projects/project-context";
import { extensions } from "@/extensions";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { usePageTitle } from "@/lib/page-title";
import { tabClass } from "@/components/nav-styles";
import { cn } from "@/lib/utils";

/**
 * Every tab but the sheet loads when it is first opened (review E-33, N-87): the workspace's first load carries the
 * sheet only, so the route stays well inside its bundle budget as the other tabs grow.
 */
const loading = () => <LoadingLines />;
const ReviewTab = dynamic(() => import("@/features/versions/review-tab").then((m) => m.ReviewTab), { loading });
const VersionsTab = dynamic(() => import("@/features/versions/versions-tab").then((m) => m.VersionsTab), { loading });
const ExportsTab = dynamic(() => import("@/features/exports/exports-tab").then((m) => m.ExportsTab), { loading });
const SetupTab = dynamic(() => import("@/features/boqs/setup-tab").then((m) => m.SetupTab), { loading });
const ChangesTab = dynamic(() => import("@/features/changes/changes-tab").then((m) => m.ChangesTab), { loading });
const LogTab = dynamic(() => import("@/features/boq-sheet/log-tab").then((m) => m.LogTab), { loading });
const QuestionsTab = dynamic(() => import("@/features/questions/questions-tab").then((m) => m.QuestionsTab), { loading });
const ViewerTab = dynamic(() => import("@/features/viewer/viewer-tab").then((m) => m.ViewerTab), { loading });

const TABS = ["review", "sheet", "questions", "viewer", "changes", "log", "setup", "exports", "versions"] as const;
/** Tabs that show a saved version (`?version=`, F09 §3) or an earlier run (`?run=`, review D-33) opened read-only. */
const VERSION_TABS: readonly Tab[] = ["sheet", "viewer", "log"];
type Tab = (typeof TABS)[number];

/**
 * S12: the BoQ workspace: header, Sheet (FE-009), Questions (FE-010), Viewer (FE-016), Changes
 * (FE-030, S12d; everyone who can view the BoQ, review C-14), Log, Setup and the run history (FE-008).
 */
export default function BoqWorkspacePage({ params }: { params: Promise<{ boqId: string }> }) {
  const { boqId } = use(params);
  const t = useTranslations("boqs");
  const orgScope = useOrg();
  const { org } = orgScope;
  const boqFormat = useBoqFormat();
  const { project, can } = useProjectScope();
  const search = useSearchParams();
  const boq = useBoq(boqId);
  const runs = useRuns(boq.data?.currentRevision.id);
  // P55: the Questions tab shows how many of the working version's questions wait for an answer;
  // orange when some block the BoQ, a quiet outline when all are optional.
  const questionCounts = useOpenQuestions(boq.data?.currentRevision.currentRun?.id);
  const openQuestions = questionCounts.open;
  const revisions = useRevisions(boqId);
  const requested = search.get("tab") as Tab | null;
  // F09 §3: a saved version opened read-only.
  const versionId = search.get("version");
  const viewing = versionId ? revisions.data?.find((r) => r.id === versionId && r.status === "issued") : undefined;
  // Review D-33: an earlier finished run of the working version, opened read-only.
  const runId = search.get("run");
  const workingRun = boq.data?.currentRevision.currentRun?.id;
  const pastRun = !viewing && runId && runId !== workingRun ? runs.data?.find((r) => r.id === runId && (r.status === "complete" || r.status === "needs_input")) : undefined;
  const readOnlyView = !!viewing || !!pastRun;
  const status = boq.data?.currentRevision.status;
  // S12d: the change report is for everyone who can view the BoQ, read-only managers included (review
  // C-14, D120; the API always allowed it). The review screen shows while a version is in review or approved (F09 §4).
  const tabs = TABS.filter((k) => (k !== "review" || status === "in_review" || status === "approved") && (!readOnlyView || VERSION_TABS.includes(k)));
  // Module tabs (`boq.workspaceTabs`, P36) after the core's; not on a saved version opened read-only.
  const moduleTabs = readOnlyView ? [] : extensions("boq.workspaceTabs").filter((m) => !m.visible || m.visible({ ...orgScope, projectPermissions: project.permissions ?? {} }));
  const moduleTab = moduleTabs.find((m) => m.id === requested);
  const tab: Tab | null = moduleTab ? null : requested && (tabs as readonly string[]).includes(requested) ? requested : "sheet";
  const base = `/${org.slug}/projects/${project.id}/boqs/${boqId}`;
  const approval = org.settings?.approvalRequired === true;
  // The end of the tabs row, which the sheet fills with its one-line bar (review C-01).
  const [tabsEnd, setTabsEnd] = useState<HTMLDivElement | null>(null);

  // A failed refetch (the API restarting, TF-183) keeps the page and its unsaved edits on screen; it
  // refetches when the API answers again (the realtime provider). Only a BoQ never loaded is an error.
  usePageTitle(3, boq.data?.name, tab ? t(`tabs.${tab}`) : null, project.name);
  if (boq.isError && !boq.data)
    return (
      <div data-testid="boq-error">
        <InlineError error={boq.error} onRetry={() => boq.refetch()} />
      </div>
    );
  if (!boq.data) return <LoadingLines />;
  // A version the BoQ doesn't have: not found, never the working version in its place (QA BUG-102).
  if (isUnknownVersion(versionId, revisions.data)) return <NotFoundView />;
  const current = viewing ? viewing.currentRun : (pastRun ?? boq.data.currentRevision.currentRun);
  const href = (key: string) => `${base}?${new URLSearchParams({ tab: key, ...(viewing ? { version: viewing.id } : {}), ...(pastRun ? { run: pastRun.id } : {}) }).toString()}`;
  return (
    // F06 §14: everyone with the BoQ open sees who else is in it.
    <BoqPresenceProvider boqId={boqId}>
    <WorkspaceSlotsProvider value={{ tabsEnd }}>
    {/* On the sheet the workspace fills the screen and the grid takes the rest of it (review C-01). */}
    <div className="flex flex-col gap-6 has-[[data-workspace-fill]]:min-h-0 has-[[data-workspace-fill]]:flex-1 has-[[data-workspace-fill]]:gap-2" data-testid="boq-workspace">
      {/* `g s`, `g q` and `?` (review C-04). */}
      <WorkspaceShortcuts hrefOf={href} sheetOpen={tab === "sheet"} />
      <BoqHeader boq={boq.data} runs={runs.data} base={base} canArchive={can("archive")} approval={approval} viewed={viewing ? { version: viewing, run: viewing.currentRun } : pastRun ? { run: pastRun } : undefined} />
      {viewing && (
        <p className="flex flex-wrap items-center gap-x-3 border-l-2 border-foreground pl-3" role="status" data-testid="viewing-version" data-label={viewing.label}>
          <span>{t("versions.viewing", { label: viewing.label, when: viewing.issuedAt ? boqFormat.dateTime(new Date(viewing.issuedAt), { dateStyle: "medium", timeStyle: "short" }) : "", by: viewing.issuedBy?.name ?? "" })}</span>
          <Link href={`${base}?tab=sheet`} className="text-link hover:underline" data-testid="back-to-working">
            {t("versions.backToWorking")}
          </Link>
        </p>
      )}
      {pastRun && (
        <p className="flex flex-wrap items-center gap-x-3 border-l-2 border-foreground pl-3" role="status" data-testid="viewing-run">
          <span>{t("versions.viewingRun", { when: boqFormat.dateTime(new Date(pastRun.createdAt), { dateStyle: "medium", timeStyle: "short" }), by: pastRun.createdBy?.name ?? "" })}</span>
          <Link href={`${base}?tab=sheet`} className="text-link hover:underline" data-testid="back-to-working">
            {t("versions.backToWorking")}
          </Link>
        </p>
      )}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-1 border-b border-border">
      <nav aria-label={t("tabs.label")} className="flex flex-wrap gap-x-6 gap-y-2">
        {tabs.map((key) => (
          <Link
            key={key}
            href={href(key)}
            aria-current={tab === key ? "page" : undefined}
            className={tabClass(tab === key)}
            data-testid={`tab-${key}`}
          >
            {t(`tabs.${key}`)}
            {key === "questions" && !readOnlyView && openQuestions > 0 && (
              <>
                <span aria-hidden className={cn("ml-1.5 inline-grid h-4 min-w-4 place-items-center rounded-[var(--radius)] border px-1 font-bold tracking-normal", questionCounts.blocking > 0 ? "border-attention bg-attention text-on-fill" : "border-muted-foreground text-muted-foreground")} data-testid="open-questions-count">
                  {openQuestions}
                </span>
                <span className="sr-only">{" "}{t("tabs.openCount", { blocking: questionCounts.blocking, optional: openQuestions - questionCounts.blocking })}</span>
              </>
            )}
          </Link>
        ))}
        {moduleTabs.map((m) => (
          <Link
            key={m.id}
            href={href(m.id)}
            aria-current={moduleTab === m ? "page" : undefined}
            className={tabClass(moduleTab === m)}
            data-testid={`tab-${m.id}`}
          >
            <m.Label />
          </Link>
        ))}
      </nav>
        <div className="ml-auto flex min-w-0 items-center gap-3 pb-1.5">
          <div ref={setTabsEnd} className="flex min-w-0 items-center gap-3 empty:hidden" data-testid="workspace-tabs-end" />
          <PresenceAvatars />
        </div>
      </div>
      {moduleTab && <moduleTab.Panel boqId={boqId} projectId={project.id} runId={current?.id ?? null} />}
      {tab === "review" && <ReviewTab boq={boq.data} runs={runs.data} base={base} />}
      {tab === "sheet" &&
        (current ? (
          <Sheet key={`${current.id}|${viewing?.id ?? ""}`} run={current} boq={boq.data} readOnly={readOnlyView} asRun={!!pastRun} {...(viewing ? { frozen: { overrides: viewing.frozen?.adjustments?.overrides ?? [], manualItems: viewing.frozen?.adjustments?.manualItems ?? [] } } : {})} />
        ) : (
          // No finished run yet: the first run's skeleton while it works, else what to do (review C-05).
          <FirstRunPlaceholder boq={boq.data} runs={runs.data} />
        ))}
      {tab === "viewer" && (
        <ViewerTab run={current} boq={boq.data} base={base} asRun={!!pastRun} {...(viewing ? { frozen: { overrides: viewing.frozen?.adjustments?.overrides ?? [], manualItems: viewing.frozen?.adjustments?.manualItems ?? [] } } : {})} />
      )}
      {tab === "changes" && <ChangesTab boq={boq.data} runs={runs.data} base={base} />}
      {tab === "log" && <LogTab key={current?.id ?? "none"} run={current} />}
      {tab === "questions" && <QuestionsTab boq={boq.data} />}
      {tab === "setup" && <SetupTab boq={boq.data} orgId={org.id} />}
      {tab === "exports" && <ExportsTab boq={boq.data} />}
      {tab === "versions" && <VersionsTab boq={boq.data} runs={runs.data} base={base} canCompare={tabs.includes("changes")} />}
    </div>
    </WorkspaceSlotsProvider>
    </BoqPresenceProvider>
  );
}
