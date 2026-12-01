"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useDraftRebase, useRebaseDraft, type Preset } from "@/api/hooks/library";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConflictRow, type Side } from "./parent-rebase";
import type { Draft } from "./shared/use-draft";

/**
 * Review E-36 (N-24): a dictionary draft behind the latest version is rebased entry by entry. Every entry both
 * changed differently is listed with both values (D-35b's `ConflictRow`), to keep the draft's or take version n's;
 * what only one side changed is merged as on publish (A-43).
 */
export function DictionaryRebase({ preset: p, draft }: { preset: Preset; draft: Pick<Draft<unknown>, "flush" | "reload"> }) {
  const t = useTranslations("library.parentRebase");
  const te = useTranslations("library.edit");
  const message = useErrorMessage();
  const info = useDraftRebase(p.id, true);
  const rebase = useRebaseDraft(p.id);
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Record<string, Side>>({});
  const data = info.data;
  if (!data?.behind) return null;
  const n = data.latestNumber ?? 0;
  const conflicts = data.conflicts;
  const setAll = (side: Side) => setChoices(Object.fromEntries(conflicts.map((c) => [c.key, side])));
  return (
    <>
      <div>
        <Button
          variant="outline"
          onClick={async () => {
            await draft.flush();
            setChoices({});
            rebase.reset();
            await info.refetch();
            setOpen(true);
          }}
          data-testid="draft-rebase-open"
        >
          {conflicts.length ? te("chooseEntries", { count: conflicts.length }) : te("rebaseOn", { n })}
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="draft-rebase-dialog" className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{te("rebaseOn", { n })}</DialogTitle>
            <DialogDescription>{te("rebaseBody", { n, base: data.baseNumber ?? 0 })}</DialogDescription>
          </DialogHeader>
          {conflicts.length === 0 ? (
            <p data-testid="draft-rebase-clean">{t("noConflicts", { n })}</p>
          ) : (
            <div className="flex flex-col gap-3">
              <p>{t("conflicts", { count: conflicts.length, n })}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setAll("mine")} data-testid="draft-rebase-all-mine">
                  {t("allMine")}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setAll("theirs")} data-testid="draft-rebase-all-theirs">
                  {t("allTheirs", { n })}
                </Button>
              </div>
              <ul className="flex flex-col gap-3" data-testid="draft-rebase-conflicts">
                {conflicts.map((c) => (
                  <ConflictRow key={c.key} conflict={c} n={n} side={choices[c.key] ?? "mine"} onSide={(side) => setChoices({ ...choices, [c.key]: side })} />
                ))}
              </ul>
            </div>
          )}
          {rebase.error ? (
            <p role="alert" className="text-error">
              {message(rebase.error)}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("cancel")}</DialogClose>
            <Button
              disabled={rebase.isPending}
              data-testid="draft-rebase-confirm"
              onClick={() =>
                rebase.mutate(
                  // Every conflict is listed and starts on the draft's side, so `choices` names each one.
                  { keep: "mine", choices: Object.fromEntries(conflicts.map((c) => [c.key, choices[c.key] ?? "mine"])) },
                  {
                    onSuccess: async () => {
                      setOpen(false);
                      await draft.reload();
                      toast(te("rebased", { n }));
                    },
                  },
                )
              }
            >
              {te("rebaseOn", { n })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
