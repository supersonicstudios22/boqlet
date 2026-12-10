"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { COLUMN_WIDTH, type ColumnWidths } from "./sheet-layout";

/** The step of the number fields' arrows (px). */
export const WIDTH_STEP = 8;

/** A typed width: a whole number of pixels, or null (empty: the column's default). Undefined: not a width yet. */
export function typedWidth(text: string): number | null | undefined {
  const value = text.trim();
  if (value === "") return null;
  return /^\d{1,4}$/.test(value) ? Number(value) : undefined;
}

/**
 * Columns › Column widths… (review E-34, N-45): every visible column's width as a number field, so a
 * column is widened by keyboard (the header's drag handles are pointer-only; the grid is one Tab stop).
 * A change applies at once and is kept like a dragged width; an empty field puts the default back.
 */
export function ColumnWidthsDialog({
  open,
  onOpenChange,
  columns,
  widths,
  measured,
  onResize,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: readonly { id: string; name: string }[];
  widths: ColumnWidths;
  /** The width a column has on screen now (px), shown when it has no width of its own. */
  measured: (id: string) => number | undefined;
  onResize: (id: string, width: number | null, save: boolean) => void;
}) {
  const t = useTranslations("boqs.sheet.columnWidths");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="column-widths-dialog">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("intro", { min: COLUMN_WIDTH.min, max: COLUMN_WIDTH.max, step: WIDTH_STEP })}</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto">
          {columns.map((c) => (
            <WidthField key={c.id} id={c.id} name={c.name} width={widths[c.id]} measured={measured(c.id)} onResize={onResize} label={t("field", { name: c.name })} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function WidthField({ id, name, width, measured, onResize, label }: { id: string; name: string; width: number | undefined; measured: number | undefined; onResize: (id: string, width: number | null, save: boolean) => void; label: string }) {
  // The field keeps what is typed (an unfinished number) until it is a width.
  const [text, setText] = useState(width === undefined ? "" : String(width));
  const inputId = `column-width-${id}`;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-3">
      <label htmlFor={inputId} className="truncate">
        {name}
      </label>
      <Input
        id={inputId}
        type="number"
        inputMode="numeric"
        min={COLUMN_WIDTH.min}
        max={COLUMN_WIDTH.max}
        step={WIDTH_STEP}
        aria-label={label}
        placeholder={measured === undefined ? undefined : String(Math.round(measured))}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const typed = typedWidth(e.target.value);
          if (typed === null) onResize(id, null, true);
          else if (typed !== undefined && typed >= COLUMN_WIDTH.min) onResize(id, typed, true);
        }}
        onKeyDown={(e) => {
          // From the width on screen when the column has none of its own (an empty field would start at the minimum).
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && text === "" && measured !== undefined) {
            e.preventDefault();
            const next = Math.round(measured) + (e.key === "ArrowUp" ? WIDTH_STEP : -WIDTH_STEP);
            const clamped = Math.min(COLUMN_WIDTH.max, Math.max(COLUMN_WIDTH.min, next));
            setText(String(clamped));
            onResize(id, clamped, true);
          }
        }}
        className="tabular-nums"
        data-testid={`column-width-${id}`}
      />
    </div>
  );
}
