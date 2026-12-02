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
    <Link href={`/${org}/${subject.path}`} className="text-link underline underline-offset-2" data-testid="activity-subject">
      {name}
    </Link>
  ) : (
    <span data-testid="activity-subject">{name}</span>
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
      <InlineError error={audit.error} onRetry={() => audit.refetch()} />
    );
  }
  // Audit codes contain dots (`project.created`); catalogue keys can't, so they use underscores.
  const actionText = (action: string) => {
    const key = `actions.${action.replaceAll(".", "_")}`;
    return t.has(key) ? t(key) : t("unknownAction");
  };
  const items = (audit.data?.items ?? []).slice(0, limit);
  if (audit.data && items.length === 0) return <p className="text-muted-foreground">{t("empty")}</p>;
  const row = (e: (typeof items)[number]) => (
        <div className="flex items-baseline gap-4 border-b border-border py-2" data-testid="activity-row">
          {/* Review C-51: relative, with the exact time on hover and focus; never wrapped. */}
          <Tooltip content={format.dateTime(new Date(e.at), { dateStyle: "medium", timeStyle: "short" })}>
            <time dateTime={e.at} className="w-32 shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
              {relativeTime(e.at)}
            </time>
          </Tooltip>
          <span className="w-40 shrink-0 truncate">{e.actor?.name ?? t("system")}</span>
          <span className="min-w-0 flex-1">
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
    <ul className="flex flex-col" data-testid="activity-list">
      {items.map((e) => (
        <li key={e.id}>{row(e)}</li>
      ))}
    </ul>
  );
}
