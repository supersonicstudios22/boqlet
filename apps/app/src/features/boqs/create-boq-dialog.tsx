"use client";

import { pickableVersions } from "@/features/models/pickable";
import { useState, type RefObject } from "react";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { usePresets } from "@/api/hooks/boqs";
import { useModels } from "@/api/hooks/models";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Schemas } from "@ifc-boq/api";
import { LIMITS } from "@/lib/limits";
import { useSubmitOnce } from "@/lib/submit-once";
import { idempotencyHeaders } from "@/api/idempotency";
import { hasExamples, pickable, ShowExamples } from "@/features/library/shared/examples";
import { LoadingText } from "@/components/loading";
import { useBoqFormat } from "@/i18n/boq-format";
import { defaultBoqName } from "./default-name";

/**
 * New BoQ (F04 §1): name, description, which models go in (latest ready versions ticked), and the
 * rule set and classifications, preselected from the project's defaults. `fromModel` is the
 * "Generate a BoQ" path from a ready model version: only that model ticked.
 *
 * Ease-of-use plan §6: "Create and generate" is the primary everywhere ("Create only" beside it lands on Inputs);
 * the name starts as "{models} – {date}"; the measuring rules and item lists fold under "Measuring setup (project
 * defaults) · Change", and the Names are shown read-only (they change in Inputs).
 */
export function CreateBoqDialog({
  orgSlug,
  orgId,
  project,
  open,
  onOpenChange,
  fromModel,
  returnFocus,
}: {
  orgSlug: string;
  orgId: string;
  project: Schemas["Project"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fromModel?: { modelId: string; versionId: string };
  /** Where focus goes when the dialog closes: the button that opened it (TF-160; the name field takes focus on open). */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations("boqs.create");
  const tc = useTranslations("common");
  const ts = useTranslations("boqs.setup");
  const boqFormat = useBoqFormat();
  const message = useErrorMessage();
  const router = useRouter();
  const client = useQueryClient();
  const models = useModels(project.id);
  const presets = usePresets(orgId, project.id);
  const list = models.data ?? [];
  const versions = useQueries({
    queries: list.map((m) => ({
      queryKey: keys.modelVersions(m.id),
      queryFn: async () => (await api.GET("/models/{modelId}/versions", { params: { path: { modelId: m.id } } })).data!,
      enabled: open,
    })),
  });
  const readyVersion = (modelId: string) => {
    const i = list.findIndex((m) => m.id === modelId);
    if (fromModel?.modelId === modelId) return fromModel.versionId;
    // Review E-26: an archived version is in no picker.
    return pickableVersions(versions[i]?.data ?? []).find((v) => v.status === "ready")?.id;
  };
  const candidates = list.filter((m) => readyVersion(m.id));

  // null = the name made from the chosen models and today's date, until the person types one.
  const [typedName, setName] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [description, setDescription] = useState("");
  // null = "as the defaults say" until the person changes it.
  const [ticked, setTicked] = useState<Set<string> | null>(null);
  const [ruleSetVersionId, setRuleSetVersionId] = useState<string | null>(null);
  const [classificationIds, setClassificationIds] = useState<string[] | null>(null);

  const chosenModels = ticked ?? new Set(fromModel ? [fromModel.modelId] : candidates.map((m) => m.id));
  const ruleSet = ruleSetVersionId ?? project.defaults.ruleSetVersionId ?? "";
  const codeLists = classificationIds ?? project.defaults.classificationVersionIds ?? [];
  // Review C-42: examples only after "Show examples", except one already chosen (the sample's defaults).
  const [showExamples, setShowExamples] = useState(false);
  const all = presets.data ?? [];
  const chosenIds = all.filter((p) => p.latestPublishedVersion && (p.latestPublishedVersion.id === ruleSet || codeLists.includes(p.latestPublishedVersion.id))).map((p) => p.id);
  // Review D-29: what the org's preset policy doesn't allow isn't offered (a project default stays listed).
  const visible = pickable(all, showExamples, chosenIds).filter((p) => p.allowed !== false || chosenIds.includes(p.id));
  const ruleSets = visible.filter((p) => p.kind === "rule_set" && p.latestPublishedVersion);
  const classifications = visible.filter((p) => p.kind === "classification" && p.latestPublishedVersion);
  const byVersion = (id: string) => all.find((p) => p.latestPublishedVersion?.id === id);
  const ruleSetName = ruleSet ? byVersion(ruleSet)?.name : undefined;
  const codeListNames = codeLists.map((id) => byVersion(id)?.name).filter((n): n is string => !!n);
  const dictionaryIds = project.defaults.dictionaryVersionIds ?? [];
  const dictionaryNames = dictionaryIds.map((id) => byVersion(id)?.name).filter((n): n is string => !!n);
  const autoName = defaultBoqName(
    candidates.filter((m) => chosenModels.has(m.id)).map((m) => m.name),
    boqFormat.dateTime(new Date(), { dateStyle: "medium" }),
    { joined: (names, more) => (more ? t("nameMore", { names, more }) : names), named: (models, date) => t("defaultName", { models, date }) },
  );
  const name = typedName ?? autoName;

  // A double click is one submit: the button's `disabled` comes a render later (QA BUG-066).
  const once = useSubmitOnce();
  const create = useMutation({
    mutationFn: async (generate: boolean) => {
      const inputs = {
        models: candidates
          .filter((m) => chosenModels.has(m.id))
          .map((m) => ({ modelId: m.id, modelVersionId: readyVersion(m.id)!, discipline: m.discipline })),
        ...(ruleSet ? { ruleSetVersionId: ruleSet } : {}),
        classificationVersionIds: codeLists,
      };
      const boq = (await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project.id } }, body: { name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}), inputs } })).data!;
      if (generate) await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: boq.currentRevision.id } }, headers: idempotencyHeaders(`generateRun:${boq.currentRevision.id}`) });
      return boq;
    },
    onSuccess: async (boq, generate) => {
      await client.invalidateQueries({ queryKey: keys.boqs(project.id) });
      onOpenChange(false);
      router.push(`/${orgSlug}/projects/${project.id}/boqs/${boq.id}${generate ? "" : "?tab=setup"}`);
    },
    onError: () => {},
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="create-boq-dialog" className="sm:max-w-xl" finalFocus={returnFocus ?? true}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && once.begin()) create.mutate(true, { onSettled: once.end });
          }}
        >
          <DialogHeader>
            <DialogTitle>{fromModel ? t("fromModelTitle") : t("title")}</DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>
          <Field id="boq-name" label={t("name")} error={create.error ? message(create.error) : undefined}>
            <Input id="boq-name" maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => typedName === null && e.target.select()} placeholder={t("namePlaceholder")} autoFocus data-testid="boq-name" />
          </Field>
          <Field id="boq-description" label={tc("optionalLabel", { label: t("notes") })}>
            <Input id="boq-description" maxLength={LIMITS.text} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="label-caps mb-1.5 text-muted-foreground">{t("models")}</legend>
            {candidates.length === 0 && (
              <p className="text-muted-foreground">
                {t("noReadyModels")}{" "}
                <Link href={`/${orgSlug}/projects/${project.id}/models`} className="text-link hover:underline" onClick={() => onOpenChange(false)} data-testid="create-boq-go-models">
                  {t("goToModels")}
                </Link>
              </p>
            )}
            {/* QA BUG-136: every model of the project is listed; a long list scrolls inside, not the dialog past the window. */}
            {candidates.length > 0 && (
              <div className="-m-1 flex max-h-60 flex-col gap-1.5 overflow-y-auto p-1" data-testid="create-boq-models">
                {candidates.map((m) => (
                  <label key={m.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={chosenModels.has(m.id)}
                      onChange={(e) => {
                        const next = new Set(chosenModels);
                        if (e.target.checked) next.add(m.id);
                        else next.delete(m.id);
                        setTicked(next);
                      }}
                      data-testid={`create-model-${m.name}`}
                    />
                    {m.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          {/* The project's measuring setup in one line; "Change" opens the choices (ease-of-use plan §6). */}
          <div className="flex flex-col gap-1.5" data-testid="create-boq-setup">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="label-caps text-muted-foreground">{t("measuringSetup")}</span>
              {!changing && (
                <Button variant="link" size="sm" type="button" className="h-auto p-0" aria-expanded={false} onClick={() => setChanging(true)} data-testid="create-boq-change-setup">
                  {t("change")}
                </Button>
              )}
            </div>
            {!changing && (
              <p data-testid="create-boq-setup-summary">
                {presets.isPending ? (
                  <LoadingText as="span">{tc("loading")}</LoadingText>
                ) : (
                  t("setupSummary", { ruleSet: ruleSetName ?? ts("none"), items: codeListNames.length ? codeListNames.join(", ") : t("noItems") })
                )}
              </p>
            )}
          </div>
          {changing && (
            <>
          <Field id="boq-rule-set" label={t("ruleSet")} hint={t("ruleSetHint")}>
            {/* QA BUG-141: until the presets are known the select says so, not "The project's default". */}
            <NativeSelect id="boq-rule-set" value={ruleSets.find((p) => p.latestPublishedVersion!.id === ruleSet)?.id ?? ""} disabled={presets.isPending} aria-busy={presets.isPending || undefined} onChange={(e) => setRuleSetVersionId(ruleSets.find((p) => p.id === e.target.value)?.latestPublishedVersion!.id ?? null)}>
              {!ruleSets.some((p) => p.latestPublishedVersion!.id === ruleSet) && <option value="">{presets.isPending ? tc("loading") : ruleSet ? t("projectDefault") : ts("none")}</option>}
              {ruleSets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {ts(`layers.${p.layer}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="label-caps mb-1.5 text-muted-foreground">{t("classifications")}</legend>
            <p className="text-muted-foreground">{t("classificationsHint")}</p>
            {presets.isPending && <LoadingText>{tc("loading")}</LoadingText>}
            {classifications.map((p) => {
              const id = p.latestPublishedVersion!.id;
              return (
                <label key={p.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={p.available === false}
                    checked={codeLists.includes(id)}
                    onChange={(e) => setClassificationIds(e.target.checked ? [...codeLists, id] : codeLists.filter((x) => x !== id))}
                  />
                  <span className={p.available === false ? "text-muted-foreground" : undefined}>{p.available === false ? ts("unavailable", { name: p.name }) : p.name}</span>
                </label>
              );
            })}
          </fieldset>
            </>
          )}
          {/* The Names (dictionaries) come from the project's defaults; they change in the BoQ's Inputs. */}
          <div className="flex flex-col gap-0.5" data-testid="create-boq-names">
            <span className="label-caps text-muted-foreground">{t("dictionaries")}</span>
            <p>{dictionaryNames.length ? dictionaryNames.join(", ") : dictionaryIds.length ? t("dictionaryCount", { count: dictionaryIds.length }) : ts("none")}</p>
            <p className="text-muted-foreground">{t("dictionariesHint")}</p>
          </div>
          {changing && hasExamples(all) && <ShowExamples checked={showExamples} onChange={setShowExamples} testId="create-boq-show-examples" />}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("cancel")}</DialogClose>
            {/* Review C-52: a disabled primary says why, beside it. */}
            {!name.trim() && <span id="create-boq-reason" className="self-center text-muted-foreground" data-testid="create-boq-reason">{t("nameNeeded")}</span>}
            {/* "Create only": made without a run, opened on its Inputs to change them first. */}
            <Button
              variant="outline"
              type="button"
              disabled={!name.trim() || create.isPending}
              reason={!name.trim() ? t("nameNeeded") : null}
              onClick={() => {
                if (name.trim() && once.begin()) create.mutate(false, { onSettled: once.end });
              }}
              data-testid="create-boq-only"
            >
              {t("createOnly")}
            </Button>
            <Button type="submit" disabled={!name.trim()} loading={create.isPending} aria-describedby={name.trim() ? undefined : "create-boq-reason"} data-testid="create-boq-submit">
              {t("createAndGenerate")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
