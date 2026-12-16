"use client";

import { Textarea } from "@/components/ui/textarea";
import { usePageTitle } from "@/lib/page-title";
import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  useAdminAddNote,
  useAdminNotes,
  useAdminOrg,
  useAdminPlans,
  useAdminSetOverrides,
  useAdminSetSubscription,
  useAdminUpdateOrg,
  type AdminOrgDetail,
} from "@/api/hooks/admin";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Crumb, PageActions, PageNotices, PageTitle } from "@/components/shell/page-chrome";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { noticeRowClass } from "@/components/ui/notice";
import { EmptyState, KeyValue, KeyValueList, Panel, PanelHeading } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EntitlementsTable, LimitEventsTable, SettingsList, UsageTable } from "./org-facts";
import { ReasonDialog } from "./reason-dialog";
import { PlanRequestsTable } from "./plan-requests";
import { MAX_ENTITLEMENT, overMaxEntitlement, parseOverrideValue, parseTags, refusedEnd, tomorrow, trialDay, trialEnd } from "./values";
import { LIMITS } from "@/lib/limits";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { useLimitName } from "@/i18n/limits";
import { attributionLabel } from "@/lib/attribution";

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * S36 org detail (F19 §4): metadata, subscription, entitlements with overrides, members, counts,
 * usage, limit events, setup, notes and tags; actions with a reason (plan, trial, override,
 * suspend). Never project content (BR-57): the API sends none.
 *
 * P64: "Platform admin / Organisations / name" with the plan and status as the title's chip; the actions in the top
 * bar (the two common ones as buttons, the rest in ⋯); each part of the page a panel.
 */
export function AdminOrgDetailView({ orgId }: { orgId: string }) {
  const t = useTranslations("admin.org");
  const to = useTranslations("admin.orgs");
  const tr = useTranslations("admin.planRequests");
  const format = useFormatter();
  const org = useAdminOrg(orgId);
  const ta = useTranslations("admin");
  usePageTitle(2, org.data?.name, ta("nav.orgs"), ta("title"));
  // Every key a plan or override may set (P57), so the entitlements list the unlimited ones too (QA BUG-085).
  const plans = useAdminPlans();
  const crumb = (
    <Crumb level={2} href="/admin/orgs">
      {ta("nav.orgs")}
    </Crumb>
  );
  if (org.isError)
    return (
      <>
        {crumb}
        <InlineError error={org.error} onRetry={() => org.refetch()} />
      </>
    );
  if (!org.data)
    return (
      <>
        {crumb}
        <LoadingLines />
      </>
    );
  const o = org.data;
  const date = (d: string | null | undefined, time = false) => (d ? format.dateTime(new Date(d), time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }) : to("never"));
  const suspended = o.status === "suspended";

  return (
    <div className="flex max-w-6xl flex-col gap-4" data-testid="admin-org">
      {crumb}
      <PageTitle
        data-testid="admin-org-name"
        chip={
          <StatusTag kind={suspended ? "error" : "quiet"} data-testid="admin-org-status">
            {o.planId} · {suspended ? to("statuses.suspended") : o.subscriptionStatus === "trialing" ? to("statuses.trialing") : to("statuses.active")}
          </StatusTag>
        }
      >
        {o.name}
      </PageTitle>
      <Actions org={o} />
      {suspended && (
        <PageNotices>
          <div role="status" className={noticeRowClass("error")} data-testid="admin-org-suspended">
            {t("suspendedBanner")}
          </div>
        </PageNotices>
      )}
      <p className="max-w-prose text-muted-foreground">
        {t("slugless", { date: date(o.createdAt) })} · {o.ownerEmail}
        {o.country ? ` · ${o.country}` : ""}
      </p>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title={t("subscription")} flush>
          <KeyValueList>
            <KeyValue label={t("provider")}>{t("providerManual")}</KeyValue>
            <KeyValue label={t("subscriptionStatus")}>
              <span data-testid="admin-org-subscription">{o.subscriptionStatus === "trialing" ? to("statuses.trialing") : to("statuses.active")}</span>
            </KeyValue>
            <KeyValue label={t("trialEndsAt")}>
              <span data-testid="admin-org-trial">{o.trialEndsAt ? trialDay(o.trialEndsAt, (d, options) => format.dateTime(d, options)) : t("noTrial")}</span>
            </KeyValue>
            <KeyValue label={t("endsAt")}>
              <span data-testid="admin-org-ends">
                {o.endsAt && o.fallbackPlanId
                  ? t("endsThen", { date: trialDay(o.endsAt, (d, options) => format.dateTime(d, options)), plan: o.fallbackPlanId })
                  : t("noEnd")}
              </span>
            </KeyValue>
            {/* Review D-18: the version of its plan's terms the org is on, and newer terms due at its renewal. */}
            <KeyValue label={t("planVersion")}>
              <span data-testid="admin-org-plan-version">
                {t("planVersionValue", { v: o.planVersion ?? 1 })}
                {o.nextPlanVersion ? ` · ${t("planVersionNext", { v: o.nextPlanVersion })}` : ""}
              </span>
            </KeyValue>
            {/* DEC-437: one price list; a regional discount only for an org the admin has checked. */}
            <KeyValue label={t("billingDiscount")}>
              <span data-testid="admin-org-discount">{o.billingDiscount ?? t("billingDiscountNone")}</span>
            </KeyValue>
          </KeyValueList>
          <PanelHeading as="h3">{t("planHistory")}</PanelHeading>
          {(o.planHistory ?? []).length === 0 ? (
            <EmptyState>{t("noPlanHistory")}</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y divide-divider" data-testid="admin-org-plan-history">
              {(o.planHistory ?? []).map((h, i) => (
                <li key={i} className="px-3 py-1.5">
                  {t("planChangedBy", { plan: h.planId ?? "", date: date(h.at, true), by: h.by ?? "" })}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t("entitlements")} flush data-testid="admin-org-entitlements">
          <EntitlementsTable catalogue={plans.data?.entitlementKeys} entitlements={o.entitlements} overrides={o.overrides} />
        </Panel>
      </div>

      <Panel title={t("members")} flush data-testid="admin-org-members">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("member")}</TableHead>
              <TableHead>{t("email")}</TableHead>
              <TableHead>{t("role")}</TableHead>
              <TableHead>{t("lastActive")}</TableHead>
              <TableHead>{t("activeSession")}</TableHead>
              <TableHead>{t("signUpSource")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(o.members ?? []).map((m) => (
              <TableRow key={m.userId}>
                <TableCell>{m.name}</TableCell>
                <TableCell>{m.email}</TableCell>
                <TableCell>{m.role}</TableCell>
                <TableCell>{date(m.lastActiveAt, true)}</TableCell>
                <TableCell>{m.activeSession ? t("yes") : t("no")}</TableCell>
                <TableCell>{attributionLabel(m.signUpAttribution) || "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title={t("counts")} flush data-testid="admin-org-counts">
          <KeyValueList>
            {Object.entries(o.counts ?? {}).map(([k, n]) => (
              <KeyValue key={k} label={t.has(`countNames.${k}`) ? t(`countNames.${k}`) : k} mono>
                {format.number(n)}
              </KeyValue>
            ))}
          </KeyValueList>
        </Panel>
        <Panel title={t("setup")}>
          <p data-testid="admin-org-setup">
            {!o.setup ? t("setupNone") : o.setup.status === "done" ? t("setupDone", { date: date(o.setup.completedAt ?? o.setup.updatedAt) }) : t("setupStep", { step: o.setup.step })}
          </p>
        </Panel>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title={t("usage")} flush data-testid="admin-org-usage">
          {(o.usageByMonth ?? []).length === 0 ? <EmptyState>{t("noUsage")}</EmptyState> : <UsageTable usage={o.usageByMonth ?? []} />}
        </Panel>
        <Panel title={tr("title")} flush data-testid="admin-org-plan-requests">
          {(o.planRequests ?? []).length === 0 ? (
            <EmptyState>{tr("noneOrg")}</EmptyState>
          ) : (
            <PlanRequestsTable requests={o.planRequests ?? []} showOrg={false} testId="admin-org-plan-requests-table" />
          )}
        </Panel>
        <Panel title={t("limitEvents")} flush data-testid="admin-org-limit-events">
          {(o.limitEvents ?? []).length === 0 ? (
            <EmptyState>{t("noLimitEvents")}</EmptyState>
          ) : (
            <LimitEventsTable events={o.limitEvents ?? []} date={(at) => date(at, true)} />
          )}
        </Panel>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Notes orgId={o.id} />
        <Tags org={o} />
      </div>

      <Panel title={t("settings")} flush>
        <SettingsList settings={o.settings} />
      </Panel>
    </div>
  );
}

type ActionDialog = "version" | "keepPlan" | "endTrial" | "override" | "discount" | "suspend";

function Actions({ org }: { org: AdminOrgDetail }) {
  const t = useTranslations("admin.org");
  // Every plan, hidden ones too, and every key a plan or override may set (P57).
  const plans = useAdminPlans();
  const limitName = useLimitName();
  const keys = plans.data?.entitlementKeys.map((k) => k.key) ?? Object.keys(org.entitlements ?? {});
  const subscription = useAdminSetSubscription(org.id);
  const overrides = useAdminSetOverrides(org.id);
  // QA BUG-043: an end that isn't in the future is refused by the API (400 invalid_body, details.field): said at its date field.
  const endRefused = refusedEnd(subscription.error);
  const update = useAdminUpdateOrg(org.id);
  const [planId, setPlanId] = useState(org.planId);
  // Review D-16: a plan until a date (a pass), then the fallback plan.
  const [passDay, setPassDay] = useState("");
  const [fallbackPlanId, setFallbackPlanId] = useState("");
  const [pickedDay, setTrialDay] = useState(() => day(new Date(Date.now() + 14 * 86_400_000)));
  const [key, setKey] = useState(() => Object.keys(org.entitlements ?? {})[0] ?? "seats");
  const [value, setValue] = useState("");
  const [discount, setDiscount] = useState(org.billingDiscount ?? "");
  // The provider's discounts, and the org's own if the provider no longer offers it (it can still be removed).
  const discounts = [...new Set([...(org.billingDiscounts ?? []), ...(org.billingDiscount ? [org.billingDiscount] : [])])];
  const suspended = org.status === "suspended";
  const parsed = parseOverrideValue(value);
  const saved = () => toast.success(t("saved"));
  const fromTrial = org.trialEndsAt && org.trialEndsAt > new Date().toISOString() ? new Date(org.trialEndsAt) : new Date();
  // Review D-18: an org that kept an earlier version of its plan can be moved to the current one.
  const currentVersion = plans.data?.plans.find((p) => p.id === org.planId)?.version ?? 1;
  // The ⋯ menu's actions open their dialog outside the menu (a menu item unmounts with its menu).
  const [dialog, setDialog] = useState<ActionDialog | null>(null);
  const openFor = (which: ActionDialog) => ({ open: dialog === which, onOpenChange: (next: boolean) => setDialog(next ? which : null) });
  const versionBehind = (org.planVersion ?? 1) < currentVersion;
  return (
    <>
      <PageActions>
        <div className="contents" data-testid="admin-org-actions">
        <ReasonDialog
          testId="admin-plan"
          trigger={<Button variant="outline" data-testid="admin-plan">{t("changePlan")}</Button>}
          title={t("changePlan")}
          submit={t("save")}
          canSubmit={planId !== org.planId || passDay !== ""}
          onSubmit={async (reason) => {
            await subscription.mutateAsync({
              planId,
              ...(passDay ? { endsAt: trialEnd(passDay), ...(fallbackPlanId ? { fallbackPlanId } : {}) } : {}),
              reason,
            });
            saved();
          }}
        >
          <Field id="admin-plan-select" label={t("planField")}>
            <NativeSelect id="admin-plan-select" value={planId} onChange={(e) => setPlanId(e.target.value)} data-testid="admin-plan-select">
              {(plans.data?.plans ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="admin-pass-date" label={t("passField")} hint={t("passHint")} error={endRefused === "endsAt" ? t("endInPast") : undefined}>
            <Input id="admin-pass-date" type="date" min={tomorrow()} value={passDay} onChange={(e) => { setPassDay(e.target.value); subscription.reset(); }} aria-invalid={endRefused === "endsAt" || undefined} data-testid="admin-pass-date" />
          </Field>
          <Field id="admin-pass-fallback" label={t("fallbackField")}>
            <NativeSelect id="admin-pass-fallback" value={fallbackPlanId} disabled={!passDay} onChange={(e) => setFallbackPlanId(e.target.value)} data-testid="admin-pass-fallback">
              <option value="">{t("fallbackDefault")}</option>
              {(plans.data?.plans ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </ReasonDialog>

        <ReasonDialog
          testId="admin-trial"
          trigger={<Button variant="outline" data-testid="admin-trial">{t("extendTrial")}</Button>}
          title={t("extendTrial")}
          submit={t("save")}
          canSubmit={!!pickedDay}
          onSubmit={async (reason) => {
            await subscription.mutateAsync({ trialEndsAt: trialEnd(pickedDay), reason });
            saved();
          }}
        >
          <Field id="admin-trial-date" label={t("trialField")} error={endRefused === "trialEndsAt" ? t("endInPast") : undefined}>
            <Input id="admin-trial-date" type="date" min={tomorrow()} value={pickedDay} onChange={(e) => { setTrialDay(e.target.value); subscription.reset(); }} aria-invalid={endRefused === "trialEndsAt" || undefined} data-testid="admin-trial-date" />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">{t("trialDays")}</span>
            {[7, 14, 30].map((n) => (
              <Button key={n} type="button" variant="outline" size="sm" onClick={() => setTrialDay(day(new Date(fromTrial.getTime() + n * 86_400_000)))} data-testid={`admin-trial-plus-${n}`}>
                {t("trialPlus", { n })}
              </Button>
            ))}
          </div>
        </ReasonDialog>

        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("more")} data-testid="admin-org-menu" />}>
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {versionBehind && (
              <DropdownMenuItem onClick={() => setDialog("version")} data-testid="admin-plan-version">
                {t("moveToVersion", { v: currentVersion })}
              </DropdownMenuItem>
            )}
            {org.endsAt && !org.trialEndsAt && (
              <DropdownMenuItem onClick={() => setDialog("keepPlan")} data-testid="admin-pass-end">
                {t("keepPlan")}
              </DropdownMenuItem>
            )}
            {org.trialEndsAt && (
              <DropdownMenuItem onClick={() => setDialog("endTrial")} data-testid="admin-trial-end">
                {t("endTrial")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => setDialog("override")} data-testid="admin-override">
              {t("override")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setDiscount(org.billingDiscount ?? "");
                setDialog("discount");
              }}
              data-testid="admin-discount"
            >
              {t("billingDiscountAction")}
            </DropdownMenuItem>
            <DropdownMenuItem variant={suspended ? "default" : "destructive"} onClick={() => setDialog("suspend")} data-testid="admin-suspend">
              {suspended ? t("reactivate") : t("suspend")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
      </PageActions>

      {versionBehind && (
        <ReasonDialog
          testId="admin-plan-version"
          {...openFor("version")}
          title={t("moveToVersion", { v: currentVersion })}
          body={t("moveToVersionBody", { from: org.planVersion ?? 1, v: currentVersion })}
          submit={t("save")}
          onSubmit={async (reason) => {
            await subscription.mutateAsync({ planId: org.planId, reason });
            saved();
          }}
        />
      )}

      {org.endsAt && !org.trialEndsAt && (
        <ReasonDialog
          testId="admin-pass-end"
          {...openFor("keepPlan")}
          title={t("keepPlan")}
          body={t("keepPlanBody")}
          submit={t("save")}
          onSubmit={async (reason) => {
            await subscription.mutateAsync({ endsAt: null, reason });
            saved();
          }}
        />
      )}

      {org.trialEndsAt && (
        <ReasonDialog
          testId="admin-trial-end"
          {...openFor("endTrial")}
          title={t("endTrial")}
          submit={t("save")}
          onSubmit={async (reason) => {
            await subscription.mutateAsync({ trialEndsAt: null, reason });
            saved();
          }}
        />
      )}

      <ReasonDialog
        testId="admin-override"
        {...openFor("override")}
        title={t("override")}
        submit={t("save")}
        canSubmit={parsed !== undefined}
        onSubmit={async (reason) => {
          await overrides.mutateAsync({ overrides: { [key]: parsed ?? null }, reason });
          setValue("");
          saved();
        }}
      >
        <Field id="admin-override-key" label={t("overrideKey")}>
          <NativeSelect id="admin-override-key" value={key} onChange={(e) => setKey(e.target.value)} data-testid="admin-override-key">
            {keys.map((k) => (
              <option key={k} value={k}>
                {limitName(k)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {/* QA BUG-045: a number the API can't hold is refused here, with the maximum. */}
        <Field id="admin-override-value" label={t("overrideValue")} hint={t("overrideValueHint")} error={overMaxEntitlement(value) ? t("overrideTooLarge", { max: MAX_ENTITLEMENT }) : undefined}>
          <Input
            id="admin-override-value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={overMaxEntitlement(value) || undefined}
            aria-describedby={overMaxEntitlement(value) ? "admin-override-value-error" : undefined}
            data-testid="admin-override-value"
          />
        </Field>
      </ReasonDialog>

      <ReasonDialog
        testId="admin-discount"
        {...openFor("discount")}
        title={t("billingDiscountAction")}
        body={discounts.length === 0 ? t("billingDiscountUnavailable") : t("billingDiscountBody")}
        submit={t("save")}
        canSubmit={discount !== (org.billingDiscount ?? "")}
        onSubmit={async (reason) => {
          await update.mutateAsync({ billingDiscount: discount || null, reason });
          saved();
        }}
      >
        {discounts.length > 0 && (
          <Field id="admin-discount-select" label={t("billingDiscountField")}>
            <NativeSelect id="admin-discount-select" value={discount} onChange={(e) => setDiscount(e.target.value)} data-testid="admin-discount-select">
              <option value="">{t("billingDiscountNone")}</option>
              {discounts.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </ReasonDialog>

      <ReasonDialog
        testId="admin-suspend"
        destructive={!suspended}
        {...openFor("suspend")}
        title={suspended ? t("reactivate") : t("suspend")}
        body={suspended ? t("reactivateBody") : t("suspendBody")}
        submit={suspended ? t("reactivate") : t("suspend")}
        onSubmit={async (reason) => {
          await update.mutateAsync({ status: suspended ? "active" : "suspended", reason });
          saved();
        }}
      />
    </>
  );
}

function Notes({ orgId }: { orgId: string }) {
  const t = useTranslations("admin.org");
  const format = useFormatter();
  const notes = useAdminNotes(orgId);
  const add = useAdminAddNote(orgId);
  const [text, setText] = useState("");
  return (
    <Panel title={t("notes")} flush data-testid="admin-org-notes">
      <form
        className="flex flex-col gap-2 px-3 py-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          await add.mutateAsync(text.trim());
          setText("");
        }}
      >
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          aria-label={t("notes")}
          maxLength={LIMITS.text}
          placeholder={t("notePlaceholder")}
          className="rounded-[var(--radius)] border border-input bg-control px-2 py-1 text-ui outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="admin-note-text"
        />
        <Button type="submit" variant="outline" className="self-start" disabled={!text.trim()} loading={add.isPending} reason={!text.trim() && t("noteNeeded")} data-testid="admin-note-add">
          {t("addNote")}
        </Button>
      </form>
      {notes.data && notes.data.length === 0 && <EmptyState className="border-t border-divider">{t("noNotes")}</EmptyState>}
      <ul className="flex flex-col divide-y divide-divider border-t border-divider empty:hidden">
        {(notes.data ?? []).map((n) => (
          <li key={n.id} className="flex flex-col gap-0.5 px-3 py-1.5" data-testid="admin-note">
            <span className="whitespace-pre-wrap">{n.text}</span>
            <span className="text-muted-foreground">{t("noteBy", { name: n.author.name, date: format.dateTime(new Date(n.createdAt), { dateStyle: "medium", timeStyle: "short" }) })}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Tags({ org }: { org: AdminOrgDetail }) {
  const t = useTranslations("admin.org");
  const update = useAdminUpdateOrg(org.id);
  const [raw, setRaw] = useState((org.tags ?? []).join(", "));
  return (
    <Panel
      title={t("tags")}
      end={
        <ReasonDialog
          testId="admin-tags"
          trigger={
            <Button variant="outline" size="sm" data-testid="admin-tags" onClick={() => setRaw((org.tags ?? []).join(", "))}>
              {t("editTags")}
            </Button>
          }
          title={t("editTags")}
          submit={t("save")}
          onSubmit={async (reason) => {
            await update.mutateAsync({ tags: parseTags(raw), reason });
          }}
        >
          <Field id="admin-tags-input" label={t("tagsField")}>
            <Input id="admin-tags-input" value={raw} onChange={(e) => setRaw(e.target.value)} data-testid="admin-tags-input" />
          </Field>
        </ReasonDialog>
      }
      flush
      data-testid="admin-org-tags"
    >
      {(org.tags ?? []).length === 0 ? (
        <EmptyState>{t("noTags")}</EmptyState>
      ) : (
        <ul className="flex flex-wrap gap-1.5 px-3 py-3" data-testid="admin-org-tag-list">
          {(org.tags ?? []).map((tag) => (
            <li key={tag}>
              <StatusTag kind="quiet">{tag}</StatusTag>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
