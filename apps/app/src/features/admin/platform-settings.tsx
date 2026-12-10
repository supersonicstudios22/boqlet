"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useAdminSettings, useAdminUpdateSettings, type PlatformSettings } from "@/api/hooks/admin";
import { InlineError } from "@/components/errors/inline-error";
import { Field } from "@/components/field";
import { LoadingLines } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { noticeRowClass } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { PageTitle } from "@/components/shell/page-chrome";
import { ReasonDialog } from "./reason-dialog";
import { LegalTexts } from "./legal-texts";
import { OpsLinksForm } from "./ops-links-form";

/**
 * S36 platform settings (F19 §9, P57): the currency of every plan price, whether public sign-up is open, the session idle expiry (D-13),
 * and whether orgs may switch on the name lookups that send their element names out (review E-29, D210).
 */
export function AdminSettingsView() {
  const t = useTranslations("admin.settings");
  const settings = useAdminSettings();
  // P64: the title in the top bar; each part of the settings a panel with its own save (each is saved with a reason).
  const title = <PageTitle>{t("title")}</PageTitle>;
  if (settings.isError)
    return (
      <>
        {title}
        <InlineError error={settings.error} onRetry={() => settings.refetch()} />
      </>
    );
  if (!settings.data)
    return (
      <>
        {title}
        <LoadingLines />
      </>
    );
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {title}
      <SettingsForm key={`${settings.data.currency}:${settings.data.publicSignUp}:${settings.data.sessionIdleMinutes}:${settings.data.supportEmail ?? ""}:${settings.data.bsddLookupAllowed}:${settings.data.nameSuggestionsAllowed}`} saved={settings.data} />
      <OpsLinksForm key={JSON.stringify(settings.data.opsLinks ?? [])} saved={settings.data.opsLinks ?? []} />
      <LegalTexts />
    </div>
  );
}

function SettingsForm({ saved }: { saved: PlatformSettings }) {
  const t = useTranslations("admin.settings");
  const tc = useTranslations("common");
  const update = useAdminUpdateSettings();
  const [currency, setCurrency] = useState(saved.currency);
  const [open, setOpen] = useState(saved.publicSignUp);
  // Review D-13: the idle expiry in hours (15 minutes to 7 days; orgs may shorten it).
  const [idleHours, setIdleHours] = useState(String(saved.sessionIdleMinutes / 60));
  const idleMinutes = Math.round(Number(idleHours) * 60);
  const validIdle = idleHours.trim() !== "" && Number.isFinite(idleMinutes) && idleMinutes >= 15 && idleMinutes <= 10080;
  // Review D-11: the support address on every page; empty removes it.
  const [support, setSupport] = useState(saved.supportEmail ?? "");
  const validSupport = support.trim() === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(support.trim());
  const validCurrency = /^[A-Z]{3}$/.test(currency);
  // Review E-29 (D210): the name sources orgs may switch on.
  const [bsdd, setBsdd] = useState(saved.bsddLookupAllowed);
  const [names, setNames] = useState(saved.nameSuggestionsAllowed);
  const changed = currency !== saved.currency || open !== saved.publicSignUp || (validIdle && idleMinutes !== saved.sessionIdleMinutes)
    || support.trim() !== (saved.supportEmail ?? "") || bsdd !== saved.bsddLookupAllowed || names !== saved.nameSuggestionsAllowed;
  const valid = validCurrency && validIdle && validSupport;
  return (
    <div className="flex flex-col gap-4" data-testid="admin-settings">
      <Panel title={t("general")} bodyClassName="flex max-w-2xl flex-col gap-4">
      <Field id="platform-currency" label={t("currency")} hint={t("currencyHint")} error={validCurrency ? undefined : t("currencyInvalid")}>
        <Input
          id="platform-currency"
          className="w-28 uppercase"
          maxLength={3}
          value={currency}
          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
          data-testid="platform-currency"
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} data-testid="platform-public-sign-up" />
          {t("publicSignUp")}
        </label>
        <p className="text-muted-foreground">{t(open ? "publicSignUpOn" : "publicSignUpOff")}</p>
        {/* Review D-10: sign-up asks people to accept the terms; until the owner's texts are published they are placeholders. */}
        {saved.legalPlaceholders && (
          <p className={noticeRowClass("warning", "border-b-0 px-3 lg:px-3")} data-testid="legal-placeholders-warning">
            {t("legalPlaceholders")}
          </p>
        )}
      </div>
      <Field id="platform-support" label={t("supportEmail")} hint={t("supportEmailHint")} error={validSupport ? undefined : t("supportEmailInvalid")}>
        <Input
          id="platform-support"
          type="email"
          className="w-80"
          maxLength={254}
          value={support}
          onChange={(e) => setSupport(e.target.value)}
          data-testid="platform-support-email"
        />
      </Field>
      <Field id="platform-session-idle" label={t("sessionIdle")} hint={t("sessionIdleHint")} error={validIdle ? undefined : t("sessionIdleInvalid")}>
        <Input
          id="platform-session-idle"
          className="w-28"
          inputMode="decimal"
          value={idleHours}
          onChange={(e) => setIdleHours(e.target.value.replace(",", "."))}
          data-testid="platform-session-idle"
        />
      </Field>
      </Panel>
      <Panel title={t("nameLookups")}>
        <fieldset className="flex max-w-2xl flex-col gap-3" aria-label={t("nameLookups")}>
          <p className="text-muted-foreground">{t("nameLookupsIntro")}</p>
          <PlatformToggle id="platform-bsdd-allowed" checked={bsdd} onChange={setBsdd} label={t("bsddLookupAllowed")} hint={t("bsddLookupAllowedHint")} />
          <PlatformToggle id="platform-names-allowed" checked={names} onChange={setNames} label={t("nameSuggestionsAllowed")} hint={t("nameSuggestionsAllowedHint")} />
        </fieldset>
      </Panel>
      <ReasonDialog
        testId="platform-settings-save"
        trigger={
          <Button disabled={!changed || !valid} reason={!valid ? t("saveNeeded") : tc("noChanges")} reasonClassName="self-start" data-testid="platform-settings-save">
            {t("save")}
          </Button>
        }
        title={t("save")}
        body={open !== saved.publicSignUp
          ? [t(open ? "openingBody" : "closingBody"), open && saved.legalPlaceholders ? t("legalPlaceholders") : ""].filter(Boolean).join(" ")
          : undefined}
        submit={t("save")}
        canSubmit={changed && valid}
        onSubmit={async (reason) => {
          await update.mutateAsync({ currency, publicSignUp: open, sessionIdleMinutes: idleMinutes, supportEmail: support.trim(),
            bsddLookupAllowed: bsdd, nameSuggestionsAllowed: names, reason });
          toast.success(t("saved"));
        }}
      />
    </div>
  );
}

function PlatformToggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex flex-col gap-0.5">
      <label htmlFor={id} className="flex items-center gap-2">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={`${id}-hint`} data-testid={id} />
        {label}
      </label>
      <p id={`${id}-hint`} className="pl-6 text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}
