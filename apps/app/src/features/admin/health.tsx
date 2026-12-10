"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useAdminHealth } from "@/api/hooks/admin";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { PageTitle } from "@/components/shell/page-chrome";
import { EmptyState, KeyValue, KeyValueList, Panel } from "@/components/ui/panel";

/** S36 health (F19 §7): failed jobs per day, job durations, billing webhook failures, email bounces. */
export function AdminHealthView() {
  const t = useTranslations("admin.health");
  const health = useAdminHealth();
  return (
    <>
      <PageTitle>{t("title")}</PageTitle>
      {health.isError ? <InlineError error={health.error} onRetry={() => health.refetch()} /> : !health.data ? <LoadingLines /> : <HealthFigures h={health.data} />}
    </>
  );
}

/** P64: the figures as one key/value panel, each list as a panel of its own. */
function HealthFigures({ h }: { h: NonNullable<ReturnType<typeof useAdminHealth>["data"]> }) {
  const t = useTranslations("admin.health");
  const format = useFormatter();
  const ms = (v: number | undefined) => (v === undefined ? "—" : v >= 1000 ? t("s", { n: format.number(v / 1000, { maximumFractionDigits: 1 }) }) : t("ms", { n: format.number(Math.round(v)) }));
  // A figure the API doesn't send isn't measured yet: say so, never "0" (TF-154).
  const tracked = (v: number | null | undefined) => (typeof v === "number" ? format.number(v) : t("notTracked"));
  const durations = Object.entries(h.jobDurationsMs ?? {});
  return (
    <div className="flex max-w-3xl flex-col gap-4" data-testid="admin-health">
      <Panel flush>
        <KeyValueList>
          <KeyValue label={t("billingWebhookFailures")} mono>
            <span data-testid="health-webhook-failures">{tracked(h.billingWebhookFailures)}</span>
          </KeyValue>
          <KeyValue label={t("deniedAccess")} mono>
            <span data-testid="health-denied-access">{tracked(h.deniedAccess24h)}</span>
          </KeyValue>
          <KeyValue label={t("emailBounces")} mono className="border-b-0">
            <span data-testid="health-email-bounces">{tracked(h.emailBounces)}</span>
          </KeyValue>
        </KeyValueList>
      </Panel>
      <Panel title={t("failedJobs")} flush>
        {(h.failedJobsPerDay ?? []).length === 0 ? (
          <EmptyState>{t("noFailures")}</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("date")}</TableHead>
                <TableHead className="text-right">{t("count")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(h.failedJobsPerDay ?? []).map((d) => (
                <TableRow key={d.date}>
                  <TableCell>{d.date ? format.dateTime(new Date(`${d.date}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" }) : ""}</TableCell>
                  <TableCell className="data text-right">{format.number(d.count ?? 0)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
      <Panel title={t("durations")} flush>
        {durations.length === 0 ? (
          <EmptyState>{t("noJobs")}</EmptyState>
        ) : (
          <Table data-testid="health-durations">
            <TableHeader>
              <TableRow>
                <TableHead>{t("type")}</TableHead>
                <TableHead className="text-right">{t("p50")}</TableHead>
                <TableHead className="text-right">{t("p95")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {durations.map(([type, d]) => (
                <TableRow key={type}>
                  <TableCell className="data">{type}</TableCell>
                  <TableCell className="data text-right">{ms(d.p50)}</TableCell>
                  <TableCell className="data text-right">{ms(d.p95)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
      {/* Review D-57: the ops dashboards named in the platform settings; the link to edit them at the panel's heading. */}
      <Panel
        title={t("opsLinks")}
        end={
          <Link className="text-link hover:underline" href="/admin/settings#ops-links">
            {t("opsLinksSettings")}
          </Link>
        }
        data-testid="health-ops-links"
      >
        {(h.opsLinks ?? []).length === 0 ? (
          <p className="text-muted-foreground">{t("noOpsLinks")}</p>
        ) : (
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {(h.opsLinks ?? []).map((link, i) => (
              <li key={i}>
                <a className="text-link underline" href={link.url} target="_blank" rel="noopener noreferrer" data-testid="health-ops-link">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
