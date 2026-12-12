"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBoqFormat } from "@/i18n/boq-format";
import { useInviteVendor, useRemoveVendor, useResendVendor, useUpdateVendor, useVendors, type VendorLink } from "./api";
import { usePricingError } from "./errors";
import { PricebookEditor } from "./pricebooks";

/** Trades typed as a comma-separated list. */
export const tradesOf = (text: string) => text.split(",").map((t) => t.trim()).filter(Boolean);

/**
 * F17 §1: the firm's vendor directory, in org settings › Pricing. Company, contact, email, trades (the firm's own
 * tags), status, the price list the vendor shares with the firm (read-only, opened below), requests sent and offers
 * received. Invite (an email with a link for 30 days; a vendor who already has an account is linked at once), edit the
 * firm's labels, resend, remove. A vendor sees nothing of the firm but what is sent to them (BR-46).
 */
export function Vendors({ orgId, canInvite, canRemove }: { orgId: string; canInvite: boolean; canRemove: boolean }) {
  const t = useTranslations("pricing.vendors");
  const message = usePricingError();
  const vendors = useVendors(orgId);
  const invite = useInviteVendor(orgId);
  const update = useUpdateVendor();
  const remove = useRemoveVendor();
  const resend = useResendVendor();
  const fmt = useBoqFormat();
  const [q, setQ] = useState("");
  const [trade, setTrade] = useState("");
  const [form, setForm] = useState({ email: "", companyName: "", contactName: "", trades: "" });
  const [editing, setEditing] = useState<{ id: string; contactName: string; trades: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  if (vendors.isError && !vendors.data) return <InlineError error={vendors.error} onRetry={() => vendors.refetch()} />;
  if (!vendors.data) return <LoadingLines />;
  const needle = q.trim().toLowerCase();
  const allTrades = [...new Set(vendors.data.flatMap((v) => v.trades ?? []))].sort((a, b) => a.localeCompare(b));
  const shown = vendors.data.filter(
    (v) =>
      (!needle || [v.companyName, v.email, v.contactName ?? ""].some((s) => s.toLowerCase().includes(needle))) &&
      (!trade || (v.trades ?? []).some((x) => x.toLowerCase() === trade.toLowerCase())),
  );
  const failure = invite.error ?? update.error ?? remove.error ?? resend.error;
  const opened = vendors.data.find((v) => v.id === open)?.sharedPricebook ?? null;
  return (
    <section className="flex flex-col gap-3" data-testid="pricing-vendors">
      <div className="flex flex-col gap-1">
        <h3 className="label-caps">{t("title")}</h3>
        <p className="max-w-2xl text-muted-foreground">{t("intro")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="w-64" />
        {allTrades.length > 0 && (
          <NativeSelect value={trade} onChange={(e) => setTrade(e.target.value)} aria-label={t("trade")}>
            <option value="">{t("allTrades")}</option>
            {allTrades.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </NativeSelect>
        )}
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("company")}</TableHead>
            <TableHead>{t("contact")}</TableHead>
            <TableHead>{t("trades")}</TableHead>
            <TableHead>{t("status")}</TableHead>
            <TableHead>{t("sharedList")}</TableHead>
            <TableHead className="text-right">{t("requestsSent")}</TableHead>
            <TableHead className="text-right">{t("offersReceived")}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((v) => (
            <VendorRow
              key={v.id}
              vendor={v}
              editing={editing?.id === v.id ? editing : null}
              canInvite={canInvite}
              canRemove={canRemove}
              confirmRemove={confirmRemove === v.id}
              busy={update.isPending || remove.isPending || resend.isPending}
              pending={
                update.isPending && update.variables?.id === v.id ? "save"
                  : resend.isPending && resend.variables === v.id ? "resend"
                    : remove.isPending && remove.variables === v.id ? "remove"
                      : null
              }
              onEdit={() => setEditing({ id: v.id, contactName: v.contactName ?? "", trades: (v.trades ?? []).join(", ") })}
              onEditChange={(next) => setEditing(next)}
              onSave={() => editing && update.mutate({ id: v.id, contactName: editing.contactName, trades: tradesOf(editing.trades) }, { onSuccess: () => setEditing(null) })}
              onCancel={() => setEditing(null)}
              onResend={() => resend.mutate(v.id)}
              onRemove={() => (confirmRemove === v.id ? remove.mutate(v.id, { onSuccess: () => setConfirmRemove(null) }) : setConfirmRemove(v.id))}
              onOpen={() => setOpen(open === v.id ? null : v.id)}
              opened={open === v.id}
              updated={(date) => fmt.dateTime(new Date(date), { dateStyle: "medium" })}
            />
          ))}
          {shown.length === 0 && (
            <TableRow>
              <TableCell colSpan={8} className="text-muted-foreground">
                {vendors.data.length === 0 ? t("empty") : t("noneFound")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {failure && (
        <p role="alert" className="text-error">
          {message(failure)}
        </p>
      )}
      {opened && <PricebookEditor key={opened.id} book={opened} canEdit={false} onGone={() => setOpen(null)} />}
      {canInvite && (
        <form
          className="flex flex-wrap items-end gap-2"
          data-testid="pricing-vendor-invite"
          onSubmit={(e) => {
            e.preventDefault();
            invite.mutate(
              { email: form.email.trim(), companyName: form.companyName.trim(), contactName: form.contactName.trim() || undefined, trades: tradesOf(form.trades) },
              { onSuccess: () => setForm({ email: "", companyName: "", contactName: "", trades: "" }) },
            );
          }}
        >
          <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder={t("email")} aria-label={t("email")} className="w-56" data-testid="pricing-vendor-email" />
          <Input value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} placeholder={t("company")} aria-label={t("company")} className="w-48" data-testid="pricing-vendor-company" />
          <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder={t("contact")} aria-label={t("contact")} className="w-40" />
          <Input value={form.trades} onChange={(e) => setForm({ ...form, trades: e.target.value })} placeholder={t("tradesHint")} aria-label={t("trades")} className="w-48" />
          <Button type="submit" disabled={!form.email.trim() || !form.companyName.trim()} loading={invite.isPending} data-testid="pricing-vendor-invite-submit">
            {t("invite")}
          </Button>
          {invite.isSuccess && (
            <p role="status" className="text-muted-foreground">
              {invite.data.status === "active" ? t("linked") : t("invited")}
            </p>
          )}
        </form>
      )}
    </section>
  );
}

function VendorRow({
  vendor: v,
  editing,
  canInvite,
  canRemove,
  confirmRemove,
  busy,
  pending,
  onEdit,
  onEditChange,
  onSave,
  onCancel,
  onResend,
  onRemove,
  onOpen,
  opened,
  updated,
}: {
  vendor: VendorLink;
  editing: { id: string; contactName: string; trades: string } | null;
  canInvite: boolean;
  canRemove: boolean;
  confirmRemove: boolean;
  busy: boolean;
  /** Which of this row's own requests runs, for its button's loading mark. */
  pending: "save" | "resend" | "remove" | null;
  onEdit: () => void;
  onEditChange: (next: { id: string; contactName: string; trades: string }) => void;
  onSave: () => void;
  onCancel: () => void;
  onResend: () => void;
  onRemove: () => void;
  onOpen: () => void;
  opened: boolean;
  updated: (date: string) => string;
}) {
  const t = useTranslations("pricing.vendors");
  const shared = v.sharedPricebook;
  return (
    <TableRow data-testid={`pricing-vendor-${v.email}`}>
      <TableCell>
        <span className="font-medium">{v.companyName}</span>
        <span className="block text-muted-foreground">{v.email}</span>
      </TableCell>
      <TableCell>
        {editing ? (
          <Input value={editing.contactName} onChange={(e) => onEditChange({ ...editing, contactName: e.target.value })} aria-label={t("contact")} className="w-36" />
        ) : (
          v.contactName
        )}
      </TableCell>
      <TableCell>
        {editing ? (
          <Input value={editing.trades} onChange={(e) => onEditChange({ ...editing, trades: e.target.value })} aria-label={t("trades")} className="w-44" />
        ) : (
          <span className="flex flex-wrap gap-1">
            {(v.trades ?? []).map((x) => (
              <Badge key={x} variant="outline">
                {x}
              </Badge>
            ))}
          </span>
        )}
      </TableCell>
      <TableCell data-testid="pricing-vendor-status">{v.expired ? t("statusExpired") : t(`statusValue.${v.status}`)}</TableCell>
      <TableCell>
        {shared ? (
          <Button size="sm" variant={opened ? "secondary" : "ghost"} onClick={onOpen} data-testid="pricing-vendor-shared">
            {t("sharedSummary", { name: shared.name, count: shared.itemCount, updated: shared.updatedAt ? updated(shared.updatedAt) : "" })}
          </Button>
        ) : (
          <span className="text-muted-foreground">{t("notShared")}</span>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">{v.stats?.requestsSent ?? 0}</TableCell>
      <TableCell className="text-right tabular-nums">{v.stats?.offersReceived ?? 0}</TableCell>
      <TableCell className="whitespace-nowrap">
        {editing ? (
          <>
            <Button size="sm" onClick={onSave} disabled={busy} loading={pending === "save"}>
              {t("save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancel}>
              {t("cancel")}
            </Button>
          </>
        ) : (
          <>
            {canInvite && (
              <Button size="sm" variant="ghost" onClick={onEdit}>
                {t("edit")}
              </Button>
            )}
            {canInvite && v.status === "invited" && (
              <Button size="sm" variant="ghost" onClick={onResend} disabled={busy} loading={pending === "resend"}>
                {t("resend")}
              </Button>
            )}
            {canRemove && (
              <Button size="sm" variant={confirmRemove ? "destructive" : "ghost"} onClick={onRemove} disabled={busy} loading={pending === "remove"} data-testid="pricing-vendor-remove">
                {confirmRemove ? t("confirmRemove") : t("remove")}
              </Button>
            )}
          </>
        )}
      </TableCell>
    </TableRow>
  );
}
