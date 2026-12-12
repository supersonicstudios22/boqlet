"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { saveFile } from "@/api/hooks/exports";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import {
  pricebookCsv,
  useCopyPricebook,
  useCreateOwnerPricebook,
  useDeletePriceMatch,
  useDeletePricebook,
  useImportPricebook,
  usePriceMatches,
  useOwnerPricebooks,
  usePricebookItems,
  useSaveItems,
  type Pricebook,
  type PricebookImportResult,
  type PricebookItem,
  type PricebookItemInput,
} from "./api";
import { usePricingError } from "./errors";
import { useMoney, useTypedDecimal } from "./money";

/** An item as its editor row types it. */
interface ItemDraft {
  id?: string;
  ref: string;
  description: string;
  unit: string;
  rate: string;
  trade: string;
  priceDate: string;
  notes: string;
}

const emptyItem = (): ItemDraft => ({ ref: "", description: "", unit: "", rate: "", trade: "", priceDate: "", notes: "" });

/** The item to send: the price date only when typed (else the API sets it when the rate changes). */
export function itemInput(d: ItemDraft): PricebookItemInput {
  return {
    ...(d.id ? { id: d.id } : {}),
    ref: d.ref.trim(),
    description: d.description.trim(),
    unit: d.unit.trim(),
    rate: d.rate.trim(),
    trade: d.trade.trim(),
    notes: d.notes.trim(),
    ...(d.priceDate ? { priceDate: d.priceDate } : {}),
  };
}

/** The changes to apply from an import's proposal: the removals only when asked for. */
export function importBatch(result: PricebookImportResult, removeMissing: boolean) {
  return { upsert: result.upsert, delete: removeMissing ? result.delete : [] };
}

/**
 * F20 §1: the firm's pricebooks, in org settings › Pricing. A list (name, currency, items, last change); one opened
 * is a table of items to add, change and delete, an Excel/CSV upload reviewed before anything is saved, a CSV
 * download (or an empty template), copy and delete. Remembered matches (F20 §3) below, to review and remove.
 * A vendor (`vendor`, F17) keeps their own the same way in the vendor area, without the firm's matches.
 */
export function Pricebooks({ orgId, vendor, canEdit }: { orgId?: string; vendor?: boolean; canEdit: boolean }) {
  const t = useTranslations("pricing.pricebooks");
  const message = usePricingError();
  const owner = vendor || !orgId ? ("vendor" as const) : { orgId };
  const books = useOwnerPricebooks(owner);
  const create = useCreateOwnerPricebook(owner);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const fmt = useBoqFormat();
  if (books.isError && !books.data) return <InlineError error={books.error} onRetry={() => books.refetch()} />;
  if (!books.data) return <LoadingLines />;
  const opened = books.data.find((b) => b.id === open);
  return (
    <section className="flex flex-col gap-3" data-testid="pricing-pricebooks">
      <div className="flex flex-col gap-1">
        <h3 className="label-caps">{t("title")}</h3>
        <p className="max-w-2xl text-muted-foreground">{t("intro")}</p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("name")}</TableHead>
            <TableHead>{t("currency")}</TableHead>
            <TableHead className="text-right">{t("items")}</TableHead>
            <TableHead>{t("updated")}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {books.data.map((b) => (
            <TableRow key={b.id} data-testid={`pricing-pricebook-${b.name}`}>
              <TableCell>{b.name}</TableCell>
              <TableCell>{b.currency}</TableCell>
              <TableCell className="text-right tabular-nums">{fmt.number(b.itemCount)}</TableCell>
              <TableCell className="tabular-nums">{b.updatedAt && fmt.dateTime(new Date(b.updatedAt), { dateStyle: "medium" })}</TableCell>
              <TableCell>
                <Button size="sm" variant={open === b.id ? "secondary" : "ghost"} onClick={() => setOpen(open === b.id ? null : b.id)}>
                  {open === b.id ? t("close") : t("open")}
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {books.data.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="text-muted-foreground">
                {t("empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {canEdit && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate({ name: name.trim(), currency: currency.trim() || undefined }, { onSuccess: (b) => { setName(""); setOpen(b.id); } });
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("newName")} aria-label={t("newName")} className="w-64" data-testid="pricing-pricebook-name" />
          <Input value={currency} onChange={(e) => setCurrency(e.target.value)} placeholder={t("newCurrency")} aria-label={t("newCurrency")} className="w-40" />
          <Button type="submit" disabled={!name.trim()} loading={create.isPending} data-testid="pricing-pricebook-create">
            {t("create")}
          </Button>
          {create.isError && (
            <p role="alert" className="text-error">
              {message(create.error)}
            </p>
          )}
        </form>
      )}
      {opened && <PricebookEditor key={opened.id} book={opened} canEdit={canEdit} onGone={() => setOpen(null)} />}
      {owner !== "vendor" && <Matches orgId={owner.orgId} canEdit={canEdit} />}
    </section>
  );
}

/** One pricebook's items; read-only for a vendor's list a firm sees (`book.readOnly`, F17). */
export function PricebookEditor({ book, canEdit: mayEdit, onGone }: { book: Pricebook; canEdit: boolean; onGone: () => void }) {
  const canEdit = mayEdit && !book.readOnly;
  const t = useTranslations("pricing.pricebooks");
  const message = usePricingError();
  const [q, setQ] = useState("");
  const items = usePricebookItems(book.id, q.trim());
  const save = useSaveItems(book.id);
  const copy = useCopyPricebook();
  const remove = useDeletePricebook();
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const money = useMoney();
  const typed = useTypedDecimal();
  const fmt = useBoqFormat();
  const saveDraft = (d: ItemDraft) => {
    const rate = typed.read(d.rate);
    if (rate === undefined) return void toast.error(typed.problem(d.rate));
    save.mutate({ upsert: [itemInput({ ...d, rate })] }, { onSuccess: () => setDraft(null) });
  };
  const download = async (empty: boolean) => saveFile(await pricebookCsv(book.id, empty), `${book.name}${empty ? "-template" : ""}.csv`);
  const failure = save.error ?? copy.error ?? remove.error;
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-4" data-testid="pricing-pricebook-editor">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-ui font-semibold">{book.name}</h4>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="w-56" />
        <Button size="sm" variant="outline" onClick={() => void download(false)}>
          {t("downloadCsv")}
        </Button>
        <Button size="sm" variant="outline" onClick={() => void download(true)}>
          {t("downloadTemplate")}
        </Button>
        {canEdit && (
          <>
            <Button size="sm" variant="outline" onClick={() => setDraft(emptyItem())} disabled={!!draft} data-testid="pricing-item-add">
              {t("addItem")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => copy.mutate(book.id)} loading={copy.isPending}>
              {t("copy")}
            </Button>
            {confirmDelete ? (
              <Button size="sm" variant="destructive" onClick={() => remove.mutate(book.id, { onSuccess: onGone })} loading={remove.isPending}>
                {t("confirmDelete")}
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>
                {t("delete")}
              </Button>
            )}
          </>
        )}
      </div>
      {failure && (
        <p role="alert" className="text-error">
          {message(failure)}
        </p>
      )}
      {canEdit && <ImportPanel book={book} />}
      {items.isError && <InlineError error={items.error} onRetry={() => items.refetch()} />}
      {!items.data && !items.isError && <LoadingLines />}
      {items.data && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("ref")}</TableHead>
              <TableHead>{t("description")}</TableHead>
              <TableHead>{t("unit")}</TableHead>
              <TableHead className="text-right">{t("rate")}</TableHead>
              <TableHead>{t("trade")}</TableHead>
              <TableHead>{t("priceDate")}</TableHead>
              <TableHead>{t("notes")}</TableHead>
              {canEdit && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {draft && !draft.id && <ItemRow draft={draft} onChange={setDraft} onCancel={() => setDraft(null)} busy={save.isPending} saving={save.isPending && !!save.variables?.upsert} onSave={() => saveDraft(draft)} />}
            {items.data.map((item) =>
              draft && draft.id === item.id ? (
                <ItemRow key={item.id} draft={draft} onChange={setDraft} onCancel={() => setDraft(null)} busy={save.isPending} saving={save.isPending && !!save.variables?.upsert} onSave={() => saveDraft(draft)} />
              ) : (
                <TableRow key={item.id} data-testid={`pricing-item-${item.ref || item.description}`}>
                  <TableCell className="tabular-nums">{item.ref}</TableCell>
                  <TableCell className="max-w-[24rem] whitespace-normal">{item.description}</TableCell>
                  <TableCell>{item.unit}</TableCell>
                  <TableCell className="text-right tabular-nums" title={history(item, money)}>
                    {money(item.rate)}
                  </TableCell>
                  <TableCell>{item.trade}</TableCell>
                  <TableCell className="tabular-nums">{fmt.dateTime(new Date(`${item.priceDate}T00:00:00Z`), { timeZone: "UTC" })}</TableCell>
                  <TableCell className="max-w-[16rem] whitespace-normal">{item.notes}</TableCell>
                  {canEdit && (
                    <TableCell className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setDraft({ ...fromItem(item), rate: typed.shown(item.rate) })} disabled={!!draft}>
                        {t("edit")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => save.mutate({ delete: [item.id] })} disabled={save.isPending}
                        loading={save.isPending && save.variables?.delete?.[0] === item.id}>
                        {t("deleteItem")}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ),
            )}
            {items.data.length === 0 && !draft && (
              <TableRow>
                <TableCell colSpan={canEdit ? 8 : 7} className="text-muted-foreground">
                  {t("noItems")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/** The earlier rates of an item, newest first, for the rate cell's tooltip (F20 §1: every change keeps the previous rate). */
function history(item: PricebookItem, money: (v: string) => string): string | undefined {
  if (!item.history?.length) return undefined;
  return [...item.history].reverse().map((h) => `${money(h.rate ?? "")} (${h.priceDate ?? ""})`).join(" · ");
}

const fromItem = (item: PricebookItem): ItemDraft => ({
  id: item.id,
  ref: item.ref ?? "",
  description: item.description,
  unit: item.unit,
  rate: item.rate,
  trade: item.trade ?? "",
  priceDate: item.priceDate,
  notes: item.notes ?? "",
});

function ItemRow({ draft, onChange, onSave, onCancel, busy, saving }: { draft: ItemDraft; onChange: (d: ItemDraft) => void; onSave: () => void; onCancel: () => void; busy: boolean; saving: boolean }) {
  const t = useTranslations("pricing.pricebooks");
  const field = (key: keyof ItemDraft, label: string, extra?: { type?: string; className?: string }) => (
    <Input value={draft[key] ?? ""} type={extra?.type} className={extra?.className} aria-label={label} data-testid={`pricing-item-draft-${key}`} onChange={(e) => onChange({ ...draft, [key]: e.target.value })} />
  );
  return (
    <TableRow data-testid="pricing-item-draft">
      <TableCell>{field("ref", t("ref"), { className: "w-24" })}</TableCell>
      <TableCell>{field("description", t("description"))}</TableCell>
      <TableCell>{field("unit", t("unit"), { className: "w-20" })}</TableCell>
      <TableCell>{field("rate", t("rate"), { className: "w-28 text-right" })}</TableCell>
      <TableCell>{field("trade", t("trade"), { className: "w-28" })}</TableCell>
      <TableCell>{field("priceDate", t("priceDate"), { type: "date" })}</TableCell>
      <TableCell>{field("notes", t("notes"))}</TableCell>
      <TableCell className="flex gap-1">
        <Button size="sm" onClick={onSave} disabled={busy || !draft.description.trim() || !draft.unit.trim() || !draft.rate.trim()} loading={saving} data-testid="pricing-item-save">
          {t("save")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </TableCell>
    </TableRow>
  );
}

/** Upload a filled file: the proposed changes and problems by row are shown; nothing is saved until Apply (F20 §1). */
function ImportPanel({ book }: { book: Pricebook }) {
  const t = useTranslations("pricing.import");
  const message = usePricingError();
  const read = useImportPricebook(book.id);
  const save = useSaveItems(book.id);
  const [removeMissing, setRemoveMissing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const result = read.data;
  return (
    <div className="flex flex-col gap-2" data-testid="pricing-import">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept=".xlsx,.csv,.tsv,.txt"
          className="hidden"
          data-testid="pricing-import-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) read.mutate(file);
            e.target.value = "";
          }}
        />
        <Button size="sm" variant="outline" onClick={() => input.current?.click()} loading={read.isPending}>
          {t("upload")}
        </Button>
        <span className="text-muted-foreground">{t("hint")}</span>
      </div>
      {read.isError && (
        <p role="alert" className="text-error">
          {message(read.error)}
        </p>
      )}
      {result && !save.isSuccess && (
        <div className="flex flex-col gap-2 rounded-md bg-muted/40 p-3" data-testid="pricing-import-review">
          <p data-testid="pricing-import-summary">
            {t("summary", { added: result.summary?.added ?? 0, changed: result.summary?.changed ?? 0, removed: result.summary?.removed ?? 0 })}
          </p>
          {result.problems.length > 0 && (
            <ul className="list-disc pl-5 text-error" data-testid="pricing-import-problems">
              {result.problems.slice(0, 50).map((p, i) => (
                <li key={i}>{t("problem", { row: p.row, column: p.column ?? "", message: p.message })}</li>
              ))}
            </ul>
          )}
          {result.upsert.length > 0 && (
            <ul className="max-h-48 overflow-auto pl-5 text-ui" data-testid="pricing-import-changes">
              {result.upsert.slice(0, 200).map((item, i) => (
                <li key={i}>{t(item.id ? "changedItem" : "addedItem", { ref: item.ref ?? "", description: item.description, unit: item.unit, rate: item.rate })}</li>
              ))}
            </ul>
          )}
          {result.delete.length > 0 && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={removeMissing} onChange={(e) => setRemoveMissing(e.target.checked)} />
              {t("removeMissing", { count: result.delete.length })}
            </label>
          )}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => save.mutate(importBatch(result, removeMissing))} disabled={result.upsert.length === 0 && !(removeMissing && result.delete.length)} loading={save.isPending} data-testid="pricing-import-apply">
              {t("apply")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => read.reset()}>
              {t("discard")}
            </Button>
          </div>
          {save.isError && (
            <p role="alert" className="text-error">
              {message(save.error)}
            </p>
          )}
        </div>
      )}
      {save.isSuccess && <p role="status" className="text-muted-foreground">{t("applied")}</p>}
    </div>
  );
}

/** F20 §3: the org's remembered matches; one whose item was deleted points nowhere and is listed first for cleanup. */
function Matches({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const t = useTranslations("pricing.matches");
  const matches = usePriceMatches(orgId);
  const remove = useDeletePriceMatch();
  if (!matches.data || matches.data.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" data-testid="pricing-matches">
      <h4 className="label-caps">{t("title")}</h4>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("key")}</TableHead>
            <TableHead>{t("unit")}</TableHead>
            <TableHead>{t("item")}</TableHead>
            {canEdit && <TableHead />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {matches.data.map((m) => (
            <TableRow key={m.id}>
              <TableCell>{m.key.itemCode ?? m.key.text}</TableCell>
              <TableCell>{m.key.unit}</TableCell>
              <TableCell>{m.pointsNowhere ? <span className="text-[var(--status-warning)]">{t("nowhere")}</span> : t("points", { pricebook: m.pricebookName ?? "", ref: m.itemRef ?? "", description: m.itemDescription ?? "" })}</TableCell>
              {canEdit && (
                <TableCell>
                  <Button size="sm" variant="ghost" onClick={() => remove.mutate(m.id)} disabled={remove.isPending}
                    loading={remove.isPending && remove.variables === m.id}>
                    {t("remove")}
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
