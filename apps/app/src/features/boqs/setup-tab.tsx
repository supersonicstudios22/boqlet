"use client";

import { pickableVersions } from "@/features/models/pickable";
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { usePresetCatalogue, useUpdateInputs, type Boq, type Preset, type PresetKind, type RevisionInputs } from "@/api/hooks/boqs";
import { useModels } from "@/api/hooks/models";
import { useProject } from "@/api/hooks/projects";
import { missingSeeds, SeedHint } from "@/features/library/seed-hint";
import { isApiError } from "@/api/errors";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { hasExamples, pickable, ShowExamples } from "@/features/library/shared/examples";
import dynamic from "next/dynamic";
import { scopeCount } from "@/features/models/scope-count";

const DISCIPLINES = ["architecture", "structure", "mep"];
// The selector editor is the Library's; loaded only when a scope is edited (bundle budgets, DEC-197).
const ScopeDialog = dynamic(() => import("@/features/models/scope-dialog").then((m) => m.ScopeDialog), { ssr: false });


/**
 * S12f Setup (F04 §2): the working version's inputs. Every change is saved at once; the header then
 * shows "Inputs changed since this run". Read-only outside the working version or without the role.
 */
export function SetupTab({ boq, orgId }: { boq: Boq; orgId: string }) {
  const t = useTranslations("boqs.setup");
  const message = useErrorMessage();
  const revision = boq.currentRevision;
  const inputs = revision.inputs;
  const editable = revision.permissions.editBoqs === true;
  const update = useUpdateInputs(revision.id, boq.id);
  const catalogue = usePresetCatalogue(orgId, boq.projectId);
  const change = (patch: Partial<RevisionInputs>) => update.mutate(patch);
  // Review D-29: the project's defaults, to mark an input that differs from them; the org's policy names a refused preset.
  const project = useProject(boq.projectId).data;
  const defaults = project?.defaults;
  const defaultPresets = (ids: (string | null | undefined)[]) => new Set(ids.map((id) => (id ? catalogue.byVersion.get(id)?.preset.id : undefined)).filter(Boolean) as string[]);
  const refused = isApiError(update.error) && update.error.code === "preset_not_allowed" ? update.error.details : undefined;

  return (
    <div className="flex flex-col gap-10" data-testid="setup-tab" aria-busy={update.isPending}>
      {/* The description typed when the BoQ was made, or since ("Rename…" in the BoQ's menu, QA BUG-022). */}
      {boq.description && (
        <p className="max-w-prose whitespace-pre-wrap text-muted-foreground" data-testid="boq-description">
          {boq.description}
        </p>
      )}
      {!editable && <p className="text-muted-foreground">{t("readOnly")}</p>}
      {update.error ? (
        <p role="alert" className="text-error">
          {refused ? t("policyRefused", { name: String(refused.name ?? ""), allow: String(refused.allow ?? "") }) : message(update.error)}
        </p>
      ) : null}
      <ModelsSection boq={boq} editable={editable} onChange={change} onSave={(patch) => update.mutateAsync(patch)} />
      {editable && hasExamples(catalogue.list) && <ShowExamples checked={catalogue.showExamples} onChange={catalogue.setShowExamples} />}
      <RuleSetSection inputs={inputs} catalogue={catalogue} editable={editable} onChange={change} defaults={defaults && defaultPresets([defaults.ruleSetVersionId])} />
      <OrderedPresets
        kind="classification"
        title={t("classifications")}
        hint={t("classificationsHint")}
        chosen={inputs.classificationVersionIds}
        catalogue={catalogue}
        editable={editable}
        onChange={(ids) => change({ classificationVersionIds: ids })}
        defaults={defaults && defaultPresets(defaults.classificationVersionIds ?? [])}
      />
      <OrderedPresets
        kind="dictionary"
        title={t("dictionaries")}
        hint={t("dictionariesHint")}
        chosen={inputs.dictionaryVersionIds}
        catalogue={catalogue}
        editable={editable}
        onChange={(ids) => change({ dictionaryVersionIds: ids })}
        defaults={defaults && defaultPresets(defaults.dictionaryVersionIds ?? [])}
        fixedLast={catalogue.list.find((p) => p.kind === "dictionary" && p.layer === "project")}
      />
      {/* Review E-36: the language seeds this BoQ's dictionaries leave out, the project's language first. */}
      <SeedHint
        seeds={missingSeeds(catalogue.list, inputs.dictionaryVersionIds, catalogue.byVersion, project?.locale)}
        onAdd={editable ? (id) => change({ dictionaryVersionIds: [...inputs.dictionaryVersionIds, id] }) : undefined}
        testId="setup-seed-hint"
      />
      <details className="flex flex-col gap-4" data-testid="setup-advanced">
        <summary className="label-caps cursor-pointer">{t("advanced")}</summary>
        <div className="mt-4 flex max-w-2xl flex-col gap-4">
          <SinglePreset kind="federation" label={t("federation")} value={inputs.federationVersionId ?? null} catalogue={catalogue} editable={editable} onChange={(id) => change({ federationVersionId: id })} />
          <SinglePreset kind="resolution" label={t("resolution")} value={inputs.resolutionVersionId ?? null} catalogue={catalogue} editable={editable} onChange={(id) => change({ resolutionVersionId: id })} />
        </div>
      </details>
    </div>
  );
}

export type Catalogue = ReturnType<typeof usePresetCatalogue>;

function Section({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId: string }) {
  return (
    <section className="flex flex-col gap-3" data-testid={testId}>
      <div className="flex flex-col gap-1">
        <h3 className="label-caps">{title}</h3>
        {hint && <p className="text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function ModelsSection({ boq, editable, onChange, onSave }: { boq: Boq; editable: boolean; onChange: (patch: Partial<RevisionInputs>) => void; onSave: (patch: Partial<RevisionInputs>) => Promise<unknown> }) {
  const t = useTranslations("boqs.setup");
  const tm = useTranslations("models");
  const models = useModels(boq.projectId);
  const list = models.data ?? [];
  const versions = useQueries({
    queries: list.map((m) => ({
      queryKey: keys.modelVersions(m.id),
      queryFn: async () => (await api.GET("/models/{modelId}/versions", { params: { path: { modelId: m.id } } })).data!,
    })),
  });
  const chosen = boq.currentRevision.inputs.models;
  const plain = (next: RevisionInputs["models"]) => next.map((m) => ({ modelId: m.modelId, modelVersionId: m.modelVersionId, discipline: m.discipline, ...(scopeCount(m.scope) ? { scope: m.scope } : {}) }));
  const setModels = (next: RevisionInputs["models"]) => onChange({ models: plain(next) });
  // Review D-34: the scope of one model in this BoQ, edited in a dialog and saved with the inputs.
  const [scoping, setScoping] = useState<string | null>(null);
  const scoped = list.find((m) => m.id === scoping);
  const scopedInput = chosen.find((c) => c.modelId === scoping);
  // The version this BoQ uses, parsed: the scope dialog counts its rules there (review E-32).
  const scopedVersion = scoped ? versions[list.indexOf(scoped)]?.data?.find((v) => v.id === scopedInput?.modelVersionId && v.status === "ready") : undefined;

  return (
    <Section title={t("models")} testId="setup-models">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="label-caps w-12">{t("use")}</TableHead>
            <TableHead className="label-caps">{t("model")}</TableHead>
            <TableHead className="label-caps">{t("version")}</TableHead>
            <TableHead className="label-caps">{t("discipline")}</TableHead>
            <TableHead className="label-caps">{t("scope")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.map((m, i) => {
            const input = chosen.find((c) => c.modelId === m.id);
            // Review E-26: archived versions leave the picker, except the one this BoQ uses.
            const ready = pickableVersions(versions[i]?.data ?? [], input?.modelVersionId).filter((v) => v.status === "ready");
            const latest = ready[0];
            const discipline = input?.discipline ?? m.discipline;
            return (
              <TableRow key={m.id} data-testid={`setup-model-${m.name}`}>
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={m.name}
                    checked={!!input}
                    disabled={!editable || (!input && !latest)}
                    onChange={(e) =>
                      setModels(e.target.checked ? [...chosen, { modelId: m.id, modelVersionId: latest!.id, discipline: m.discipline, ...(scopeCount(m.scope) ? { scope: m.scope } : {}) }] : chosen.filter((c) => c.modelId !== m.id))
                    }
                    data-testid={`use-model-${m.name}`}
                  />
                </TableCell>
                <TableCell>{m.name}</TableCell>
                <TableCell>
                  {ready.length === 0 ? (
                    <span className="text-muted-foreground">{t("noReadyVersion")}</span>
                  ) : (
                    <div className="flex items-center gap-3">
                      <NativeSelect
                        aria-label={t("version")}
                        value={input?.modelVersionId ?? latest!.id}
                        disabled={!editable || !input}
                        onChange={(e) => setModels(chosen.map((c) => (c.modelId === m.id ? { ...c, modelVersionId: e.target.value } : c)))}
                        data-testid={`model-version-${m.name}`}
                      >
                        {ready.map((v) => (
                          <option key={v.id} value={v.id}>
                            {t("versionOption", { number: v.number, file: v.fileName })}
                          </option>
                        ))}
                      </NativeSelect>
                      {input?.newerVersionAvailable ? (
                        editable ? (
                          <Button variant="outline" onClick={() => setModels(chosen.map((c) => (c.modelId === m.id ? { ...c, modelVersionId: latest!.id } : c)))} data-testid={`use-newer-${m.name}`}>
                            {t("useNewer", { number: input.newerVersionAvailable })}
                          </Button>
                        ) : (
                          <span className="label-caps">{t("newer", { number: input.newerVersionAvailable })}</span>
                        )
                      ) : null}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <NativeSelect
                    aria-label={t("discipline")}
                    value={discipline}
                    disabled={!editable || !input}
                    onChange={(e) => setModels(chosen.map((c) => (c.modelId === m.id ? { ...c, discipline: e.target.value } : c)))}
                  >
                    {(DISCIPLINES.includes(discipline) ? DISCIPLINES : [...DISCIPLINES, discipline]).map((d) => (
                      <option key={d} value={d}>
                        {tm.has(`disciplines.${d}`) ? tm(`disciplines.${d}`) : d}
                      </option>
                    ))}
                  </NativeSelect>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <span className="text-muted-foreground" data-testid={`scope-summary-${m.name}`}>{scopeSummary(input ? input.scope : m.scope, t)}</span>
                    {editable && input && (
                      <Button variant="ghost" size="sm" onClick={() => setScoping(m.id)} data-testid={`edit-scope-${m.name}`}>
                        {t("editScope")}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {scoped && scopedInput && (
        <ScopeDialog
          key={scoped.id}
          open
          onOpenChange={(open) => !open && setScoping(null)}
          modelName={scoped.name}
          scope={scopedInput.scope}
          description={t("scopeDialogHint")}
          version={scopedVersion ?? null}
          onSave={(scope) => onSave({ models: plain(chosen.map((c) => (c.modelId === scoped.id ? { ...c, scope } : c))) })}
        />
      )}
    </Section>
  );
}

/** "Whole model" or the number of scope rules (review D-34). */
function scopeSummary(scope: unknown, t: ReturnType<typeof useTranslations>) {
  const count = scopeCount(scope as Record<string, unknown> | undefined);
  return count ? t("scopeRules", { count }) : t("wholeModel");
}

const presetLabel = (p: Preset, t: ReturnType<typeof useTranslations>) => `${p.name} · ${t(`layers.${p.layer}`)}`;

export function RuleSetSection({
  inputs,
  catalogue,
  editable,
  onChange,
  defaults,
}: {
  inputs: RevisionInputs;
  catalogue: Catalogue;
  editable: boolean;
  onChange: (patch: Partial<RevisionInputs>) => void;
  /** Review D-29: the project's default presets of this kind (preset ids), to mark a choice that differs. */
  defaults?: Set<string>;
}) {
  const t = useTranslations("boqs.setup");
  const tc = useTranslations("common");
  const current = catalogue.byVersion.get(inputs.ruleSetVersionId);
  // QA BUG-141: a chosen rule set the presets haven't named yet is loading, not "None".
  const loading = !current && !!inputs.ruleSetVersionId && catalogue.presets.isPending;
  const ruleSets = allowed(pickable(catalogue.list, catalogue.showExamples, [current?.preset.id]), [current?.preset.id]).filter((p) => p.kind === "rule_set" && p.latestPublishedVersion);
  const versions = current ? catalogue.versionsOf(current.preset.id) : [];
  const latestId = current?.preset.latestPublishedVersion?.id;
  const base = current?.preset.basedOn ? catalogue.list.find((p) => p.kind === "rule_set" && p.slug === current.preset.basedOn) : undefined;
  return (
    <Section title={t("ruleSet")} testId="setup-rule-set">
      <div className="flex max-w-2xl flex-wrap items-center gap-3">
        <NativeSelect
          aria-label={t("ruleSet")}
          className="min-w-64"
          value={current?.preset.id ?? ""}
          disabled={!editable || loading}
          aria-busy={loading || undefined}
          onChange={(e) => {
            const preset = ruleSets.find((p) => p.id === e.target.value);
            if (preset) onChange({ ruleSetVersionId: preset.latestPublishedVersion!.id });
          }}
          data-testid="rule-set-select"
        >
          {!current && <option value="">{loading ? tc("loading") : t("none")}</option>}
          {ruleSets.map((p) => (
            <option key={p.id} value={p.id}>
              {presetLabel(p, t)}
            </option>
          ))}
        </NativeSelect>
        {current && (
          <NativeSelect aria-label={t("version")} value={inputs.ruleSetVersionId} disabled={!editable} onChange={(e) => onChange({ ruleSetVersionId: e.target.value })} data-testid="rule-set-version">
            {(versions.length ? versions : [current.version]).map((v) => (
              <option key={v.id} value={v.id}>
                {v.id === latestId ? t("versionLatest", { number: v.number ?? 0 }) : t("versionPinned", { number: v.number ?? 0 })}
              </option>
            ))}
          </NativeSelect>
        )}
      </div>
      {current && <Marks preset={current.preset} defaults={defaults} />}
      {current && (
        <div className="flex max-w-[72ch] flex-col gap-1 text-prose">
          {current.preset.basedOn && <p className="text-muted-foreground">{t("basedOn", { name: base?.name ?? current.preset.basedOn })}</p>}
          {current.preset.description && <p>{current.preset.description}</p>}
        </div>
      )}
    </Section>
  );
}

export function OrderedPresets({
  kind,
  title,
  hint,
  chosen,
  catalogue,
  editable,
  onChange,
  fixedLast,
  defaults,
}: {
  kind: PresetKind;
  title: string;
  hint: string;
  chosen: string[];
  catalogue: Catalogue;
  editable: boolean;
  onChange: (ids: string[]) => void;
  fixedLast?: Preset;
  /** Review D-29: the project's default presets of this kind (preset ids), to mark a choice that differs. */
  defaults?: Set<string>;
}) {
  const t = useTranslations("boqs.setup");
  const tc = useTranslations("common");
  const chosenPresets = new Set(chosen.map((id) => catalogue.byVersion.get(id)?.preset.id));
  const addable = allowed(pickable(catalogue.list, catalogue.showExamples)).filter((p) => p.kind === kind && p.layer !== "project" && p.latestPublishedVersion && !chosenPresets.has(p.id));
  const move = (i: number, by: number) => {
    const next = [...chosen];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };
  return (
    <Section title={title} hint={hint} testId={`setup-${kind}`}>
      <ol className="flex max-w-2xl flex-col divide-y divide-border border-y border-border">
        {chosen.map((id, i) => {
          const entry = catalogue.byVersion.get(id);
          return (
            <li key={id} className="flex items-center gap-3 py-2" data-testid={`chosen-${kind}`}>
              <span className="w-6 text-right tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="flex-1">
                {/* QA BUG-141: not the raw version id while the presets load. */}
                {entry ? presetLabel(entry.preset, t) : catalogue.presets.isPending ? tc("loading") : id}
                {entry?.version.number ? <span className="ml-2 text-muted-foreground">{t("versionPinned", { number: entry.version.number })}</span> : null}
                {entry && <Marks preset={entry.preset} defaults={defaults} inline />}
              </span>
              {editable && (
                <span className="flex gap-1">
                  <Button variant="ghost" aria-label={t("moveUp")} disabled={i === 0} reason={tc("alreadyFirst")} onClick={() => move(i, -1)}>
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button variant="ghost" aria-label={t("moveDown")} disabled={i === chosen.length - 1} reason={tc("alreadyLast")} onClick={() => move(i, 1)}>
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button variant="ghost" onClick={() => onChange(chosen.filter((x) => x !== id))} data-testid={`remove-${kind}`}>
                    {t("remove")}
                  </Button>
                </span>
              )}
            </li>
          );
        })}
        {fixedLast && (
          <li className="flex items-center gap-3 py-2 text-muted-foreground" data-testid="project-dictionary">
            <span className="w-6 text-right tabular-nums">{chosen.length + 1}</span>
            <span className="flex-1">{presetLabel(fixedLast, t)}</span>
            <span className="label-caps">{t("fixed")}</span>
          </li>
        )}
      </ol>
      {editable && addable.length > 0 && (
        <NativeSelect
          aria-label={t("addTo", { title })}
          className="max-w-sm"
          value=""
          onChange={(e) => {
            const preset = addable.find((p) => p.id === e.target.value);
            if (preset && preset.available !== false) onChange([...chosen, preset.latestPublishedVersion!.id]);
          }}
          data-testid={`add-${kind}`}
        >
          <option value="">{t("add")}</option>
          {addable.map((p) => (
            <option key={p.id} value={p.id} disabled={p.available === false}>
              {p.available === false ? t("unavailable", { name: p.name }) : presetLabel(p, t)}
            </option>
          ))}
        </NativeSelect>
      )}
    </Section>
  );
}

function SinglePreset({
  kind,
  label,
  value,
  catalogue,
  editable,
  onChange,
}: {
  kind: PresetKind;
  label: string;
  value: string | null;
  catalogue: Catalogue;
  editable: boolean;
  onChange: (id: string | null) => void;
}) {
  const t = useTranslations("boqs.setup");
  const tc = useTranslations("common");
  const current = value ? catalogue.byVersion.get(value) : undefined;
  const loading = !current && !!value && catalogue.presets.isPending;
  const options = allowed(catalogue.list, [current?.preset.id]).filter((p) => p.kind === kind && p.latestPublishedVersion);
  return (
    <label className="flex flex-col gap-1.5">
      <span className="label-caps text-muted-foreground">{label}</span>
      <NativeSelect
        value={current?.preset.id ?? ""}
        disabled={!editable || loading}
        aria-busy={loading || undefined}
        onChange={(e) => {
          const preset = options.find((p) => p.id === e.target.value);
          onChange(preset ? preset.latestPublishedVersion!.id : null);
        }}
      >
        <option value="">{loading ? tc("loading") : t("orgDefault")}</option>
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {presetLabel(p, t)}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}

/** Review D-29: the presets the org's policy lets a new choice take (`allowed: false` otherwise); `keep` stays listed. */
function allowed<T extends { id: string; allowed?: boolean }>(list: readonly T[], keep: (string | undefined)[] = []): T[] {
  return list.filter((p) => p.allowed !== false || keep.includes(p.id));
}

/** Review D-29: "differs from the project default", and "not allowed for new choices" under the org's policy. */
function Marks({ preset, defaults, inline }: { preset: Preset; defaults?: Set<string>; inline?: boolean }) {
  const t = useTranslations("boqs.setup");
  const differs = defaults !== undefined && !defaults.has(preset.id);
  if (!differs && preset.allowed !== false) return null;
  return (
    <span className={inline ? "ml-2 inline-flex gap-2" : "flex gap-2"}>
      {differs && (
        <span className="label-caps text-muted-foreground" data-testid="differs-from-default">
          {t("differs")}
        </span>
      )}
      {preset.allowed === false && (
        <span className="label-caps text-error" data-testid="not-allowed">
          {t("notAllowed")}
        </span>
      )}
    </span>
  );
}
