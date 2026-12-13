"use client";

import type { ComponentType } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import type { RuleSet } from "@ifc-boq/types";
import type { Preset, PresetKind } from "@/api/hooks/library";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { JsonTab } from "./shared/json-tab";
import { ProblemItems } from "./problem-list";
import type { DraftActions } from "./rename-id-dialog";
import type { Draft, SaveStatus } from "./shared/use-draft";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { ReadOnlyRegion } from "@/components/read-only";
import { StatusEnd } from "@/components/shell/page-chrome";
import { cn } from "@/lib/utils";

/** What every kind's editor gets (F10 §3). */
export interface EditorProps<D = unknown> {
  preset: Preset;
  doc: D;
  onChange: (doc: D) => void;
  /** Rule-set patches: the parent as the engine flattens it. */
  parent: RuleSet | null;
  /** Rule-set patches: the parent's version, named to the engine where it must know the parent's slots (BUG-128). */
  parentVersionId?: string | null;
  /** The Settings question to open (`?question=<slot>`, from "How it is calculated"). */
  question?: string | null;
  /** Save pending edits and load the draft again: an id rename writes the draft on the server (review D-35b). */
  draft?: DraftActions;
}

function AdvancedJson({ doc, onChange }: EditorProps) {
  return <JsonTab value={doc} onChange={onChange} />;
}

const loading = () => <LoadingLines />;

type AnyEditor = ComponentType<EditorProps>;

/** The editors are separate chunks (architecture.md "Performance budgets"). */
const EDITORS: Record<PresetKind, AnyEditor> = {
  rule_set: dynamic(() => import("./rule-set/rule-set-editor").then((m) => m.RuleSetEditor as unknown as AnyEditor), { loading }),
  classification: dynamic(() => import("./classification/classification-editor").then((m) => m.ClassificationEditor as unknown as AnyEditor), { loading }),
  dictionary: dynamic(() => import("./dictionary/dictionary-editor").then((m) => m.DictionaryEditor as unknown as AnyEditor), { loading }),
  federation: AdvancedJson,
  resolution: dynamic(() => import("./resolution/resolution-editor").then((m) => m.ResolutionEditor as unknown as AnyEditor), { loading }),
};

/**
 * The preset's document in its editor. Editors and the people allowed to edit get autosave; anyone
 * else sees the same editor with every control disabled.
 */
export function PresetEditor({ preset, draft, editable, question }: { preset: Preset; draft: Draft<unknown>; editable: boolean; question?: string | null }) {
  const t = useTranslations("library.edit");
  const message = useErrorMessage();
  const Editor = EDITORS[preset.kind];
  if (draft.loadError) return <InlineError error={draft.loadError} onRetry={draft.retryLoad} />;
  if (draft.doc === undefined) return loading();
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="preset-editor" data-status={draft.status}>
      {/* P64: the save state is the page's status, at the right of the status bar. */}
      {editable && (
        <StatusEnd>
          <p className={cn("truncate", draft.status === "error" || draft.status === "conflict" ? "text-error" : "text-muted-foreground")} role="status" data-testid="save-status">
            {statusText(t, draft.status)}
            {draft.status === "error" && draft.error ? ` ${message(draft.error)}` : null}
          </p>
        </StatusEnd>
      )}
      {draft.problems.length > 0 && (
        <div className="flex flex-col gap-1 border border-border bg-panel px-3 py-2 shadow-[inset_2px_0_0_var(--status-error)]" role="status" data-testid="draft-problems">
          <p className="font-medium text-error">{t("problems", { n: draft.problems.length })}</p>
          <ul className="list-disc pl-5">
            <ProblemItems problems={draft.problems} details={draft.problemDetails} presetId={preset.id} source={{ kind: preset.kind, doc: draft.doc, parent: draft.parent }} />
          </ul>
          <p className="text-muted-foreground">{t("problemsHint")}</p>
        </div>
      )}
      {/* Review E-34: the controls are disabled one by one, not by a disabled fieldset (N-68, DEC-185). */}
      <ReadOnlyRegion readOnly={!editable} data-testid="preset-editor-body">
        <Editor preset={preset} doc={draft.doc} onChange={(d) => draft.setDoc(d)} parent={draft.parent} parentVersionId={draft.parentVersionId} question={question} draft={draft} />
      </ReadOnlyRegion>
      <Dialog open={draft.conflict}>
        <DialogContent data-testid="draft-conflict" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("conflictTitle")}</DialogTitle>
            <DialogDescription>{t("conflictBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => void draft.reload()} data-testid="conflict-reload">
              {t("conflictReload")}
            </Button>
            <Button onClick={() => void draft.overwrite()} data-testid="conflict-overwrite">
              {t("conflictOverwrite")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function statusText(t: ReturnType<typeof useTranslations>, status: SaveStatus) {
  switch (status) {
    case "pending":
      return t("statusPending");
    case "saving":
      return t("statusSaving");
    case "saved":
      return t("statusSaved");
    case "conflict":
      return t("statusConflict");
    case "error":
      return t("statusError");
    default:
      return t("statusIdle");
  }
}
