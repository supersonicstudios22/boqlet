"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { ModelScope, Selector } from "@ifc-boq/types";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LogicTree, linkButton } from "@/features/library/shared/fields";
import { ClassPicker, SelectorLeaf } from "@/features/library/rule-set/rule-parts";
import { useScopePreview } from "@/api/hooks/models";
import { ruleView, type RulePreview } from "./scope-count";
import { LoadingText } from "@/components/loading";

const NO_SLOTS = {};
const BLANK: Selector = { field: "material", op: "under", value: "" };
/** How long typing pauses before the scope is counted again (review E-32). */
const PREVIEW_PAUSE_MS = 400;

/** Under each rule: what it selects in the model version, from the engine's preview (review E-32). */
function RulePreviewLine({ rules, index, current }: { rules: readonly RulePreview[] | undefined; index: number; current: boolean }) {
  const t = useTranslations("models.scope");
  const format = useFormatter();
  const view = ruleView(rules, index, current);
  const base = "pl-1 text-muted-foreground";
  if (view.kind === "counting")
    return (
      <LoadingText className="pl-1" data-testid="scope-preview" data-state="counting">
        {t("counting")}
      </LoadingText>
    );
  if (view.kind === "incomplete")
    return (
      <p className={base} data-testid="scope-preview" data-state="incomplete">
        {t("incomplete")}
      </p>
    );
  if (view.kind === "nothing")
    return (
      <p className="pl-1 text-[var(--status-warning)]" data-testid="scope-preview" data-state="nothing" data-count={0}>
        {t("selectsNothing")}
      </p>
    );
  return (
    <p className={base} data-testid="scope-preview" data-state="count" data-count={view.count}>
      {t("selects", {
        count: view.count,
        classes: format.list([...view.classes.map((c) => t("classCount", { ifcClass: c.ifcClass, count: c.count })), ...(view.more > 0 ? [t("moreClasses", { count: view.more })] : [])], { type: "unit" }),
      })}
    </p>
  );
}

/** Drops empty lists, so a scope with no rules is stored as `{}` (the whole model). */
export function cleanScope(scope: ModelScope): ModelScope {
  return { ...(scope.exclude?.length ? { exclude: scope.exclude } : {}), ...(scope.include?.length ? { include: scope.include } : {}) };
}

function SelectorList({
  list,
  onChange,
  testId,
  addClassLabel,
  preview,
}: {
  list: Selector[];
  onChange: (next: Selector[]) => void;
  testId: string;
  addClassLabel: string;
  /** The engine's preview of this list's rules, and whether it is of the list on screen; absent: no version to count in. */
  preview?: { rules: readonly RulePreview[] | undefined; current: boolean; failed: boolean };
}) {
  const t = useTranslations("models.scope");
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      {list.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      {list.map((selector, i) => (
        <div key={i} className="flex flex-col gap-1">
          <LogicTree<Selector>
            value={selector}
            onChange={(v) => onChange(list.map((s, j) => (j === i ? v : s)))}
            onRemove={() => onChange(list.filter((_, j) => j !== i))}
            renderLeaf={(leaf, set) => <SelectorLeaf value={leaf} onChange={set} slots={NO_SLOTS} />}
            newLeaf={() => BLANK}
          />
          {preview && !preview.failed && <RulePreviewLine rules={preview.rules} index={i} current={preview.current} />}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <ClassPicker prompt={addClassLabel} onPick={(c) => onChange([...list, { ifcClass: c }])} />
        <button type="button" className={linkButton} onClick={() => onChange([...list, BLANK])}>
          {t("addCondition")}
        </button>
      </div>
    </div>
  );
}

/**
 * Review D-34 (F03 §7, D44): a model's scope as two lists of selectors, built with the Library's selector parts.
 * `exclude` drops what it selects from this model; `include` takes from this model what its discipline doesn't own
 * (federation.py). The engine checks it when it is saved (`400 invalid_scope`) and applies it on the next run.
 * With a parsed `version`, each rule shows what it selects there by class as it is typed (review E-32): the engine's
 * preview of the draft once typing pauses, so a selector that picks nothing is seen before saving.
 */
export function ScopeDialog({
  open,
  onOpenChange,
  modelName,
  scope,
  onSave,
  description,
  version,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelName: string;
  scope: ModelScope | Record<string, unknown> | null | undefined;
  onSave: (scope: ModelScope) => Promise<unknown>;
  description: string;
  /** The model version the rules are counted in (the BoQ's, or the model's latest); none: no preview. */
  version?: { id: string; number: number } | null;
}) {
  const t = useTranslations("models.scope");
  const message = useErrorMessage();
  const initial = (scope ?? {}) as ModelScope;
  const [draft, setDraft] = useState<ModelScope>({ exclude: initial.exclude ?? [], include: initial.include ?? [] });
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  // Counted once typing pauses: the draft as it was then is what the preview describes.
  const [counted, setCounted] = useState<ModelScope>(draft);
  useEffect(() => {
    const timer = setTimeout(() => setCounted(draft), PREVIEW_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [draft]);
  const preview = useScopePreview(version?.id, counted);
  const current = counted === draft && !preview.isPlaceholderData && !!preview.data;
  const sides = version
    ? {
        exclude: { rules: preview.data?.exclude, current, failed: preview.isError },
        include: { rules: preview.data?.include, current, failed: preview.isError },
      }
    : undefined;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl" data-testid="scope-dialog">
        <form
          className="flex flex-col gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            setError(null);
            try {
              await onSave(cleanScope(draft));
              onOpenChange(false);
            } catch (failure) {
              setError(failure);
            } finally {
              setSaving(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("title", { model: modelName })}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <p className="text-muted-foreground" data-testid="scope-preview-note">
            {!version ? t("previewNone") : preview.isError ? t("previewFailed") : t("previewOf", { number: version.number })}
          </p>
          <section className="flex flex-col gap-2">
            <h3 className="label-caps">{t("exclude")}</h3>
            <p className="text-muted-foreground">{t("excludeHint")}</p>
            <SelectorList list={draft.exclude ?? []} onChange={(exclude) => setDraft({ ...draft, exclude })} testId="scope-exclude" addClassLabel={t("excludeClass")} preview={sides?.exclude} />
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="label-caps">{t("include")}</h3>
            <p className="text-muted-foreground">{t("includeHint")}</p>
            <SelectorList list={draft.include ?? []} onChange={(include) => setDraft({ ...draft, include })} testId="scope-include" addClassLabel={t("includeClass")} preview={sides?.include} />
          </section>
          {error ? (
            <p role="alert" className="text-error">
              {message(error)}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("cancel")}</DialogClose>
            <Button type="submit" loading={saving} data-testid="scope-save">
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
