"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { Button } from "@/components/ui/button";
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
        <TableCell className="text-right tabular-nums">{format.number(row.from)}</TableCell>
        <TableCell className="text-right tabular-nums">{format.number(row.to)}</TableCell>
        <TableCell className="text-right tabular-nums">{delta(row)}</TableCell>
      </TableRow>
    ));
  const section = (title: string, items: CompareRow[], kind: "class" | "check", same: number) => (
    <>
      <TableRow>
        <TableCell colSpan={4} className="label-caps pt-4 text-muted-foreground">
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
    <section className="flex flex-col gap-3 border-t border-border pt-6" data-testid="version-compare">
      <div className="flex items-center gap-3">
        <h3 className="text-title flex-1">{t("title", { from: older.number, to: newer.number })}</h3>
        <Button variant="ghost" onClick={onClose}>
          {t("close")}
        </Button>
      </div>
      <p className="text-muted-foreground">{t("hint")}</p>
      <Table className="max-w-3xl">
        <TableHeader>
          <TableRow>
            <TableHead className="label-caps">{t("what")}</TableHead>
            <TableHead className="label-caps text-right">{t("v", { number: older.number })}</TableHead>
            <TableHead className="label-caps text-right">{t("v", { number: newer.number })}</TableHead>
            <TableHead className="label-caps text-right">{t("change")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows(result.totals, "total")}
          {section(t("classes"), result.classes, "class", result.classesUnchanged)}
          {section(t("checks"), result.checks, "check", result.checksUnchanged)}
        </TableBody>
      </Table>
    </section>
  );
}
