"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useAdminOverview, useAdminPlanRequests } from "@/api/hooks/admin";
import { PlanRequestsTable } from "./plan-requests";
import { PeriodSelect, usePeriod } from "./period-select";
import { Sparkline } from "./sparkline";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { PageActions, PageTitle } from "@/components/shell/page-chrome";
import { EmptyState, KeyValue, KeyValueList, Panel } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** The figures in the order F19 §1 lists them; modules add theirs through `admin.metrics` later (P36). */
const TILES = ["signUps", "newOrgs", "activeOrgs", "pricedOrgs", "trialOrgs", "manualOrgs", "revenue", "seatsUsed", "seatsAvailable", "activeProjects", "modelsParsed", "runs", "processingMinutes", "exports", "savedVersions", "confirmedBoqs", "shareLinkViews"] as const;

/**
 * S36 overview (F19 §1): a period, the figures with their trend, plan requests, organisations by plan. P64: the
 * figures are one dense table (figure, value, before, trend) instead of a grid of tiles; the period is in the top bar.
 */
export function AdminOverviewView() {
  const t = useTranslations("admin.overview");
  const format = useFormatter();
  const period = usePeriod();
  const overview = useAdminOverview(period.period);
  const requests = useAdminPlanRequests();
  const tr = useTranslations("admin.planRequests");
  const num = (v: number | null | undefined) => (v === null || v === undefined ? t("noValue") : format.number(v, { maximumFractionDigits: 1 }));
  return (
    <div className="flex flex-col gap-4" data-testid="admin-overview">
      <PageTitle>{t("title")}</PageTitle>
      <PageActions>
        <PeriodSelect state={period} />
      </PageActions>
      {overview.isError && <InlineError error={overview.error} onRetry={() => overview.refetch()} />}
      {!overview.data && !overview.isError && <LoadingLines />}
      {overview.data && (
        <>
          <Panel flush>
            <Table data-testid="admin-figures">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("figure")}</TableHead>
                  <TableHead className="text-right">{t("value")}</TableHead>
                  <TableHead className="text-right">{t("before")}</TableHead>
                  <TableHead>{t("trend")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {TILES.map((key) => {
                  const tile = overview.data.tiles?.[key];
                  return (
                    <TableRow key={key} data-testid={`admin-tile-${key}`}>
                      <TableCell>{t(`tiles.${key}`)}</TableCell>
                      <TableCell className="data text-right text-foreground-strong" data-testid={`admin-tile-${key}-value`}>
                        {key === "revenue" && typeof tile?.value === "number" && overview.data.currency
                          ? format.number(tile.value, { style: "currency", currency: overview.data.currency })
                          : num(tile?.value)}
                      </TableCell>
                      {/* Review D-21: the configured prices per month, not money received (P57). */}
                      {key === "revenue" ? (
                        <TableCell className="text-right whitespace-normal text-muted-foreground">{t("revenueNote")}</TableCell>
                      ) : (
                        <TableCell className="data text-right text-muted-foreground">{tile?.previous !== null && tile?.previous !== undefined ? num(tile.previous) : ""}</TableCell>
                      )}
                      <TableCell className="w-44">{tile?.series && tile.series.length > 1 && <Sparkline values={tile.series} label={t(`tiles.${key}`)} />}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Panel>
          {/* Review D-19: what owners asked for, for the operator to act on. */}
          <Panel title={tr("title")} flush data-testid="admin-plan-requests">
            {requests.data && requests.data.length > 0 ? (
              <PlanRequestsTable requests={requests.data} showOrg testId="admin-plan-requests-table" />
            ) : (
              requests.data && <EmptyState>{tr("none")}</EmptyState>
            )}
          </Panel>
          <Panel title={t("orgsByPlan")} flush data-testid="admin-orgs-by-plan">
            <KeyValueList>
              {Object.entries(overview.data.orgsByPlan ?? {}).map(([plan, n]) => (
                <KeyValue key={plan} label={plan} mono>
                  {format.number(n)}
                </KeyValue>
              ))}
            </KeyValueList>
          </Panel>
        </>
      )}
    </div>
  );
}
