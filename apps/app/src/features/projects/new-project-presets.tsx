"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { usePresetCatalogue, type RevisionInputs } from "@/api/hooks/boqs";
import { EmbeddedSections, OrderedPresets, RuleSetSection } from "@/features/boqs/setup-tab";
import { hasExamples, ShowExamples } from "@/features/library/shared/examples";
import { Button } from "@/components/ui/button";
import { LoadingText } from "@/components/loading";

/**
 * Review E-36 (N-23): the creation form's rule set, classification and dictionary pickers, the BoQ setup's own
 * controls over the org's and the system's presets. Loaded with the form's defaults, apart from the page's bundle.
 * Ease-of-use plan §6: folded into one line ("Measured with … · Items: … · Names: … · Change…") until the person
 * asks to change them; most new projects keep what the firm made the default.
 */
export function NewProjectPresets({ orgId, presets, onChange }: { orgId: string; presets: Schemas["ProjectDefaults"]; onChange: (patch: Partial<RevisionInputs>) => void }) {
  const t = useTranslations("projects.new");
  const ts = useTranslations("boqs.setup");
  const tc = useTranslations("common");
  const catalogue = usePresetCatalogue(orgId);
  const [changing, setChanging] = useState(false);
  const nameOf = (id: string | null | undefined) => (id ? catalogue.byVersion.get(id)?.preset.name : undefined);
  const items = (presets.classificationVersionIds ?? []).map(nameOf).filter((n): n is string => !!n);
  const names = (presets.dictionaryVersionIds ?? []).length;
  return (
    <section className="flex flex-col gap-4 border-t border-divider pt-4" data-testid="new-project-presets">
      <div className="flex flex-col gap-1">
        <h2 className="label-caps">{t("presets")}</h2>
        {changing ? (
          <p className="max-w-prose text-muted-foreground">{t("presetsHint")}</p>
        ) : (
          <p className="flex flex-wrap items-baseline gap-x-2" data-testid="new-project-presets-summary">
            {catalogue.presets.isPending ? (
              <LoadingText as="span">{tc("loading")}</LoadingText>
            ) : (
              <span>{t("presetsSummary", { ruleSet: nameOf(presets.ruleSetVersionId) ?? ts("none"), items: items.length ? items.join(", ") : t("presetsNoItems"), names })}</span>
            )}
            <Button variant="link" size="sm" type="button" className="h-auto p-0" aria-expanded={false} onClick={() => setChanging(true)} data-testid="new-project-presets-change">
              {t("presetsChange")}
            </Button>
          </p>
        )}
      </div>
      {changing && (
        <>
          {hasExamples(catalogue.list) && <ShowExamples checked={catalogue.showExamples} onChange={catalogue.setShowExamples} />}
          <EmbeddedSections>
            <RuleSetSection inputs={{ models: [], classificationVersionIds: [], dictionaryVersionIds: [], ruleSetVersionId: presets.ruleSetVersionId ?? "" } as RevisionInputs} catalogue={catalogue} editable onChange={onChange} />
            <OrderedPresets
              kind="classification"
              title={ts("classifications")}
              hint={ts("classificationsHint")}
              detailsHint={ts("classificationsOrder")}
              chosen={presets.classificationVersionIds ?? []}
              catalogue={catalogue}
              editable
              onChange={(next) => onChange({ classificationVersionIds: next })}
            />
            <OrderedPresets
              kind="dictionary"
              title={ts("dictionaries")}
              hint={ts("dictionariesHint")}
              detailsHint={t("dictionariesHint")}
              chosen={presets.dictionaryVersionIds ?? []}
              catalogue={catalogue}
              editable
              onChange={(next) => onChange({ dictionaryVersionIds: next })}
            />
          </EmbeddedSections>
        </>
      )}
    </section>
  );
}
