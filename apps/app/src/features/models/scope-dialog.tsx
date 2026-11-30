"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ModelScope, Selector } from "@ifc-boq/types";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LogicTree, linkButton } from "@/features/library/shared/fields";
import { ClassPicker, SelectorLeaf } from "@/features/library/rule-set/rule-parts";

const NO_SLOTS = {};
const BLANK: Selector = { field: "material", op: "under", value: "" };

/** "Whole model" or "N scope rules" (review D-34: the same count everywhere a scope is shown). */
export function scopeCount(scope: ModelScope | Record<string, unknown> | null | undefined): number {
  const s = (scope ?? {}) as ModelScope;
  return (s.exclude?.length ?? 0) + (s.include?.length ?? 0);
}

/** Drops empty lists, so a scope with no rules is stored as `{}` (the whole model). */
export function cleanScope(scope: ModelScope): ModelScope {
  return { ...(scope.exclude?.length ? { exclude: scope.exclude } : {}), ...(scope.include?.length ? { include: scope.include } : {}) };
}

function SelectorList({ list, onChange, testId, addClassLabel }: { list: Selector[]; onChange: (next: Selector[]) => void; testId: string; addClassLabel: string }) {
  const t = useTranslations("models.scope");
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      {list.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      {list.map((selector, i) => (
        <LogicTree<Selector>
          key={i}
          value={selector}
          onChange={(v) => onChange(list.map((s, j) => (j === i ? v : s)))}
          onRemove={() => onChange(list.filter((_, j) => j !== i))}
          renderLeaf={(leaf, set) => <SelectorLeaf value={leaf} onChange={set} slots={NO_SLOTS} />}
          newLeaf={() => BLANK}
        />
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
 */
export function ScopeDialog({
  open,
  onOpenChange,
  modelName,
  scope,
  onSave,
  description,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelName: string;
  scope: ModelScope | Record<string, unknown> | null | undefined;
  onSave: (scope: ModelScope) => Promise<unknown>;
  description: string;
}) {
  const t = useTranslations("models.scope");
  const message = useErrorMessage();
  const initial = (scope ?? {}) as ModelScope;
  const [draft, setDraft] = useState<ModelScope>({ exclude: initial.exclude ?? [], include: initial.include ?? [] });
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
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
          <section className="flex flex-col gap-2">
            <h3 className="label-caps">{t("exclude")}</h3>
            <p className="text-muted-foreground">{t("excludeHint")}</p>
            <SelectorList list={draft.exclude ?? []} onChange={(exclude) => setDraft({ ...draft, exclude })} testId="scope-exclude" addClassLabel={t("excludeClass")} />
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="label-caps">{t("include")}</h3>
            <p className="text-muted-foreground">{t("includeHint")}</p>
            <SelectorList list={draft.include ?? []} onChange={(include) => setDraft({ ...draft, include })} testId="scope-include" addClassLabel={t("includeClass")} />
          </section>
          {error ? (
            <p role="alert" className="text-error">
              {message(error)}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("cancel")}</DialogClose>
            <Button type="submit" disabled={saving} data-testid="scope-save">
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
