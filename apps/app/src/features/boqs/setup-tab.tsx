"use client";

import { pickableVersions } from "@/features/models/pickable";
import { createContext, useContext, useState, type ReactNode } from "react";
import Link from "next/link";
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
import { Panel, PanelHeading } from "@/components/ui/panel";
import { navItemClass } from "@/components/nav-styles";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { hasExamples, pickable, ShowExamples } from "@/features/library/shared/examples";
import dynamic from "next/dynamic";
import { scopeCount } from "@/features/models/scope-count";
import { libraryHref, type LibraryLinkKind } from "@/features/library/links";
import { useOrgScope } from "@/features/orgs/org-context";

const DISCIPLINES = ["architecture", "structure", "mep"];
// The selector editor is the Library's; loaded only when a scope is edited (bundle budgets, DEC-197).
const ScopeDialog = dynamic(() => import("@/features/models/scope-dialog").then((m) => m.ScopeDialog), { ssr: false });


/**
 * S12f Inputs (F04 §2; "Setup" before the ease-of-use plan, still `?tab=setup`): the working version's inputs. Every
 * change is saved at once; the header then shows "Inputs changed since this run". Read-only outside the working
 * version or without the role. Each section says in one line what it decides and opens its preset in the Library
 * (DEC-418); version pins, order arrows and the models' discipline and scope fold under "Details" (plan §5.1).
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
    // P64: an outline of the sections on the left (a click scrolls to one; Advanced opens), the sections as panels.
    <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[200px_minmax(0,1fr)]" data-testid="setup-tab" aria-busy={update.isPending}>
      <SetupOutline />
      <div className="flex min-w-0 flex-col gap-3">
      <p className="max-w-prose text-muted-foreground" data-testid="setup-intro">{t("intro")}</p>
      {/* The description typed when the BoQ was made, or since ("Rename…" in the BoQ's menu, QA BUG-022). */}
      {boq.description && (
        <p className="max-w-prose whitespace-pre-wrap text-muted-foreground" data-testid="boq-description">
          {boq.description}
        </p>
      )}
      {(!editable || (editable && hasExamples(catalogue.list))) && (
        <div className="flex min-h-control flex-wrap items-center gap-x-4 gap-y-2">
          {!editable && <p className="text-muted-foreground">{t("readOnly")}</p>}
          {editable && hasExamples(catalogue.list) && <ShowExamples checked={catalogue.showExamples} onChange={catalogue.setShowExamples} />}
        </div>
      )}
      {update.error ? (
        <p role="alert" className="text-error">
          {refused ? t("policyRefused", { name: String(refused.name ?? ""), allow: String(refused.allow ?? "") }) : message(update.error)}
        </p>
      ) : null}
      <ModelsSection boq={boq} editable={editable} onChange={change} onSave={(patch) => update.mutateAsync(patch)} />
      <RuleSetSection inputs={inputs} catalogue={catalogue} editable={editable} onChange={change} defaults={defaults && defaultPresets([defaults.ruleSetVersionId])} />
      <OrderedPresets
        kind="classification"
        title={t("classifications")}
        hint={t("classificationsHint")}
        detailsHint={t("classificationsOrder")}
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
        detailsHint={t("dictionariesOrder")}
        chosen={inputs.dictionaryVersionIds}
        catalogue={catalogue}
        editable={editable}
        onChange={(ids) => change({ dictionaryVersionIds: ids })}
        defaults={defaults && defaultPresets(defaults.dictionaryVersionIds ?? [])}
        fixedLast={catalogue.list.find((p) => p.kind === "dictionary" && p.layer === "project")}
      >
        {/* Review E-36: the language seeds this BoQ's dictionaries leave out, the project's language first. */}
        <SeedHint
          seeds={missingSeeds(catalogue.list, inputs.dictionaryVersionIds, catalogue.byVersion, project?.locale)}
          onAdd={editable ? (id) => change({ dictionaryVersionIds: [...inputs.dictionaryVersionIds, id] }) : undefined}
          testId="setup-seed-hint"
        />
      </OrderedPresets>
      <details id={SECTION_ID.advanced} className="scroll-mt-3 border border-border bg-panel" data-testid="setup-advanced">
        <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <PanelHeading as="div">{t("advanced")}</PanelHeading>
        </summary>
        <div className="flex max-w-2xl flex-col gap-4 px-3 py-3">
          <SinglePreset kind="federation" label={t("federation")} value={inputs.federationVersionId ?? null} catalogue={catalogue} editable={editable} onChange={(id) => change({ federationVersionId: id })} />
          <SinglePreset kind="resolution" label={t("resolution")} value={inputs.resolutionVersionId ?? null} catalogue={catalogue} editable={editable} onChange={(id) => change({ resolutionVersionId: id })} />
        </div>
      </details>
      </div>
    </div>
  );
}

/** The sections' element ids, for the outline. */
const SECTION_ID = {
  models: "setup-section-models",
  ruleSet: "setup-section-rule-set",
  classifications: "setup-section-classification",
  dictionaries: "setup-section-dictionary",
  advanced: "setup-section-advanced",
} as const;

/**
 * The Setup tab's outline (P64, plan "Other tabs"): its sections in a sticky column; a click scrolls the shell's main
 * area to the section (no hash in the address, which holds the tab) and opens Advanced.
 */
function SetupOutline() {
  const t = useTranslations("boqs.setup");
  const [active, setActive] = useState<keyof typeof SECTION_ID>("models");
  const go = (key: keyof typeof SECTION_ID) => {
    const el = document.getElementById(SECTION_ID[key]);
    if (!el) return;
    if (el instanceof HTMLDetailsElement) el.open = true;
    setActive(key);
    el.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  return (
    <nav aria-label={t("outline")} className="hidden border border-border bg-panel lg:sticky lg:top-0 lg:block" data-testid="setup-outline">
      <PanelHeading as="div">{t("outline")}</PanelHeading>
      <ul className="flex flex-col py-1">
        {(Object.keys(SECTION_ID) as (keyof typeof SECTION_ID)[]).map((key) => (
          <li key={key}>
            <button type="button" className={navItemClass(active === key, "w-full text-left")} aria-current={active === key ? "true" : undefined} onClick={() => go(key)}>
              {t(key)}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export type Catalogue = ReturnType<typeof usePresetCatalogue>;

/** A section of the setup as a panel (P64): its heading, a muted hint line, the controls; `flush` for a table. */
/** P64: set by a page that shows these sections inside its own panel (project defaults, new project): plain
 *  subsections there, so no panel nests in a panel and the setup tab's outline ids stay unique to it. */
const Embedded = createContext(false);
export function EmbeddedSections({ children }: { children: ReactNode }) {
  return <Embedded.Provider value>{children}</Embedded.Provider>;
}

function Section({ title, hint, end, children, testId, id, flush = false }: { title: string; hint?: string; end?: ReactNode; children: ReactNode; testId: string; id: string; flush?: boolean }) {
  const embedded = useContext(Embedded);
  if (embedded)
    return (
      <section className="flex flex-col gap-3" data-testid={testId}>
        <div className="flex flex-wrap items-center gap-x-3">
          <h3 className="font-medium text-foreground-strong">{title}</h3>
          {end}
        </div>
        {hint && <p className="max-w-prose text-muted-foreground">{hint}</p>}
        {children}
      </section>
    );
  return (
    <div id={id} className="scroll-mt-3">
      <Panel title={title} end={end} flush={flush} bodyClassName={flush ? undefined : "flex flex-col gap-3"} data-testid={testId}>
        {hint && <p className={flush ? "border-b border-divider px-3 py-2 text-muted-foreground" : "max-w-prose text-muted-foreground"}>{hint}</p>}
        {children}
      </Panel>
    </div>
  );
}

/** "Details" / "Hide details": shows a section's version pins, order and per-model settings (plan §5.1). */
function DetailsToggle({ open, onToggle, testId }: { open: boolean; onToggle: () => void; testId: string }) {
  const t = useTranslations("boqs.setup");
  return (
    <Button variant="ghost" size="sm" aria-expanded={open} onClick={onToggle} data-testid={testId}>
      {open ? t("hideDetails") : t("details")}
    </Button>
  );
}

/** "Open" on a chosen preset: its editor in the Library (DEC-418). Not on the pages that embed these sections in a form. */
function OpenInLibrary({ preset }: { preset: Preset }) {
  const t = useTranslations("boqs.setup");
  const org = useOrgScope()?.org;
  const embedded = useContext(Embedded);
  if (embedded || !org || !isLinkKind(preset.kind)) return null;
  return (
    <Link href={libraryHref(org.slug, preset.kind, preset.id)} className="text-link hover:underline" aria-label={t("openLabel", { name: preset.name })} data-testid={`open-${preset.kind}`}>
      {t("open")}
    </Link>
  );
}

/** "Change how lines are measured / numbered / named →": the Library's list of that kind. */
function ChangeInLibrary({ kind }: { kind: LibraryLinkKind }) {
  const t = useTranslations("boqs.setup");
  const org = useOrgScope()?.org;
  const embedded = useContext(Embedded);
  if (embedded || !org) return null;
  return (
    <Link href={`/${org.slug}/library?kind=${kind}`} className="self-start text-link hover:underline" data-testid={`change-${kind}`}>
      {t(`change.${kind}`)}
    </Link>
  );
}

const isLinkKind = (kind: PresetKind): kind is LibraryLinkKind => kind === "rule_set" || kind === "classification" || kind === "dictionary";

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
  // Discipline and scope are rarely changed: under "Details", open at once when a model of this BoQ has a scope.
  const [details, setDetails] = useState(() => chosen.some((c) => scopeCount(c.scope)));

  return (
    <Section title={t("models")} hint={t("modelsHint")} end={<DetailsToggle open={details} onToggle={() => setDetails((d) => !d)} testId="setup-models-details" />} testId="setup-models" id={SECTION_ID.models} flush>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="label-caps w-12">{t("use")}</TableHead>
            <TableHead className="label-caps">{t("model")}</TableHead>
            <TableHead className="label-caps">{t("version")}</TableHead>
            {details && <TableHead className="label-caps">{t("discipline")}</TableHead>}
            {details && <TableHead className="label-caps">{t("scope")}</TableHead>}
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
                          <Button variant="outline" size="sm" onClick={() => setModels(chosen.map((c) => (c.modelId === m.id ? { ...c, modelVersionId: latest!.id } : c)))} data-testid={`use-newer-${m.name}`}>
                            {t("useNewer", { number: input.newerVersionAvailable })}
                          </Button>
                        ) : (
                          <span className="text-warning">{t("newer", { number: input.newerVersionAvailable })}</span>
                        )
                      ) : null}
                    </div>
                  )}
                </TableCell>
                {details && (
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
                )}
                {details && (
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
                )}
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
  // A version other than the latest is shown at once; otherwise the version pin waits under "Details".
  const [details, setDetails] = useState(false);
  const pinned = !!current && !!latestId && inputs.ruleSetVersionId !== latestId;
  const showVersion = details || pinned;
  return (
    <Section title={t("ruleSet")} hint={t("ruleSetHint")} end={current && !pinned && <DetailsToggle open={details} onToggle={() => setDetails((d) => !d)} testId="setup-rule-set-details" />} testId="setup-rule-set" id={SECTION_ID.ruleSet}>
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
        {current && showVersion && (
          <NativeSelect aria-label={t("version")} value={inputs.ruleSetVersionId} disabled={!editable} onChange={(e) => onChange({ ruleSetVersionId: e.target.value })} data-testid="rule-set-version">
            {(versions.length ? versions : [current.version]).map((v) => (
              <option key={v.id} value={v.id}>
                {v.id === latestId ? t("versionLatest", { number: v.number ?? 0 }) : t("versionPinned", { number: v.number ?? 0 })}
              </option>
            ))}
          </NativeSelect>
        )}
        {current && <OpenInLibrary preset={current.preset} />}
      </div>
      {current && <Marks preset={current.preset} defaults={defaults} />}
      {current && (
        <div className="flex max-w-[72ch] flex-col gap-1 text-prose">
          {current.preset.basedOn && <p className="text-muted-foreground">{t("basedOn", { name: base?.name ?? current.preset.basedOn })}</p>}
          {current.preset.description && <p>{current.preset.description}</p>}
        </div>
      )}
      <ChangeInLibrary kind="rule_set" />
    </Section>
  );
}

export function OrderedPresets({
  kind,
  title,
  hint,
  detailsHint,
  chosen,
  catalogue,
  editable,
  onChange,
  fixedLast,
  defaults,
  children,
}: {
  kind: PresetKind;
  title: string;
  hint: string;
  /** What the order means, shown with the order arrows under "Details". */
  detailsHint?: string;
  chosen: string[];
  catalogue: Catalogue;
  editable: boolean;
  onChange: (ids: string[]) => void;
  fixedLast?: Preset;
  /** Review D-29: the project's default presets of this kind (preset ids), to mark a choice that differs. */
  defaults?: Set<string>;
  /** More under the list, in the same panel (the dictionaries' language seeds). */
  children?: ReactNode;
}) {
  const t = useTranslations("boqs.setup");
  const tc = useTranslations("common");
  const chosenPresets = new Set(chosen.map((id) => catalogue.byVersion.get(id)?.preset.id));
  const addable = allowed(pickable(catalogue.list, catalogue.showExamples)).filter((p) => p.kind === kind && p.layer !== "project" && p.latestPublishedVersion && !chosenPresets.has(p.id));
  const [details, setDetails] = useState(false);
  const move = (i: number, by: number) => {
    const next = [...chosen];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };
  return (
    <Section
      title={title}
      hint={hint}
      end={chosen.length > 0 && <DetailsToggle open={details} onToggle={() => setDetails((d) => !d)} testId={`setup-${kind}-details`} />}
      testId={`setup-${kind}`}
      id={`setup-section-${kind}`}
    >
      {details && detailsHint && <p className="max-w-prose text-muted-foreground">{detailsHint}</p>}
      <ol className="flex max-w-2xl flex-col divide-y divide-divider border-y border-divider">
        {chosen.map((id, i) => {
          const entry = catalogue.byVersion.get(id);
          return (
            <li key={id} className="flex min-h-[30px] items-center gap-3 py-0.5" data-testid={`chosen-${kind}`}>
              {details && <span className="w-6 text-right tabular-nums text-muted-foreground">{i + 1}</span>}
              <span className="flex-1">
                {/* QA BUG-141: not the raw version id while the presets load. */}
                {entry ? presetLabel(entry.preset, t) : catalogue.presets.isPending ? tc("loading") : id}
                {details && entry?.version.number ? <span className="ml-2 text-muted-foreground">{t("versionPinned", { number: entry.version.number })}</span> : null}
                {entry && <Marks preset={entry.preset} defaults={defaults} inline />}
              </span>
              {entry && <OpenInLibrary preset={entry.preset} />}
              {editable && (
                <span className="flex gap-1">
                  {details && (
                  <>
                  <Button variant="ghost" aria-label={t("moveUp")} disabled={i === 0} reason={tc("alreadyFirst")} onClick={() => move(i, -1)}>
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button variant="ghost" aria-label={t("moveDown")} disabled={i === chosen.length - 1} reason={tc("alreadyLast")} onClick={() => move(i, 1)}>
                    <ArrowDown aria-hidden />
                  </Button>
                  </>
                  )}
                  <Button variant="ghost" onClick={() => onChange(chosen.filter((x) => x !== id))} data-testid={`remove-${kind}`}>
                    {t("remove")}
                  </Button>
                </span>
              )}
            </li>
          );
        })}
        {fixedLast && (
          <li className="flex min-h-[30px] items-center gap-3 py-0.5 text-muted-foreground" data-testid="project-dictionary">
            {details && <span className="w-6 text-right tabular-nums">{chosen.length + 1}</span>}
            <span className="flex-1">{presetLabel(fixedLast, t)}</span>
            <span>{t("fixed")}</span>
            <OpenInLibrary preset={fixedLast} />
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
      {children}
      {isLinkKind(kind) && <ChangeInLibrary kind={kind} />}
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
      <span className="text-muted-foreground">{label}</span>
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
        <span className="text-muted-foreground" data-testid="differs-from-default">
          {t("differs")}
        </span>
      )}
      {preset.allowed === false && (
        <span className="text-error" data-testid="not-allowed">
          {t("notAllowed")}
        </span>
      )}
    </span>
  );
}
