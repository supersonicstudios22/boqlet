"use client";

import { Fragment, useState } from "react";
import { useTranslations } from "next-intl";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { useBoqFormat } from "@/i18n/boq-format";
import { cn } from "@/lib/utils";
import {
  useAddInvitations,
  useEstimate,
  useInvitationAction,
  useOfferComparison,
  useOfferInvitations,
  useOfferRequest,
  useOfferRequests,
  useRequestAction,
  useSendUpdate,
  useSetEstimateLines,
  useVendors,
  type Comparison,
  type OfferRequest,
} from "./api";
import { usePricingError } from "./errors";
import { useMoney } from "./money";
import { unitKey } from "./pick-price";
import { RequestOffersDialog } from "./request-offers";

/**
 * The Offers tab (F11 §2, §3; `boq.workspaceTabs`): the BoQ's offer requests, each with its vendors' answers, the
 * side-by-side comparison with the firm's own estimate, "Use these rates" into the estimate, "Send update" when the BoQ
 * changed, close, extend, cancel. No packages, sealed bids or award (P34): choosing a contractor happens outside.
 */
export function OffersTab({ boqId, projectId, runId }: { boqId: string; projectId: string; runId: string | null }) {
  const t = useTranslations("pricing.offers");
  const requests = useOfferRequests(projectId, boqId);
  const fmt = useBoqFormat();
  const [open, setOpen] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  if (requests.isError && !requests.data) return <InlineError error={requests.error} onRetry={() => requests.refetch()} />;
  if (!requests.data) return <LoadingLines />;
  return (
    <div className="flex flex-col gap-4" data-testid="pricing-offers">
      <div className="flex flex-wrap items-center gap-3">
        <p className="max-w-3xl text-muted-foreground">{t("intro")}</p>
        <div className="flex-1" />
        <Button variant="outline" onClick={() => setSending(true)} disabled={!runId} data-testid="pricing-offers-whole">
          {t("requestWhole")}
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("name")}</TableHead>
            <TableHead>{t("status")}</TableHead>
            <TableHead>{t("deadline")}</TableHead>
            <TableHead className="text-right">{t("lines")}</TableHead>
            <TableHead className="text-right">{t("answers")}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.data.map((r) => (
            <TableRow key={r.id} data-testid={`pricing-offer-request-${r.name}`}>
              <TableCell>{r.name}</TableCell>
              <TableCell>
                {t(`requestStatus.${r.status}`)}
                {r.currentUpdate > 0 && <span className="ml-2 text-muted-foreground">{t("update", { n: r.currentUpdate })}</span>}
              </TableCell>
              <TableCell className="tabular-nums">{r.deadline ? fmt.dateTime(new Date(r.deadline), { dateStyle: "medium", timeStyle: "short" }) : t("noDeadline")}</TableCell>
              <TableCell className="text-right tabular-nums">{r.counts?.lines ?? 0}</TableCell>
              <TableCell className="text-right tabular-nums">
                {t("answerCounts", { submitted: r.counts?.submitted ?? 0, invited: r.counts?.invited ?? 0, declined: r.counts?.declined ?? 0 })}
              </TableCell>
              <TableCell>
                <Button size="sm" variant={open === r.id ? "secondary" : "ghost"} onClick={() => setOpen(open === r.id ? null : r.id)}>
                  {open === r.id ? t("close") : t("open")}
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {requests.data.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="text-muted-foreground">
                {t("empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {open && <RequestDetail key={open} id={open} boqId={boqId} runId={runId} />}
      {sending && <RequestOffersDialog boqId={boqId} selection={{ wholeBoq: true }} lineCount={null} onClose={() => setSending(false)} onSent={(id) => setOpen(id)} />}
    </div>
  );
}

function RequestDetail({ id, boqId, runId }: { id: string; boqId: string; runId: string | null }) {
  const t = useTranslations("pricing.offers");
  const message = usePricingError();
  const request = useOfferRequest(id);
  const update = useSendUpdate(id);
  const action = useRequestAction(id);
  const [preview, setPreview] = useState<{ added: number; removed: number; changed: number } | null>(null);
  const [deadline, setDeadline] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  if (request.isError && !request.data) return <InlineError error={request.error} onRetry={() => request.refetch()} />;
  if (!request.data) return <LoadingLines />;
  const r = request.data;
  const manage = r.permissions?.manage !== false && r.status !== "cancelled";
  const failure = update.error ?? action.error;
  return (
    <section className="flex flex-col gap-4 rounded-md border border-border p-4" data-testid="pricing-offer-request">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-ui font-semibold">{r.name}</h3>
        <Badge variant="outline">{t(`requestStatus.${r.status}`)}</Badge>
        <div className="flex-1" />
        {manage && r.status === "open" && (
          <Button size="sm" variant="outline" onClick={() => action.mutate({ kind: "close" })} disabled={action.isPending}
            loading={action.isPending && action.variables?.kind === "close"}>
            {t("closeRequest")}
          </Button>
        )}
        {manage && (
          <span className="flex items-center gap-1">
            <Input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-label={t("newDeadline")} className="w-56" />
            <Button size="sm" variant="outline" disabled={!deadline || action.isPending}
              loading={action.isPending && action.variables?.kind === "extend"}
              onClick={() => action.mutate({ kind: "extend", deadline: new Date(deadline).toISOString() }, { onSuccess: () => setDeadline("") })}>
              {t("extend")}
            </Button>
          </span>
        )}
        {manage && (
          <Button size="sm" variant={confirmCancel ? "destructive" : "ghost"} disabled={action.isPending}
            loading={action.isPending && action.variables?.kind === "cancel"}
            onClick={() => (confirmCancel ? action.mutate({ kind: "cancel" }, { onSuccess: () => setConfirmCancel(false) }) : setConfirmCancel(true))}>
            {confirmCancel ? t("confirmCancel") : t("cancelRequest")}
          </Button>
        )}
      </div>
      {r.message && <p className="max-w-3xl whitespace-pre-wrap text-muted-foreground">{r.message}</p>}
      {r.boqChangedSinceSent && manage && (
        <div role="status" className="flex flex-wrap items-center gap-2 border-l-2 border-[var(--status-attention)] pl-3" data-testid="pricing-offer-changed">
          <span>{preview ? t("updatePreview", preview) : t("boqChanged")}</span>
          {preview ? (
            <Button size="sm" onClick={() => update.mutate({}, { onSuccess: () => setPreview(null) })} loading={update.isPending} data-testid="pricing-offer-send-update">
              {t("sendUpdate")}
            </Button>
          ) : (
            <Button size="sm" variant="outline" loading={update.isPending}
              onClick={() => update.mutate({ dryRun: true }, {
                onSuccess: (res) => setPreview({ added: res.changes.added?.length ?? 0, removed: res.changes.removed?.length ?? 0, changed: res.changes.changed?.length ?? 0 }),
              })} data-testid="pricing-offer-preview-update">
              {t("reviewUpdate")}
            </Button>
          )}
        </div>
      )}
      {failure && (
        <p role="alert" className="text-error">
          {message(failure)}
        </p>
      )}
      <Invitations request={r} manage={manage} />
      <ComparisonView request={r} boqId={boqId} runId={runId} />
    </section>
  );
}

/** Status per vendor (F11 §2): invited, viewed, declined (with the reason), submitted (when, total); remind, remove, add. */
function Invitations({ request, manage }: { request: OfferRequest; manage: boolean }) {
  const t = useTranslations("pricing.offers");
  const message = usePricingError();
  const { org } = useOrg();
  const invitations = useOfferInvitations(request.id);
  const vendors = useVendors(org.id);
  const act = useInvitationAction();
  const add = useAddInvitations(request.id);
  const money = useMoney();
  const fmt = useBoqFormat();
  const [adding, setAdding] = useState("");
  if (invitations.isError && !invitations.data) return <InlineError error={invitations.error} onRetry={() => invitations.refetch()} />;
  if (!invitations.data) return <LoadingLines />;
  const invited = new Set(invitations.data.map((i) => i.vendorLinkId));
  const addable = (vendors.data ?? []).filter((v) => v.status !== "removed" && !invited.has(v.id));
  return (
    <div className="flex flex-col gap-2">
      <h4 className="label-caps">{t("vendors")}</h4>
      <Table>
        <TableBody>
          {invitations.data.map((i) => (
            <TableRow key={i.id} data-testid={`pricing-invitation-${i.companyName}`}>
              <TableCell>{i.companyName}</TableCell>
              <TableCell data-testid="pricing-invitation-status">
                {i.linkActive === false ? t("notJoined") : t(`invitationStatus.${i.status}`)}
                {i.declineReason && <span className="text-muted-foreground">{t("reason", { reason: i.declineReason })}</span>}
              </TableCell>
              <TableCell className="tabular-nums">{i.submittedAt && fmt.dateTime(new Date(i.submittedAt), { dateStyle: "medium", timeStyle: "short" })}</TableCell>
              <TableCell className="text-right tabular-nums">{i.total ? t("amountIn", { amount: money(i.total), currency: request.currency }) : ""}</TableCell>
              <TableCell className="whitespace-nowrap">
                {manage && request.status === "open" && (i.status === "invited" || i.status === "viewed") && (
                  <Button size="sm" variant="ghost" onClick={() => act.mutate({ invitationId: i.id, kind: "remind" })} disabled={act.isPending}
                    loading={act.isPending && act.variables?.invitationId === i.id && act.variables.kind === "remind"}>
                    {t("remind")}
                  </Button>
                )}
                {manage && (
                  <Button size="sm" variant="ghost" onClick={() => act.mutate({ invitationId: i.id, kind: "revoke" })} disabled={act.isPending}
                    loading={act.isPending && act.variables?.invitationId === i.id && act.variables.kind === "revoke"}>
                    {t("revoke")}
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {manage && request.status === "open" && addable.length > 0 && (
        <div className="flex items-center gap-2">
          <NativeSelect value={adding} onChange={(e) => setAdding(e.target.value)} aria-label={t("addVendor")}>
            <option value="">{t("addVendor")}</option>
            {addable.map((v) => (
              <option key={v.id} value={v.id}>
                {v.companyName}
              </option>
            ))}
          </NativeSelect>
          <Button size="sm" variant="outline" disabled={!adding} loading={add.isPending} onClick={() => add.mutate([{ vendorLinkId: adding }], { onSuccess: () => setAdding("") })}>
            {t("add")}
          </Button>
        </div>
      )}
      {(act.error ?? add.error) && (
        <p role="alert" className="text-error">
          {message(act.error ?? add.error)}
        </p>
      )}
    </div>
  );
}

/**
 * The comparison (F11 §3): per line every vendor's rate and amount, flagged (missing, more than the request's threshold
 * from the median, lowest, a note), the lowest and median rate and the firm's own estimate; totals with the ranking.
 * "Fill missing with the median" is a view only. "Use these rates" copies a vendor's rates (all, or one line) into the
 * estimate, for the lines still in the BoQ's current run with the same unit, with the offer as their source.
 */
export function ComparisonView({ request, boqId, runId }: { request: OfferRequest; boqId: string; runId: string | null }) {
  const t = useTranslations("pricing.offers.comparison");
  const message = usePricingError();
  const [fill, setFill] = useState(false);
  const comparison = useOfferComparison(request.id, fill);
  const estimate = useEstimate(boqId, runId);
  const setLines = useSetEstimateLines(boqId);
  const money = useMoney();
  const fmt = useBoqFormat();
  const [used, setUsed] = useState<string | null>(null);
  const [clicked, setClicked] = useState<string | null>(null);
  if (comparison.isError && !comparison.data) return <InlineError error={comparison.error} onRetry={() => comparison.refetch()} />;
  if (!comparison.data) return <LoadingLines />;
  const c: Comparison = comparison.data;
  const inRun = new Map((estimate.data?.lines ?? []).map((l) => [l.lineKey, unitKey(l.unit)]));
  const usable = (lineKey: string, unit: string) => inRun.get(lineKey) === unitKey(unit);
  const canUse = estimate.data?.canEdit === true;
  const use = (offerId: string, keys: string[], company: string, from: string) => {
    if (keys.length === 0) return;
    setClicked(from);
    setLines.mutate(keys.map((lineKey) => ({ lineKey, offerId })), { onSuccess: () => setUsed(t("used", { count: keys.length, vendor: company })) });
  };
  const vendors = c.vendors.filter((v) => v.offerId);
  return (
    <div className="flex flex-col gap-2" data-testid="pricing-comparison">
      <div className="flex flex-wrap items-center gap-3">
        <h4 className="label-caps">{t("title")}</h4>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} data-testid="pricing-comparison-fill" />
          {t("fillMedian")}
        </label>
      </div>
      {vendors.length === 0 ? (
        <p className="text-muted-foreground">{t("noOffers")}</p>
      ) : (
        <div className="overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("no")}</TableHead>
                <TableHead>{t("description")}</TableHead>
                <TableHead>{t("unit")}</TableHead>
                <TableHead className="text-right">{t("quantity")}</TableHead>
                {vendors.map((v) => (
                  <TableHead key={v.invitationId} className="text-right" data-testid={`pricing-comparison-vendor-${v.companyName}`}>
                    {v.companyName}
                  </TableHead>
                ))}
                <TableHead className="text-right">{t("lowest")}</TableHead>
                <TableHead className="text-right">{t("median")}</TableHead>
                <TableHead className="text-right">{t("estimate")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {c.lines.map((row) => (
                <TableRow key={row.line.lineKey} data-testid={`pricing-comparison-line-${row.line.positionNo}`}>
                  <TableCell className="tabular-nums">{row.line.positionNo}</TableCell>
                  <TableCell className="max-w-[22rem] whitespace-normal">{row.line.description}</TableCell>
                  <TableCell>{row.line.unit}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.line.quantity === null ? "" : fmt.number(row.line.quantity)}</TableCell>
                  {vendors.map((v) => {
                    const rate = row.rates.find((x) => x.invitationId === v.invitationId);
                    const flags = rate?.flags ?? [];
                    return (
                      <TableCell key={v.invitationId} title={rate?.note ?? undefined}
                        className={cn("text-right tabular-nums", flags.includes("lowest") && "font-semibold", flags.includes("deviates") && "text-[var(--status-warning)]", rate?.filled && "italic text-muted-foreground")}>
                        {rate?.rate ? money(rate.rate) : flags.includes("missing") ? t("missing") : ""}
                        {rate?.amount && <span className="block text-muted-foreground">{money(rate.amount)}</span>}
                        {flags.includes("note") && <Badge variant="outline" className="ml-1">{t("note")}</Badge>}
                        {canUse && rate?.rate && !rate.filled && usable(row.line.lineKey, row.line.unit) && (
                          <Button size="sm" variant="ghost" className="ml-1" disabled={setLines.isPending}
                            loading={setLines.isPending && clicked === `${v.invitationId}:${row.line.lineKey}`}
                            onClick={() => use(v.offerId!, [row.line.lineKey], v.companyName, `${v.invitationId}:${row.line.lineKey}`)}>
                            {t("useOne")}
                          </Button>
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell className="text-right tabular-nums">{row.lowest ? money(row.lowest) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.median ? money(row.median) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.estimate ? money(row.estimate) : ""}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold" data-testid="pricing-comparison-totals">
                <TableCell colSpan={4}>{t("total")}</TableCell>
                {vendors.map((v) => (
                  <TableCell key={v.invitationId} className="text-right tabular-nums">
                    {v.total ? money(v.total) : ""}
                    {v.rank && <span className="block text-muted-foreground">{t("rank", { rank: v.rank })}</span>}
                    {!v.complete && <span className="block text-muted-foreground">{t("incomplete")}</span>}
                  </TableCell>
                ))}
                <TableCell colSpan={2} />
                <TableCell className="text-right tabular-nums">{c.estimateTotal ? money(c.estimateTotal) : ""}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      )}
      {canUse && vendors.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {vendors.map((v) => {
            const keys = c.lines
              .filter((row) => !!row.rates.find((x) => x.invitationId === v.invitationId && x.rate && !x.filled) && usable(row.line.lineKey, row.line.unit))
              .map((row) => row.line.lineKey);
            return (
              <Fragment key={v.invitationId}>
                <Button size="sm" variant="outline" disabled={keys.length === 0 || setLines.isPending}
                  loading={setLines.isPending && clicked === v.invitationId} onClick={() => use(v.offerId!, keys, v.companyName, v.invitationId)}
                  data-testid={`pricing-use-rates-${v.companyName}`}>
                  {t("useAll", { vendor: v.companyName, count: keys.length })}
                </Button>
              </Fragment>
            );
          })}
        </div>
      )}
      {used && <p role="status" className="text-muted-foreground">{used}</p>}
      {setLines.isError && (
        <p role="alert" className="text-error">
          {message(setLines.error)}
        </p>
      )}
    </div>
  );
}
