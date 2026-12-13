"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ExternalLink } from "lucide-react";
import { useImportSample, useSampleCatalogue, type SampleEntry } from "@/api/hooks/samples";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusTag } from "@/components/ui/status-tag";

/** The sample to start with (plan §6): small enough to check by hand; marked "Recommended first", its Import the primary. */
export const RECOMMENDED_SAMPLE = "fzk_haus";

/*
 * P70 (docs/product/sample-projects.md): a few public IFC models, distinct buildings, offered as sample projects.
 * Each says what it is good for, and whose it is under which licence, as its licence asks; choosing one makes a
 * project at once and fetches the model from where its author publishes it.
 */

/** "Import a sample project": the button that opens the catalogue. */
export function ImportSampleButton({ org, variant = "outline", className, stay }: { org: { id: string; slug: string }; variant?: "outline" | "ghost"; className?: string; stay?: boolean }) {
  const t = useTranslations("projects.samples");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} className={className} onClick={() => setOpen(true)} data-testid="import-sample">
        {t("open")}
      </Button>
      <ImportSampleDialog org={org} open={open} onOpenChange={setOpen} stay={stay} />
    </>
  );
}

/**
 * The catalogue: a row per model, with its facts, its credit and licence, and Import. Importing opens the new project,
 * or with `stay` closes the dialog and leaves the person where they are.
 */
export function ImportSampleDialog({ org, open, onOpenChange, stay = false }: { org: { id: string; slug: string }; open: boolean; onOpenChange: (open: boolean) => void; stay?: boolean }) {
  const t = useTranslations("projects.samples");
  const message = useErrorMessage();
  const catalogue = useSampleCatalogue(open);
  const importing = useImportSample(org, { stay });
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <Dialog open={open} onOpenChange={(next) => !importing.isPending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-3xl" data-testid="import-sample-dialog">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("disclaimer")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 max-h-[60vh] overflow-y-auto px-1">
          {catalogue.isError ? (
            <InlineError error={catalogue.error} onRetry={() => catalogue.refetch()} />
          ) : !catalogue.data ? (
            <LoadingLines />
          ) : (
            <ul className="flex flex-col divide-y divide-divider border-y border-divider">
              {catalogue.data.map((entry) => (
                <SampleRow
                  key={entry.id}
                  entry={entry}
                  recommended={entry.id === RECOMMENDED_SAMPLE}
                  busy={importing.isPending && chosen === entry.id}
                  disabled={importing.isPending}
                  onImport={() => {
                    setChosen(entry.id);
                    importing.mutate(entry, { onSuccess: () => stay && onOpenChange(false) });
                  }}
                />
              ))}
            </ul>
          )}
        </div>
        {importing.isError && (
          <p role="alert" className="text-error">
            {message(importing.error)}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={importing.isPending}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SampleRow({ entry, recommended, busy, disabled, onImport }: { entry: SampleEntry; recommended: boolean; busy: boolean; disabled: boolean; onImport: () => void }) {
  const t = useTranslations("projects.samples");
  const format = useFormatter();
  const described = t.has(`entries.${entry.id}.description`);
  const size = t("size", { mb: format.number(entry.sizeBytes / 1_000_000, { maximumFractionDigits: entry.sizeBytes < 10_000_000 ? 1 : 0 }) });
  const disciplines = entry.disciplines.map((d) => (t.has(`disciplines.${d}`) ? t(`disciplines.${d}`) : d)).join(" + ");
  return (
    <li className="grid gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto]" data-testid="sample-entry" data-sample={entry.id}>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h3 className="font-semibold text-foreground-strong">{entry.name}</h3>
          {described && <span className="text-muted-foreground">{t(`entries.${entry.id}.kind`)}</span>}
          {recommended && (
            <StatusTag kind="working" data-testid="sample-recommended">
              {t("recommended")}
            </StatusTag>
          )}
        </div>
        {described && <p className="max-w-prose">{t(`entries.${entry.id}.description`)}</p>}
        <p className="font-mono text-data text-muted-foreground">
          {entry.schema} · {size} · {disciplines}
        </p>
        <p className="text-muted-foreground" data-testid="sample-credit">
          {t("credit", { credit: entry.credit })}{" "}
          <a href={entry.licenceUrl} target="_blank" rel="noreferrer" className="text-link underline underline-offset-2">
            {entry.licence}
          </a>
          {" · "}
          <a href={entry.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-link underline underline-offset-2">
            {t("source")}
            <ExternalLink aria-hidden className="size-3" />
          </a>
        </p>
      </div>
      <div className="flex items-start sm:justify-end">
        <Button variant={recommended ? "default" : "outline"} onClick={onImport} disabled={disabled && !busy} loading={busy} data-testid="sample-import">
          {t("import")}
        </Button>
      </div>
    </li>
  );
}
