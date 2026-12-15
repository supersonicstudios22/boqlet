"use client";

import { usePageTitle } from "@/lib/page-title";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  useAdminCreatePlan,
  useAdminDeletePlan,
  useAdminPlanImpact,
  useAdminPlans,
  useAdminUpdatePlan,
  type AdminPlan,
  type EntitlementKey,
} from "@/api/hooks/admin";
import { InlineError } from "@/components/errors/inline-error";
import { Field } from "@/components/field";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { switchLabel, useLimitName } from "@/i18n/limits";
import { LIMITS } from "@/lib/limits";
import { useDebounced } from "@/lib/use-debounced";
import { Crumb, PageActions, PageTitle } from "@/components/shell/page-chrome";
import { Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { Ellipsis } from "lucide-react";
import { ReasonDialog } from "./reason-dialog";
import { draftEntitlements, MAX_ENTITLEMENT, overMaxEntitlement, parsePrice, savedEntitlements, validEntitlement, type EntitlementDraft } from "./values";

type Apply = "now" | "renewal" | "never";

/** Review D-18: whether the draft changes the plan's terms (entitlements, price or price per year), which makes a new version. */
function termsChanged(plan: AdminPlan, entitlements: Record<string, unknown> | undefined, amount: number | null | undefined, period: string, annual: number | null | undefined = null): boolean {
  if (!entitlements) return false;
  const saved = plan.entitlements as Record<string, unknown>;
  const keys = new Set([...Object.keys(saved), ...Object.keys(entitlements)]);
  if ([...keys].some((key) => saved[key] !== entitlements[key])) return true;
  if ((plan.annualPrice ? Number(plan.annualPrice.amount) : null) !== (annual ?? null)) return true;
  const price = plan.price ? `${Number(plan.price.amount)} ${plan.price.period}` : "";
  return price !== (amount === null || amount === undefined ? "" : `${amount} ${period}`);
}

/** The limits shown in the plans table; every key is in the editor. */
const COLUMNS = ["seats", "ownedOrgsPerUser", "activeProjects", "processingMinutesPerMonth"] as const;

function usePrice() {
  const format = useFormatter();
  const t = useTranslations("admin.plans");
  return (plan: Pick<AdminPlan, "price">) =>
    plan.price
      ? t("price", { amount: format.number(plan.price.amount, { style: "currency", currency: plan.price.currency }), period: plan.price.period })
      : t("noPrice");
}

/** S36 plans (F19 §9, P57): every plan with its order, visibility, price, orgs and main limits. */
export function AdminPlansView() {
  const t = useTranslations("admin.plans");
  const limitName = useLimitName();
  const format = useFormatter();
  const price = usePrice();
  const plans = useAdminPlans();
  // P64: the title and "New plan" (the page's one primary) in the top bar; the plans as a table in a panel.
  const chrome = (
    <>
      <PageTitle>{t("title")}</PageTitle>
      <PageActions>
        <Button render={<Link href="/admin/plans/new" />} nativeButton={false} data-testid="admin-plan-new">
          {t("new")}
        </Button>
      </PageActions>
    </>
  );
  if (plans.isError)
    return (
      <>
        {chrome}
        <InlineError error={plans.error} onRetry={() => plans.refetch()} />
      </>
    );
  if (!plans.data)
    return (
      <>
        {chrome}
        <LoadingLines />
      </>
    );
  return (
    <div className="flex max-w-6xl flex-col gap-4" data-testid="admin-plans">
      {chrome}
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>
      <Panel title={t("currency", { currency: plans.data.currency })} flush>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("name")}</TableHead>
            <TableHead>{t("visibility")}</TableHead>
            <TableHead>{t("priceColumn")}</TableHead>
            <TableHead className="text-right">{t("orgs")}</TableHead>
            {COLUMNS.map((key) => (
              <TableHead key={key} className="text-right">
                {limitName(key)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {plans.data.plans.map((p) => {
            const e = p.entitlements as Record<string, unknown>;
            return (
              <TableRow key={p.id} data-testid="admin-plan-row" data-plan={p.id}>
                <TableCell>
                  {/* QA BUG-142: underlined at rest: it stands beside the id, the version and the badge (axe link-in-text-block). */}
                  <Link href={`/admin/plans/${encodeURIComponent(p.id)}`} className="text-link underline underline-offset-2">
                    {p.name}
                  </Link>
                  <span className="ml-2 text-muted-foreground">{p.id}</span>
                  {(p.version ?? 1) > 1 && <span className="ml-2 text-muted-foreground" data-testid="admin-plan-version">{t("versionShort", { v: p.version! })}</span>}
                  {p.defaultPlan && (
                    <StatusTag kind="quiet" className="ml-2" data-testid="admin-plan-default">
                      {t("default")}
                    </StatusTag>
                  )}
                </TableCell>
                <TableCell>{p.public ? t("public") : t("hidden")}</TableCell>
                <TableCell>{price(p)}</TableCell>
                <TableCell className="data text-right">{format.number(p.orgCount)}</TableCell>
                {COLUMNS.map((key) => (
                  <TableCell key={key} className="data text-right">
                    {typeof e[key] === "number" ? format.number(e[key] as number) : t("unlimited")}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      </Panel>
    </div>
  );
}

interface Draft {
  id: string;
  name: string;
  description: string;
  position: string;
  public: boolean;
  defaultPlan: boolean;
  price: string;
  period: "month" | "year" | "once";
  /** The price per year of a subscription plan, next to `price` per month; empty: none. */
  annualPrice: string;
  recommended: boolean;
  kind: "subscription" | "pass" | "contact";
  passDays: string;
  entitlements: EntitlementDraft;
  trialPlanId: string;
  trialDays: string;
}

function startDraft(keys: EntitlementKey[], plan: AdminPlan | undefined, position: number): Draft {
  return {
    id: plan?.id ?? "",
    name: plan?.name ?? "",
    description: plan?.description ?? "",
    position: String(plan?.position ?? position),
    public: plan?.public ?? false,
    defaultPlan: plan?.defaultPlan ?? false,
    price: plan?.price ? String(plan.price.amount) : "",
    period: plan?.price?.period ?? "month",
    annualPrice: plan?.annualPrice ? String(plan.annualPrice.amount) : "",
    recommended: plan?.recommended ?? false,
    kind: plan?.kind ?? "subscription",
    passDays: plan?.passDays ? String(plan.passDays) : "60",
    entitlements: draftEntitlements(keys, (plan?.entitlements ?? {}) as Record<string, unknown>),
    trialPlanId: plan?.trialPlanId ?? "",
    trialDays: plan?.trialDays ? String(plan.trialDays) : "14",
  };
}

/** S36 plan editor (P57): everything a plan holds; `planId` null makes a new plan. */
export function AdminPlanEditor({ planId }: { planId: string | null }) {
  const t = useTranslations("admin.plans");
  const plans = useAdminPlans();
  if (plans.isError) return <InlineError error={plans.error} onRetry={() => plans.refetch()} />;
  if (!plans.data) return <LoadingLines />;
  const plan = planId === null ? undefined : plans.data.plans.find((p) => p.id === planId);
  if (planId !== null && !plan) return <p className="text-muted-foreground">{t("missing")}</p>;
  const next = Math.max(0, ...plans.data.plans.map((p) => p.position)) + 10;
  return <Editor key={plan?.updatedAt ?? "new"} plan={plan} keys={plans.data.entitlementKeys} currency={plans.data.currency} position={next} others={plans.data.plans.filter((p) => p.id !== planId)} />;
}

function Editor({ plan, keys, currency, position, others }: { plan: AdminPlan | undefined; keys: EntitlementKey[]; currency: string; position: number; others: AdminPlan[] }) {
  const t = useTranslations("admin.plans");
  const ta = useTranslations("admin");
  usePageTitle(2, plan ? plan.name : t("new"), ta("nav.plans"), ta("title"));
  const limitName = useLimitName();
  const router = useRouter();
  const create = useAdminCreatePlan();
  const update = useAdminUpdatePlan(plan?.id ?? "");
  const remove = useAdminDeletePlan(plan?.id ?? "");
  const [draft, setDraft] = useState(() => startDraft(keys, plan, position));
  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const setEntitlement = (key: string, value: EntitlementDraft[string]) => setDraft((d) => ({ ...d, entitlements: { ...d.entitlements, [key]: value } }));

  const entitlements = useMemo(() => savedEntitlements(draft.entitlements), [draft.entitlements]);
  const amount = parsePrice(draft.price);
  // A pass is paid once and lasts its days; only a subscription plan has a price per year (and a period to choose).
  const pass = draft.kind === "pass";
  const period: Draft["period"] = pass ? "once" : draft.period === "once" ? "month" : draft.period;
  const annual = pass ? null : parsePrice(draft.annualPrice);
  const passDays = /^\d{1,4}$/.test(draft.passDays.trim()) ? Number(draft.passDays.trim()) : undefined;
  const passValid = !pass || (passDays !== undefined && passDays >= 1 && passDays <= 3650);
  const positionValue = /^\d{1,5}$/.test(draft.position.trim()) ? Number(draft.position.trim()) : undefined;
  const idValid = plan !== undefined || (/^[a-z0-9][a-z0-9-]{0,62}$/.test(draft.id) && draft.id !== "new");
  // Review D-16: a trial is another plan for 1 to 365 days, or none.
  const trialDays = /^\d{1,3}$/.test(draft.trialDays.trim()) ? Number(draft.trialDays.trim()) : undefined;
  const trialValid = draft.trialPlanId === "" || (trialDays !== undefined && trialDays >= 1 && trialDays <= 365);
  const valid = idValid && draft.name.trim() !== "" && entitlements !== undefined && amount !== undefined && annual !== undefined && passValid && positionValue !== undefined && positionValue <= 10_000 && trialValid;
  // Asked once typing pauses, not on every keystroke.
  const asked = useDebounced(entitlements, 400);
  const impact = useAdminPlanImpact(plan && asked ? plan.id : null, asked ?? {});
  // Review D-18: new terms are a new version; the orgs already on the plan get it now, at their renewal or never.
  const [apply, setApply] = useState<Apply>("now");
  const [deleting, setDeleting] = useState(false);
  const newTerms = plan !== undefined && termsChanged(plan, entitlements, amount, period, annual);

  const body = () => ({
    name: draft.name.trim(),
    description: draft.description.trim(),
    public: draft.public,
    defaultPlan: draft.defaultPlan,
    position: positionValue!,
    ...(amount !== null && amount !== undefined ? { price: { amount, period } } : {}),
    ...(annual !== null && annual !== undefined ? { annualPrice: annual } : {}),
    recommended: draft.recommended,
    kind: draft.kind,
    ...(pass ? { passDays: passDays! } : {}),
    entitlements: entitlements!,
    trialPlanId: draft.trialPlanId === "" ? null : draft.trialPlanId,
    trialDays: draft.trialPlanId === "" ? null : trialDays!,
    ...(newTerms ? { apply } : {}),
  });

  const canDelete = plan !== undefined && !plan.defaultPlan && plan.orgCount === 0;
  return (
    // P64: "Plans / name" in the top bar, Save (the one primary) at its right and Delete in ⋯; the form's parts as panels.
    <div className="flex max-w-4xl flex-col gap-4" data-testid="admin-plan-editor">
      <Crumb level={2} href="/admin/plans">
        {ta("nav.plans")}
      </Crumb>
      <PageTitle>{plan ? plan.name : t("new")}</PageTitle>
      <PageActions>
        <ReasonDialog
          testId="plan-save"
          trigger={<Button disabled={!valid} reason={t("saveNeeded")} reasonAs="hint" data-testid="plan-save">{plan ? t("save") : t("create")}</Button>}
          title={plan ? t("saveTitle", { name: plan.name }) : t("create")}
          body={plan ? (newTerms ? t("saveBodyApply", { n: plan.orgCount, apply }) : t("saveBodyOther")) : undefined}
          submit={plan ? t("save") : t("create")}
          canSubmit={valid}
          onSubmit={async (reason) => {
            if (plan) await update.mutateAsync({ ...body(), reason });
            else {
              const created = await create.mutateAsync({ id: draft.id, ...body(), reason });
              router.replace(`/admin/plans/${encodeURIComponent(created.id)}`);
            }
            toast.success(t("saved"));
          }}
        />
        {canDelete && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("more")} data-testid="plan-menu" />}>
              <Ellipsis aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)} data-testid="plan-delete">
                {t("delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </PageActions>
      {canDelete && (
        <ReasonDialog
          testId="plan-delete"
          destructive
          open={deleting}
          onOpenChange={setDeleting}
          title={t("deleteTitle", { name: plan.name })}
          body={t("deleteBody")}
          submit={t("delete")}
          onSubmit={async (reason) => {
            await remove.mutateAsync(reason);
            toast.success(t("deleted"));
            router.replace("/admin/plans");
          }}
        />
      )}
      {plan && <p className="max-w-prose text-muted-foreground">{t("orgsOn", { n: plan.orgCount })} {t("versionOf", { v: plan.version ?? 1 })}</p>}

      <Panel title={t("details")}>
      <div className="grid max-w-2xl gap-4">
        {!plan && (
          <Field id="plan-id" label={t("id")} hint={t("idHint")}>
            <Input id="plan-id" value={draft.id} maxLength={63} onChange={(e) => set({ id: e.target.value.toLowerCase() })} data-testid="plan-id" />
          </Field>
        )}
        <Field id="plan-name" label={t("name")}>
          <Input id="plan-name" value={draft.name} maxLength={LIMITS.name} onChange={(e) => set({ name: e.target.value })} data-testid="plan-name" />
        </Field>
        <Field id="plan-description" label={t("description")} hint={t("descriptionHint")}>
          <Input id="plan-description" value={draft.description} maxLength={LIMITS.text} onChange={(e) => set({ description: e.target.value })} data-testid="plan-description" />
        </Field>
        <div className="grid grid-cols-[1fr_10rem] gap-4">
          <Field id="plan-price" label={t("priceField", { currency })} hint={t("priceHint")} error={amount === undefined ? t("priceInvalid") : undefined}>
            <Input id="plan-price" inputMode="decimal" value={draft.price} onChange={(e) => set({ price: e.target.value })} data-testid="plan-price" />
          </Field>
          <Field id="plan-period" label={t("period")}>
            <NativeSelect id="plan-period" value={period} onChange={(e) => set({ period: e.target.value as Draft["period"] })} disabled={amount === null || pass} data-testid="plan-period">
              {pass ? (
                <option value="once">{t("once")}</option>
              ) : (
                <>
                  <option value="month">{t("perMonth")}</option>
                  <option value="year">{t("perYear")}</option>
                </>
              )}
            </NativeSelect>
          </Field>
        </div>
        <Field id="plan-kind" label={t("kind")} hint={t("kindHint")}>
          <NativeSelect id="plan-kind" className="w-64" value={draft.kind} onChange={(e) => set({ kind: e.target.value as Draft["kind"] })} data-testid="plan-kind">
            <option value="subscription">{t("kindSubscription")}</option>
            <option value="pass">{t("kindPass")}</option>
            <option value="contact">{t("kindContact")}</option>
          </NativeSelect>
        </Field>
        {pass ? (
          <Field id="plan-pass-days" label={t("passDays")} hint={t("passDaysHint")} error={passValid ? undefined : t("passDaysInvalid")}>
            <Input id="plan-pass-days" inputMode="numeric" className="w-24" value={draft.passDays} onChange={(e) => set({ passDays: e.target.value })} data-testid="plan-pass-days" />
          </Field>
        ) : (
          <Field id="plan-annual-price" label={t("annualPriceField", { currency })} hint={t("annualPriceHint")} error={annual === undefined ? t("priceInvalid") : undefined}>
            <Input id="plan-annual-price" inputMode="decimal" className="w-48" value={draft.annualPrice} onChange={(e) => set({ annualPrice: e.target.value })} data-testid="plan-annual-price" />
          </Field>
        )}
        <Field id="plan-position" label={t("position")} hint={t("positionHint")}>
          <Input id="plan-position" inputMode="numeric" className="w-32" value={draft.position} onChange={(e) => set({ position: e.target.value })} data-testid="plan-position" />
        </Field>
        <div className="flex flex-wrap gap-4">
          <Field id="plan-trial" label={t("trialPlan")} hint={t("trialPlanHint")}>
            <NativeSelect id="plan-trial" value={draft.trialPlanId} onChange={(e) => set({ trialPlanId: e.target.value })} data-testid="plan-trial">
              <option value="">{t("noTrial")}</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="plan-trial-days" label={t("trialDays")} error={trialValid ? undefined : t("trialDaysInvalid")}>
            <Input id="plan-trial-days" inputMode="numeric" className="w-24" value={draft.trialDays} disabled={draft.trialPlanId === ""} onChange={(e) => set({ trialDays: e.target.value })} data-testid="plan-trial-days" />
          </Field>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.public} onChange={(e) => set({ public: e.target.checked })} data-testid="plan-public" />
          {t("publicField")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.recommended} onChange={(e) => set({ recommended: e.target.checked })} data-testid="plan-recommended" />
          {t("recommendedField")}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.defaultPlan}
            // The default plan can only be replaced, never unset (default_plan_required).
            disabled={plan?.defaultPlan}
            onChange={(e) => set({ defaultPlan: e.target.checked })}
            data-testid="plan-default"
          />
          {t("defaultField")}
        </label>
      </div>
      </Panel>

      <Panel title={t("limits")}>
        <p className="mb-3 max-w-prose text-muted-foreground">{t("limitsIntro")}</p>
        <div className="grid max-w-2xl gap-2">
          {keys.map(({ key }) => {
            const entry = draft.entitlements[key]!;
            return (
              <div key={key} className="grid grid-cols-2 items-center gap-x-3 gap-y-1 sm:grid-cols-[1fr_8rem_9rem] sm:gap-y-3" data-testid={`plan-entitlement-${key}`}>
                {/* BUG-098: on a phone the name takes its own line over the value. */}
                <span className="col-span-2 sm:col-span-1">{limitName(key)}</span>
                {typeof entry === "boolean" ? (
                  <label className="col-span-2 flex items-center gap-2">
                    <input type="checkbox" checked={entry} onChange={(e) => setEntitlement(key, e.target.checked)} data-testid={`plan-feature-${key}`} />
                    {t(switchLabel(key))}
                  </label>
                ) : (
                  <>
                    <Input
                      aria-label={limitName(key)}
                      inputMode="numeric"
                      value={entry.unlimited ? "" : entry.value}
                      disabled={entry.unlimited}
                      aria-invalid={!entry.unlimited && !validEntitlement(entry.value)}
                      aria-describedby={!entry.unlimited && overMaxEntitlement(entry.value) ? `plan-limit-${key}-error` : undefined}
                      onChange={(e) => setEntitlement(key, { unlimited: false, value: e.target.value })}
                      data-testid={`plan-limit-${key}`}
                    />
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={entry.unlimited}
                        onChange={(e) => setEntitlement(key, { unlimited: e.target.checked, value: entry.value })}
                       
                        data-testid={`plan-unlimited-${key}`}
                      />
                      {t("unlimited")}
                    </label>
                    {/* QA BUG-045: a number the API can't hold is said, not only marked. */}
                    {!entry.unlimited && overMaxEntitlement(entry.value) && (
                      <p id={`plan-limit-${key}-error`} role="alert" className="col-span-3 text-error" data-testid={`plan-limit-${key}-error`}>
                        {t("limitTooLarge", { max: MAX_ENTITLEMENT })}
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </Panel>

      {plan && (
        <Panel title={t("impact")} bodyClassName="flex flex-col gap-2" data-testid="plan-impact">
          {impact.data && Object.keys(impact.data.affected).length === 0 && <p className="text-muted-foreground">{t("impactNone", { n: impact.data.orgs })}</p>}
          {impact.data && Object.keys(impact.data.affected).length > 0 && (
            // The status role on a wrapper: on the list it would replace the list's own role (QA BUG-125).
            <div role="status">
              <ul className="flex flex-col gap-1">
                {Object.entries(impact.data.affected).map(([key, n]) => (
                  <li key={key} data-testid="plan-impact-line" data-key={key}>
                    {t(keys.find((k) => k.key === key)?.type === "boolean" ? "impactFeature" : "impactOver", { n, limit: limitName(key) })}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="max-w-2xl text-muted-foreground">{t("impactRule")}</p>
          {newTerms && (
            <Field id="plan-apply" label={t("apply")} hint={t("applyHint")}>
              <NativeSelect id="plan-apply" value={apply} onChange={(e) => setApply(e.target.value as Apply)} data-testid="plan-apply">
                <option value="now">{t("applyNow")}</option>
                <option value="renewal">{t("applyRenewal")}</option>
                <option value="never">{t("applyNever")}</option>
              </NativeSelect>
            </Field>
          )}
        </Panel>
      )}

      {plan && (plan.versions ?? []).length > 1 && <Versions plan={plan} />}

    </div>
  );
}

/** Review D-18: the plan's versions, newest first: when each was published, how, and the orgs on it (or moving to it at renewal). */
function Versions({ plan }: { plan: AdminPlan }) {
  const t = useTranslations("admin.plans");
  const format = useFormatter();
  const limitName = useLimitName();
  return (
    <Panel title={t("versions")} flush data-testid="plan-versions">
      <p className="max-w-prose px-3 py-2 text-muted-foreground">{t("versionsIntro")}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("versionColumn")}</TableHead>
            <TableHead>{t("versionPublished")}</TableHead>
            <TableHead>{t("versionApplied")}</TableHead>
            <TableHead className="text-right">{t("orgs")}</TableHead>
            {COLUMNS.map((key) => (
              <TableHead key={key} className="text-right">
                {limitName(key)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {(plan.versions ?? []).map((v) => {
            const e = v.entitlements as Record<string, unknown>;
            return (
              <TableRow key={v.version} data-testid="plan-version-row" data-version={v.version}>
                <TableCell className="data">{t("versionShort", { v: v.version })}</TableCell>
                <TableCell>{format.dateTime(new Date(v.createdAt), { dateStyle: "medium" })}</TableCell>
                <TableCell>{t("versionApply", { apply: v.apply ?? "first" })}</TableCell>
                <TableCell className="data text-right">
                  {format.number(v.orgCount)}
                  {(v.pendingOrgCount ?? 0) > 0 && <span className="ml-1 text-muted-foreground">{t("versionPending", { n: v.pendingOrgCount! })}</span>}
                </TableCell>
                {COLUMNS.map((key) => (
                  <TableCell key={key} className="data text-right">
                    {typeof e[key] === "number" ? format.number(e[key] as number) : t("unlimited")}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Panel>
  );
}
