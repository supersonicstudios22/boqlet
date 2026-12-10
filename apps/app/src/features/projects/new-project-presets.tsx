"use client";

import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { usePresetCatalogue, type RevisionInputs } from "@/api/hooks/boqs";
import { EmbeddedSections, OrderedPresets, RuleSetSection } from "@/features/boqs/setup-tab";
import { hasExamples, ShowExamples } from "@/features/library/shared/examples";

/**
 * Review E-36 (N-23): the creation form's rule set, classification and dictionary pickers, the BoQ setup's own
 * controls over the org's and the system's presets. Loaded with the form's defaults, apart from the page's bundle.
 */
export function NewProjectPresets({ orgId, presets, onChange }: { orgId: string; presets: Schemas["ProjectDefaults"]; onChange: (patch: Partial<RevisionInputs>) => void }) {
  const t = useTranslations("projects.new");
  const ts = useTranslations("boqs.setup");
  const catalogue = usePresetCatalogue(orgId);
  return (
    <section className="flex flex-col gap-4 border-t border-divider pt-4" data-testid="new-project-presets">
      <div className="flex flex-col gap-1">
        <h2 className="label-caps">{t("presets")}</h2>
        <p className="max-w-prose text-muted-foreground">{t("presetsHint")}</p>
      </div>
      {hasExamples(catalogue.list) && <ShowExamples checked={catalogue.showExamples} onChange={catalogue.setShowExamples} />}
      <EmbeddedSections>
      <RuleSetSection inputs={{ models: [], classificationVersionIds: [], dictionaryVersionIds: [], ruleSetVersionId: presets.ruleSetVersionId ?? "" } as RevisionInputs} catalogue={catalogue} editable onChange={onChange} />
      <OrderedPresets
        kind="classification"
        title={ts("classifications")}
        hint={ts("classificationsHint")}
        chosen={presets.classificationVersionIds ?? []}
        catalogue={catalogue}
        editable
        onChange={(next) => onChange({ classificationVersionIds: next })}
      />
      <OrderedPresets
        kind="dictionary"
        title={ts("dictionaries")}
        hint={t("dictionariesHint")}
        chosen={presets.dictionaryVersionIds ?? []}
        catalogue={catalogue}
        editable
        onChange={(next) => onChange({ dictionaryVersionIds: next })}
      />
      </EmbeddedSections>
    </section>
  );
}
