"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { usePublishDraft, useSubmitPreset, type Preset } from "@/api/hooks/library";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Draft } from "./shared/use-draft";
import { LIMITS } from "@/lib/limits";

/**
 * Publish (F10 §4): a change note, then the draft becomes version n+1. Impossible while the draft has
 * problems; pending edits are saved first. Older versions stay as they are (read-only); BoQs pinned to
 * them keep them (BR-07). With "Library changes need approval" on (review D-27) a company preset's draft is
 * submitted with the note instead, and another editor approves it.
 */
export function PublishDialog({ preset, draft }: { preset: Preset; draft: Draft<unknown> }) {
  const t = useTranslations("library.publish");
  const message = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const approval = preset.permissions?.publish !== true && preset.permissions?.submit === true;
  const direct = usePublishDraft(preset.id);
  const submit = useSubmitPreset(preset.id);
  const publish = approval ? submit : direct;
  const next = (preset.latestPublishedVersion?.number ?? 0) + 1;
  const blocked = draft.problems.length > 0 || draft.conflict;
  return (
    <>
      <Button
        onClick={async () => {
          await draft.flush();
          setNote("");
          publish.reset();
          setOpen(true);
        }}
        disabled={draft.status === "saving"}
        data-testid="publish-open"
      >
        {approval ? t("submitOpen") : t("open", { n: next })}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="publish-dialog">
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (blocked || !note.trim()) return;
              publish.mutate(note.trim(), {
                onSuccess: (v) => {
                  setOpen(false);
                  if (approval) toast(t("submitted"));
                  else toast(t("done", { n: v.number ?? next }), v.merged?.length ? { description: t("merged", { n: v.merged.length, v: preset.latestPublishedVersion?.number ?? 0 }) } : undefined);
                },
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>{approval ? t("submitTitle", { name: preset.name, n: next }) : t("title", { name: preset.name, n: next })}</DialogTitle>
              <DialogDescription>{approval ? t("submitBody", { n: next }) : t("body", { n: next })}</DialogDescription>
            </DialogHeader>
            {blocked ? (
              <p id="publish-blocked" className="text-error" role="alert" data-testid="publish-blocked">
                {draft.conflict ? t("conflict") : t("problems", { n: draft.problems.length })}
              </p>
            ) : (
              <Field id="publish-note" label={t("note")} hint={t("noteHint")} error={publish.error ? message(publish.error) : undefined}>
                <Input id="publish-note" maxLength={LIMITS.text} value={note} onChange={(e) => setNote(e.target.value)} autoFocus data-testid="publish-note" />
              </Field>
            )}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" type="button" />}>{t("cancel")}</DialogClose>
              <Button type="submit" disabled={blocked || !note.trim()} loading={publish.isPending} aria-describedby={blocked ? "publish-blocked" : undefined} reason={!blocked && !note.trim() && t("noteNeeded")} reasonClassName="flex-row-reverse" data-testid="publish-confirm">
                {approval ? t("submitConfirm") : t("confirm", { n: next })}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
