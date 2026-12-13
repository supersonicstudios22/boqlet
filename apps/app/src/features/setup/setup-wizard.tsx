"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { isApiError } from "@/api/errors";
import { useLibraryPresets, usePreset, type Preset } from "@/api/hooks/library";
import { useOrgSetup, useSaveOrgSetup, type OrgSetup } from "@/api/hooks/setup";
import { useMe } from "@/api/hooks/me";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { PageTitle } from "@/components/shell/page-chrome";
import { ModelVersionPicker, type PickedModelVersion } from "@/features/library/preview/model-version-picker";
import { PreviewResultContext } from "@/features/library/preview/preview-context";
import { PreviewPanel } from "@/features/library/preview/preview-panel";
import { useDraft, type Draft } from "@/features/library/shared/use-draft";
import { useOrg } from "@/features/orgs/org-context";
import { pickable } from "@/features/library/shared/examples";
import { useSampleModel, useSampleProject } from "@/features/projects/sample";
import { ImportSampleButton } from "@/features/projects/import-sample";
import type { PreviewResult } from "@/api/hooks/library";
import { MeasureStep } from "./measure-step";
import { WizardHeader } from "./wizard-header";
import { ReviewStep } from "./review-step";
import { NamesStep } from "./names-step";
import { ItemsStep } from "./items-step";
import { LIMITS } from "@/lib/limits";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { useRefocusWhenLost } from "@/lib/focus";
import { usePageTitle } from "@/lib/page-title";

type Step = OrgSetup["step"];

/** The start form's name fields and the kind of preset each names. */
const KIND_OF = { rules: "rule_set", items: "classification", dict: "dictionary" } as const satisfies Record<string, Preset["kind"]>;

const loading = () => <LoadingLines />;

/**
 * S30 `/{org}/setup` (F16): the setup wizard. A step list on the left, the step in the middle and the
 * preview on the right. It creates (or continues) a rule-set patch, a classification and a company
 * dictionary as ordinary Library drafts; progress is kept in `Org.setup`, so leaving and coming back
 * opens the step where the person left.
 */
export function SetupWizard() {
  const t = useTranslations("setup");
  // P64: the wizard sits in the shell with its title in the top bar; its poster headings stay, one level down.
  return (
    <>
      <PageTitle>{t("title")}</PageTitle>
      <SetupWizardBody />
    </>
  );
}

function SetupWizardBody() {
  const t = useTranslations("setup");
  const { org, can } = useOrg();
  usePageTitle(2, t("title"), org.name);
  const setup = useOrgSetup(org.id);
  const save = useSaveOrgSetup(org.id);
  const router = useRouter();
  const [restart, setRestart] = useState(false);
  const me = useMe();
  // Review C-36: someone else's setup in progress is said before anyone works in it ("Open" joins it).
  const [joined, setJoined] = useState(false);
  // "Start" (or running it again) swaps the whole step: focus goes to the wizard's heading (TF-160).
  useRefocusWhenLost(() => document.querySelector<HTMLElement>("[data-testid=setup-wizard] h2, [data-testid=setup-start] h2, [data-testid=setup-done] p"), [setup.data?.ruleSetPresetId, restart]);
  if (!can("finishSetup")) return <p className="text-muted-foreground">{t("notAllowed")}</p>;
  if (setup.isError && !setup.data) return <InlineError error={setup.error} onRetry={() => setup.refetch()} />;
  if (setup.isPending) return loading();
  const current = setup.data;
  const started = current && current.ruleSetPresetId && !restart;
  if (current?.status === "done" && !restart) {
    return (
      <Panel className="max-w-2xl" bodyClassName="flex flex-col gap-3" data-testid="setup-done">
        <p tabIndex={-1} className="outline-none">{t("doneAlready")}</p>
        <div className="flex gap-2">
          <Button onClick={() => setRestart(true)} data-testid="setup-again">
            {t("runAgain")}
          </Button>
          <Button variant="outline" render={<Link href={`/${org.slug}/library`} />} nativeButton={false}>
            {t("toLibrary")}
          </Button>
        </div>
      </Panel>
    );
  }
  if (!started) {
    return (
      <StartStep
        onStarted={async (ids, modelVersionId) => {
          await save.mutateAsync({ status: "in_progress", step: "measure", ...ids, modelVersionId });
          setRestart(false);
        }}
        onSuggested={async () => {
          // Review C-35: the suggested setup is the system's own presets, so nothing is created or published and no
          // company-preset slot is used; new projects keep As modelled and the global seed (the org's defaults).
          await save.mutateAsync({ status: "done", step: "start" });
          router.push(`/${org.slug}`);
        }}
      />
    );
  }
  const by = current!.startedBy;
  if (by && me.data && by.id !== me.data.user.id && !joined) {
    return (
      <InProgressBy
        setup={current!}
        onOpen={() => setJoined(true)}
        onSeparate={async (ids) => {
          await save.mutateAsync({ status: "in_progress", step: "measure", ...ids });
          setJoined(true);
        }}
      />
    );
  }
  return <Wizard setup={current!} onStep={(step) => save.mutate({ step })} />;
}

/**
 * "Setup in progress by {name}" (F16 edge cases, review C-36): one `Org.setup` per org. "Open" works in the same
 * drafts (the Library's ETag rules keep two editors from overwriting each other); "Start separately" copies the
 * three drafts into new presets of one's own and makes them the setup (the first person's drafts stay in the
 * Library). On a plan with one company preset per kind the copy is refused with the limit dialog.
 */
function InProgressBy({ setup, onOpen, onSeparate }: {
  setup: OrgSetup;
  onOpen: () => void;
  onSeparate: (ids: { ruleSetPresetId: string; classificationPresetId: string; dictionaryPresetId: string }) => Promise<void>;
}) {
  const t = useTranslations("setup.inProgress");
  const message = useErrorMessage();
  const relativeTime = useRelativeTime();
  const { org } = useOrg();
  const me = useMe();
  const rules = usePreset(setup.ruleSetPresetId!);
  const items = usePreset(setup.classificationPresetId!);
  const names = usePreset(setup.dictionaryPresetId!);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const separate = async () => {
    setBusy(true);
    setError(null);
    try {
      const copy = async (p: Preset | undefined) => {
        const from = p?.draft?.id ?? p?.latestPublishedVersion?.id;
        if (!p || !from) throw new Error(t("notLoaded"));
        const name = t("copyName", { name: p.name, person: me.data?.user.name ?? "" }).slice(0, LIMITS.name);
        return (await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind: p.kind, name, start: { mode: "copy", fromVersionId: from } } })).data!.id;
      };
      const ruleSetPresetId = await copy(rules.data);
      const classificationPresetId = await copy(items.data);
      const dictionaryPresetId = await copy(names.data);
      await onSeparate({ ruleSetPresetId, classificationPresetId, dictionaryPresetId });
    } catch (e) {
      // A plan limit (one company preset per kind): the limit dialog says which and what to do (QA BUG-070).
      if (!(isApiError(e) && e.status === 402)) setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={t("title", { name: setup.startedBy?.name ?? "" })} className="max-w-2xl" bodyClassName="flex flex-col gap-3" data-testid="setup-in-progress">
      <p className="max-w-prose text-muted-foreground">{t("body", { when: relativeTime(setup.updatedAt) })}</p>
      {!!error && (
        <p role="alert" className="text-error">
          {message(error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={onOpen} disabled={busy} data-testid="setup-in-progress-open">
          {t("open")}
        </Button>
        <Button variant="outline" onClick={separate} disabled={!rules.data || !items.data || !names.data} loading={busy} data-testid="setup-in-progress-separate">
          {busy ? t("starting") : t("separate")}
        </Button>
      </div>
      <p className="text-muted-foreground">{t("separateHint")}</p>
    </Panel>
  );
}

function Wizard({ setup, onStep }: { setup: OrgSetup; onStep: (step: Step) => void }) {
  const { org } = useOrg();
  const step: Step = setup.step === "start" ? "measure" : setup.step;
  const [screen, setScreen] = useState(0);
  const [screens, setScreens] = useState(1);
  const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
  const rules = usePreset(setup.ruleSetPresetId!);
  const items = usePreset(setup.classificationPresetId!);
  const names = usePreset(setup.dictionaryPresetId!);
  const stored = useModelOf(setup.modelVersionId ?? null);
  // C-36 fix: a setup started before the sample finished parsing (right after sign-up) stored no model; it
  // previews on the sample once that is ready, as "Make it ours" promises (DEC-39).
  const sample = useSampleModel(org.id);
  const model = stored ?? (setup.modelVersionId ? null : sample);
  // A new step or screen: focus its heading when the button that led there went away (TF-160).
  const stepBox = useRef<HTMLDivElement>(null);
  useRefocusWhenLost(() => stepBox.current?.querySelector<HTMLElement>("h2, h3, h4"), [step, screen]);
  // A preset that can't be loaded is said, with a retry, not loaded forever (TF-019).
  const failed = [rules, items, names].find((q) => q.isError && !q.data);
  if (failed) return <InlineError error={failed.error} onRetry={() => failed.refetch()} />;
  if (!rules.data || !items.data || !names.data) return loading();
  const go = (s: Step) => {
    setScreen(0);
    onStep(s);
  };
  return (
    <div className="flex flex-col gap-6" data-testid="setup-wizard" data-step={step}>
      {/* Review C-37: the poster header with the one progress model (step 1's screens move the line too). */}
      <WizardHeader step={step as Exclude<Step, "start">} screen={step === "measure" ? { n: Math.min(screen, screens - 1) + 1, of: screens } : undefined} onStep={go} />
      <div className="flex flex-col gap-6">
        <PreviewResultContext.Provider value={previewResult}>
          <div ref={stepBox} className="min-w-0">
            {step === "measure" && <DraftStep key={rules.data.id} preset={rules.data} render={(draft) => <MeasureStep preset={rules.data!} draft={draft} orgSlug={org.slug} screenIndex={screen} onScreen={setScreen} onScreens={setScreens} onDone={() => go("items")} />} preview={model} otherInputs={null} onResult={setPreviewResult} />}
            {step === "items" && (
              <DraftStep
                key={items.data.id}
                preset={items.data}
                preview={model}
                otherInputs={{ ruleSetVersionId: rules.data.draft?.id ?? rules.data.latestPublishedVersion?.id }}
                onResult={setPreviewResult}
                render={(draft) => (
                  // Review C-36b: which item for which line, with "Suggest codes".
                  <ItemsStep
                    draft={draft}
                    rules={rules.data!}
                    href={`/${org.slug}/library/classification/${items.data!.id}`}
                    onNext={async () => {
                      await draft.flush();
                      go("names");
                    }}
                  />
                )}
              />
            )}
            {step === "names" && (
              <DraftStep
                key={names.data.id}
                preset={names.data}
                preview={model}
                otherInputs={{ ruleSetVersionId: rules.data.draft?.id ?? rules.data.latestPublishedVersion?.id, ...(items.data.draft || items.data.latestPublishedVersion ? { classificationVersionIds: [(items.data.draft ?? items.data.latestPublishedVersion)!.id] } : {}) }}
                onResult={setPreviewResult}
                render={(draft) => (
                  // Review C-36: the names worth asking on the preview model, answered here.
                  <NamesStep
                    draft={draft}
                    hasModel={!!model}
                    href={`/${org.slug}/library/dictionary/${names.data!.id}`}
                    onNext={async () => {
                      await draft.flush();
                      go("review");
                    }}
                  />
                )}
              />
            )}
            {step === "review" && <ReviewStep rules={rules.data} items={items.data} names={names.data} modelProjectId={model?.projectId ?? null} onEdit={go} />}
          </div>
        </PreviewResultContext.Provider>
      </div>
    </div>
  );
}

/** The draft of a step's preset, with its preview, rendered by the step. */
function DraftStep({ preset, render, preview, otherInputs, onResult }: {
  preset: Preset;
  render: (draft: Draft<unknown>) => React.ReactNode;
  preview: PickedModelVersion | null;
  otherInputs: Record<string, unknown> | null;
  onResult: (r: PreviewResult | null) => void;
}) {
  const t = useTranslations("setup");
  const draft = useDraft<unknown>(preset);
  if (draft.loadError) return <InlineError error={draft.loadError} onRetry={draft.retryLoad} />;
  if (draft.doc === undefined) return loading();
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(300px,2fr)]">
      <div className="min-w-0">{render(draft)}</div>
      {preview ? (
        <PreviewPanel preset={preset} saves={draft.saves} fixed={preview} otherInputs={otherInputs ?? undefined} onResult={onResult} />
      ) : (
        <aside className="text-muted-foreground" data-testid="setup-no-model">
          {t("noModel")}
        </aside>
      )}
    </div>
  );
}


/** The org's BoQs (newest projects first, at most 50), for "start from a BoQ you made" (review D-39). */
function useOrgBoqs(orgId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["setupBoqs", orgId],
    enabled,
    queryFn: async () => {
      const projects = (await api.GET("/orgs/{orgId}/projects", { params: { path: { orgId } } })).data ?? [];
      const lists = await Promise.all(
        projects.slice(0, 20).map(async (p) => ((await api.GET("/projects/{projectId}/boqs", { params: { path: { projectId: p.id } } })).data ?? []).map((b) => ({ id: b.id, name: b.name, project: p.name }))),
      );
      return lists.flat().slice(0, 50);
    },
  });
}

/** The project and model of a model version (the wizard keeps only the version's id in `Org.setup`). */
function useModelOf(versionId: string | null): PickedModelVersion | null {
  const q = useQuery({
    queryKey: ["setupModel", versionId],
    enabled: !!versionId,
    staleTime: Infinity,
    queryFn: async () => {
      const version = (await api.GET("/model-versions/{versionId}", { params: { path: { versionId: versionId! } } })).data!;
      const model = (await api.GET("/models/{modelId}", { params: { path: { modelId: version.modelId } } })).data!;
      return { projectId: model.projectId, modelId: model.id, versionId: version.id } satisfies PickedModelVersion;
    },
  });
  return q.data ?? null;
}

/**
 * Step 0 (F16 "Start"): the model to try it on (optional), the rule set to start from, and the names of
 * the three drafts. A kind the org already has is continued in a new draft of that preset (no `402` on a
 * free plan); otherwise the wizard creates it.
 */
function StartStep({ onStarted, onSuggested }: {
  onStarted: (ids: { ruleSetPresetId: string; classificationPresetId: string; dictionaryPresetId: string }, modelVersionId: string | null) => Promise<void>;
  onSuggested: () => Promise<void>;
}) {
  const t = useTranslations("setup.start");
  const tw = useTranslations("setup");
  const message = useErrorMessage();
  const { org } = useOrg();
  const presets = useLibraryPresets(org.id, undefined, { kind: "rule_set" });
  const own = useLibraryPresets(org.id, undefined, { layer: "org" });
  // Review C-35: the choice comes first; "Make it ours" opens the steps.
  const [ours, setOurs] = useState(false);
  // The preview model: the person's sample project, if they imported one, unless they pick another (C-34, P70).
  const sample = useSampleModel(org.id);
  const sampleProject = useSampleProject(org.id);
  const [picked, setPicked] = useState<PickedModelVersion | null | undefined>(undefined);
  const model = picked === undefined ? sample : picked;
  const [from, setFrom] = useState<string | null>(null);
  // Review D-39: "start from your last BoQ": its presets and its project's name answers as the setup's drafts.
  const [fromBoq, setFromBoq] = useState<string | null>(null);
  const boqs = useOrgBoqs(org.id, ours);
  const [names, setNames] = useState({ rules: t("defaultRules", { org: org.name }), items: t("defaultItems", { org: org.name }), dict: t("defaultNames", { org: org.name }) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The firm's own and the system's, without the examples (review C-42).
  const ruleSets = pickable(presets.data ?? [], false).filter((p) => p.latestPublishedVersion);
  const startFrom = from ?? ruleSets.find((p) => p.slug === "as-modelled" && p.layer === "system")?.latestPublishedVersion?.id ?? ruleSets[0]?.latestPublishedVersion?.id ?? "";
  const existing = (kind: Preset["kind"]) => (own.data ?? []).find((p) => p.kind === kind && !p.archived);
  const recommended = ruleSets.find((p) => p.slug === "as-modelled" && p.layer === "system");
  const others = ruleSets.filter((p) => p !== recommended);
  const fromOption = (p: Preset, isRecommended: boolean) => (
    <label key={p.id} className="flex items-start gap-2">
      <input type="radio" name="setup-from" className="mt-1" checked={!fromBoq && startFrom === p.latestPublishedVersion!.id} onChange={() => { setFrom(p.latestPublishedVersion!.id); setFromBoq(null); }} data-testid="setup-from" data-slug={p.slug} />
      <span className="flex flex-col">
        <span>{p.name}</span>
        {isRecommended && <span className="text-muted-foreground">{t("recommended")}</span>}
        {p.basedOn && <span className="text-muted-foreground">{t("basedOn", { text: p.basedOn })}</span>}
      </span>
    </label>
  );

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const make = async (kind: Preset["kind"], name: string, body: Schemas["PresetCreate"]["start"]) => {
        const found = existing(kind);
        if (found) return found.id;
        return (await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind, name, start: body } })).data!.id;
      };
      if (fromBoq) {
        const ids = (await api.POST("/orgs/{orgId}/setup/from-boq", {
          params: { path: { orgId: org.id } },
          body: { boqId: fromBoq, names: { ruleSet: names.rules.trim(), classification: names.items.trim(), dictionary: names.dict.trim() } },
        })).data!;
        await onStarted({ ruleSetPresetId: ids.ruleSetPresetId, classificationPresetId: ids.classificationPresetId, dictionaryPresetId: ids.dictionaryPresetId }, model?.versionId ?? null);
        return;
      }
      const ruleSetPresetId = await make("rule_set", names.rules.trim(), { mode: "patch", fromVersionId: startFrom });
      const classificationPresetId = await make("classification", names.items.trim(), { mode: "empty" });
      const dictionaryPresetId = await make("dictionary", names.dict.trim(), { mode: "empty" });
      await onStarted({ ruleSetPresetId, classificationPresetId, dictionaryPresetId }, model?.versionId ?? null);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const ready = !!startFrom && names.rules.trim() && names.items.trim() && names.dict.trim();
  const suggest = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSuggested();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  if (!ours)
    return (
      <div className="flex max-w-4xl flex-col gap-8" data-testid="setup-start" data-choice="pending">
        <div className="flex flex-col gap-3">
          <p className="label-caps text-muted-foreground">{tw("poster.startLabel")}</p>
          <h2 className="display text-display-sm">{t("title")}</h2>
          <p className="prose-text max-w-[72ch] text-muted-foreground">{t("chooseIntro")}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="flex flex-col gap-3 border border-border bg-panel p-4" data-testid="setup-choice-suggested">
            <h3 className="font-semibold text-foreground-strong">{t("suggestedTitle")}</h3>
            <ul className="prose-text flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
              <li>{t("suggestedRules")}</li>
              <li>{t("suggestedItems")}</li>
              <li>{t("suggestedNames")}</li>
            </ul>
            <p className="prose-text text-muted-foreground">{t("suggestedLater")}</p>
            <div className="mt-auto">
              <Button onClick={suggest} loading={busy} data-testid="setup-suggested-go">
                {busy ? t("starting") : t("suggestedGo")}
              </Button>
            </div>
          </section>
          <section className="flex flex-col gap-3 border border-border bg-panel p-4" data-testid="setup-choice-ours">
            <h3 className="font-semibold text-foreground-strong">{t("oursTitle")}</h3>
            <p className="prose-text text-muted-foreground">{t("oursBody")}</p>
            <div className="mt-auto">
              <Button variant="outline" onClick={() => setOurs(true)} disabled={busy} data-testid="setup-make-ours">
                {t("oursGo")}
              </Button>
            </div>
          </section>
        </div>
        {/* DEC-416: the gate stays; both ways lead to tailoring later on the firm's own model. */}
        <p className="prose-text text-muted-foreground" data-testid="setup-later-line">
          {t("laterLine")}
        </p>
        {!!error && (
          <p role="alert" className="text-error">
            {message(error)}
          </p>
        )}
      </div>
    );
  return (
    <div className="flex max-w-2xl flex-col gap-5" data-testid="setup-start" data-choice="ours">
      <div className="flex flex-col gap-3">
        <p className="label-caps text-muted-foreground">{tw("poster.startLabel")}</p>
        <h2 className="display text-display-sm">{t("oursTitle")}</h2>
        <p className="prose-text text-muted-foreground">{t("intro")}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="label-caps text-muted-foreground">{t("model")}</span>
        <ModelVersionPicker value={model} onChange={setPicked} />
        <span className="text-muted-foreground">
          {model && sample && model.versionId === sample.versionId ? t("modelSample") : !model && sampleProject.project ? t("modelSampleReading") : t("modelHint")}
        </span>
        {/* P70: a new org has no model and no sample; a sample is one import away. The import keeps the person here
            (the setup gate would send a project page back to the wizard's start); once its model is read, the live
            updates bring it in as the preview model. */}
        {!model && !sampleProject.project && !sampleProject.isPending && <ImportSampleButton org={org} variant="ghost" className="self-start" stay />}
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="label-caps mb-1.5 text-muted-foreground">{t("startFrom")}</legend>
        {/* Plan §5.7: As modelled first, as recommended; the other starting points folded. */}
        {recommended && fromOption(recommended, true)}
        {others.length > 0 && (
          <details open={(!!recommended && !fromBoq && startFrom !== recommended.latestPublishedVersion!.id) || undefined} data-testid="setup-from-others">
            <summary className="cursor-pointer text-muted-foreground">{t("otherStarts", { n: others.length })}</summary>
            <div className="flex flex-col gap-2 pt-2">{others.map((p) => fromOption(p, false))}</div>
          </details>
        )}
      </fieldset>
      {(boqs.data?.length ?? 0) > 0 && (
        <fieldset className="flex flex-col gap-2" data-testid="setup-from-boqs">
          <legend className="label-caps mb-1.5 text-muted-foreground">{t("fromBoq")}</legend>
          {boqs.data!.map((b) => (
            <label key={b.id} className="flex items-start gap-2">
              <input type="radio" name="setup-from" className="mt-1" checked={fromBoq === b.id} onChange={() => setFromBoq(b.id)} data-testid="setup-from-boq" />
              <span>{t("fromBoqOption", { boq: b.name, project: b.project })}</span>
            </label>
          ))}
          <span className="text-muted-foreground">{t("fromBoqHint")}</span>
        </fieldset>
      )}
      {/* Plan §5.7: the names of the three drafts are prefilled and folded; what is continued is said in the open. */}
      {(["rules", "items", "dict"] as const).map((k) => {
        const found = existing(KIND_OF[k]);
        return found ? (
          <p key={k} className="text-muted-foreground" data-testid={`setup-continue-${KIND_OF[k]}`}>
            {t("continue", { name: found.name })}
          </p>
        ) : null;
      })}
      {(["rules", "items", "dict"] as const).some((k) => !existing(KIND_OF[k])) && (
        <details open={!ready || undefined} data-testid="setup-names-fold">
          <summary className="cursor-pointer text-muted-foreground">{t("namesFold")}</summary>
          <div className="flex flex-col gap-3 pt-3">
            {(["rules", "items", "dict"] as const).map((k) =>
              existing(KIND_OF[k]) ? null : (
                <Field key={k} id={`setup-name-${k}`} label={t(`names.${k}`)}>
                  <Input id={`setup-name-${k}`} maxLength={LIMITS.name} value={names[k]} onChange={(e) => setNames({ ...names, [k]: e.target.value })} data-testid={`setup-name-${k}`} />
                </Field>
              ),
            )}
          </div>
        </details>
      )}
      {!!error && (
        <p role="alert" className="text-error">
          {message(error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button onClick={start} disabled={!ready} reason={!ready && !busy ? (startFrom ? t("needNames") : t("needStart")) : undefined} loading={busy} data-testid="setup-start-go">
          {busy ? t("starting") : t("go")}
        </Button>
        <Button variant="ghost" onClick={() => setOurs(false)} disabled={busy} data-testid="setup-start-back">
          {t("back")}
        </Button>
      </div>
    </div>
  );
}
