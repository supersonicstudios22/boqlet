"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { InlineError } from "@/components/errors/inline-error";
import { usePricingError } from "./errors";
import { LoadingLines } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import { useRates, useSaveRates, type RateEntry, type RateEntryInput } from "./api";
import { useMoney, useTypedDecimal } from "./money";

/** A row being typed: every field as text, as the inputs hold it. */
export interface RateDraft {
  id?: string;
  code: string;
  description: string;
  unit: string;
  rate: string;
  currency: string;
  validFrom: string;
}

export const emptyDraft = (): RateDraft => ({ code: "", description: "", unit: "", rate: "", currency: "", validFrom: "" });

/** The entry to send: blanks left out, so the API fills its defaults (the org's currency, today). */
export function toInput(draft: RateDraft): RateEntryInput {
  return {
    ...(draft.id ? { id: draft.id } : {}),
    code: draft.code.trim(),
    unit: draft.unit.trim(),
    rate: draft.rate.trim(),
    ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    ...(draft.currency.trim() ? { currency: draft.currency.trim() } : {}),
    ...(draft.validFrom ? { validFrom: draft.validFrom } : {}),
  };
}

const fromEntry = (e: RateEntry): RateDraft => ({
  id: e.id,
  code: e.code,
  description: e.description ?? "",
  unit: e.unit,
  rate: e.rate,
  currency: e.currency,
  validFrom: e.validFrom,
});

/**
 * D-60: the firm's rate list, a rate per item code and unit from a date. A line of a BoQ whose item code (in the BoQ's
 * grouping classification) and unit match an entry is priced with the entry in force on the estimate's date.
 */
export function RateList({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const t = useTranslations("pricing.rates");
  const message = usePricingError();
  const rates = useRates(orgId);
  const save = useSaveRates(orgId);
  const money = useMoney();
  const typed = useTypedDecimal();
  const fmt = useBoqFormat();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<RateDraft | null>(null);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rates.data ?? []).filter((r) => !q || r.code.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q));
  }, [rates.data, query]);
  if (rates.isError && !rates.data) return <InlineError error={rates.error} onRetry={() => rates.refetch()} />;
  if (!rates.data) return <LoadingLines />;
  const submit = () => {
    if (!draft) return;
    const rate = typed.read(draft.rate);
    if (rate === undefined) return void toast.error(typed.problem(draft.rate));
    save.mutate({ upsert: [toInput({ ...draft, rate })] }, { onSuccess: () => setDraft(null) });
  };
  return (
    <section className="flex flex-col gap-3" data-testid="pricing-rates">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="label-caps">{t("title")}</h3>
          <p className="max-w-2xl text-muted-foreground">{t("intro")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="w-56" />
          {canEdit && (
            <Button onClick={() => setDraft(emptyDraft())} disabled={!!draft} data-testid="pricing-rate-add">
              {t("add")}
            </Button>
          )}
        </div>
      </div>
      {save.isError && (
        <p role="alert" className="text-error">
          {message(save.error)}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("code")}</TableHead>
            <TableHead>{t("description")}</TableHead>
            <TableHead>{t("unit")}</TableHead>
            <TableHead className="text-right">{t("rate")}</TableHead>
            <TableHead>{t("currency")}</TableHead>
            <TableHead>{t("validFrom")}</TableHead>
            {canEdit && <TableHead>{t("actions")}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {draft && !draft.id && <DraftRow draft={draft} onChange={setDraft} onSave={submit} onCancel={() => setDraft(null)} busy={save.isPending} saving={save.isPending && !!save.variables?.upsert} />}
          {shown.map((r) =>
            draft && draft.id === r.id ? (
              <DraftRow key={r.id} draft={draft} onChange={setDraft} onSave={submit} onCancel={() => setDraft(null)} busy={save.isPending} saving={save.isPending && !!save.variables?.upsert} />
            ) : (
              <TableRow key={r.id} data-testid={`pricing-rate-${r.code}`}>
                <TableCell className="tabular-nums">{r.code}</TableCell>
                <TableCell className="max-w-[24rem] whitespace-normal">{r.description}</TableCell>
                <TableCell>{r.unit}</TableCell>
                <TableCell className="text-right tabular-nums">{money(r.rate)}</TableCell>
                <TableCell>{r.currency}</TableCell>
                <TableCell className="tabular-nums">{fmt.dateTime(new Date(`${r.validFrom}T00:00:00Z`), { timeZone: "UTC" })}</TableCell>
                {canEdit && (
                  <TableCell className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setDraft({ ...fromEntry(r), rate: typed.shown(r.rate) })} disabled={!!draft}>
                      {t("edit")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => save.mutate({ delete: [r.id] })} disabled={save.isPending}
                      loading={save.isPending && save.variables?.delete?.[0] === r.id}>
                      {t("delete")}
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ),
          )}
          {shown.length === 0 && !draft && (
            <TableRow>
              <TableCell colSpan={canEdit ? 7 : 6} className="text-muted-foreground">
                {rates.data.length === 0 ? t("empty") : t("noMatch")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </section>
  );
}

function DraftRow({ draft, onChange, onSave, onCancel, busy, saving }: {
  draft: RateDraft;
  onChange: (d: RateDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  busy: boolean;
  saving: boolean;
}) {
  const t = useTranslations("pricing.rates");
  const field = (key: keyof RateDraft, label: string, extra?: { type?: string; className?: string }) => (
    <Input
      value={draft[key] ?? ""}
      type={extra?.type}
      className={extra?.className}
      aria-label={label}
      data-testid={`pricing-rate-draft-${key}`}
      onChange={(e) => onChange({ ...draft, [key]: e.target.value })}
    />
  );
  return (
    <TableRow data-testid="pricing-rate-draft">
      <TableCell>{field("code", t("code"))}</TableCell>
      <TableCell>{field("description", t("description"))}</TableCell>
      <TableCell>{field("unit", t("unit"), { className: "w-20" })}</TableCell>
      <TableCell>{field("rate", t("rate"), { className: "w-28 text-right" })}</TableCell>
      <TableCell>{field("currency", t("currency"), { className: "w-20" })}</TableCell>
      <TableCell>{field("validFrom", t("validFrom"), { type: "date" })}</TableCell>
      <TableCell className="flex gap-1">
        <Button size="sm" onClick={onSave} disabled={busy || !draft.code.trim() || !draft.unit.trim() || !draft.rate.trim()} loading={saving} data-testid="pricing-rate-save">
          {t("save")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </TableCell>
    </TableRow>
  );
}
