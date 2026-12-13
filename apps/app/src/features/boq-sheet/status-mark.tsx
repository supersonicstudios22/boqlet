"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import type { RunLine } from "@/api/hooks/sheet";
import { cn } from "@/lib/utils";
import { shownSource, type Source } from "./model";
import { toConfirmReason } from "./source-tag";
import { Tooltip } from "@/components/ui/tooltip";

/** One letter per source the sheet marks; measured lines carry no mark. */
const MARK: Record<Exclude<Source, "measured">, { letter: string; style: string }> = {
  derived: { letter: "D", style: "border-derived text-derived" },
  manual: { letter: "M", style: "border-transparent bg-[var(--status-manual)] text-on-fill" },
  flagged: { letter: "!", style: "border-transparent bg-[var(--status-attention)] text-on-fill" },
};

/**
 * A line's source as an 18 px mark in the sheet's status gutter, next to its number (review C-02, DEC-47): derived
 * (a blue outlined "D"), manual (a yellow "M"), to confirm (an orange "!"); measured lines have none. Never colour
 * alone: a letter, the word as its accessible name and its tooltip, and the reason a line is to confirm. Always
 * shown, whatever the width or the 3D pane, unlike the old Source column; the share page uses it too (C-26).
 */
export function StatusMark({ source, toConfirm, className }: { source: string; toConfirm?: RunLine["toConfirm"]; className?: string }) {
  const t = useTranslations("boqs.sheet.sources");
  const shown = shownSource({ source: source as Source, toConfirm });
  if (shown === "measured") return null;
  const mark = MARK[shown];
  const word = t.has(shown) ? t(shown) : shown;
  const why = toConfirm && shown === "flagged" && source !== "flagged" ? toConfirmReason(t, toConfirm) : undefined;
  const label = why ? `${word}: ${why}` : word;
  return (
    <Tooltip content={label}>
    <span
      role="img"
      aria-label={label}
      className={cn("inline-grid size-4 shrink-0 place-items-center rounded-[var(--radius)] border text-[0.625rem] leading-none font-bold", mark.style, className)}
      data-testid="status-mark"
      data-mark={shown}
    >
      <span aria-hidden>{mark.letter}</span>
    </span>
    </Tooltip>
  );
}

/**
 * The sheet's Source cell (P64): the source as a short mono word in its colour (`meas`, `deri`, `man`, `⚠ conf`), the
 * full word as its tooltip and accessible name. Never colour alone. Measured lines carry the word too, plain, and no
 * mark (`status-mark` is only on the lines that need one, as in the status gutter, C-02).
 */
export function SourceWord({ source, toConfirm }: { source: string; toConfirm?: RunLine["toConfirm"] }) {
  const t = useTranslations("boqs.sheet.sources");
  const ts = useTranslations("boqs.sheet.sourceShort");
  const shown = shownSource({ source: source as Source, toConfirm });
  const word = t.has(shown) ? t(shown) : shown;
  const why = toConfirm && shown === "flagged" && source !== "flagged" ? toConfirmReason(t, toConfirm) : undefined;
  const label = why ? `${word}: ${why}` : word;
  const colour = shown === "derived" ? "text-source-derived" : shown === "manual" ? "text-muted-foreground" : shown === "flagged" ? "text-warning" : "text-source-measured";
  return (
    <Tooltip content={label}>
      <span
        role="img"
        aria-label={label}
        className={cn("inline-flex items-center gap-0.5 font-mono text-data whitespace-nowrap", colour)}
        data-testid={shown === "measured" ? undefined : "status-mark"}
        data-mark={shown === "measured" ? undefined : shown}
      >
        {shown === "flagged" && <TriangleAlert aria-hidden className="size-3" />}
        <span aria-hidden>{ts.has(shown) ? ts(shown) : shown}</span>
      </span>
    </Tooltip>
  );
}

/**
 * What the Source column's marks mean (ease-of-use plan §6), on its header: the short word and the share page's legend
 * wording (shares.json `public.legend`), so the sheet and the shared sheet explain the marks alike.
 */
export function SourceLegend() {
  const ts = useTranslations("boqs.sheet.sourceShort");
  const tl = useTranslations("shares.public.legend");
  const tm = useTranslations("boqs.sheet");
  const rows: [string, string][] = [
    [ts("measured"), tm("sourceLegendMeasured")],
    [ts("derived"), tl("derived")],
    [ts("manual"), tl("manual")],
    [ts("flagged"), tl("flagged")],
  ];
  return (
    <span className="flex flex-col gap-0.5" data-testid="source-legend">
      {rows.map(([mark, meaning]) => (
        <span key={mark}>
          <span className="font-mono">{mark}</span> · {meaning}
        </span>
      ))}
      <span>{tl("excluded")}</span>
    </span>
  );
}
