"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import type { Boq } from "@/api/hooks/boqs";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LIMITS } from "@/lib/limits";
import { useSubmitOnce } from "@/lib/submit-once";

/**
 * Rename a BoQ and change its description (F04 §1, QA BUG-022): `PATCH /boqs/{boqId}`, for whoever may edit the BoQ.
 * The description may be emptied; the name may not.
 */
export function BoqDetailsDialog({ boq, open, onOpenChange }: { boq: Boq; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("boqs.details");
  const tc = useTranslations("common");
  const message = useErrorMessage();
  const client = useQueryClient();
  const [name, setName] = useState(boq.name);
  const [description, setDescription] = useState(boq.description ?? "");
  const once = useSubmitOnce();
  const save = useMutation({
    mutationFn: async () => (await api.PATCH("/boqs/{boqId}", { params: { path: { boqId: boq.id } }, body: { name: name.trim(), description: description.trim() } })).data!,
    onSuccess: async (next) => {
      client.setQueryData(keys.boq(boq.id), next);
      await Promise.all([client.invalidateQueries({ queryKey: keys.boq(boq.id) }), client.invalidateQueries({ queryKey: keys.boqs(boq.projectId) })]);
      onOpenChange(false);
    },
    onError: () => {},
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !save.isPending && onOpenChange(next)}>
      <DialogContent data-testid="boq-details-dialog">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && once.begin()) save.mutate(undefined, { onSettled: once.end });
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <Field id="boq-details-name" label={t("name")} error={save.error ? message(save.error) : undefined}>
            <Input id="boq-details-name" maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} autoFocus data-testid="boq-details-name" />
          </Field>
          <Field id="boq-details-description" label={tc("optionalLabel", { label: t("description") })}>
            <Textarea
              id="boq-details-description"
              maxLength={LIMITS.text}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="rounded-[var(--radius)] border border-input bg-control px-2 py-1 text-ui outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="boq-details-description"
            />
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("cancel")}</DialogClose>
            <Button type="submit" disabled={!name.trim()} loading={save.isPending} reason={!name.trim() && tc("nameNeeded")} reasonClassName="flex-row-reverse" data-testid="boq-details-save">
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
