"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PLAIN_CLASSES } from "./check-impact";
import { compareSummaries, type CompareRow } from "./version-compare";

type Version = Schemas["ModelVersion"];

/** Review D-32: the input-check summaries of two versions, older on the left, with what changed. */
export function VersionComparePanel({ from, to, onClose }: { from: Version; to: Version; onClose: () => void }) {
  const t = useTranslations("models.compare");
  const tr = useTranslations("models.report");
  const format = useFormatter();
  const [older, newer] = from.number < to.number ? [from, to] : [to, from];
  const result = compareSummaries(older.summary!, newer.summary!);
  const label = (row: CompareRow, kind: "total" | "class" | "check") => {
    if (kind === "total") return tr(row.key as "elements" | "openings" | "spaces" | "storeys");
    if (kind === "class") return PLAIN_CLASSES.has(row.key) ? `${tr(`classes.${row.key}`)} (${row.key})` : row.key;
    return tr.has(`checkCodes.${row.key}`) ? tr(`checkCodes.${row.key}`) : row.key;
  };
  const delta = (row: CompareRow) => {
    const d = row.to - row.from;
    return d === 0 ? "" : format.number(d, { signDisplay: "always" });
  };
  const rows = (items: CompareRow[], kind: "total" | "class" | "check") =>
    items.map((row) => (
      <TableRow key={`${kind}:${row.key}`} data-testid={`compare-${kind}-${row.key}`}>
        <TableCell>{label(row, kind)}</TableCell>
        <TableCell className="data text-right tabular-nums">{format.number(row.from)}</TableCell>
        <TableCell className="data text-right tabular-nums">{format.number(row.to)}</TableCell>
        <TableCell className="data text-right tabular-nums">{delta(row)}</TableCell>
      </TableRow>
    ));
  const section = (title: string, items: CompareRow[], kind: "class" | "check", same: number) => (
    <>
      <TableRow>
        <TableCell colSpan={4} className="pt-3 font-medium text-foreground-strong">
          {title}
        </TableCell>
      </TableRow>
      {rows(items, kind)}
      <TableRow>
        <TableCell colSpan={4} className="text-muted-foreground">
          {items.length === 0 ? t("noneChanged", { same }) : t("othersSame", { same })}
        </TableCell>
      </TableRow>
    </>
  );
  return (
    <Panel
      title={t("title", { from: older.number, to: newer.number })}
      flush
      data-testid="version-compare"
      end={
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t("close")}
        </Button>
      }
    >
      <p className="px-3 py-2 text-muted-foreground">{t("hint")}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("what")}</TableHead>
            <TableHead className="text-right">{t("v", { number: older.number })}</TableHead>
            <TableHead className="text-right">{t("v", { number: newer.number })}</TableHead>
            <TableHead className="text-right">{t("change")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows(result.totals, "total")}
          {section(t("classes"), result.classes, "class", result.classesUnchanged)}
          {section(t("checks"), result.checks, "check", result.checksUnchanged)}
        </TableBody>
      </Table>
    </Panel>
  );
}
