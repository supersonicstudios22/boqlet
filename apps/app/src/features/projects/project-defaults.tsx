"use client";

import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { api } from "@/api/client";
import { usePresetCatalogue, type RevisionInputs } from "@/api/hooks/boqs";
import { EmbeddedSections, OrderedPresets, RuleSetSection } from "@/features/boqs/setup-tab";
import { NewerPresets } from "@/features/library/newer-presets";
import { hasExamples, ShowExamples } from "@/features/library/shared/examples";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { PanelHeading } from "@/components/ui/panel";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { useRefreshProject } from "@/features/projects/use-refresh-project";

/**
 * Review A-44 (FM-12, DEC-44): the presets new BoQs of this project start from, as versions (BR-07): pick
 * another preset or version; a newer published version shows as available, an archived preset as a warning.
 * BoQs already made keep their inputs; they move from their own Setup tab or the preset's Where used.
 */
export function ProjectDefaults() {
  const t = useTranslations("projects.settings");
  const ts = useTranslations("boqs.setup");
  const message = useErrorMessage();
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  const refresh = useRefreshProject();
  const catalogue = usePresetCatalogue(org.id, project.id);
  const editable = can("edit");
  const d = project.defaults;
  const ids = {
    ruleSetVersionId: d.ruleSetVersionId ?? null,
    classificationVersionIds: d.classificationVersionIds ?? [],
    dictionaryVersionIds: d.dictionaryVersionIds ?? [],
    federationVersionId: d.federationVersionId ?? null,
  };
  const save = useMutation({
    mutationFn: async (patch: Partial<typeof ids>) => api.PATCH("/projects/{projectId}", { params: { path: { projectId: project.id } }, body: { defaults: { ...ids, ...patch } } }),
    onSuccess: async () => {
      toast(t("defaultsSaved"));
      await refresh();
    },
    onError: () => {},
  });
  const change = (patch: Partial<RevisionInputs>) =>
    save.mutate({
      ...(patch.ruleSetVersionId ? { ruleSetVersionId: patch.ruleSetVersionId } : {}),
      ...(patch.classificationVersionIds ? { classificationVersionIds: patch.classificationVersionIds } : {}),
      ...(patch.dictionaryVersionIds ? { dictionaryVersionIds: patch.dictionaryVersionIds } : {}),
    });
  const asInputs = { ...ids, models: [], ruleSetVersionId: ids.ruleSetVersionId ?? "" } as RevisionInputs;
  return (
    // P64: a panel of the settings page; the hint is one muted paragraph at the top of its body.
    <section className="border border-border bg-panel" data-testid="project-defaults" aria-busy={save.isPending}>
      <PanelHeading>{t("defaults")}</PanelHeading>
      <div className="flex flex-col gap-4 px-3 py-3">
        <p className="max-w-prose text-muted-foreground">{t("defaultsHint")}</p>
        <NewerPresets list={project.defaultPresets} ids={ids} editable={editable} pending={save.isPending} onUse={(patch) => save.mutate(patch as Partial<typeof ids>)} testId="project-default-newer" />
        {save.error ? (
          <p role="alert" className="text-error">
            {message(save.error)}
          </p>
        ) : null}
        {editable && hasExamples(catalogue.list) && <ShowExamples checked={catalogue.showExamples} onChange={catalogue.setShowExamples} />}
        <EmbeddedSections>
        <RuleSetSection inputs={asInputs} catalogue={catalogue} editable={editable} onChange={change} />
        <OrderedPresets
          kind="classification"
          title={ts("classifications")}
          hint={ts("classificationsHint")}
          detailsHint={ts("classificationsOrder")}
          chosen={ids.classificationVersionIds}
          catalogue={catalogue}
          editable={editable}
          onChange={(next) => change({ classificationVersionIds: next })}
        />
        <OrderedPresets
          kind="dictionary"
          title={ts("dictionaries")}
          hint={ts("dictionariesHint")}
          detailsHint={ts("dictionariesOrder")}
          chosen={ids.dictionaryVersionIds}
          catalogue={catalogue}
          editable={editable}
          onChange={(next) => change({ dictionaryVersionIds: next })}
          fixedLast={catalogue.list.find((p) => p.kind === "dictionary" && p.layer === "project")}
        />
        </EmbeddedSections>
      </div>
    </section>
  );
}
