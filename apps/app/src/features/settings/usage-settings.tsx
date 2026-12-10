"use client";

import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { usageCsv, useEntitlements, useUsage } from "@/api/hooks/billing";
import { saveFile } from "@/api/hooks/exports";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";
import { EmptyState, Panel } from "@/components/ui/panel";
import { PageActions } from "@/components/shell/page-chrome";

type Usage = Schemas["UsageResponse"];

/**
 * S24 (owner, admin): a month's processing minutes by project, by kind and by member, the last 12 months,
 * seats and active projects, and the month per member as CSV (F14; review D-22).
 */
export function UsageSettings() {
  const t = useTranslations("settings.usage");
  const format = useFormatter();
  const { org, can } = useOrg();
  const [month, setMonth] = useState<string | undefined>(undefined);
  const usage = useUsage(org.id, month);
  const entitlements = useEntitlements(org.id);
  const months = useMemo(() => lastMonths(12, new Date()), []);
  const csv = useMutation({
    mutationFn: async (m: string) => saveFile(await usageCsv(org.id, m), `usage-${m}.csv`),
    onError: () => {},
  });
  if (!can("seeUsage")) return <p className="text-muted-foreground">{t("notAllowed")}</p>;
  if (usage.isError) return <InlineError error={usage.error} onRetry={() => usage.refetch()} />;
  if (!usage.data) return <LoadingLines />;
  const u = usage.data;
  const ent = entitlements.data?.usage;
  const mins = (v: number) => minutesText(v, (n) => format.number(n, { maximumFractionDigits: 1 }), t);
  const monthName = (m: string, style: "long" | "short" = "long") =>
    format.dateTime(new Date(`${m}-01T00:00:00Z`), { month: style, year: style === "long" ? "numeric" : undefined, timeZone: "UTC" });
  const options = months.includes(u.month) ? months : [u.month, ...months];
  return (
    <div className="flex max-w-3xl flex-col gap-4" data-testid="usage-settings" data-month={u.month}>
      {/* P64: the month is a filter of the page (a toolbar row); the CSV an action in the top bar. */}
      <PageActions>
        <Button variant="outline" onClick={() => csv.mutate(u.month)} disabled={csv.isPending} data-testid="usage-csv">
          {t("csv")}
        </Button>
      </PageActions>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="usage-month" className="text-muted-foreground">
          {t("month")}
        </label>
        <NativeSelect id="usage-month" value={u.month} onChange={(e) => setMonth(e.target.value)} data-testid="usage-month">
          {options.map((m) => (
            <option key={m} value={m}>
              {monthName(m)}
            </option>
          ))}
        </NativeSelect>
        {csv.isError && <p role="alert" className="text-error">{t("csvFailed")}</p>}
      </div>
      <Panel bodyClassName="flex flex-col gap-2">
        <dl className="flex flex-wrap gap-x-10 gap-y-2">
          <Figure label={t("processing", { month: monthName(u.month) })} value={mins(u.processingMinutes)} testId="usage-minutes" />
          {ent?.seats !== undefined && <Figure label={t("seats")} value={format.number(ent.seats)} testId="usage-seats" />}
          {ent?.activeProjects !== undefined && <Figure label={t("activeProjects")} value={format.number(ent.activeProjects)} testId="usage-projects" />}
        </dl>
        <p className="max-w-2xl text-muted-foreground">{t("minutesMeaning")}</p>
      </Panel>
      {u.history && u.history.length > 0 && (
        <History history={u.history} selected={u.month} label={(m) => monthName(m, "short")} longLabel={monthName} minutes={mins} onSelect={setMonth} />
      )}
      <Panel title={t("byMember")} flush>
        <Members rows={u.byMember ?? []} minutes={mins} />
      </Panel>
      <Panel title={t("byProject")} flush>
        {u.byProject.length === 0 ? (
          <EmptyState>{t("none")}</EmptyState>
        ) : (
          <Table data-testid="usage-by-project">
            <TableHeader>
              <TableRow>
                <TableHead>{t("project")}</TableHead>
                <TableHead className="text-right">{t("time")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {u.byProject.map((p) => (
                <TableRow key={p.projectId}>
                  <TableCell>{p.projectName}</TableCell>
                  <TableCell className="text-right font-mono text-data">{mins(p.minutes ?? 0)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
      <Panel title={t("byKind")}>
        <dl className="flex flex-wrap gap-x-10 gap-y-2" data-testid="usage-by-kind">
          {Object.entries(u.byKind).map(([kind, v]) => (
            <Figure key={kind} label={t.has(`kinds.${kind}`) ? t(`kinds.${kind}`) : kind} value={mins(v)} />
          ))}
        </dl>
      </Panel>
    </div>
  );
}

/** The `n` months up to the one `now` is in (UTC), newest first, as YYYY-MM (review D-22's month picker). */
export function lastMonths(n: number, now: Date): string[] {
  const result: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    result.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return result;
}

/**
 * Minutes to one decimal, the same for the total, each project and each kind; an amount under 0.1 says
 * "under 0.1 min", never 0 or a rounded-up 0.1 that the parts don't add up to (TF-120).
 */
export function minutesText(v: number, number: (n: number) => string, t: (key: "minutes" | "minutesUnder", values: { n: string }) => string): string {
  if (v > 0 && v < 0.1) return t("minutesUnder", { n: number(0.1) });
  return t("minutes", { n: number(Math.round(v * 10) / 10) });
}

/**
 * The last 12 months' processing as bars (one series, so no legend; the heading names it). Each bar is a button
 * that opens its month and says its value; the chosen month is marked by its label too, not by colour alone.
 */
function History({ history, selected, label, longLabel, minutes, onSelect }: {
  history: NonNullable<Usage["history"]>;
  selected: string;
  label: (m: string) => string;
  longLabel: (m: string) => string;
  minutes: (v: number) => string;
  onSelect: (m: string) => void;
}) {
  const t = useTranslations("settings.usage");
  const max = Math.max(...history.map((h) => h.minutes), 0);
  return (
    <Panel title={t("history")} bodyClassName="flex flex-col gap-1 px-3 py-3" data-testid="usage-history">
      <ol className="grid h-40 grid-cols-12 items-end gap-0.5 border-b border-border">
        {history.map((h) => {
          const current = h.month === selected;
          const text = t("historyBar", { month: longLabel(h.month), minutes: minutes(h.minutes) });
          return (
            <li key={h.month} className="flex h-full flex-col justify-end">
              <Tooltip content={text}>
              <button
                type="button"
                className="group flex h-full w-full flex-col justify-end outline-offset-2"
                onClick={() => onSelect(h.month)}
                aria-label={text}
                aria-current={current ? "date" : undefined}
                data-testid="usage-history-bar"
                data-month={h.month}
                data-minutes={h.minutes}
              >
                <span
                  className={cn("block w-full rounded-t-[2px] bg-[var(--link)] group-hover:opacity-80", !current && "opacity-60")}
                  style={{ height: max > 0 ? `${Math.max((h.minutes / max) * 100, h.minutes > 0 ? 2 : 0)}%` : 0 }}
                />
              </button>
              </Tooltip>
            </li>
          );
        })}
      </ol>
      <ol className="grid grid-cols-12 gap-0.5 text-center text-xs text-muted-foreground" aria-hidden>
        {history.map((h) => (
          <li key={h.month} className={cn("truncate", h.month === selected && "font-semibold text-foreground")}>
            {label(h.month)}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Members({ rows, minutes }: { rows: NonNullable<Usage["byMember"]>; minutes: (v: number) => string }) {
  const t = useTranslations("settings.usage");
  const format = useFormatter();
  return (
    <Table data-testid="usage-by-member">
      <TableHeader>
        <TableRow>
          <TableHead>{t("member")}</TableHead>
          <TableHead className="text-right">{t("time")}</TableHead>
          <TableHead className="text-right">{t("runs")}</TableHead>
          <TableHead className="text-right">{t("edits")}</TableHead>
          <TableHead className="text-right">{t("savedVersions")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.userId} data-testid="usage-member" data-user={r.userId}>
            <TableCell>
              {r.name}
              {r.member === false && <span className="text-muted-foreground"> · {t("formerMember")}</span>}
            </TableCell>
            <TableCell className="text-right font-mono text-data">{minutes(r.minutes)}</TableCell>
            <TableCell className="text-right font-mono text-data">{format.number(r.runs)}</TableCell>
            <TableCell className="text-right font-mono text-data">{format.number(r.edits)}</TableCell>
            <TableCell className="text-right font-mono text-data">{format.number(r.savedVersions)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Figure({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex flex-col" data-testid={testId}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-mono text-[15px] font-medium text-foreground-strong">{value}</dd>
    </div>
  );
}
