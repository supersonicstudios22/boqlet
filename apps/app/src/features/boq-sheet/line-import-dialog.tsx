"use client";

/**
 * "Import lines" (review D-37): a block of lines with no model behind them from a CSV or Excel sheet. The engine
 * reads the file and guesses the columns (`/line-import/read`), the person checks the mapping, the engine builds
 * the manual lines with the firm's number format and says which rows it couldn't read (`/line-import/build`);
 * "Add" applies them all at once through the edits batch (all or nothing). Nothing is stored before that.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { isApiError } from "@/api/errors";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UNIT_CHOICES } from "@/i18n/unit-choices";
import { useUnit } from "@/i18n/units";
import { letter } from "@/features/library/classification/code-import";
import { useKeptEditLines } from "./kept-edits";

type Sheet = Schemas["TableReadResponse"]["sheets"][number];
type Built = Schemas["LineImportBuildResponse"];
type Role = "description" | "unit" | "quantity" | "code";
const ROLES = ["description", "unit", "quantity", "code"] as const satisfies readonly Role[];
const KINDS = ["other", "preliminary", "provisional_sum", "lump_sum", "daywork"] as const;
const PREVIEW_ROWS = 6;
const PREVIEW_LINES = 30;

interface Params {
  sheetIdx: number;
  headerRow: number;
  mapping: Partial<Record<Role, number>>;
  kind: (typeof KINDS)[number];
  defaultUnit: string;
}

function fromGuess(sheetIdx: number, guess: Record<string, unknown>, keep?: Params): Params {
  const col = (k: string) => (typeof guess[k] === "number" ? (guess[k] as number) : undefined);
  return {
    sheetIdx,
    headerRow: col("headerRow") ?? 0,
    mapping: { description: col("description"), unit: col("unit"), quantity: col("quantity"), code: col("code") },
    kind: keep?.kind ?? "other",
    defaultUnit: keep?.defaultUnit ?? "",
  };
}

export function LineImportDialog({ boqId, system, onClose, onAdded }: { boqId: string; system?: { id: string; name: string }; onClose: () => void; onAdded: (n: number) => void }) {
  const t = useTranslations("boqs.lineImport");
  const tm = useTranslations("boqs.manual");
  const unitLabel = useUnit();
  const errorMessage = useErrorMessage();
  // Lines refused because the session ended are kept in the tab and offered again after signing in (BUG-113).
  const add = useKeptEditLines(boqId);
  const file = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [params, setParams] = useState<Params>({ sheetIdx: 0, headerRow: 0, mapping: {}, kind: "other", defaultUnit: "" });
  const [built, setBuilt] = useState<Built | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seq = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const describe = (e: unknown) => (isApiError(e) && (e.code === "invalid_file" || e.code === "invalid_body") && e.message ? e.message : errorMessage(e));

  const rebuild = (p: Params, all: Sheet[]) => {
    clearTimeout(timer.current);
    const sheet = all[p.sheetIdx];
    const n = ++seq.current;
    const { description, unit, quantity, code } = p.mapping;
    if (!sheet || description === undefined) {
      setBuilt(null);
      return;
    }
    timer.current = setTimeout(() => {
      setBusy(true);
      api
        .POST("/boqs/{boqId}/line-import/build", {
          params: { path: { boqId } },
          body: {
            rows: sheet.rows,
            headerRow: p.headerRow,
            description,
            unit,
            quantity,
            ...(system && code !== undefined ? { code, system: system.id } : {}),
            kind: p.kind,
            ...(p.defaultUnit ? { defaultUnit: p.defaultUnit } : {}),
          },
        })
        .then(({ data }) => {
          if (n !== seq.current) return;
          setBuilt(data ?? null);
          setError(null);
        })
        .catch((e: unknown) => n === seq.current && setError(describe(e)))
        .finally(() => n === seq.current && setBusy(false));
    }, 250);
  };
  const update = (patch: Partial<Params>) => {
    const next = { ...params, ...patch };
    setParams(next);
    rebuild(next, sheets);
  };

  const read = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    setError(null);
    setBuilt(null);
    try {
      const { data } = await api.POST("/boqs/{boqId}/line-import/read", {
        params: { path: { boqId } },
        body: { file: f.name },
        bodySerializer: () => {
          const form = new FormData();
          form.append("file", f, f.name);
          return form;
        },
      });
      const all = data!.sheets;
      if (!all.length) return;
      const next = fromGuess(0, all[0]!.guess as Record<string, unknown>);
      setFileName(f.name);
      setSheets(all);
      setParams(next);
      rebuild(next, all);
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };

  const sheet = sheets[params.sheetIdx];
  const width = sheet ? Math.max(0, ...sheet.rows.slice(0, 50).map((r) => r.length)) : 0;
  const head = sheet?.rows[params.headerRow] ?? [];
  const cols = Array.from({ length: width }, (_, i) => i);
  const roles = system ? ROLES : ROLES.filter((r) => r !== "code");
  const colSelect = (role: Role) => (
    <label key={role} className="flex flex-col gap-1">
      <span className="label-caps text-muted-foreground">{t(`roles.${role}`)}</span>
      <NativeSelect
        value={params.mapping[role] ?? ""}
        onChange={(e) => update({ mapping: { ...params.mapping, [role]: e.target.value === "" ? undefined : Number(e.target.value) } })}
        data-testid={`line-import-col-${role}`}
      >
        <option value="">{role === "description" ? t("choose") : t("none")}</option>
        {cols.map((i) => (
          <option key={i} value={i}>
            {t("column", { letter: letter(i), header: head[i] || "", hasHeader: head[i] ? "yes" : "no" })}
          </option>
        ))}
      </NativeSelect>
    </label>
  );

  const apply = () => {
    if (!built?.items.length) return;
    add.mutate({ manualItems: built.items.map((i) => i.input) }, { onSuccess: () => onAdded(built.items.length) });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl" data-testid="line-import-dialog">
        <DialogHeader>
          <DialogTitle>{fileName ? t("titleFile", { name: fileName }) : t("title")}</DialogTitle>
          <DialogDescription>{t("intro")}</DialogDescription>
        </DialogHeader>
        <input
          ref={file}
          type="file"
          accept=".xlsx,.csv,.tsv,.txt"
          hidden
          data-testid="line-import-file"
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {!sheet ? (
          <div
            role="button"
            tabIndex={0}
            aria-busy={busy}
            className="flex cursor-pointer flex-col items-center gap-1 rounded-[var(--radius)] border border-dashed border-input p-8 text-center hover:bg-muted"
            onClick={() => file.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && file.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void read(e.dataTransfer.files[0]);
            }}
          >
            <strong>{busy ? t("reading") : t("drop")}</strong>
            <span className="text-muted-foreground">{t("orClick")}</span>
          </div>
        ) : (
          <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
            <div className="flex flex-wrap gap-4">
              {sheets.length > 1 && (
                <label className="flex flex-col gap-1">
                  <span className="label-caps text-muted-foreground">{t("sheet")}</span>
                  <NativeSelect
                    value={params.sheetIdx}
                    onChange={(e) => {
                      const i = Number(e.target.value);
                      const next = fromGuess(i, sheets[i]!.guess as Record<string, unknown>, params);
                      setParams(next);
                      rebuild(next, sheets);
                    }}
                  >
                    {sheets.map((s, i) => (
                      <option key={i} value={i}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="label-caps text-muted-foreground">{t("headerRow")}</span>
                <input
                  type="number"
                  className="h-8 w-20 rounded-[var(--radius)] border border-input bg-background px-2 tabular-nums"
                  min={1}
                  max={sheet.rows.length}
                  value={params.headerRow + 1}
                  onChange={(e) => update({ headerRow: Math.max(0, Math.min(sheet.rows.length - 1, Number(e.target.value) - 1)) })}
                  data-testid="line-import-header-row"
                />
              </label>
              {roles.map(colSelect)}
              <label className="flex flex-col gap-1">
                <span className="label-caps text-muted-foreground">{t("defaultUnit")}</span>
                <NativeSelect value={params.defaultUnit} onChange={(e) => update({ defaultUnit: e.target.value })} data-testid="line-import-default-unit">
                  <option value="">{t("none")}</option>
                  {UNIT_CHOICES.map((u) => (
                    <option key={u} value={u}>
                      {unitLabel(u)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label className="flex flex-col gap-1">
                <span className="label-caps text-muted-foreground">{tm("kind")}</span>
                <NativeSelect value={params.kind} onChange={(e) => update({ kind: e.target.value as Params["kind"] })} data-testid="line-import-kind">
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {tm(`kinds.${k}`)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            </div>
            <div className="overflow-x-auto rounded-[var(--radius)] border border-border">
              <table className="w-full text-ui">
                <tbody>
                  {sheet.rows.slice(params.headerRow, params.headerRow + PREVIEW_ROWS).map((r, n) => (
                    <tr key={n} className={n === 0 ? "border-b border-border font-semibold" : "border-b border-border last:border-0"}>
                      {cols.map((i) => (
                        <td key={i} className="max-w-48 truncate px-2 py-1">
                          {r[i]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {built && (
              <div className="flex flex-col gap-2 border-t border-border pt-3" data-testid="line-import-result">
                <p>{t("stats", { lines: built.stats.lines, toConfirm: built.stats.toConfirm, skipped: built.stats.skipped })}</p>
                {/* QA BUG-032 (contract C125): rows the BoQ already has as manual lines are left out, and said so. */}
                {(built.stats.existing ?? 0) > 0 && <p data-testid="line-import-existing">{t("existing", { existing: built.stats.existing ?? 0 })}</p>}
                {built.problems.length > 0 && (
                  <ul className="list-disc rounded-[var(--radius)] border-l-2 border-attention py-1 pl-6" data-testid="line-import-problems">
                    {built.problems.slice(0, 20).map((p) => (
                      <li key={p.row}>{t("problem", { row: p.row, message: p.message })}</li>
                    ))}
                    {built.problems.length > 20 && <li>{t("moreProblems", { n: built.problems.length - 20 })}</li>}
                  </ul>
                )}
                <ul className="flex max-h-56 flex-col overflow-auto rounded-[var(--radius)] border border-border p-2 tabular-nums">
                  {built.items.slice(0, PREVIEW_LINES).map((i) => (
                    <li key={i.input.item.id} className="flex gap-3">
                      <span className="flex-1 truncate">{String(i.input.item.description)}</span>
                      <span className="text-muted-foreground">{typeof i.input.item.quantity === "number" ? i.input.item.quantity : t("toConfirm")}</span>
                      <span className="w-12 text-muted-foreground">{unitLabel(i.input.item.unit)}</span>
                    </li>
                  ))}
                  {built.items.length > PREVIEW_LINES && <li className="text-muted-foreground">{t("more", { n: built.items.length - PREVIEW_LINES })}</li>}
                </ul>
              </div>
            )}
          </div>
        )}
        {error || add.error ? (
          <p role="alert" className="text-error" data-testid="line-import-error">
            {error ?? errorMessage(add.error)}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="button" disabled={!built?.items.length || busy} loading={add.isPending} reason={!busy && !add.isPending && t("applyNeeded")} reasonClassName="flex-row-reverse" onClick={apply} data-testid="line-import-apply">
            {t("apply", { n: built?.items.length ?? 0 })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
