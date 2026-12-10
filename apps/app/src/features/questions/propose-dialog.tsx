"use client";

import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { usePropose, type Decision } from "@/api/hooks/decisions";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LIMITS } from "@/lib/limits";

/**
 * Review D-24: propose a project's answer for the firm. A library editor, admin or owner decides on the Library's
 * "Answers across projects" page: a name answer goes into a company dictionary, any other becomes the firm's answer.
 */
export function ProposeDialog({ projectId, decision, onClose }: { projectId: string; decision: Decision; onClose: () => void }) {
  const t = useTranslations("questions.proposeDialog");
  const message = useErrorMessage();
  const propose = usePropose(projectId);
  const [note, setNote] = useState("");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="propose-dialog">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{decision.kind === "unknown_name" ? t("bodyName") : t("bodyOther")}</DialogDescription>
        </DialogHeader>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-muted-foreground">{t("note")}</span>
          <Textarea value={note} maxLength={LIMITS.text} onChange={(e) => setNote(e.target.value)} rows={2} className="rounded-[var(--radius)] border border-input bg-control px-2 py-1 text-ui outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring" data-testid="propose-note" />
        </label>
        {propose.error ? (
          <p role="alert" className="text-error">
            {message(propose.error)}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button disabled={propose.isPending} onClick={() => propose.mutate({ decisionId: decision.id, note: note.trim() || undefined }, { onSuccess: onClose })} data-testid="propose-confirm">
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
