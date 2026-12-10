"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { AuditEvent } from "@/api/hooks/audit";
import { useProjectAudit } from "@/api/hooks/projects";
import { InlineError } from "@/components/errors/inline-error";
import { VirtualRows } from "@/components/virtual-rows";
import { useOrgScope } from "@/features/orgs/org-context";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { Tooltip } from "@/components/ui/tooltip";
import { EmptyState } from "@/components/ui/panel";

/**
 * A question's subject from its id (review C-51): "name:material:Beton" → "Beton";
 * "contradiction:thickness:IfcWall:Party Wall" → "Party Wall — thickness"; otherwise its last part.
 */
export function questionSubject(id: string): string {
  const parts = id.split(":");
  if (parts[0] === "name" && parts.length >= 3) return parts.slice(2).join(":");
  if (parts[0] === "contradiction" && parts.length >= 4) return `${parts.slice(3).join(":")} — ${parts[1]}`;
  return parts.length > 1 ? parts.slice(parts[0] === "unmatched" ? 2 : 1).join(":") || id : id;
}

/**
 * What an activity or audit row is about (review C-51): its name, quoted, as a link to its page when it has one
 * (`path` is under the org). A decision is named by its question's subject.
 */
export function ActivitySubject({ subject, entityType }: { subject: NonNullable<AuditEvent["subject"]>; entityType: string }) {
  const t = useTranslations("projects.activity");
  const org = useOrgScope()?.org.slug;
  const name = t("subject", { name: entityType === "decision" ? questionSubject(subject.name) : subject.name });
  return subject.path && org ? (
    <Link href={`/${org}/${subject.path}`} className="text-link underline underline-offset-2 [overflow-wrap:anywhere]" data-testid="activity-subject">
      {name}
    </Link>
  ) : (
    <span className="[overflow-wrap:anywhere]" data-testid="activity-subject">
      {name}
    </span>
  );
}

/** The project's audit log, newest first (S18). An action without a label reads "Another change". */
export function ActivityList({ projectId, limit }: { projectId: string; limit?: number }) {
  const t = useTranslations("projects.activity");
  const format = useFormatter();
  const relativeTime = useRelativeTime();
  const audit = useProjectAudit(projectId);
  if (audit.isError) {
    return (
      <div className="px-3 py-3">
        <InlineError error={audit.error} onRetry={() => audit.refetch()} />
      </div>
    );
  }
  // Audit codes contain dots (`project.created`); catalogue keys can't, so they use underscores.
  const actionText = (action: string) => {
    const key = `actions.${action.replaceAll(".", "_")}`;
    return t.has(key) ? t(key) : t("unknownAction");
  };
  const items = (audit.data?.items ?? []).slice(0, limit);
  if (audit.data && items.length === 0) return <EmptyState>{t("empty")}</EmptyState>;
  const row = (e: (typeof items)[number]) => (
        // BUG-096: below `sm` the time and the actor share a line and the action takes the next one whole; from
        // `sm` up it is one line of three columns.
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-divider px-3 py-1.5 sm:flex-nowrap" data-testid="activity-row">
          {/* Review C-51: relative, with the exact time on hover and focus; never wrapped. */}
          <Tooltip content={format.dateTime(new Date(e.at), { dateStyle: "medium", timeStyle: "short" })}>
            <time dateTime={e.at} className="w-32 shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
              {relativeTime(e.at)}
            </time>
          </Tooltip>
          <span className="min-w-0 flex-1 truncate sm:w-40 sm:flex-none" data-testid="activity-actor">
            {e.actor?.name ?? t("system")}
          </span>
          <span className="min-w-0 basis-full sm:flex-1 sm:basis-0" data-testid="activity-action">
            {actionText(e.action)}
            {e.subject && (
              <>
                {" "}
                <ActivitySubject subject={e.subject} entityType={e.entityType} />
              </>
            )}
          </span>
        </div>
  );
  // Review C-57: the Activity page's full list is virtual; the overview's ten stay a plain list.
  if (!limit) return <VirtualRows testId="activity-list" items={items} rowKey={(e) => e.id} renderRow={row} estimate={40} />;
  return (
    <ul className="flex flex-col [&>li:last-child>div]:border-b-0" data-testid="activity-list">
      {items.map((e) => (
        <li key={e.id}>{row(e)}</li>
      ))}
    </ul>
  );
}
