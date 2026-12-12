"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import { usePriceSearch, usePricebooks, type EstimateLine, type PriceSearchResult } from "./api";
import { useMoney } from "./money";

/** A unit as lines and items are matched on (the API's rule: case, spaces and m² = m2 don't matter). */
export const unitKey = (unit: string) => unit.trim().toLowerCase().replace(/²/g, "2").replace(/³/g, "3").replace(/[\s^]/g, "");

/**
 * "Pick a price" (F20 §2): a search over the org's pricebooks (and, with vendors, the lists they share with the firm),
 * filtered by default to the line's unit, with text search. Picking sets the rate and remembers the match; another
 * unit needs a confirmation and is flagged. Matching is manual, never guessed (P33).
 */
export function PickPrice({ orgId, line, currency, busy, onPick, onClose }: {
  orgId: string;
  line: EstimateLine;
  currency: string;
  busy: boolean;
  onPick: (pick: { pricebookItemId: string; confirmUnitMismatch: boolean }) => void;
  onClose: () => void;
}) {
  const t = useTranslations("pricing.pick");
  const [q, setQ] = useState("");
  const [allUnits, setAllUnits] = useState(false);
  const [confirm, setConfirm] = useState<PriceSearchResult | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const results = usePriceSearch(orgId, q.trim(), allUnits ? null : line.unit);
  const books = usePricebooks(orgId);
  const money = useMoney();
  const fmt = useBoqFormat();
  const pick = (r: PriceSearchResult) => {
    if (unitKey(r.item.unit) !== unitKey(line.unit) && confirm?.item.id !== r.item.id) {
      setConfirm(r);
      return;
    }
    setPicked(r.item.id);
    onPick({ pricebookItemId: r.item.id, confirmUnitMismatch: unitKey(r.item.unit) !== unitKey(line.unit) });
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-4xl" data-testid="pricing-pick">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("line", { position: line.positionNo, description: line.description, unit: line.unit })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="w-72" data-testid="pricing-pick-search" />
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={allUnits} onChange={(e) => setAllUnits(e.target.checked)} data-testid="pricing-pick-all-units" />
            {t("allUnits")}
          </label>
        </div>
        {books.data && books.data.length === 0 && <p className="text-muted-foreground">{t("noPricebooks")}</p>}
        {results.isError && <InlineError error={results.error} onRetry={() => results.refetch()} />}
        {!results.data && !results.isError && <LoadingLines />}
        {results.data && (
          <div className="max-h-[50vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("pricebook")}</TableHead>
                  <TableHead>{t("ref")}</TableHead>
                  <TableHead>{t("description")}</TableHead>
                  <TableHead>{t("unit")}</TableHead>
                  <TableHead className="text-right">{t("rate")}</TableHead>
                  <TableHead>{t("priceDate")}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.data.map((r) => {
                  const otherCurrency = (r.currency ?? "").toUpperCase() !== currency.toUpperCase();
                  const otherUnit = unitKey(r.item.unit) !== unitKey(line.unit);
                  return (
                    <TableRow key={r.item.id} data-testid={`pricing-pick-${r.item.id}`}>
                      <TableCell>{r.ownerKind === "vendor" ? t("vendorList", { vendor: r.ownerName ?? "", name: r.pricebookName }) : r.pricebookName}</TableCell>
                      <TableCell className="tabular-nums">{r.item.ref}</TableCell>
                      <TableCell className="max-w-[20rem] whitespace-normal">{r.item.description}</TableCell>
                      <TableCell>
                        {r.item.unit}
                        {otherUnit && (
                          <Badge variant="outline" className="ml-2">
                            {t("otherUnit")}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(r.item.rate)} {r.currency}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {fmt.dateTime(new Date(`${r.item.priceDate}T00:00:00Z`), { timeZone: "UTC" })}
                        {r.stale && (
                          <Badge variant="outline" className="ml-2">
                            {t("stale")}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {otherCurrency ? (
                          <span className="text-muted-foreground">{t("otherCurrency")}</span>
                        ) : (
                          <Button size="sm" onClick={() => pick(r)} disabled={busy} loading={busy && picked === r.item.id} data-testid="pricing-pick-use">
                            {confirm?.item.id === r.item.id ? t("useAnyway") : t("use")}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {results.data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-muted-foreground">
                      {allUnits ? t("none") : t("noneInUnit", { unit: line.unit })}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
        {confirm && <p role="status" className="text-[var(--status-warning)]">{t("confirmUnit", { unit: confirm.item.unit, lineUnit: line.unit })}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
