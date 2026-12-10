"use client";

import { Tooltip } from "@/components/ui/tooltip";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useBoqFormat } from "@/i18n/boq-format";
import type { Run } from "@/api/hooks/boqs";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { LoadingLines } from "@/components/loading";

/**
 * S12h, basic (F04 §5): the runs of the working version, newest first. Saved versions come with F09.
 * Two finished runs can be ticked and compared (F08 §6): the Changes tab, older against newer. An earlier finished
 * run opens read-only (`?run=`, review D-33).
 */
export function RunHistory({ runs, currentRunId, base, canCompare }: { runs: Run[] | undefined; currentRunId?: string; base: string; canCompare: boolean }) {
  const t = useTranslations("boqs");
  const format = useFormatter();
  const boqFormat = useBoqFormat();
  const router = useRouter();
  const [ticked, setTicked] = useState<string[]>([]);
  const finished = (r: Run) => r.status === "complete" || r.status === "needs_input";
  const compare = () => {
    const [a, b] = ticked.map((id) => runs!.find((r) => r.id === id)!).sort((x, y) => x.createdAt.localeCompare(y.createdAt));
    router.push(`${base}?${new URLSearchParams({ tab: "changes", from: a!.id, to: b!.id }).toString()}`);
  };
  if (!runs) return <LoadingLines />;
  return (
    <Panel
      flush
      title={t("versions.runs")}
      end={
        canCompare &&
        (runs?.filter(finished).length ?? 0) > 1 && (
          <Tooltip content={t("versions.compareHint")}>
            <Button variant="outline" size="sm" disabled={ticked.length !== 2} onClick={compare} data-testid="compare-runs">
              {t("versions.compare")}
            </Button>
          </Tooltip>
        )
      }
      data-testid="run-history"
    >
      {runs.length === 0 ? (
        <EmptyState>{t("versions.noRuns")}</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {canCompare && <TableHead className="w-10" />}
              <TableHead className="label-caps">{t("versions.when")}</TableHead>
              <TableHead className="label-caps">{t("versions.by")}</TableHead>
              <TableHead className="label-caps">{t("versions.status")}</TableHead>
              <TableHead className="label-caps text-right">{t("versions.lines")}</TableHead>
              <TableHead className="label-caps text-right">{t("versions.flagged")}</TableHead>
              <TableHead className="label-caps text-right">{t("versions.duration")}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((r) => (
              <TableRow key={r.id} data-testid="run-row" data-status={r.status}>
                {canCompare && (
                  <TableCell>
                    {finished(r) && (
                      <input
                        type="checkbox"
                        aria-label={t("versions.pick")}
                        checked={ticked.includes(r.id)}
                        disabled={!ticked.includes(r.id) && ticked.length >= 2}
                        onChange={(e) => setTicked((s) => (e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id)))}
                        data-testid="run-pick"
                      />
                    )}
                  </TableCell>
                )}
                <TableCell className="tabular-nums">
                  {boqFormat.dateTime(new Date(r.createdAt), { dateStyle: "medium", timeStyle: "medium" })}
                  {r.id === currentRunId && <StatusTag kind="working" className="ml-2">{t("versions.current")}</StatusTag>}
                </TableCell>
                <TableCell>{r.createdBy?.name}</TableCell>
                <TableCell className={cn(r.status === "failed" && "text-error")}>{t(`run.status.${r.status}`)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.stats ? format.number(r.stats.lines ?? 0) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.stats ? format.number(r.stats.flaggedLines ?? 0) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {r.finishedAt ? t("sheet.seconds", { s: format.number((new Date(r.finishedAt).getTime() - new Date(r.createdAt).getTime()) / 1000, { maximumFractionDigits: 1 }) }) : "—"}
                </TableCell>
                <TableCell className="text-right">
                  {finished(r) && r.id !== currentRunId && (
                    <Link href={`${base}?${new URLSearchParams({ tab: "sheet", run: r.id }).toString()}`} className="text-link hover:underline" data-testid="open-run">
                      {t("versions.openRun")}
                    </Link>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
