"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { useLibraryPresets, usePreset, type Preset } from "@/api/hooks/library";
import { useOrgSetup, useSaveOrgSetup, type OrgSetup } from "@/api/hooks/setup";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ModelVersionPicker, type PickedModelVersion } from "@/features/library/preview/model-version-picker";
import { PreviewResultContext } from "@/features/library/preview/preview-context";
import { PreviewPanel } from "@/features/library/preview/preview-panel";
import { useDraft, type Draft } from "@/features/library/shared/use-draft";
import { useOrg } from "@/features/orgs/org-context";
import { pickable } from "@/features/library/shared/examples";
import { useSampleModel } from "@/features/projects/sample";
import { cn } from "@/lib/utils";
import type { PreviewResult } from "@/api/hooks/library";
import { MeasureStep } from "./measure-step";
import { ReviewStep } from "./review-step";
import { LIMITS } from "@/lib/limits";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { useRefocusWhenLost } from "@/lib/focus";
import { usePageTitle } from "@/lib/page-title";

type Step = OrgSetup["step"];
const STEPS: Step[] = ["start", "measure", "items", "names", "review"];

const loading = () => <LoadingLines />;

/**
 * S30 `/{org}/setup` (F16): the setup wizard. A step list on the left, the step in the middle and the
 * preview on the right. It creates (or continues) a rule-set patch, a classification and a company
 * dictionary as ordinary Library drafts; progress is kept in `Org.setup`, so leaving and coming back
 * opens the step where the person left.
 */
export function SetupWizard() {
  const t = useTranslations("setup");
  const { org, can } = useOrg();
  usePageTitle(2, t("title"), org.name);
  const setup = useOrgSetup(org.id);
  const save = useSaveOrgSetup(org.id);
  const router = useRouter();
  const [restart, setRestart] = useState(false);
  // "Start" (or running it again) swaps the whole step: focus goes to the wizard's heading (TF-160).
  useRefocusWhenLost(() => document.querySelector<HTMLElement>("[data-testid=setup-wizard] h1, [data-testid=setup-done] h1"), [setup.data?.ruleSetPresetId, restart]);
  if (!can("finishSetup")) return <p className="text-muted-foreground">{t("notAllowed")}</p>;
  if (setup.isError && !setup.data) return <InlineError error={setup.error} onRetry={() => setup.refetch()} />;
  if (setup.isPending) return loading();
  const current = setup.data;
  const started = current && current.ruleSetPresetId && !restart;
  if (current?.status === "done" && !restart) {
    return (
      <div className="flex max-w-2xl flex-col gap-4" data-testid="setup-done">
        <h1 className="text-title">{t("title")}</h1>
        <p>{t("doneAlready")}</p>
        <div className="flex gap-2">
          <Button onClick={() => setRestart(true)} data-testid="setup-again">
            {t("runAgain")}
          </Button>
          <Button variant="outline" render={<Link href={`/${org.slug}/library`} />} nativeButton={false}>
            {t("toLibrary")}
          </Button>
        </div>
      </div>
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
  return <Wizard setup={current!} onStep={(step) => save.mutate({ step })} />;
}

function Wizard({ setup, onStep }: { setup: OrgSetup; onStep: (step: Step) => void }) {
  const t = useTranslations("setup");
  const { org } = useOrg();
  const step: Step = setup.step === "start" ? "measure" : setup.step;
  const [screen, setScreen] = useState(0);
  const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
  const rules = usePreset(setup.ruleSetPresetId!);
  const items = usePreset(setup.classificationPresetId!);
  const names = usePreset(setup.dictionaryPresetId!);
  const model = useModelOf(setup.modelVersionId ?? null);
  // A new step or screen: focus its heading when the button that led there went away (TF-160).
  const stepBox = useRef<HTMLDivElement>(null);
  useRefocusWhenLost(() => stepBox.current?.querySelector<HTMLElement>("h1, h2, h3"), [step, screen]);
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
      <div className="flex flex-col gap-1">
        <h1 className="text-title">{t("title")}</h1>
        <p className="text-muted-foreground">{t("intro")}</p>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label={t("steps")} className="flex flex-row flex-wrap gap-2 xl:flex-col">
          {STEPS.filter((s) => s !== "start").map((s, i) => (
            <button
              key={s}
              type="button"
              onClick={() => go(s)}
              aria-current={s === step ? "step" : undefined}
              className={cn("rounded-[var(--radius)] px-2 py-1 text-left hover:bg-muted", s === step && "bg-selection")}
              data-testid={`setup-step-${s}`}
            >
              <span className="label-caps mr-2 text-muted-foreground tabular-nums">{i + 1}</span>
              {t(`stepNames.${s}`)}
            </button>
          ))}
        </nav>
        <PreviewResultContext.Provider value={previewResult}>
          <div ref={stepBox} className="min-w-0">
            {step === "measure" && <DraftStep key={rules.data.id} preset={rules.data} render={(draft) => <MeasureStep preset={rules.data!} draft={draft} orgSlug={org.slug} screenIndex={screen} onScreen={setScreen} onDone={() => go("items")} />} preview={model} otherInputs={null} onResult={setPreviewResult} />}
            {step === "items" && (
              <DraftStep
                key={items.data.id}
                preset={items.data}
                preview={model}
                otherInputs={{ ruleSetVersionId: rules.data.draft?.id ?? rules.data.latestPublishedVersion?.id }}
                onResult={setPreviewResult}
                render={(draft) => (
                  <SummaryStep
                    kind="items"
                    current={countCodes(draft.doc)}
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
                  <SummaryStep
                    kind="names"
                    current={countNames(draft.doc)}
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

const countCodes = (doc: unknown) => (doc as { codeList?: { codes?: unknown[] } } | undefined)?.codeList?.codes?.length ?? 0;
const countNames = (doc: unknown) => (doc as { entries?: unknown[] } | undefined)?.entries?.length ?? 0;

/**
 * Steps 2 and 3 (review C-35, DEC-39): a summary card, not the Library's editor: what the draft holds, the
 * way to the Library (import a code list, teach names) and "later". Neither step changes a quantity.
 */
function SummaryStep({ kind, current, href, onNext }: { kind: "items" | "names"; current: number; href: string; onNext: () => void }) {
  const t = useTranslations(`setup.${kind}`);
  return (
    <div className="flex flex-col gap-4" data-testid={`setup-card-${kind}`}>
      <div className="flex flex-col gap-1">
        <h2 className="text-title">{t("title")}</h2>
        <p className="prose-text text-muted-foreground">{t("cardIntro")}</p>
      </div>
      <p className="rounded-[var(--radius)] border border-border p-3" data-testid="setup-card-current">
        {current ? t("current", { n: current }) : t("none")}
      </p>
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button onClick={onNext} data-testid="setup-next">
          {current ? t("next") : t("later")}
        </Button>
        <Button variant="outline" render={<Link href={href} />} nativeButton={false} data-testid="setup-open-library">
          {t("open")}
        </Button>
      </div>
    </div>
  );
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
  const message = useErrorMessage();
  const { org } = useOrg();
  const presets = useLibraryPresets(org.id, undefined, { kind: "rule_set" });
  const own = useLibraryPresets(org.id, undefined, { layer: "org" });
  // Review C-35: the choice comes first; "Make it ours" opens the steps.
  const [ours, setOurs] = useState(false);
  // The preview model: the sample Duplex unless the person picks another (C-34, DEC-39).
  const sample = useSampleModel(org.id);
  const [picked, setPicked] = useState<PickedModelVersion | null | undefined>(undefined);
  const model = picked === undefined ? sample : picked;
  const [from, setFrom] = useState<string | null>(null);
  const [names, setNames] = useState({ rules: t("defaultRules", { org: org.name }), items: t("defaultItems", { org: org.name }), dict: t("defaultNames", { org: org.name }) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The firm's own and the system's, without the examples (review C-42).
  const ruleSets = pickable(presets.data ?? [], false).filter((p) => p.latestPublishedVersion);
  const startFrom = from ?? ruleSets.find((p) => p.slug === "as-modelled" && p.layer === "system")?.latestPublishedVersion?.id ?? ruleSets[0]?.latestPublishedVersion?.id ?? "";
  const existing = (kind: Preset["kind"]) => (own.data ?? []).find((p) => p.kind === kind && !p.archived);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const make = async (kind: Preset["kind"], name: string, body: Schemas["PresetCreate"]["start"]) => {
        const found = existing(kind);
        if (found) return found.id;
        return (await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind, name, start: body } })).data!.id;
      };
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
      <div className="flex max-w-3xl flex-col gap-6" data-testid="setup-start" data-choice="pending">
        <div className="flex flex-col gap-1">
          <h1 className="text-title">{t("title")}</h1>
          <p className="prose-text text-muted-foreground">{t("chooseIntro")}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="flex flex-col gap-3 rounded-[var(--radius)] border border-border p-5" data-testid="setup-choice-suggested">
            <h2 className="text-title">{t("suggestedTitle")}</h2>
            <ul className="prose-text flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
              <li>{t("suggestedRules")}</li>
              <li>{t("suggestedItems")}</li>
              <li>{t("suggestedNames")}</li>
            </ul>
            <p className="prose-text text-muted-foreground">{t("suggestedLater")}</p>
            <div className="mt-auto">
              <Button onClick={suggest} disabled={busy} data-testid="setup-suggested-go">
                {busy ? t("starting") : t("suggestedGo")}
              </Button>
            </div>
          </section>
          <section className="flex flex-col gap-3 rounded-[var(--radius)] border border-border p-5" data-testid="setup-choice-ours">
            <h2 className="text-title">{t("oursTitle")}</h2>
            <p className="prose-text text-muted-foreground">{t("oursBody")}</p>
            <div className="mt-auto">
              <Button variant="outline" onClick={() => setOurs(true)} disabled={busy} data-testid="setup-make-ours">
                {t("oursGo")}
              </Button>
            </div>
          </section>
        </div>
        {!!error && (
          <p role="alert" className="text-error">
            {message(error)}
          </p>
        )}
      </div>
    );
  return (
    <div className="flex max-w-2xl flex-col gap-5" data-testid="setup-start" data-choice="ours">
      <div className="flex flex-col gap-1">
        <h1 className="text-title">{t("oursTitle")}</h1>
        <p className="prose-text text-muted-foreground">{t("intro")}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="label-caps text-muted-foreground">{t("model")}</span>
        <ModelVersionPicker value={model} onChange={setPicked} />
        <span className="text-muted-foreground">{model && sample && model.versionId === sample.versionId ? t("modelSample") : t("modelHint")}</span>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="label-caps mb-1.5 text-muted-foreground">{t("startFrom")}</legend>
        {ruleSets.map((p) => (
          <label key={p.id} className="flex items-start gap-2">
            <input type="radio" name="setup-from" className="mt-1" checked={startFrom === p.latestPublishedVersion!.id} onChange={() => setFrom(p.latestPublishedVersion!.id)} data-testid="setup-from" data-slug={p.slug} />
            <span className="flex flex-col">
              <span>{p.name}</span>
              {p.basedOn && <span className="text-muted-foreground">{t("basedOn", { text: p.basedOn })}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {(["rules", "items", "dict"] as const).map((k) => {
        const kind = k === "rules" ? "rule_set" : k === "items" ? "classification" : "dictionary";
        const found = existing(kind);
        return found ? (
          <p key={k} className="text-muted-foreground" data-testid={`setup-continue-${kind}`}>
            {t("continue", { name: found.name })}
          </p>
        ) : (
          <Field key={k} id={`setup-name-${k}`} label={t(`names.${k}`)}>
            <Input id={`setup-name-${k}`} maxLength={LIMITS.name} value={names[k]} onChange={(e) => setNames({ ...names, [k]: e.target.value })} data-testid={`setup-name-${k}`} />
          </Field>
        );
      })}
      {!!error && (
        <p role="alert" className="text-error">
          {message(error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button onClick={start} disabled={!ready || busy} data-testid="setup-start-go">
          {busy ? t("starting") : t("go")}
        </Button>
        <Button variant="ghost" onClick={() => setOurs(false)} disabled={busy} data-testid="setup-start-back">
          {t("back")}
        </Button>
      </div>
    </div>
  );
}
