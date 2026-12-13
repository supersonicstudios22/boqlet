"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useParentRebase, useRebaseOnParent, type ParentRebaseConflict, type Preset } from "@/api/hooks/library";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { noticeRowClass } from "@/components/ui/notice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Draft } from "./shared/use-draft";

export type Side = "mine" | "theirs";
// A dictionary draft's rebase (review E-36) names its entries, meanings and readers too.
const KINDS = ["items", "derived", "manual", "remove", "params", "sections", "lineKeyWords", "meta", "defaults", "entries", "terms", "extractors", "field"] as const;

/** `items:walls` → its kind (one of KINDS, else "field") and id. */
export function conflictParts(key: string): { kind: (typeof KINDS)[number]; id: string } {
  const at = key.indexOf(":");
  const kind = key.slice(0, at) as (typeof KINDS)[number];
  return { kind: KINDS.includes(kind) ? kind : "field", id: key.slice(at + 1) };
}

/**
 * Review D-35b, "Update to {name} version n" (DEC-414; the rebase): a rule set built on another extends an older version of its original (a system
 * preset updated since, or a clone made from an older version). The rebase makes a draft that extends the latest
 * version: what this rule set changes and the original did not stays; each change the original made too is shown
 * first, to keep or to take the original's (A-43's merge per entry).
 */
export function ParentBehind({ preset: p, editable, draft }: { preset: Preset; editable: boolean; draft: Pick<Draft<unknown>, "flush" | "reload"> }) {
  const t = useTranslations("library.parentRebase");
  const message = useErrorMessage();
  const info = useParentRebase(p.id, p.kind === "rule_set");
  const rebase = useRebaseOnParent(p.id);
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Record<string, Side>>({});
  const data = info.data;
  if (!data?.behind) return null;
  const n = data.latestNumber ?? 0;
  const conflicts = data.conflicts;
  const setAll = (side: Side) => setChoices(Object.fromEntries(conflicts.map((c) => [c.key, side])));
  return (
    <div className={noticeRowClass("warning")} role="status" data-testid="parent-behind">
      <p>{t("behind", { name: data.originalName ?? "", pinned: data.pinnedNumber ?? 0, n })}</p>
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              await draft.flush();
              setChoices({});
              rebase.reset();
              await info.refetch();
              setOpen(true);
            }}
            data-testid="parent-rebase-open"
          >
            {t("open", { n, name: data.originalName ?? "" })}
          </Button>
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="parent-rebase-dialog" className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("title", { n, name: data.originalName ?? "" })}</DialogTitle>
            <DialogDescription>{t("body", { n, pinned: data.pinnedNumber ?? 0 })}</DialogDescription>
          </DialogHeader>
          {conflicts.length === 0 ? (
            <p data-testid="parent-rebase-clean">{t("noConflicts", { n })}</p>
          ) : (
            <div className="flex flex-col gap-3">
              <p>{t("conflicts", { count: conflicts.length, n })}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setAll("mine")}>
                  {t("allMine")}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setAll("theirs")}>
                  {t("allTheirs", { n })}
                </Button>
              </div>
              <ul className="flex flex-col gap-3" data-testid="parent-rebase-conflicts">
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
              loading={rebase.isPending}
              data-testid="parent-rebase-confirm"
              onClick={() =>
                rebase.mutate(
                  { keep: "mine", choices },
                  {
                    onSuccess: async () => {
                      setOpen(false);
                      await draft.reload();
                      toast(t("done", { n }));
                    },
                  },
                )
              }
            >
              {t("confirm", { n })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** One conflict of a rebase, to keep the own change or take version n's (D-35b; a dictionary draft's entries, E-36). */
export function ConflictRow({ conflict, n, side, onSide }: { conflict: ParentRebaseConflict; n: number; side: Side; onSide: (side: Side) => void }) {
  const t = useTranslations("library.parentRebase");
  const { kind, id } = conflictParts(conflict.key);
  const name = `conflict-${conflict.key}`;
  // DEC-417: the thing by its own words (an item's or a question's label), its id only in the details below.
  const label = labelOf(conflict.mine) ?? labelOf(conflict.theirs);
  return (
    <li className="flex flex-col gap-1 rounded-[var(--radius)] border border-border p-2" data-testid="parent-rebase-conflict" data-key={conflict.key}>
      <p>
        {t(`keys.${kind}`)} {label ? <span className="font-medium text-foreground-strong">{label}</span> : <code>{id}</code>}
      </p>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2">
          <input type="radio" name={name} checked={side === "mine"} onChange={() => onSide("mine")} data-testid="conflict-mine" />
          {t("keepMine")}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={name} checked={side === "theirs"} onChange={() => onSide("theirs")} data-testid="conflict-theirs" />
          {t("takeTheirs", { n })}
        </label>
      </div>
      <details>
        <summary className="cursor-pointer text-muted-foreground">{t("show")}</summary>
        <div className="grid grid-cols-1 gap-2 pt-1 md:grid-cols-2">
          <Value label={t("mine")} value={conflict.mine} />
          <Value label={t("theirs", { n })} value={conflict.theirs} />
        </div>
      </details>
    </li>
  );
}

function labelOf(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as { label?: unknown; name?: unknown };
  return typeof v.label === "string" && v.label ? v.label : typeof v.name === "string" && v.name ? v.name : undefined;
}

function Value({ label, value }: { label: string; value: unknown }) {
  const t = useTranslations("library.parentRebase");
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="label-caps text-muted-foreground">{label}</span>
      <pre className="overflow-x-auto rounded-[var(--radius)] bg-muted p-2 text-xs">{value === undefined || value === null ? t("none") : JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}
