"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useOrg, useOrgScope } from "@/features/orgs/org-context";
import { useSendOfferRequest, useVendors, type OfferRequestCreate } from "./api";
import { usePricingError } from "./errors";
import { pricingOn } from "./register";

/**
 * "Request offers" on the lines ticked in the sheet (`sheet.selectionActions`, F11 §1): only where the module is on
 * for the org; the API checks the project role (lead, estimator, approver).
 */
export function RequestOffersAction({ boqId, lineKeys }: { boqId: string; runId: string; lineKeys: string[] }) {
  const t = useTranslations("pricing.offers");
  const scope = useOrgScope();
  const [open, setOpen] = useState(false);
  if (!scope || !pricingOn(scope) || lineKeys.length === 0) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} data-testid="pricing-request-offers">
        {t("requestOffers")}
      </Button>
      {open && <RequestOffersDialog boqId={boqId} selection={{ lineKeys }} lineCount={lineKeys.length} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * The send dialog (F11 §1): vendors from the directory (filtered by trade), a name (default the BoQ's with its first
 * section), a message, an optional deadline, partial offers allowed or not. The lines are frozen when sent (BR-40).
 */
export function RequestOffersDialog({ boqId, selection, lineCount, onClose, onSent }: {
  boqId: string;
  selection: OfferRequestCreate["selection"];
  lineCount: number | null;
  onClose: () => void;
  onSent?: (id: string) => void;
}) {
  const t = useTranslations("pricing.offers.send");
  const message = usePricingError();
  const { org } = useOrg();
  const vendors = useVendors(org.id);
  const send = useSendOfferRequest(boqId);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [trade, setTrade] = useState("");
  const [form, setForm] = useState({ name: "", message: "", deadline: "", allowPartial: true });
  const listed = (vendors.data ?? []).filter((v) => v.status !== "removed" && (!trade || (v.trades ?? []).some((x) => x.toLowerCase().includes(trade.trim().toLowerCase()))));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl" data-testid="pricing-send-offers">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{lineCount === null ? t("wholeBoq") : t("lines", { count: lineCount })}</DialogDescription>
        </DialogHeader>
        {send.isSuccess ? (
          <p role="status" data-testid="pricing-send-offers-sent">
            {t("sent", { count: send.data.counts?.invited ?? chosen.size })}
          </p>
        ) : (
          <form
            id="pricing-send-offers-form"
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              send.mutate(
                {
                  selection,
                  vendors: [...chosen].map((vendorLinkId) => ({ vendorLinkId })),
                  name: form.name.trim() || undefined,
                  message: form.message.trim() || undefined,
                  deadline: form.deadline ? new Date(form.deadline).toISOString() : null,
                  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  allowPartial: form.allowPartial,
                },
                { onSuccess: (r) => onSent?.(r.id) },
              );
            }}
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="label-caps text-muted-foreground">{t("vendors")}</legend>
              <Input value={trade} onChange={(e) => setTrade(e.target.value)} placeholder={t("trade")} aria-label={t("trade")} className="w-56" />
              {vendors.isError && <InlineError error={vendors.error} onRetry={() => vendors.refetch()} />}
              {!vendors.data && !vendors.isError && <LoadingLines />}
              <ul className="max-h-48 overflow-auto">
                {listed.map((v) => (
                  <li key={v.id}>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={chosen.has(v.id)} data-testid={`pricing-send-vendor-${v.email}`}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(v.id);
                          else next.delete(v.id);
                          setChosen(next);
                        }} />
                      {v.status === "invited" ? t("vendorInvited", { company: v.companyName }) : v.companyName}
                    </label>
                  </li>
                ))}
                {vendors.data && listed.length === 0 && <li className="text-muted-foreground">{t("noVendors")}</li>}
              </ul>
            </fieldset>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("name")} aria-label={t("name")} maxLength={200} />
            <textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder={t("message")} aria-label={t("message")}
              className="min-h-20 rounded-md border border-input bg-transparent p-2" />
            <label className="flex flex-wrap items-center gap-2">
              <span className="label-caps text-muted-foreground">{t("deadline")}</span>
              <Input type="datetime-local" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} className="w-60" />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.allowPartial} onChange={(e) => setForm({ ...form, allowPartial: e.target.checked })} />
              {t("allowPartial")}
            </label>
            {send.isError && (
              <p role="alert" className="text-error">
                {message(send.error)}
              </p>
            )}
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {send.isSuccess ? t("done") : t("cancel")}
          </Button>
          {!send.isSuccess && (
            <Button type="submit" form="pricing-send-offers-form" disabled={chosen.size === 0} loading={send.isPending} data-testid="pricing-send-offers-submit">
              {t("send")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
