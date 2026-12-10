"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { isApiError } from "@/api/errors";
import { keys } from "@/api/keys";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { rememberOrg, useOrg } from "@/features/orgs/org-context";
import { SLUG_PATTERN } from "@/features/orgs/slug";
import { LIMITS } from "@/lib/limits";
import { useEntitlements } from "@/api/hooks/billing";
import { CountryPicker, CurrencyPicker } from "@/features/orgs/code-pickers";
import { durationLabel } from "@/lib/duration";
import { DataExport } from "./data-export";
import { PresetPolicyFields } from "./preset-policy";

type Settings = NonNullable<Schemas["Org"]["settings"]>;
/** Review D-13: the idle expiries an org may choose; 0 is "boqlet's setting" (the platform's). */
const IDLE_MINUTES = [0, 15, 30, 60, 120, 240, 480, 720, 1440] as const;
const THOUSANDS = [" ", " ", ",", ".", "'", ""] as const;

type NumberFormat = NonNullable<Settings["numberFormat"]>;

/**
 * The number format with another decimal mark (QA BUG-017): the two marks differ, so a thousands separator that is
 * the new decimal mark becomes the mark Decimal left ("1,234.56" turns into "1.234,56").
 */
export function withDecimal(format: NumberFormat | undefined, decimal: "." | ","): NumberFormat {
  const next: NumberFormat = { ...format, decimal };
  if (format?.thousands === decimal) next.thousands = decimal === "," ? "." : ",";
  return next;
}

/** S21: rename, address, defaults for new projects, formats, sharing and approval (F01, F15, F09). */
export function GeneralSettings() {
  const t = useTranslations("settings.general");
  // Review C-45 (DEC-56), D-09: the note says what imperial does (shown and exported in imperial units).
  const metricOnly = useTranslations("common")("metricOnly");
  const common = useTranslations("common");
  const message = useErrorMessage();
  const { org, can } = useOrg();
  const editable = can("editOrgSettings");
  const client = useQueryClient();
  const router = useRouter();
  const [name, setName] = useState(org.name);
  const [slug, setSlug] = useState(org.slug);
  const [settings, setSettings] = useState<Settings>({ ...org.settings });
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  // Features the plan doesn't have can't be switched on (F14; the API answers 402, TF-098); one that is on can still be switched off.
  const entitlements = useEntitlements(org.id);
  const inPlan = (feature: "approvalWorkflow" | "shareLinks") => entitlements.data?.limits[feature] !== false;
  // Review E-29 (D210): the name sources the platform admin allows; an older API that doesn't say allows both.
  const allows = org.platformAllows ?? { bsddLookup: true, aiNameSuggestions: true };

  const save = useMutation({
    mutationFn: async () => (await api.PATCH("/orgs/{orgId}", { params: { path: { orgId: org.id } }, body: { name, slug, settings } })).data!,
    onSuccess: async (updated) => {
      toast(t("saved"));
      await client.invalidateQueries({ queryKey: keys.me() });
      if (updated.slug !== org.slug) {
        rememberOrg(updated.slug);
        router.replace(`/${updated.slug}/settings/general`);
      }
    },
    onError: () => {},
  });
  const slugTaken = isApiError(save.error) && save.error.code === "slug_taken";
  // The API refuses one mark for both (400 invalid_body, field settings.numberFormat): said at the field (QA BUG-017).
  const sameMarks = isApiError(save.error) && save.error.code === "invalid_body" && save.error.details?.field === "settings.numberFormat";
  const decimal = settings.numberFormat?.decimal ?? ".";

  return (
    <div className="flex max-w-2xl flex-col gap-10">
      {!editable && (
        <p className="text-muted-foreground" data-testid="read-only-note">
          {t("readOnly")}
        </p>
      )}
      <form
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {/* QA BUG-143: a fieldset is at least as wide as its widest control by default (a select as wide as its longest option); min-w-0 lets it fit a phone. */}
        <fieldset disabled={!editable || save.isPending} className="flex min-w-0 flex-col gap-6">
          <section className="flex flex-col gap-4">
            <h2 className="label-caps">{t("identity")}</h2>
            <Field id="org-name" label={t("name")}>
              <Input id="org-name" maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} required data-testid="settings-name" />
            </Field>
            <Field id="org-slug" label={t("slug")} hint={t("slugHint")} error={slugTaken ? t("slugTaken") : !SLUG_PATTERN.test(slug) ? t("slugInvalid") : undefined}>
              <Input id="org-slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
            </Field>
          </section>
          <section className="flex flex-col gap-4">
            <h2 className="label-caps">{t("defaults")}</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field id="org-currency" label={t("currency")}>
                <CurrencyPicker id="org-currency" value={settings.defaultCurrency ?? ""} onChange={(code) => set("defaultCurrency", code)} optional />
              </Field>
              <Field id="org-country" label={t("country")}>
                <CountryPicker id="org-country" value={settings.defaultCountry ?? ""} onChange={(code) => set("defaultCountry", code)} optional />
              </Field>
              <Field id="org-units" label={t("units")} hint={metricOnly}>
                <NativeSelect id="org-units" value={settings.defaultUnitSystem ?? "metric"} onChange={(e) => set("defaultUnitSystem", e.target.value as "metric" | "imperial")}>
                  <option value="metric">{t("metric")}</option>
                  <option value="imperial">{t("imperial")}</option>
                </NativeSelect>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field id="org-decimal" label={t("decimal")}>
                <NativeSelect id="org-decimal" value={decimal} onChange={(e) => set("numberFormat", withDecimal(settings.numberFormat, e.target.value as "." | ","))}>
                  <option value=".">{t("decimalPoint")}</option>
                  <option value=",">{t("decimalComma")}</option>
                </NativeSelect>
              </Field>
              <Field id="org-thousands" label={t("thousands")} error={sameMarks ? t("sameMarks") : undefined}>
                <NativeSelect
                  id="org-thousands"
                  value={settings.numberFormat?.thousands ?? " "}
                  onChange={(e) => set("numberFormat", { ...settings.numberFormat, thousands: e.target.value as (typeof THOUSANDS)[number] })}
                >
                  {THOUSANDS.filter((sep) => sep !== decimal).map((sep) => (
                    <option key={sep || "none"} value={sep}>
                      {t(`thousandsSep.${["thin", "space", "comma", "point", "apostrophe", "none"][THOUSANDS.indexOf(sep)]}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="org-date" label={t("dateFormat")} hint={t("dateFormatHint")}>
                <Input id="org-date" value={settings.dateFormat ?? ""} onChange={(e) => set("dateFormat", e.target.value)} />
              </Field>
            </div>
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="label-caps">{t("workflow")}</h2>
            <Toggle id="org-links" checked={settings.publicLinksAllowed ?? true} onChange={(v) => set("publicLinksAllowed", v)} label={t("publicLinks")} disabled={!inPlan("shareLinks") && !(settings.publicLinksAllowed ?? true)} hint={inPlan("shareLinks") ? undefined : t("notInPlan")} />
            <Toggle id="org-saved-only" checked={settings.shareOnlySavedVersions ?? false} onChange={(v) => set("shareOnlySavedVersions", v)} label={t("savedOnly")} hint={t("savedOnlyHint")} />
            <Field id="org-project-creation" label={t("projectCreation")} hint={t("projectCreationHint")}>
              <NativeSelect
                id="org-project-creation"
                value={settings.projectCreation ?? "everyone"}
                onChange={(e) => set("projectCreation", e.target.value as "everyone" | "leads_and_admins")}
                data-testid="settings-project-creation"
              >
                <option value="everyone">{t("projectCreationEveryone")}</option>
                <option value="leads_and_admins">{t("projectCreationLeads")}</option>
              </NativeSelect>
            </Field>
            {/* Review D-47: members must have two-step sign-in */}
            <Toggle id="org-require-mfa" checked={settings.requireMfa ?? false} onChange={(v) => set("requireMfa", v)} label={t("requireMfa")} hint={t("requireMfaHint")} />
            <Toggle id="org-approval" checked={settings.approvalRequired ?? false} onChange={(v) => set("approvalRequired", v)} label={t("approval")} disabled={!inPlan("approvalWorkflow") && !settings.approvalRequired} hint={inPlan("approvalWorkflow") ? undefined : t("notInPlan")} />
            {/* review D-27: a company preset is published only when a second person approves it */}
            <Toggle id="org-library-approval" checked={settings.libraryApproval ?? false} onChange={(v) => set("libraryApproval", v)} label={t("libraryApproval")} hint={t("libraryApprovalHint")} />
            <Toggle id="org-four-eyes" checked={settings.fourEyes ?? false} onChange={(v) => set("fourEyes", v)} label={t("fourEyes")} disabled={!settings.approvalRequired || !inPlan("approvalWorkflow")}
              hint={!inPlan("approvalWorkflow") ? t("notInPlan") : !settings.approvalRequired ? t("fourEyesNeedsApproval") : undefined} />
            {/* Review D-28 (DEC-61): a named checker, and strict four-eyes (the approver doesn't also save) */}
            <Toggle id="org-chosen-reviewers" checked={settings.onlyChosenReviewers ?? false} onChange={(v) => set("onlyChosenReviewers", v)} label={t("onlyChosenReviewers")} disabled={!settings.approvalRequired || !inPlan("approvalWorkflow")}
              hint={!inPlan("approvalWorkflow") ? t("notInPlan") : !settings.approvalRequired ? t("fourEyesNeedsApproval") : t("onlyChosenReviewersHint")} />
            <Toggle id="org-approver-not-saver" checked={settings.approverNotSaver ?? false} onChange={(v) => set("approverNotSaver", v)} label={t("approverNotSaver")} disabled={!settings.approvalRequired || !inPlan("approvalWorkflow")}
              hint={!inPlan("approvalWorkflow") ? t("notInPlan") : !settings.approvalRequired ? t("fourEyesNeedsApproval") : t("approverNotSaverHint")} />
          </section>
          {/* Review D-29: the presets BoQs and project defaults may choose */}
          <PresetPolicyFields orgId={org.id} value={settings.presetPolicy} onChange={(policy) => set("presetPolicy", policy)} />
          <section className="flex flex-col gap-3">
            <h2 className="label-caps">{t("security")}</h2>
            <Field id="org-session-idle" label={t("sessionIdle")} hint={t("sessionIdleHint")}>
              <NativeSelect
                id="org-session-idle"
                className="w-56"
                value={String(settings.sessionIdleMinutes ?? 0)}
                onChange={(e) => set("sessionIdleMinutes", Number(e.target.value))}
                data-testid="settings-session-idle"
              >
                {IDLE_MINUTES.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes === 0 ? t("sessionIdlePlatform") : durationLabel(common, minutes)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </section>
          {/* Reviews D-06b, D-07: off until the org opts in; only the name (and for the suggester its field and the term list) leaves boqlet.
              Review E-29 (D210): and only once the platform admin allows the source; until then it shows off and can't be switched on. */}
          <section className="flex flex-col gap-3">
            <h2 className="label-caps">{t("nameSuggestions")}</h2>
            <Toggle id="org-bsdd-lookup" checked={allows.bsddLookup && (settings.bsddLookup ?? false)} onChange={(v) => set("bsddLookup", v)} label={t("bsddLookup")}
              disabled={!allows.bsddLookup} hint={allows.bsddLookup ? t("bsddLookupHint") : t("notAllowedByPlatform")} />
            <Toggle id="org-ai-names" checked={allows.aiNameSuggestions && (settings.aiNameSuggestions ?? false)} onChange={(v) => set("aiNameSuggestions", v)} label={t("aiNameSuggestions")}
              disabled={!allows.aiNameSuggestions} hint={allows.aiNameSuggestions ? t("aiNameSuggestionsHint") : t("notAllowedByPlatform")} />
          </section>
          {save.error && !slugTaken && !sameMarks && (
            <p role="alert" className="text-error">
              {message(save.error)}
            </p>
          )}
          {editable && (
            <div>
              <Button type="submit" disabled={!SLUG_PATTERN.test(slug) || !name.trim()} reason={t("saveNeeded")} data-testid="settings-save">
                {t("save")}
              </Button>
            </div>
          )}
        </fieldset>
      </form>
      {can("exportOrgData") && <DataExport />}
      {can("deleteOrg") && <DeleteOrg />}
    </div>
  );
}

function Toggle({ id, label, checked, onChange, disabled, hint }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <label htmlFor={id} className="flex items-center gap-3">
        <input id={id} type="checkbox" className="size-4 accent-[var(--foreground)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-describedby={hint ? `${id}-hint` : undefined} />
        <span>{label}</span>
      </label>
      {hint && (
        <p id={`${id}-hint`} className="pl-7 text-muted-foreground" data-testid={`${id}-not-in-plan`}>
          {hint}
        </p>
      )}
    </div>
  );
}

function DeleteOrg() {
  const t = useTranslations("settings.general.delete");
  const message = useErrorMessage();
  const { org } = useOrg();
  const client = useQueryClient();
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  const remove = useMutation({
    mutationFn: async () => api.DELETE("/orgs/{orgId}", { params: { path: { orgId: org.id } }, body: { confirmName: confirm } }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.me() });
      router.replace("/app");
    },
    onError: () => {},
  });
  return (
    <section className="flex flex-col gap-3 border-t border-[var(--status-error)] pt-6">
      <h2 className="label-caps text-error">{t("title")}</h2>
      <p className="prose-text text-muted-foreground">{t("body")}</p>
      <AlertDialog>
        <AlertDialogTrigger render={<Button variant="destructive" className="self-start" />}>{t("open")}</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmTitle", { org: org.name })}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <Input aria-label={t("typeName")} placeholder={org.name} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          {remove.error && (
            <p role="alert" className="text-error">
              {message(remove.error)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={confirm !== org.name} onClick={() => remove.mutate()}>
              {t("confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
