"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { saveFile } from "@/api/hooks/exports";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import {
  requestWorkbook,
  useDeclineRequest,
  useFillMyOffer,
  useImportMyOffer,
  useMyOffer,
  useMyRequest,
  useMyRequestLines,
  useMyRequests,
  useSaveMyOffer,
  useSubmitMyOffer,
  useVendorPriceSearch,
  type Offer,
  type OfferRequestLine,
  type VendorRequestDetail,
} from "./api";
import { usePricingError } from "./errors";
import { useMoney, useTypedDecimal } from "./money";
import { unitKey } from "./pick-price";

/** `/vendor/requests` (F11 vendor §2): every request from every linked firm, open ones first. */
export function VendorRequests() {
  const t = useTranslations("pricing.vendorRequests");
  const requests = useMyRequests();
  const fmt = useBoqFormat();
  if (requests.isError && !requests.data) return <InlineError error={requests.error} onRetry={() => requests.refetch()} />;
  if (!requests.data) return <LoadingLines />;
  return (
    <section className="flex flex-col gap-3" data-testid="vendor-requests">
      <h1 className="display text-display-sm">{t("title")}</h1>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("firm")}</TableHead>
            <TableHead>{t("request")}</TableHead>
            <TableHead>{t("deadline")}</TableHead>
            <TableHead>{t("status")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.data.map((r) => (
            <TableRow key={r.invitationId} data-testid={`vendor-request-${r.requestName}`}>
              <TableCell>{r.firmName}</TableCell>
              <TableCell>
                <Link className="text-link hover:underline" href={`/vendor/requests/${r.invitationId}`}>
                  {r.requestName}
                </Link>
                {r.needsResubmit && (
                  <Badge variant="outline" className="ml-2">
                    {t("resubmit")}
                  </Badge>
                )}
              </TableCell>
              <TableCell className="tabular-nums">{r.deadline ? fmt.dateTime(new Date(r.deadline), { dateStyle: "medium", timeStyle: "short" }) : t("noDeadline")}</TableCell>
              <TableCell>{r.requestStatus === "open" ? t(`invitation.${r.status}`) : t(`request.${r.requestStatus}`)}</TableCell>
            </TableRow>
          ))}
          {requests.data.length === 0 && (
            <TableRow>
              <TableCell colSpan={4} className="text-muted-foreground">
                {t("empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </section>
  );
}

/**
 * `/vendor/requests/{invitationId}` (F11 vendor §3–§6): the firm's message and the request's lines (the current update),
 * a rate and a note per line (saved as typed), "Fill from my pricebook" (the vendor's remembered matches for this firm,
 * nothing guessed), a pick from the vendor's own pricebooks (remembered for this firm), the workbook round-trip,
 * submit, withdraw, decline. After the deadline or close it is read-only.
 */
export function VendorRequest({ invitationId }: { invitationId: string }) {
  const detail = useMyRequest(invitationId);
  const lines = useMyRequestLines(invitationId);
  const offer = useMyOffer(invitationId);
  const failed = detail.error ?? lines.error ?? offer.error;
  if (failed && !(detail.data && lines.data && offer.data)) return <InlineError error={failed} onRetry={() => void Promise.all([detail.refetch(), lines.refetch(), offer.refetch()])} />;
  if (!detail.data || !lines.data || !offer.data) return <LoadingLines />;
  return <RequestPage invitationId={invitationId} detail={detail.data} lines={lines.data} offer={offer.data} />;
}

function RequestPage({ invitationId, detail, lines, offer }: { invitationId: string; detail: VendorRequestDetail; lines: OfferRequestLine[]; offer: Offer }) {
  const t = useTranslations("pricing.vendorRequests");
  const message = usePricingError();
  const money = useMoney();
  const fmt = useBoqFormat();
  const save = useSaveMyOffer(invitationId);
  const fill = useFillMyOffer(invitationId);
  const submit = useSubmitMyOffer(invitationId);
  const importFile = useImportMyOffer(invitationId);
  const decline = useDeclineRequest(invitationId);
  const upload = useRef<HTMLInputElement>(null);
  const typed = useTypedDecimal();
  const [terms, setTerms] = useState({ notes: offer.notes ?? "", qualifications: offer.qualifications ?? "", validUntil: offer.validUntil ?? "", exchangeRate: typed.shown(offer.exchangeRate) });
  const [reason, setReason] = useState("");
  const [declining, setDeclining] = useState(false);
  const [picking, setPicking] = useState<OfferRequestLine | null>(null);
  const editable = detail.canEdit;
  const byKey = new Map(offer.lines.map((l) => [l.lineKey, l]));
  const failure = save.error ?? fill.error ?? submit.error ?? importFile.error ?? decline.error;
  const report = offer.lastImportReport;
  const saveLine = (lineKey: string, change: { rate?: string | null; note?: string; pricebookItemId?: string }) =>
    save.mutate({ lines: [{ lineKey, ...change }] });
  return (
    <section className="flex flex-col gap-4" data-testid="vendor-request">
      <div className="flex flex-col gap-1">
        <span className="label-caps text-muted-foreground">{detail.firmName}</span>
        <h1 className="display text-display-sm">{detail.requestName}</h1>
        <p className="flex flex-wrap gap-x-4 text-muted-foreground">
          <span>{detail.deadline ? t("dueBy", { deadline: fmt.dateTime(new Date(detail.deadline), { dateStyle: "medium", timeStyle: "short" }) }) : t("noDeadline")}</span>
          <span>{t("currency", { currency: detail.currency ?? "" })}</span>
          {!detail.allowPartial && <span>{t("allLines")}</span>}
        </p>
      </div>
      {detail.message && <p className="max-w-3xl whitespace-pre-wrap rounded-md border border-border p-3">{detail.message}</p>}
      {detail.updateSummary && (
        <p role="status" className="border-l-2 border-[var(--status-attention)] pl-3" data-testid="vendor-request-update">
          {t("updated", { added: detail.updateSummary.added ?? 0, changed: detail.updateSummary.changed ?? 0, removed: detail.updateSummary.removed ?? 0 })}
        </p>
      )}
      {detail.paused && <p role="status" className="text-muted-foreground">{t("paused")}</p>}
      {!editable && <p role="status" className="text-muted-foreground" data-testid="vendor-request-readonly">{t("readOnly")}</p>}
      <div className="flex flex-wrap items-center gap-2" data-testid="vendor-offer-status">
        <Badge variant="outline">{t(`offerStatus.${offer.status}`)}</Badge>
        {offer.changedSinceSubmit && <Badge variant="outline">{t("changedSinceSubmit")}</Badge>}
        {detail.status === "declined" && <Badge variant="outline">{t("declined")}</Badge>}
        <span className="tabular-nums">{t("total", { total: offer.total === null || offer.total === undefined ? "—" : money(offer.total), currency: detail.currency ?? "" })}</span>
        {(offer.missingRates ?? 0) > 0 && <span className="text-muted-foreground">{t("missing", { count: offer.missingRates ?? 0 })}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {editable && (
          <Button variant="outline" onClick={() => fill.mutate(undefined)} loading={fill.isPending} data-testid="vendor-offer-fill">
            {t("fill")}
          </Button>
        )}
        <Button variant="outline" onClick={async () => saveFile(await requestWorkbook(invitationId), `${detail.requestName}.xlsx`)}>
          {t("download")}
        </Button>
        {editable && (
          <>
            <Button variant="outline" onClick={() => upload.current?.click()} loading={importFile.isPending}>
              {t("upload")}
            </Button>
            <input ref={upload} type="file" accept=".xlsx,.csv" hidden aria-label={t("upload")}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) importFile.mutate(file);
                e.target.value = "";
              }} />
            <Button onClick={() => submit.mutate("submit")} disabled={submit.isPending} loading={submit.isPending && submit.variables === "submit"} data-testid="vendor-offer-submit">
              {offer.status === "submitted" ? t("resubmit") : t("submit")}
            </Button>
            {offer.status === "submitted" && (
              <Button variant="outline" onClick={() => submit.mutate("withdraw")} disabled={submit.isPending} loading={submit.isPending && submit.variables === "withdraw"} data-testid="vendor-offer-withdraw">
                {t("withdraw")}
              </Button>
            )}
            {detail.status !== "declined" && (
              <Button variant="ghost" onClick={() => setDeclining(true)}>
                {t("decline")}
              </Button>
            )}
          </>
        )}
      </div>
      {fill.isSuccess && <p role="status" className="text-muted-foreground">{t("filled")}</p>}
      {report && (
        <p role="status" className="text-muted-foreground" data-testid="vendor-offer-import-report">
          {t("importReport", { matched: report.matched ?? 0, rows: report.rows ?? 0, unknown: report.unknownRows?.length ?? 0, invalid: report.invalid?.length ?? 0 })}
        </p>
      )}
      {failure && (
        <p role="alert" className="text-error">
          {message(failure)}
        </p>
      )}
      {declining && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
            e.preventDefault();
            decline.mutate(reason.trim(), { onSuccess: () => setDeclining(false) });
          }}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("declineReason")} aria-label={t("declineReason")} className="w-80" />
          <Button type="submit" variant="destructive" loading={decline.isPending}>
            {t("confirmDecline")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setDeclining(false)}>
            {t("cancel")}
          </Button>
        </form>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("no")}</TableHead>
            <TableHead>{t("code")}</TableHead>
            <TableHead>{t("description")}</TableHead>
            <TableHead>{t("unit")}</TableHead>
            <TableHead className="text-right">{t("quantity")}</TableHead>
            <TableHead className="text-right">{t("rate")}</TableHead>
            <TableHead className="text-right">{t("amount")}</TableHead>
            <TableHead>{t("note")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => {
            const mine = byKey.get(line.lineKey);
            return (
              <TableRow key={line.lineKey} data-testid={`vendor-line-${line.positionNo}`} className={line.changedInUpdate && line.changedInUpdate !== "unchanged" ? "bg-accent/40" : undefined}>
                <TableCell className="tabular-nums">{line.positionNo}</TableCell>
                <TableCell className="tabular-nums">{line.code}</TableCell>
                <TableCell className="max-w-[28rem] whitespace-normal">
                  {line.description}
                  {line.changedInUpdate && line.changedInUpdate !== "unchanged" && (
                    <Badge variant="outline" className="ml-2">
                      {t(`change.${line.changedInUpdate}`)}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{line.unit}</TableCell>
                <TableCell className="text-right tabular-nums">{line.quantity === null ? t("toConfirm") : fmt.number(line.quantity)}</TableCell>
                <TableCell className="text-right">
                  {editable ? (
                    <span className="flex items-center justify-end gap-1">
                      <Input key={`${line.lineKey}-${mine?.rate ?? ""}`} defaultValue={typed.shown(mine?.rate)} inputMode="decimal" aria-label={t("rateFor", { position: line.positionNo })}
                        className="w-28 text-right tabular-nums" data-testid="vendor-line-rate"
                        onBlur={(e) => {
                          const value = e.target.value.trim();
                          if (value === typed.shown(mine?.rate)) return;
                          const rate = typed.read(value);
                          if (rate === undefined) return void toast.error(typed.problem(value));
                          saveLine(line.lineKey, { rate: rate || null });
                        }} />
                      <Button size="sm" variant="ghost" onClick={() => setPicking(line)} data-testid="vendor-line-pick">
                        {t("pick")}
                      </Button>
                    </span>
                  ) : (
                    <span className="tabular-nums">{mine?.rate ? money(mine.rate) : ""}</span>
                  )}
                  {mine?.remembered && <Badge variant="outline" className="ml-1">{t("remembered")}</Badge>}
                  {mine?.carried && <Badge variant="outline" className="ml-1">{t("carried")}</Badge>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{mine?.amount ? money(mine.amount) : ""}</TableCell>
                <TableCell>
                  {editable ? (
                    <Input key={`${line.lineKey}-note-${mine?.note ?? ""}`} defaultValue={mine?.note ?? ""} aria-label={t("noteFor", { position: line.positionNo })} className="w-44"
                      onBlur={(e) => {
                        if (e.target.value.trim() !== (mine?.note ?? "")) saveLine(line.lineKey, { note: e.target.value.trim() });
                      }} />
                  ) : (
                    mine?.note
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {editable && (
        <form className="flex max-w-3xl flex-col gap-3" onSubmit={(e) => {
            e.preventDefault();
            const exchangeRate = typed.read(terms.exchangeRate);
            if (exchangeRate === undefined) return void toast.error(typed.problem(terms.exchangeRate));
            save.mutate({ notes: terms.notes, qualifications: terms.qualifications, validUntil: terms.validUntil || undefined, exchangeRate });
          }}>
          <label className="grid gap-1">
            <span className="label-caps text-muted-foreground">{t("notes")}</span>
            <textarea value={terms.notes} onChange={(e) => setTerms({ ...terms, notes: e.target.value })} className="min-h-20 rounded-md border border-input bg-transparent p-2" />
          </label>
          <label className="grid gap-1">
            <span className="label-caps text-muted-foreground">{t("qualifications")}</span>
            <textarea value={terms.qualifications} onChange={(e) => setTerms({ ...terms, qualifications: e.target.value })} className="min-h-20 rounded-md border border-input bg-transparent p-2" />
          </label>
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1">
              <span className="label-caps text-muted-foreground">{t("validUntil")}</span>
              <Input type="date" value={terms.validUntil} onChange={(e) => setTerms({ ...terms, validUntil: e.target.value })} className="w-44" />
            </label>
            <label className="grid gap-1">
              <span className="label-caps text-muted-foreground">{t("exchangeRate", { currency: detail.currency ?? "" })}</span>
              <Input value={terms.exchangeRate} onChange={(e) => setTerms({ ...terms, exchangeRate: e.target.value })} inputMode="decimal" className="w-32" />
            </label>
          </div>
          <Button type="submit" className="self-start" variant="outline" disabled={save.isPending} loading={save.isPending && !save.variables?.lines}>
            {t("saveTerms")}
          </Button>
        </form>
      )}
      {picking && (
        <PickOwnPrice line={picking} busy={save.isPending} onClose={() => setPicking(null)}
          onPick={(pricebookItemId) => save.mutate({ lines: [{ lineKey: picking.lineKey, pricebookItemId }] }, { onSuccess: () => setPicking(null) })} />
      )}
    </section>
  );
}

/** A pick from the vendor's own pricebooks (F11 vendor §3): by text and, by default, the line's unit; remembered for this firm. */
function PickOwnPrice({ line, busy, onPick, onClose }: { line: OfferRequestLine; busy: boolean; onPick: (pricebookItemId: string) => void; onClose: () => void }) {
  const t = useTranslations("pricing.pick");
  const [q, setQ] = useState("");
  const [allUnits, setAllUnits] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const results = useVendorPriceSearch(q.trim(), allUnits ? null : line.unit);
  const money = useMoney();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl" data-testid="vendor-pick">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("line", { position: line.positionNo, description: line.description, unit: line.unit })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="w-72" />
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={allUnits} onChange={(e) => setAllUnits(e.target.checked)} />
            {t("allUnits")}
          </label>
        </div>
        {results.isError && <InlineError error={results.error} onRetry={() => results.refetch()} />}
        {!results.data && !results.isError && <LoadingLines />}
        {results.data && (
          <div className="max-h-[50vh] overflow-auto">
            <Table>
              <TableBody>
                {results.data.map((r) => (
                  <TableRow key={r.item.id}>
                    <TableCell>{r.pricebookName}</TableCell>
                    <TableCell className="max-w-[18rem] whitespace-normal">{r.item.description}</TableCell>
                    <TableCell>
                      {r.item.unit}
                      {unitKey(r.item.unit) !== unitKey(line.unit) && (
                        <Badge variant="outline" className="ml-2">
                          {t("otherUnit")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money(r.item.rate)} {r.currency}
                    </TableCell>
                    <TableCell>
                      <Button size="sm" onClick={() => { setPicked(r.item.id); onPick(r.item.id); }} disabled={busy} loading={busy && picked === r.item.id} data-testid="vendor-pick-use">
                        {t("use")}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {results.data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-muted-foreground">
                      {allUnits ? t("none") : t("noneInUnit", { unit: line.unit })}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
