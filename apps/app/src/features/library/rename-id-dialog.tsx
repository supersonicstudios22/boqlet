"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRenamePresetId, type IdRename, type Preset } from "@/api/hooks/library";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Draft } from "./shared/use-draft";

/** What the editors hand the dialog: save pending edits first, load the renamed draft after. */
export type DraftActions = Pick<Draft<unknown>, "flush" | "reload">;

/**
 * Review D-35b: rename an item (`rule`) or a term id with every reference, through the engine. First the plan
 * (`apply: false`): each preset it touches (this one, the rule sets based on it, for a term the firm's dictionaries,
 * rule sets and classifications) and what can't be changed; then the rename, written as drafts. Line edits, answers
 * and decisions keyed by the old id stop matching, which the dialog says before anything is written.
 */
export function RenameIdDialog({ preset, what, from, draft, onClose }: { preset: Preset; what: "rule" | "term"; from: string; draft?: DraftActions; onClose: () => void }) {
  const t = useTranslations("library.renameId");
  const message = useErrorMessage();
  const [to, setTo] = useState(from);
  const [plan, setPlan] = useState<IdRename | null>(null);
  const rename = useRenamePresetId(preset.id);
  const target = to.trim();
  const planned = plan !== null && plan.to === target;
  const check = async () => {
    await draft?.flush();
    rename.mutate({ what, from, to: target, apply: false }, { onSuccess: setPlan });
  };
  const apply = () =>
    rename.mutate(
      { what, from, to: target, apply: true },
      {
        onSuccess: async (result) => {
          await draft?.reload();
          const others = result.documents.filter((d) => d.relation !== "self" && d.status === "written").length;
          toast(t("done", { from, to: target, others }));
          onClose();
        },
      },
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="rename-id-dialog" className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!target || target === from || rename.isPending) return;
            if (planned) apply();
            else void check();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t(what === "rule" ? "titleRule" : "titleTerm", { id: from })}</DialogTitle>
            <DialogDescription>{t(what === "rule" ? "bodyRule" : "bodyTerm")}</DialogDescription>
          </DialogHeader>
          <Field id="rename-id-to" label={t("newId")} hint={t("newIdHint")} error={rename.error ? message(rename.error) : undefined}>
            <Input
              id="rename-id-to"
              className="font-mono"
              maxLength={100}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                rename.reset();
              }}
              autoFocus
              data-testid="rename-id-to"
            />
          </Field>
          {planned && plan && <Plan plan={plan} />}
          <p className="text-muted-foreground" data-testid="rename-id-warning">
            {t(what === "rule" ? "warningRule" : "warningTerm", { id: from })}
          </p>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("cancel")}</DialogClose>
            <Button type="submit" disabled={!target || target === from} loading={rename.isPending} reason={(!target || target === from) && t("newIdNeeded")} reasonClassName="flex-row-reverse" data-testid={planned ? "rename-id-confirm" : "rename-id-check"}>
              {planned ? t("confirm") : t("check")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Plan({ plan }: { plan: IdRename }) {
  const t = useTranslations("library.renameId");
  return (
    <div className="flex flex-col gap-2" data-testid="rename-id-plan">
      <ul className="flex flex-col gap-1">
        {plan.documents.map((d) => (
          <li key={d.presetId} className="flex flex-wrap items-baseline gap-x-2" data-testid="rename-id-document" data-status={d.status}>
            <span className="font-medium">{d.name}</span>
            <span className="text-muted-foreground">{t(`relation.${d.relation}`)}</span>
            <span>{t(`status.${d.status}`, { n: d.changes.length })}</span>
          </li>
        ))}
      </ul>
      {plan.problems.length > 0 ? (
        <div className="flex flex-col gap-1" role="status">
          <p className="text-error">{t("problems", { n: plan.problems.length })}</p>
          <ul className="list-disc pl-5">
            {plan.problems.map((problem, i) => (
              <li key={i}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p data-testid="rename-id-clean">{t("clean")}</p>
      )}
    </div>
  );
}
