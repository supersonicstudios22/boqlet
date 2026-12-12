"use client";

import { Fragment, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { useBoqFormat } from "@/i18n/boq-format";
import { cn } from "@/lib/utils";
import { useEstimate, useEstimateSettings, useExportEstimate, useFillRemembered, useSetEstimateLines, type Estimate, type EstimateLine } from "./api";
import { usePricingError } from "./errors";
import { estimateTree, type SectionNode } from "./estimate-tree";
import { useMoney, useTypedDecimal } from "./money";
import { PickPrice } from "./pick-price";

export { useMoney } from "./money";

/**
 * The Pricing tab (F20 §2; D-60, D-61): the BoQ's lines with the quantities of the run, read-only, each priced from
 * its own price (a pick from a pricebook or a typed rate), its remembered match or the firm's rate list; amounts,
 * section subtotals and the total come from the module's API. A separate screen opened on purpose: the Sheet stays
 * quantities-only. A saved version's frozen estimate opens read-only.
 */
export function EstimateTab({ boqId, runId }: { boqId: string; projectId: string; runId: string | null }) {
  const t = useTranslations("pricing.estimate");
  const [revisionId, setRevisionId] = useState<string | null>(null);
  const estimate = useEstimate(boqId, revisionId ? null : runId, revisionId);
  if (estimate.isError && !estimate.data) return <InlineError error={estimate.error} onRetry={() => estimate.refetch()} />;
  if (!estimate.data) return <LoadingLines />;
  const e = estimate.data;
  const versions = e.versions ?? [];
  const picker = versions.length > 0 && (
    <label className="flex items-center gap-2">
      <span className="label-caps text-muted-foreground">{t("version")}</span>
      <NativeSelect value={revisionId ?? ""} onChange={(ev) => setRevisionId(ev.target.value || null)} data-testid="pricing-version">
        <option value="">{t("working")}</option>
        {versions.map((v) => (
          <option key={v.revisionId} value={v.revisionId}>
            {v.label}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
  if (!e.runId) {
    return (
      <div className="flex flex-col gap-4">
        {picker}
        <p className="text-muted-foreground" data-testid="pricing-no-run">
          {t("noRun")}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4" data-testid="pricing-tab">
      {e.canEdit ? <EstimateEditor estimate={e} picker={picker} /> : (
        <>
          <EstimateHeader estimate={e}>{picker}</EstimateHeader>
          {revisionId && <p className="text-muted-foreground">{t("frozen")}</p>}
          <EstimateTable estimate={e} />
        </>
      )}
    </div>
  );
}

function EstimateEditor({ estimate, picker }: { estimate: Estimate; picker: ReactNode }) {
  const t = useTranslations("pricing.estimate");
  const { org } = useOrg();
  const message = usePricingError();
  const lines = useSetEstimateLines(estimate.boqId);
  const settings = useEstimateSettings(estimate.boqId);
  const fill = useFillRemembered(estimate.boqId);
  const exported = useExportEstimate(estimate.boqId);
  const [picking, setPicking] = useState<EstimateLine | null>(null);
  const typed = useTypedDecimal();
  const [tax, setTax] = useState(typed.shown(estimate.taxPct));
  const applyTax = () => {
    const pct = typed.read(tax);
    if (pct === undefined) return void toast.error(typed.problem(tax));
    settings.mutate(pct === "" ? null : pct);
  };
  const failure = lines.error ?? settings.error ?? fill.error ?? exported.error;
  return (
    <>
      <EstimateHeader estimate={estimate}>
        {picker}
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">{t("taxPct")}</span>
            <Input value={tax} onChange={(ev) => setTax(ev.target.value)} className="w-20 text-right" aria-label={t("taxPct")} data-testid="pricing-tax-input" />
          </label>
          <Button variant="outline" onClick={applyTax} loading={settings.isPending}>
            {t("applyTax")}
          </Button>
          <Button variant="outline" onClick={() => fill.mutate()} loading={fill.isPending} data-testid="pricing-fill">
            {t("fill")}
          </Button>
          <Button onClick={() => exported.mutate()} loading={exported.isPending} data-testid="pricing-export">
            {t("export")}
          </Button>
        </div>
      </EstimateHeader>
      {exported.isSuccess && <p role="status" className="text-muted-foreground">{t("exportStarted")}</p>}
      {failure && (
        <p role="alert" className="text-error" data-testid="pricing-error">
          {message(failure)}
        </p>
      )}
      <EstimateTable
        estimate={estimate}
        rateCell={(line) => (
          <RateInput key={`${line.lineKey}:${line.rate ?? ""}`} line={line} busy={lines.isPending} onSave={(rate) => lines.mutate([{ lineKey: line.lineKey, rate }])} />
        )}
        actions={(line) => (
          <span className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setPicking(line)} data-testid={`pricing-pick-open-${line.lineKey}`}>
              {t("pick")}
            </Button>
            {line.rate != null && (
              <Button size="sm" variant="ghost" onClick={() => lines.mutate([{ lineKey: line.lineKey, rate: null }])} disabled={lines.isPending}
                loading={lines.isPending && lines.variables?.length === 1 && lines.variables[0]?.lineKey === line.lineKey && lines.variables[0]?.rate === null}>
                {t("clear")}
              </Button>
            )}
          </span>
        )}
      />
      {picking && (
        <PickPrice
          orgId={org.id}
          line={picking}
          currency={estimate.currency}
          busy={lines.isPending}
          onClose={() => setPicking(null)}
          onPick={(pick) => lines.mutate([{ lineKey: picking.lineKey, ...pick }], { onSuccess: () => setPicking(null) })}
        />
      )}
    </>
  );
}

/** A typed rate (source manual): saved on Enter or when the field is left changed; empty clears the line's own price. */
function RateInput({ line, busy, onSave }: { line: EstimateLine; busy: boolean; onSave: (rate: string | null) => void }) {
  const t = useTranslations("pricing.estimate");
  const typed = useTypedDecimal();
  const [value, setValue] = useState(typed.shown(line.rate));
  const save = () => {
    if (value.trim() === typed.shown(line.rate)) return;
    const rate = typed.read(value);
    if (rate === undefined) return void toast.error(typed.problem(value));
    onSave(rate === "" ? null : rate);
  };
  return (
    <Input
      value={value}
      disabled={busy}
      onChange={(ev) => setValue(ev.target.value)}
      onBlur={save}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") save();
      }}
      inputMode="decimal"
      className="ml-auto w-28 text-right tabular-nums"
      aria-label={t("rateFor", { position: line.positionNo })}
      data-testid={`pricing-rate-input-${line.lineKey}`}
    />
  );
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
