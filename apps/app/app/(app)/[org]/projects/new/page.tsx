"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { api } from "@/api/client";
import { usePageTitle } from "@/lib/page-title";
import { useQuota } from "@/api/hooks/billing";
import type { RevisionInputs } from "@/api/hooks/boqs";
import { useNewProjectDefaults } from "@/api/hooks/projects";
import type { Schemas } from "@ifc-boq/api";
import { isApiError } from "@/api/errors";
import { keys } from "@/api/keys";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { PageTitle } from "@/components/shell/page-chrome";
import { CountryPicker, CurrencyPicker } from "@/features/orgs/code-pickers";
import { useOrg } from "@/features/orgs/org-context";
import { NewProjectGate } from "@/features/projects/new-project-gate";
import { LIMITS } from "@/lib/limits";
import { fullQuotaKey } from "@/lib/quota-message";

// Review E-36: the preset pickers load apart from the form (they bring the BoQ setup's controls).
const NewProjectPresets = dynamic(() => import("@/features/projects/new-project-presets").then((m) => m.NewProjectPresets), { ssr: false });

/** S06: a new project, for those who may create one (QA BUG-056: opened by URL too). */
export default function NewProjectPage() {
  const t = useTranslations("projects.new");
  usePageTitle(2, t("title"), useOrg().org.name);      // review C-47: "New project · Firm · boqlet"
  return (
    <>
      <PageTitle>{t("title")}</PageTitle>
      <NewProjectGate>
        <NewProjectForm />
      </NewProjectGate>
    </>
  );
}

/** The form; currency, units and language default to the org's (F02 §1). */
function NewProjectForm() {
  const t = useTranslations("projects.new");
  // Reviews C-45, D-09: the unit-system choice says what imperial does (shown and exported in imperial units).
  const metricOnly = useTranslations("common")("metricOnly");
  const message = useErrorMessage();
  const { org } = useOrg();
  const router = useRouter();
  const client = useQueryClient();
  const [form, setForm] = useState({
    name: "",
    code: "",
    client: "",
    country: org.settings.defaultCountry ?? "",
    address: "",
    currency: org.settings.defaultCurrency ?? "",
    unitSystem: (org.settings.defaultUnitSystem ?? "metric") as "metric" | "imperial",
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  // Review E-36 (N-23): the rule set, classifications and dictionaries, prefilled with what the project would get
  // (the presets marked "Default for new projects", the language seed); sent only when the person changed them.
  const suggested = useNewProjectDefaults(org.id).data;
  const [chosen, setChosen] = useState<Schemas["ProjectDefaults"] | null>(null);
  const presets = chosen ?? suggested;
  const choose = (patch: Partial<RevisionInputs>) => {
    if (!presets) return;
    setChosen({
      ...presets,
      ...(patch.ruleSetVersionId ? { ruleSetVersionId: patch.ruleSetVersionId } : {}),
      ...(patch.classificationVersionIds ? { classificationVersionIds: patch.classificationVersionIds } : {}),
      ...(patch.dictionaryVersionIds ? { dictionaryVersionIds: patch.dictionaryVersionIds } : {}),
    });
  };

  const create = useMutation({
    mutationFn: async () => {
      const opt = (v: string) => (v.trim() ? v.trim() : undefined);
      const body = {
        name: form.name.trim(),
        code: opt(form.code),
        client: opt(form.client),
        currency: opt(form.currency.toUpperCase()),
        unitSystem: form.unitSystem,
        ...(opt(form.country) || opt(form.address) ? { location: { country: opt(form.country.toUpperCase()), address: opt(form.address) } } : {}),
        ...(chosen ? { defaults: chosen } : {}),
      };
      return (await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body })).data!;
    },
    onSuccess: async (project) => {
      // The new project uses one of the plan's active projects (the quota below; QA BUG-016).
      await Promise.all([client.invalidateQueries({ queryKey: keys.projects(org.id) }), client.invalidateQueries({ queryKey: keys.entitlements(org.id) })]);
      router.push(`/${org.slug}/projects/${project.id}`);
    },
    onError: () => {},
  });
  const limit = isApiError(create.error) && create.error.status === 402;
  const projects = useQuota(org.id, "activeProjects");

  return (
    // P64: the form in one panel; Create stays its own primary at the foot of the form.
    <Panel className="max-w-2xl">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.name.trim()) create.mutate();
        }}
      >
        <Field id="project-name" label={t("name")}>
          <Input id="project-name" maxLength={LIMITS.name} value={form.name} onChange={set("name")} required autoFocus data-testid="project-name" />
        </Field>
        {/* Ease-of-use plan §6: code, client and place are optional; folded under "More details". */}
        <details className="group flex flex-col" data-testid="project-more-details">
          <summary className="cursor-pointer self-start text-link hover:underline">{t("moreDetails")}</summary>
          <div className="mt-4 flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field id="project-code" label={t("code")} hint={t("optional")}>
              <Input id="project-code" maxLength={LIMITS.name} value={form.code} onChange={set("code")} />
            </Field>
            <Field id="project-client" label={t("client")} hint={t("optional")}>
              <Input id="project-client" maxLength={LIMITS.name} value={form.client} onChange={set("client")} />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[2fr_1fr]">
            <Field id="project-address" label={t("address")} hint={t("optional")}>
              <Input id="project-address" maxLength={LIMITS.text} value={form.address} onChange={set("address")} />
            </Field>
            <Field id="project-country" label={t("country")} hint={t("optional")}>
              <CountryPicker id="project-country" value={form.country} onChange={(country) => setForm((f) => ({ ...f, country }))} optional />
            </Field>
          </div>
          </div>
        </details>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="project-currency" label={t("currency")}>
            <CurrencyPicker id="project-currency" value={form.currency} onChange={(currency) => setForm((f) => ({ ...f, currency }))} />
          </Field>
          <Field id="project-units" label={t("units")} hint={metricOnly}>
            <NativeSelect id="project-units" value={form.unitSystem} onChange={set("unitSystem")}>
              <option value="metric">{t("metric")}</option>
              <option value="imperial">{t("imperial")}</option>
            </NativeSelect>
          </Field>
        </div>
        {presets && <NewProjectPresets orgId={org.id} presets={presets} onChange={choose} />}
        {/* Review C-44: the project quota before the form is sent, and the way to free a place. */}
        {projects && (
          <p className={projects.full ? "text-error" : "text-muted-foreground"} id="project-quota" data-testid="project-quota" data-full={projects.full}>
            {projects.full ? t(fullQuotaKey(projects, "quotaFull", "quotaOver"), { used: projects.used, max: projects.max }) : t("quota", { used: projects.used, max: projects.max })}
            {projects.full && (
              <>
                {" "}
                <Link href={`/${org.slug}/projects`} className="text-link underline underline-offset-2">
                  {t("quotaArchive")}
                </Link>
              </>
            )}
          </p>
        )}
        {create.error && !limit && (
          <p role="alert" className="text-error">
            {message(create.error)}
          </p>
        )}
        <div className="flex items-center gap-3">
          {/* Review C-52: a disabled primary says why (the quota's reason is above). */}
          <Button
            type="submit"
            disabled={!form.name.trim() || create.isPending || !!projects?.full}
            reason={!form.name.trim() && !projects?.full && t("nameNeeded")}
            aria-describedby={projects?.full ? "project-quota" : undefined}
            data-testid="create-project"
          >
            {t("create")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
