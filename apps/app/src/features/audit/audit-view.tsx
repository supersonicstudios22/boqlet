"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { auditCsv, useAuditActors, useAuditPages, type AuditFilters, type AuditScope } from "@/api/hooks/audit";
import { saveFile } from "@/api/hooks/exports";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { VirtualRows } from "@/components/virtual-rows";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { ActivitySubject } from "@/features/projects/activity-list";
import { FIELD_LABELS, VALUE_LABELS, fieldChanges } from "./audit-changes";

/**
 * Actions the filter offers: the ones Java writes (F09 "Audit log"; `audit-actions.test.ts` checks them
 * against Java's sources, TF-127). Platform-admin actions are left out of the filter.
 */
export const AUDIT_ACTIONS = [
  "org.created", "org.updated", "org.setup_done", "org.data_export_started", "org.data_export_downloaded", "user.deleted", "user.mfa_enabled", "user.mfa_recovery_codes_regenerated", "user.mfa_disabled",
  "member.invited", "member.invitation_resent", "member.invitation_revoked", "member.invitation_expired", "member.joined", "member.role_changed", "member.removed", "session.replaced", "session.expired",
  "project.created", "project.updated", "project.archived", "project.restored", "project.member_added", "project.member_role_changed", "project.member_removed",
  "model.created", "model.updated", "model.archived", "model_version.created", "model_version.queued", "model_version.ready", "model_version.failed", "model_version.deleted", "model_version.updated", "model_version.archived", "model_version.unarchived",
  "boq.created", "boq.updated", "boq.archived", "boq.restored", "boq.confirmed", "boq.reopened",
  "revision.inputs_updated", "revision.submitted", "revision.changes_requested", "revision.approved", "revision.review_withdrawn", "version.saved",
  "run.created", "run.completed", "decision.set", "decision.cleared", "decision.promoted", "decision.proposed", "decision.proposal_accepted", "decision.proposal_declined",
  "line.edited", "line.restored", "edits.imported", "manual_line.added", "manual_line.updated", "manual_line.removed",
  "export.created", "export.downloaded", "share_link.created", "share_link.updated", "share_link.revoked",
  "preset.created", "preset.updated", "preset.submitted", "preset.approved", "preset.changes_requested", "preset.submission_withdrawn", "preset.published", "preset.draft_discarded", "preset.draft_rebased", "preset.default_set", "preset.default_cleared", "preset.archived",
] as const;

export const AUDIT_ENTITIES = ["org", "user", "project", "model", "modelVersion", "boq", "revision", "run", "decision", "decision_proposal", "export", "preset", "org_data_export"] as const;

/** `yyyy-mm-dd` (a date input) → the start or the end of that day, as an ISO date-time. */
const dayBound = (day: string, end: boolean) => (day ? new Date(`${day}T${end ? "23:59:59.999" : "00:00:00.000"}`).toISOString() : undefined);

/**
 * The audit log (F09 "Audit log"): S18 for a project (leads and approvers), S25 for the org (owner,
 * admin). Filters by actor, action, entity and date; 100 events a page; the same filters as CSV.
 */
export function AuditView({ scope, fileName, projectHref }: { scope: AuditScope; fileName: string; projectHref?: (projectId: string) => string }) {
  const t = useTranslations("audit");
  const ta = useTranslations("projects.activity");
  const changeText = useChangeText();
  const format = useFormatter();
  const [actorId, setActorId] = useState("");
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const filters: AuditFilters = useMemo(
    () => ({ actorId, action, entityType, from: dayBound(fromDay, false), to: dayBound(toDay, true) }),
    [actorId, action, entityType, fromDay, toDay],
  );
  const pages = useAuditPages(scope, filters);
  const actors = useAuditActors(scope);
  const csv = useMutation({ mutationFn: async () => saveFile(await auditCsv(scope, filters), fileName), onError: () => {} });
  const items = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const grid = scope.kind === "org" ? ORG_GRID : PROJECT_GRID;
  const actionText = (a: string) => {
    const key = `actions.${a.replaceAll(".", "_")}`;
    // An action this build has no label for reads "Another change" (the code in its title), never the raw code.
    return ta.has(key) ? ta(key) : ta("unknownAction");
  };
  const entityText = (e: string) => (t.has(`entities.${e}`) ? t(`entities.${e}`) : e);
  const any = actorId || action || entityType || fromDay || toDay;

  return (
    <div className="flex flex-col gap-4" data-testid="audit-view">
      {/* A filter is never wider than the page (BUG-096): the action list has long entries. One toolbar row (P64), wrapping when narrow. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex max-w-full min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-muted-foreground">{t("actor")}</span>
          <NativeSelect className="max-w-full" value={actorId} onChange={(e) => setActorId(e.target.value)} data-testid="audit-actor">
            <option value="">{t("anyone")}</option>
            {(actors.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex max-w-full min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-muted-foreground">{t("action")}</span>
          <NativeSelect className="max-w-full" value={action} onChange={(e) => setAction(e.target.value)} data-testid="audit-action">
            <option value="">{t("anyAction")}</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {actionText(a)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex max-w-full min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-muted-foreground">{t("entity")}</span>
          <NativeSelect className="max-w-full" value={entityType} onChange={(e) => setEntityType(e.target.value)} data-testid="audit-entity">
            <option value="">{t("anyEntity")}</option>
            {AUDIT_ENTITIES.map((e) => (
              <option key={e} value={e}>
                {entityText(e)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex max-w-full min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-muted-foreground">{t("from")}</span>
          <Input type="date" value={fromDay} onChange={(e) => setFromDay(e.target.value)} className="w-40" data-testid="audit-from" />
        </label>
        <label className="flex max-w-full min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-muted-foreground">{t("to")}</span>
          <Input type="date" value={toDay} onChange={(e) => setToDay(e.target.value)} className="w-40" data-testid="audit-to" />
        </label>
        {any && (
          <Button
            variant="ghost"
            onClick={() => {
              setActorId("");
              setAction("");
              setEntityType("");
              setFromDay("");
              setToDay("");
            }}
          >
            {t("clear")}
          </Button>
        )}
        <Button variant="outline" className="ml-auto" onClick={() => csv.mutate()} disabled={csv.isPending} data-testid="audit-csv">
          <Download aria-hidden />
          {t("csv")}
        </Button>
      </div>
      {(pages.error ?? csv.error) ? <InlineError error={pages.error ?? csv.error} onRetry={pages.error ? () => pages.refetch() : undefined} /> : null}
      {pages.isPending && <LoadingLines />}
      {pages.data && items.length === 0 && <p className="text-muted-foreground">{any ? t("noneFiltered") : ta("empty")}</p>}
      {/* Review C-57: a virtual list as tall as the window, with a sticky header; more pages load as you scroll. */}
      {items.length > 0 && (
        <VirtualRows
          testId="audit-table"
          items={items}
          rowKey={(e) => e.id}
          hasMore={pages.hasNextPage}
          loadingMore={pages.isFetchingNextPage}
          onMore={() => void pages.fetchNextPage()}
          header={
            <div className={cn(grid, "py-1 font-medium text-muted-foreground max-sm:sr-only")}>
              <span role="columnheader">{t("when")}</span>
              <span role="columnheader">{t("actor")}</span>
              <span role="columnheader">{t("action")}</span>
              <span role="columnheader">{t("entity")}</span>
              {scope.kind === "org" && <span role="columnheader">{t("project")}</span>}
              <span role="columnheader">{t("details")}</span>
            </div>
          }
          renderRow={(e) => (
            <div className={cn(grid, "border-b border-divider py-1.5")} data-testid="audit-row" data-action={e.action}>
              <span role="cell" className="font-mono text-data whitespace-nowrap text-muted-foreground">{format.dateTime(new Date(e.at), { dateStyle: "medium", timeStyle: "short" })}</span>
              <span role="cell" className="truncate max-sm:min-w-0 max-sm:flex-1">
                {e.actor?.name ?? ta("system")}
              </span>
              <span role="cell" className="max-sm:basis-full">
                {actionText(e.action)}
              </span>
              {/* Review C-51 (G-019): the subject by name, linked to its page, after its kind; a long name wraps (rows are measured). */}
              <span role="cell" className="min-w-0 break-words max-sm:basis-full" data-testid="audit-on">
                <span className="text-muted-foreground">{entityText(e.entityType)}</span>
                {e.subject && (
                  <>
                    {" "}
                    <ActivitySubject subject={e.subject} entityType={e.entityType} />
                  </>
                )}
              </span>
              {scope.kind === "org" && (
                <span role="cell">
                  {e.projectId && projectHref ? (
                    <Link href={projectHref(e.projectId)} className="text-link hover:underline">
                      {t("open")}
                    </Link>
                  ) : null}
                </span>
              )}
              {/* The truncated change's full text on hover; the cell's own text is the same for a screen reader. */}
              <Tooltip content={e.action === "org.updated" ? changeText(e.data) : undefined}>
                <span role="cell" className="truncate text-muted-foreground max-sm:basis-full max-sm:empty:hidden" data-testid="audit-details">
                  {e.action === "org.updated" ? changeText(e.data) : details(e.data)}
                </span>
              </Tooltip>
            </div>
          )}
        />
      )}
    </div>
  );
}

// "On" names the subject too (G-019), so it takes a share of the width instead of a fixed 7rem.
// Below `sm` the columns don't fit a phone (BUG-096): a row is the time and the actor on a line, then the action,
// what it was on and the details each on a line of their own; the header stays for a screen reader only.
const ROW = "flex flex-wrap gap-x-3 gap-y-0.5 px-1 sm:grid sm:gap-3";
const ORG_GRID = `${ROW} sm:grid-cols-[10rem_8rem_minmax(0,1fr)_minmax(0,1fr)_4rem_minmax(0,1fr)]`;
const PROJECT_GRID = `${ROW} sm:grid-cols-[10rem_8rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]`;

/** A short line from an event's data: its values, in order (names, labels, reasons), and line edits' quantities. */
function details(data: Record<string, unknown> | undefined) {
  return Object.entries(data ?? {})
    .flatMap(([key, v]) => (key === "changes" && Array.isArray(v) ? v.slice(0, 3).map(quantityChange) : [v]))
    // Ids say nothing to a person (TF-127).
    .filter((v) => typeof v === "number" || (typeof v === "string" && v !== "" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)))
    .join(" · ");
}

/**
 * What an org update changed, in words (review D-25, QA BUG-058): "Share only saved versions: Off → On", with the
 * settings page's labels; a setting that is a record of its own (the preset policy) is only named.
 */
function useChangeText() {
  const t = useTranslations("audit");
  const ts = useTranslations("settings.general");
  return (data: Record<string, unknown> | undefined) => {
    const value = (field: string, v: unknown) => {
      if (v === null || v === undefined || v === "") return t("values.notSet");
      if (typeof v === "boolean") return t(v ? "values.on" : "values.off");
      const label = VALUE_LABELS[field]?.[String(v)];
      if (label) return ts(label);
      // A separator is a character that may not show (a space): quoted.
      return field.startsWith("numberFormat.") ? JSON.stringify(v) : String(v);
    };
    return fieldChanges(data)
      .map(({ field, before, after }) => {
        const label = FIELD_LABELS[field] ? ts(FIELD_LABELS[field]) : field;
        const record = [before, after].some((v) => !!v && typeof v === "object");
        return record ? t("changedField", { field: label }) : t("change", { field: label, before: value(field, before), after: value(field, after) });
      })
      .join(" · ");
  };
}

/** Review D-25: a line edit's quantity before and after (the computed one where no edit was or is). */
function quantityChange(change: unknown): string {
  const c = (change ?? {}) as { before?: unknown; after?: unknown; computed?: unknown };
  const quantity = (edit: unknown) => (edit && typeof edit === "object" && "quantity" in edit ? (edit as { quantity: unknown }).quantity : undefined);
  const before = quantity(c.before) ?? c.computed;
  const after = c.after === null ? c.computed : quantity(c.after);
  if (after === undefined || after === before) return "";
  return `${before ?? "–"} → ${after ?? "–"}`;
}
