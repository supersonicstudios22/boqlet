"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOrg } from "@/features/orgs/org-context";
import { usePricingSettings, useSavePricingSettings, type ModuleSettings } from "./api";
import { usePricingError } from "./errors";
import { Pricebooks } from "./pricebooks";
import { RateList } from "./rate-list";
import { Vendors } from "./vendors";

/**
 * Org settings › Pricing (`settings.orgSections`): the rate list (D-60), the pricebooks with their remembered
 * matches (F20 §1, §3), the vendor directory (F17) and the module's settings. Every member
 * reads the prices; owners, admins and library editors change them (members too when the org allows it). Owners and
 * admins invite and remove vendors; everyone invites while `membersCanInviteVendors` is on (the default).
 */
export function PricingSettings() {
  const { org, can, role } = useOrg();
  const settings = usePricingSettings(org.id);
  const canEditPrices = can("editLibrary") || settings.data?.membersCanEditPricebooks === true;
  const manager = (role === "owner" || role === "admin") && org.status !== "suspended";
  const canInvite = manager || (settings.data?.membersCanInviteVendors !== false && org.status !== "suspended");
  return (
    <div className="flex flex-col gap-10" data-testid="pricing-settings">
      <RateList orgId={org.id} canEdit={canEditPrices} />
      <Pricebooks orgId={org.id} canEdit={canEditPrices} />
      <Vendors orgId={org.id} canInvite={canInvite} canRemove={manager} />
      {can("editOrgSettings") && settings.data && <ModuleSettingsForm orgId={org.id} settings={settings.data} />}
    </div>
  );
}

function ModuleSettingsForm({ orgId, settings }: { orgId: string; settings: ModuleSettings }) {
  const t = useTranslations("pricing.settings");
  const message = usePricingError();
  const save = useSavePricingSettings(orgId);
  const [months, setMonths] = useState(String(settings.stalePriceMonths ?? 12));
  const [members, setMembers] = useState(settings.membersCanEditPricebooks === true);
  const [invite, setInvite] = useState(settings.membersCanInviteVendors !== false);
  const [savedOnly, setSavedOnly] = useState(settings.offersFromSavedVersionsOnly === true);
  return (
    <section className="flex max-w-xl flex-col gap-4" data-testid="pricing-module-settings">
      <h3 className="label-caps">{t("title")}</h3>
      <Field id="pricing-stale-months" label={t("staleMonths")} hint={t("staleMonthsHint")}>
        <Input id="pricing-stale-months" type="number" min={1} max={120} value={months} onChange={(e) => setMonths(e.target.value)} className="w-24" />
      </Field>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={members} onChange={(e) => setMembers(e.target.checked)} data-testid="pricing-members-edit" />
        {t("membersEdit")}
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} data-testid="pricing-members-invite" />
        {t("membersInvite")}
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={savedOnly} onChange={(e) => setSavedOnly(e.target.checked)} data-testid="pricing-saved-only" />
        {t("savedVersionsOnly")}
      </label>
      <div className="flex items-center gap-3">
        <Button onClick={() => save.mutate({ stalePriceMonths: Number(months), membersCanEditPricebooks: members, membersCanInviteVendors: invite, offersFromSavedVersionsOnly: savedOnly })} disabled={save.isPending}>
          {t("save")}
        </Button>
        {save.isSuccess && <p role="status" className="text-muted-foreground">{t("saved")}</p>}
        {save.isError && (
          <p role="alert" className="text-error">
            {message(save.error)}
          </p>
        )}
      </div>
    </section>
  );
}
