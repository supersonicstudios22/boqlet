"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { api } from "@/api/client";
import { usePageTitle } from "@/lib/page-title";
import { useQuota } from "@/api/hooks/billing";
import { usePresetCatalogue, type RevisionInputs } from "@/api/hooks/boqs";
import { useNewProjectDefaults } from "@/api/hooks/projects";
import type { Schemas } from "@ifc-boq/api";
import { OrderedPresets, RuleSetSection } from "@/features/boqs/setup-tab";
import { hasExamples, ShowExamples } from "@/features/library/shared/examples";
import { isApiError } from "@/api/errors";
import { keys } from "@/api/keys";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CountryPicker, CurrencyPicker } from "@/features/orgs/code-pickers";
import { useOrg } from "@/features/orgs/org-context";
import { LIMITS } from "@/lib/limits";

/** S06: a new project; currency, units and language default to the org's (F02 §1). */
export default function NewProjectPage() {
  const t = useTranslations("projects.new");
  const ts = useTranslations("boqs.setup");
  usePageTitle(2, t("title"), useOrg().org.name);      // review C-47: "New project · Firm · boqlet"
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
  const catalogue = usePresetCatalogue(org.id);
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
      await client.invalidateQueries({ queryKey: keys.projects(org.id) });
      router.push(`/${org.slug}/projects/${project.id}`);
    },
    onError: () => {},
  });
  const limit = isApiError(create.error) && create.error.status === 402;
  const projects = useQuota(org.id, "activeProjects");

  return (
    <form
      className="flex max-w-2xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.name.trim()) create.mutate();
      }}
    >
      <h1 className="text-title">{t("title")}</h1>
      <Field id="project-name" label={t("name")}>
        <Input id="project-name" maxLength={LIMITS.name} value={form.name} onChange={set("name")} required autoFocus data-testid="project-name" />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field id="project-code" label={t("code")} hint={t("optional")}>
          <Input id="project-code" maxLength={LIMITS.name} value={form.code} onChange={set("code")} />
        </Field>
        <Field id="project-client" label={t("client")} hint={t("optional")}>
          <Input id="project-client" maxLength={LIMITS.name} value={form.client} onChange={set("client")} />
        </Field>
      </div>
      <div className="grid grid-cols-[2fr_1fr] gap-4">
        <Field id="project-address" label={t("address")} hint={t("optional")}>
          <Input id="project-address" maxLength={LIMITS.text} value={form.address} onChange={set("address")} />
        </Field>
        <Field id="project-country" label={t("country")} hint={t("optional")}>
          <CountryPicker id="project-country" value={form.country} onChange={(country) => setForm((f) => ({ ...f, country }))} optional />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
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
      {presets && (
        <section className="flex flex-col gap-6 border-t border-border pt-6" data-testid="new-project-presets">
          <div className="flex flex-col gap-1">
            <h2 className="label-caps">{t("presets")}</h2>
            <p className="prose-text text-muted-foreground">{t("presetsHint")}</p>
          </div>
          {hasExamples(catalogue.list) && <ShowExamples checked={catalogue.showExamples} onChange={catalogue.setShowExamples} />}
          <RuleSetSection inputs={{ models: [], classificationVersionIds: [], dictionaryVersionIds: [], ruleSetVersionId: presets.ruleSetVersionId ?? "" } as RevisionInputs} catalogue={catalogue} editable onChange={choose} />
          <OrderedPresets
            kind="classification"
            title={ts("classifications")}
            hint={ts("classificationsHint")}
            chosen={presets.classificationVersionIds ?? []}
            catalogue={catalogue}
            editable
            onChange={(next) => choose({ classificationVersionIds: next })}
          />
          <OrderedPresets
            kind="dictionary"
            title={ts("dictionaries")}
            hint={t("dictionariesHint")}
            chosen={presets.dictionaryVersionIds ?? []}
            catalogue={catalogue}
            editable
            onChange={(next) => choose({ dictionaryVersionIds: next })}
          />
        </section>
      )}
      {/* Review C-44: the project quota before the form is sent, and the way to free a place. */}
      {projects && (
        <p className={projects.full ? "text-error" : "text-muted-foreground"} data-testid="project-quota" data-full={projects.full}>
          {projects.full ? t("quotaFull", { used: projects.used, max: projects.max }) : t("quota", { used: projects.used, max: projects.max })}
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
        <Button type="submit" disabled={!form.name.trim() || create.isPending || !!projects?.full} data-testid="create-project">
          {t("create")}
        </Button>
        {/* Review C-52: a disabled primary says why (the quota's reason is above). */}
        {!form.name.trim() && !projects?.full && <span className="text-muted-foreground">{t("nameNeeded")}</span>}
      </div>
    </form>
  );
}
