"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useAdminFunnel, useAdminMeasures, type AdminFunnel, type AdminFunnelStep } from "@/api/hooks/admin";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PeriodSelect, usePeriod } from "./period-select";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { PageTitle } from "@/components/shell/page-chrome";
import { Panel } from "@/components/ui/panel";

/** Steps where a list of organisations makes sense (an org exists from "Organisation created" on). */
const LISTABLE: AdminFunnelStep[] = ["setup_done", "first_model_ready", "first_boq", "first_saved_version", "first_export_or_share"];

/**
 * A duration in words from minutes (review D-23): minutes under an hour, hours under two days, then days, so a step
 * taken within the hour never reads "0 h".
 */
export function durationKey(minutes: number): { key: "minutes" | "hours" | "days"; n: number } {
  if (minutes < 60) return { key: "minutes", n: minutes };
  if (minutes < 48 * 60) return { key: "hours", n: minutes / 60 };
  return { key: "days", n: minutes / (24 * 60) };
}

/** S36 funnel (F19 §2): count, conversion and median time per step; cohorts by sign-up week; the pilot measures (D-23). */
export function AdminFunnelView() {
  const t = useTranslations("admin.funnel");
  const format = useFormatter();
  const period = usePeriod();
  const funnel = useAdminFunnel(period.period);
  const duration = (m: number | null | undefined) => {
    if (m === null || m === undefined) return "—";
    const { key, n } = durationKey(m);
    return t(key, { n: format.number(n, { maximumFractionDigits: 1 }) });
  };
  const steps = funnel.data?.steps ?? [];
  return (
    // P64: the title in the top bar; the period is a filter, so it stays in the page as its toolbar row.
    <div className="flex flex-col gap-4" data-testid="admin-funnel">
      <PageTitle>{t("title")}</PageTitle>
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>
      <PeriodSelect state={period} />
      {funnel.isError && <InlineError error={funnel.error} onRetry={() => funnel.refetch()} />}
      {!funnel.data && !funnel.isError && <LoadingLines />}
      {funnel.data && (
        <>
          <Panel flush>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("step")}</TableHead>
                <TableHead className="text-right">{t("count")}</TableHead>
                <TableHead className="text-right">{t("conversion")}</TableHead>
                <TableHead className="text-right">{t("median")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {steps.map((s) => (
                <TableRow key={s.step} data-testid={`funnel-${s.step}`}>
                  <TableCell>{t(`steps.${s.step}`)}</TableCell>
                  <TableCell className="data text-right" data-testid={`funnel-${s.step}-count`}>
                    {format.number(s.orgs)}
                  </TableCell>
                  <TableCell className="data text-right">{s.conversionPct === undefined ? "—" : format.number(s.conversionPct / 100, { style: "percent", maximumFractionDigits: 1 })}</TableCell>
                  <TableCell className="data text-right">{duration(s.medianMinutesFromPrevious ?? (s.medianHoursFromPrevious == null ? null : s.medianHoursFromPrevious * 60))}</TableCell>
                  <TableCell className="text-right">
                    {LISTABLE.includes(s.step) && (
                      <Link href={`/admin/orgs?stuckAt=${s.step}`} className="text-link underline-offset-4 hover:underline" data-testid={`funnel-${s.step}-stuck`}>
                        {t("stuck")}
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </Panel>
          {(funnel.data.cohorts ?? []).length > 0 && (
            <Panel title={t("cohorts")} flush>
              <Table data-testid="funnel-cohorts">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("week")}</TableHead>
                    {steps.map((s) => (
                      <TableHead key={s.step} className="text-right">
                        {t(`steps.${s.step}`)}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(funnel.data.cohorts ?? []).map((c) => (
                    <TableRow key={c.week}>
                      <TableCell className="data">{c.week}</TableCell>
                      {(c.counts ?? []).map((n, i) => (
                        <TableCell key={i} className="data text-right">
                          {format.number(n)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Panel>
          )}
          {(funnel.data.signUpSources ?? []).length > 0 && <SignUpSources sources={funnel.data.signUpSources ?? []} />}
        </>
      )}
      <Measures period={period.period} duration={duration} />
    </div>
  );
}

/** Where the period's sign-ups came from (their sign-up page's utm_source, else ref; no cookies). */
function SignUpSources({ sources }: { sources: NonNullable<AdminFunnel["signUpSources"]> }) {
  const t = useTranslations("admin.funnel.sources");
  const format = useFormatter();
  return (
    <Panel title={t("title")} flush data-testid="funnel-sources">
      <p className="max-w-prose px-3 py-2 text-muted-foreground">{t("intro")}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("source")}</TableHead>
            <TableHead className="text-right">{t("accounts")}</TableHead>
            <TableHead className="text-right">{t("orgs")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sources.map((s) => (
            <TableRow key={s.source ?? ""}>
              <TableCell className={s.source ? undefined : "text-muted-foreground"}>{s.source ?? t("none")}</TableCell>
              <TableCell className="data text-right">{format.number(s.accounts)}</TableCell>
              <TableCell className="data text-right">{format.number(s.orgsCreated)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

/**
 * Review D-23 (PRD-017): the pilot success measures of the product overview ("How we know it's working"), each
 * with what it is based on; the setup-wizard measure is a person check, so it says so.
 */
function Measures({ period, duration }: { period: Parameters<typeof useAdminMeasures>[0]; duration: (m: number | null | undefined) => string }) {
  const t = useTranslations("admin.measures");
  const format = useFormatter();
  const measures = useAdminMeasures(period);
  const m = measures.data;
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : format.number(v / 100, { style: "percent", maximumFractionDigits: 1 }));
  const num = (v: number | null | undefined) => (v === null || v === undefined ? "—" : format.number(v, { maximumFractionDigits: 2 }));
  const rows: { key: string; value: string; basis: string }[] = m
    ? [
        { key: "uploadToFirstSaved", value: duration(m.uploadToFirstSaved.medianMinutes), basis: t("basis.projects", { n: m.uploadToFirstSaved.projects }) },
        { key: "modelVersionToSaved", value: duration(m.modelVersionToSaved.medianMinutes), basis: t("basis.versions", { saved: m.modelVersionToSaved.saved, n: m.modelVersionToSaved.versions }) },
        { key: "measuredShare", value: pct(m.measuredShare.measuredPct), basis: t("basis.lines", { lines: m.measuredShare.lines, runs: m.measuredShare.runs }) },
        {
          key: "questionsByVersion",
          value: m.questionsByVersion.length === 0 ? "—" : m.questionsByVersion.map((q) => t("versionQuestions", { version: q.version, n: num(q.averageQuestions) })).join(" · "),
          basis: t("basis.runs", { n: m.questionsByVersion.reduce((sum, q) => sum + q.runs, 0) }),
        },
        { key: "confirmedBoqs", value: num(m.confirmedBoqs.perActiveProject), basis: t("basis.confirmed", { confirmed: m.confirmedBoqs.confirmed, projects: m.confirmedBoqs.activeProjects }) },
        { key: "setupWizard", value: t("personCheck"), basis: t("basis.personCheck") },
      ]
    : [];
  return (
    <Panel title={t("title")} flush data-testid="admin-measures">
      <p className="max-w-prose px-3 py-2 text-muted-foreground">{t("intro")}</p>
      {measures.isError && <InlineError error={measures.error} onRetry={() => measures.refetch()} />}
      {!m && !measures.isError && <LoadingLines />}
      {m && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("measure")}</TableHead>
              <TableHead className="text-right">{t("value")}</TableHead>
              <TableHead>{t("basedOn")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key} data-testid={`measure-${r.key}`}>
                <TableCell>{t(`names.${r.key}`)}</TableCell>
                <TableCell className="data text-right" data-testid={`measure-${r.key}-value`}>{r.value}</TableCell>
                <TableCell className="text-muted-foreground">{r.basis}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
