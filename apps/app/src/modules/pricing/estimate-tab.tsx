"use client";

import { Fragment, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import { cn } from "@/lib/utils";
import { useEstimate, type Estimate, type EstimateLine } from "./api";
import { estimateTree, type SectionNode } from "./estimate-tree";

/**
 * The Pricing tab (F20 §2, D-60): the BoQ's lines with the quantities of the run, read-only, priced from the firm's
 * rate list by item code and unit; amounts, section subtotals and the total come from the module's API. A separate
 * screen opened on purpose: the Sheet stays quantities-only.
 */
export function EstimateTab({ boqId, runId }: { boqId: string; projectId: string; runId: string | null }) {
  const t = useTranslations("pricing.estimate");
  const estimate = useEstimate(boqId, runId);
  if (estimate.isError && !estimate.data) return <InlineError error={estimate.error} onRetry={() => estimate.refetch()} />;
  if (!estimate.data) return <LoadingLines />;
  const e = estimate.data;
  if (!e.runId) return <p className="text-muted-foreground" data-testid="pricing-no-run">{t("noRun")}</p>;
  return (
    <div className="flex flex-col gap-4" data-testid="pricing-tab">
      <EstimateHeader estimate={e} />
      <EstimateTable estimate={e} />
    </div>
  );
}

export function useMoney() {
  const fmt = useBoqFormat();
  return (value: string | null | undefined) =>
    value === null || value === undefined ? "" : fmt.number(Number(value), { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

export function EstimateHeader({ estimate, children }: { estimate: Estimate; children?: ReactNode }) {
  const t = useTranslations("pricing.estimate");
  const money = useMoney();
  const fmt = useBoqFormat();
  const unpriced = estimate.totals.unpricedLines ?? 0;
  return (
    <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
      <dl className="flex flex-wrap gap-x-10 gap-y-2">
        <Figure label={t("net", { currency: estimate.currency })} value={money(estimate.totals.net)} testId="pricing-net" strong />
        {estimate.totals.tax != null && <Figure label={t("tax", { pct: estimate.taxPct ?? "" })} value={money(estimate.totals.tax)} testId="pricing-tax" />}
        {estimate.totals.gross != null && <Figure label={t("gross", { currency: estimate.currency })} value={money(estimate.totals.gross)} testId="pricing-gross" strong />}
      </dl>
      <p className={cn("text-ui", unpriced > 0 ? "text-[var(--status-warning)]" : "text-muted-foreground")} data-testid="pricing-unpriced">
        {t("unpriced", { count: unpriced })}
      </p>
      {estimate.date && <p className="text-muted-foreground">{t("date", { date: fmt.dateTime(new Date(`${estimate.date}T00:00:00Z`), { timeZone: "UTC" }) })}</p>}
      {children}
    </div>
  );
}

function Figure({ label, value, testId, strong }: { label: string; value: string; testId: string; strong?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="label-caps text-muted-foreground">{label}</dt>
      <dd className={cn("tabular-nums", strong ? "text-title" : "text-ui")} data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

/** The lines by section, each section with its subtotal, then the total. `rateCell` lets the editor put its controls there. */
export function EstimateTable({
  estimate,
  rateCell,
  actions,
}: {
  estimate: Estimate;
  rateCell?: (line: EstimateLine) => ReactNode;
  actions?: (line: EstimateLine) => ReactNode;
}) {
  const t = useTranslations("pricing.estimate");
  const money = useMoney();
  const tree = estimateTree(estimate);
  const columns = 8 + (actions ? 1 : 0);
  return (
    <Table data-testid="pricing-table">
      <TableHeader>
        <TableRow>
          <TableHead>{t("columns.no")}</TableHead>
          <TableHead>{t("columns.description")}</TableHead>
          <TableHead>{t("columns.unit")}</TableHead>
          <TableHead className="text-right">{t("columns.quantity")}</TableHead>
          <TableHead className="text-right">{t("columns.rate")}</TableHead>
          <TableHead className="text-right">{t("columns.amount")}</TableHead>
          <TableHead>{t("columns.source")}</TableHead>
          <TableHead>{t("columns.priceDate")}</TableHead>
          {actions && <TableHead>{t("columns.actions")}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {tree.map((node) => (
          <Section key={node.section.path} node={node} columns={columns} rateCell={rateCell} actions={actions} />
        ))}
        <TableRow className="font-semibold">
          <TableCell colSpan={5}>{t("total")}</TableCell>
          <TableCell className="text-right tabular-nums" data-testid="pricing-total">
            {money(estimate.totals.net)}
          </TableCell>
          <TableCell colSpan={columns - 6} />
        </TableRow>
      </TableBody>
    </Table>
  );
}

function Section({ node, columns, rateCell, actions }: {
  node: SectionNode;
  columns: number;
  rateCell?: (line: EstimateLine) => ReactNode;
  actions?: (line: EstimateLine) => ReactNode;
}) {
  const t = useTranslations("pricing.estimate");
  const money = useMoney();
  const { section } = node;
  const title = section.path === "~" ? t("unclassified") : section.title;
  const indent = { paddingLeft: `${section.depth * 1}rem` };
  return (
    <Fragment>
      <TableRow className="bg-muted/40">
        <TableCell className="font-semibold">{section.path === "~" ? "" : section.code}</TableCell>
        <TableCell colSpan={columns - 1} className="font-semibold" style={indent}>
          {title}
        </TableCell>
      </TableRow>
      {node.lines.map((line) => (
        <LineRow key={line.lineKey} line={line} rateCell={rateCell} actions={actions} />
      ))}
      {node.children.map((child) => (
        <Section key={child.section.path} node={child} columns={columns} rateCell={rateCell} actions={actions} />
      ))}
      <TableRow data-testid={`pricing-subtotal-${section.path}`}>
        <TableCell />
        <TableCell colSpan={4} className="font-medium" style={indent}>
          {t("subtotal", { title })}
        </TableCell>
        <TableCell className="text-right font-medium tabular-nums">{money(section.net)}</TableCell>
        <TableCell colSpan={columns - 6} />
      </TableRow>
    </Fragment>
  );
}

function LineRow({ line, rateCell, actions }: { line: EstimateLine; rateCell?: (line: EstimateLine) => ReactNode; actions?: (line: EstimateLine) => ReactNode }) {
  const t = useTranslations("pricing.estimate");
  const money = useMoney();
  const fmt = useBoqFormat();
  return (
    <TableRow data-testid={`pricing-line-${line.lineKey}`} data-priced={line.rate != null}>
      <TableCell className="tabular-nums">{line.positionNo}</TableCell>
      <TableCell className="max-w-[28rem] whitespace-normal">{line.description}</TableCell>
      <TableCell>{line.unit}</TableCell>
      <TableCell className="text-right tabular-nums">{line.quantity == null ? <span className="text-muted-foreground">{t("toConfirm")}</span> : fmt.quantity(line.quantity)}</TableCell>
      <TableCell className="text-right tabular-nums">{rateCell ? rateCell(line) : money(line.rate)}</TableCell>
      <TableCell className="text-right tabular-nums" data-testid={`pricing-amount-${line.lineKey}`}>
        {money(line.amount)}
      </TableCell>
      <TableCell>
        <Source line={line} />
      </TableCell>
      <TableCell className="tabular-nums">
        {line.priceDate && fmt.dateTime(new Date(`${line.priceDate}T00:00:00Z`), { timeZone: "UTC" })}
        {line.stale && (
          <Badge variant="outline" className="ml-2" data-testid="pricing-stale">
            {t("stale")}
          </Badge>
        )}
      </TableCell>
      {actions && <TableCell>{actions(line)}</TableCell>}
    </TableRow>
  );
}

function Source({ line }: { line: EstimateLine }) {
  const t = useTranslations("pricing.estimate");
  if (!line.source) {
    return (
      <span className="text-[var(--status-warning)]" data-testid="pricing-unpriced-line">
        {line.otherCurrency ? t("otherCurrency") : t("noPrice")}
      </span>
    );
  }
  const s = line.source;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {s.kind === "pricebook" ? t("source.pricebook", { pricebook: s.pricebookName ?? "", ref: s.itemRef ?? "" }) : t(`source.${s.kind}`)}
      {s.remembered && <Badge variant="secondary">{t("source.remembered")}</Badge>}
      {line.unitMismatch && <Badge variant="outline">{t("unitMismatch")}</Badge>}
    </span>
  );
}
