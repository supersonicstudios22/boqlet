"use client";

import { useMemo, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { KeyValue, KeyValueList, Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { affectsQuantities, PLAIN_CLASSES } from "./check-impact";

type Summary = Schemas["ModelSummary"];
interface CheckDetail {
  id: string;
  code: string;
  severity: "info" | "warning" | "error";
  elementIds: string[];
  message: string;
}

/**
 * The input-check report (F03 §5): the outcome first, in one sentence (review C-41, plan §6: ready to measure, or how
 * many problems may affect quantities); then the counts by kind of element with the IFC class beside it (sortable),
 * the storeys, and the technical checks folded under Details: grouped by code with severity, labelled counts and the
 * affected GlobalIds, which open in 3D (F07 §7, FE-016).
 */
export function InputCheckReport({ summary, onShowIn3d }: { summary: Summary; onShowIn3d?: (guids: string[]) => void }) {
  const t = useTranslations("models.report");
  const format = useFormatter();
  const [sort, setSort] = useState<"count" | "class">("count");
  const classes = useMemo(() => {
    const rows = Object.entries(summary.byClass);
    return sort === "count" ? rows.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) : rows.sort((a, b) => a[0].localeCompare(b[0]));
  }, [summary.byClass, sort]);
  const groups = useMemo(() => {
    const details = (summary.checkDetails ?? []) as unknown as CheckDetail[];
    const byCode = new Map<string, { code: string; severity: string; count: number; elements: string[]; message: string }>();
    for (const [code, count] of Object.entries(summary.checks)) byCode.set(code, { code, severity: "warning", count, elements: [], message: "" });
    for (const d of details) {
      const g = byCode.get(d.code) ?? { code: d.code, severity: d.severity, count: 0, elements: [], message: d.message };
      g.severity = d.severity;
      g.message ||= d.message;
      g.elements.push(...d.elementIds);
      byCode.set(d.code, g);
    }
    return [...byCode.values()]
      .map((g) => ({ ...g, affects: affectsQuantities(g.code, g.severity) }))
      .sort((a, b) => Number(b.affects) - Number(a.affects) || b.count - a.count);
  }, [summary.checks, summary.checkDetails]);
  const affecting = groups.filter((g) => g.affects).length;
  const checks = useRef<HTMLDetailsElement>(null);
  const plain = (cls: string) => (PLAIN_CLASSES.has(cls) ? t(`classes.${cls}`) : cls);

  return (
    // P64: the one-line verdict first, then the counts, the checks and the storeys as panels.
    <div className="flex flex-col gap-4" data-testid="input-check-report">
      <p className="flex flex-wrap items-baseline gap-x-3 border border-border bg-panel px-3 py-2 font-medium text-foreground-strong" data-testid="check-summary">
        {t("summary", { n: affecting })}{" "}
        {groups.length > 0 && (
          <Button
            variant="link"
            size="sm"
            className="h-auto px-0 font-normal"
            onClick={() => {
              if (checks.current) checks.current.open = true;
              checks.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            data-testid="check-summary-show"
          >
            {t("summaryShow")}
          </Button>
        )}
      </p>
      <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-2">
        <Panel title={t("counts")} flush>
          <KeyValueList>
            <KeyValue label={t("elements")} mono>
              {format.number(summary.elementCount)}
            </KeyValue>
            <KeyValue label={t("openings")} mono>
              {format.number(summary.openingCount ?? 0)}
            </KeyValue>
            <KeyValue label={t("spaces")} mono>
              {format.number(summary.spaceCount ?? 0)}
            </KeyValue>
            <KeyValue label={t("storeys")} mono>
              {format.number(summary.storeys?.length ?? 0)}
            </KeyValue>
          </KeyValueList>
          <Table data-testid="by-class">
            <TableHeader>
              <TableRow>
                <TableHead>
                  <button type="button" className="hover:text-foreground aria-pressed:text-foreground-strong" onClick={() => setSort("class")} aria-pressed={sort === "class"}>
                    {t("what")}
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button type="button" className="hover:text-foreground aria-pressed:text-foreground-strong" onClick={() => setSort("count")} aria-pressed={sort === "count"}>
                    {t("count")}
                  </button>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {classes.map(([cls, n]) => (
                <TableRow key={cls} data-testid={`class-${cls}`}>
                  <TableCell>
                    {plain(cls)}
                    {plain(cls) !== cls && <span className="ml-2 font-mono text-data text-muted-foreground">{cls}</span>}
                  </TableCell>
                  <TableCell className="data text-right tabular-nums">{format.number(n)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
        <div className="flex min-w-0 flex-col gap-4">
          <details ref={checks} className="scroll-mt-4 border border-border bg-panel" data-testid="checks">
            <summary className="panel-heading cursor-pointer">{t("technicalChecks")}</summary>
            {groups.length === 0 && <p className="px-3 py-2">{t("noProblems")}</p>}
            <ul className="flex flex-col">
              {groups.map((g) => (
                <li key={g.code} className="flex flex-col gap-1 border-b border-divider px-3 py-2 last:border-b-0" data-testid={`check-${g.code}`}>
                  <div className="flex items-center gap-3">
                    <StatusTag kind={g.severity === "error" ? "error" : g.severity === "info" ? "quiet" : "attention"}>
                      {t(`severity.${g.severity === "error" ? "error" : g.severity === "info" ? "info" : "warning"}`)}
                    </StatusTag>
                    <span className="flex-1 text-foreground-strong">{t.has(`checkCodes.${g.code}`) ? t(`checkCodes.${g.code}`) : g.code}</span>
                    {/* C-41: a count says what it counts ("38 pairs · 76 elements"). */}
                    <span className="data tabular-nums" data-testid="check-count">
                      {t("checkCount", { code: g.code, count: g.count })}
                      {g.elements.length > 0 && g.elements.length !== g.count && ` · ${t("affected", { n: format.number(g.elements.length) })}`}
                    </span>
                  </div>
                  <span className="text-muted-foreground">{t(g.affects ? "mayAffect" : "infoOnly")}</span>
                  {g.elements.length > 0 && (
                    <details>
                      <summary className="cursor-pointer text-muted-foreground">{t("affected", { n: g.elements.length })}</summary>
                      <p className="mt-1 font-mono text-data break-all text-muted-foreground">{g.elements.slice(0, 50).join(" · ")}</p>
                    </details>
                  )}
                  {g.elements.length > 0 && onShowIn3d && (
                    <Button variant="link" size="sm" className="h-auto self-start px-0" onClick={() => onShowIn3d(g.elements)} data-testid="check-show-in-3d">
                      {t("showIn3d")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </details>
          <Panel title={t("storeys")} flush>
            <ul className="flex flex-col">
              {(summary.storeys ?? []).map((s, i) => (
                <li key={`${s.name}-${i}`} className="flex min-h-7 items-center justify-between gap-4 border-b border-divider px-3 py-1 last:border-b-0">
                  <span>{s.name}</span>
                  <span className="data tabular-nums text-muted-foreground">{s.elevation !== undefined ? t("elevation", { m: format.number(s.elevation, { maximumFractionDigits: 2 }) }) : null}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
