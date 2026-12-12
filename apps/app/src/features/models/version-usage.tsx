"use client";

import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@/lib/limits";

type Version = Schemas["ModelVersion"];

/** Review D-32: where a version is used, as links to the BoQs ("Facade · Working, Tender · v2"); "Not used" otherwise. */
export function UsedBy({ version, boqHref, compact = false }: { version: Version; boqHref: (boqId: string) => string; compact?: boolean }) {
  const t = useTranslations("models.usage");
  const refs = version.usedBy ?? [];
  if (refs.length === 0) return <span className="text-muted-foreground">{t("unused")}</span>;
  const shown = compact ? refs.slice(0, 2) : refs;
  return (
    <span className="flex flex-wrap gap-x-2" data-testid={`used-by-${version.number}`}>
      {shown.map((ref, i) => (
        <span key={ref.revisionId}>
          <Link href={boqHref(ref.boqId)} className="hover:underline">
            {t("ref", { boq: ref.boqName, label: ref.label })}
          </Link>
          {i < shown.length - 1 && ","}
        </span>
      ))}
      {refs.length > shown.length && <span className="text-muted-foreground">{t("more", { n: refs.length - shown.length })}</span>}
    </span>
  );
}

/** Review D-32: the version's note, editable by people who can edit models (blank removes it). */
export function VersionNote({ version, modelId }: { version: Version; modelId: string }) {
  const t = useTranslations("models.usage");
  const tc = useTranslations("common");
  const message = useErrorMessage();
  const client = useQueryClient();
  const [note, setNote] = useState(version.note ?? "");
  const save = useMutation({
    mutationFn: async () => {
      const { data, error } = await api.PATCH("/model-versions/{versionId}", { params: { path: { versionId: version.id } }, body: { note } });
      if (error) throw error;
      return data!;
    },
    onSuccess: async (saved) => {
      client.setQueryData(keys.modelVersion(version.id), saved);
      setNote(saved.note ?? "");
      await client.invalidateQueries({ queryKey: keys.modelVersions(modelId) });
    },
  });
  const dirty = note.trim() !== (version.note ?? "");
  return (
    <form
      className="flex max-w-2xl flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      data-testid="version-note-form"
    >
      <Field id="version-note" label={t("note")} hint={t("noteHint")} error={save.error ? message(save.error) : undefined}>
        <Textarea
          id="version-note"
          maxLength={LIMITS.text}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          className="rounded-[var(--radius)] border border-border-strong bg-control px-2 py-1 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="version-note"
        />
      </Field>
      <div>
        <Button type="submit" variant="outline" disabled={!dirty} loading={save.isPending} reason={!dirty && tc("noChanges")} data-testid="version-note-save">
          {t("saveNote")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Review E-26 (F03 §8): "Archive" hides a version from every version picker; the BoQs that use it keep it.
 * The model's latest version can't be archived (the API refuses it, `version_latest`), so the button isn't shown.
 */
export function ArchiveVersion({ version, modelId, latest, variant = "outline" }: { version: Version; modelId: string; latest: boolean; variant?: "outline" | "ghost" }) {
  const t = useTranslations("models.usage");
  const message = useErrorMessage();
  const client = useQueryClient();
  const toggle = useMutation({
    mutationFn: async (archived: boolean) => {
      const { data, error } = await api.PATCH("/model-versions/{versionId}", { params: { path: { versionId: version.id } }, body: { archived } });
      if (error) throw error;
      return data!;
    },
    onSuccess: async (saved) => {
      client.setQueryData(keys.modelVersion(version.id), saved);
      await client.invalidateQueries({ queryKey: keys.modelVersions(modelId) });
    },
  });
  if (version.status === "queued" || version.status === "processing") return null;
  if (!version.archived && latest) return null;
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        variant={variant}
        size="sm"
        loading={toggle.isPending}
        onClick={() => toggle.mutate(!version.archived)}
        data-testid={`version-archive-${version.number}`}
        aria-label={t(version.archived ? "unarchiveVersion" : "archiveVersion", { number: version.number })}
      >
        {t(version.archived ? "unarchive" : "archive")}
      </Button>
      {toggle.error ? (
        <span role="alert" className="text-error">
          {message(toggle.error)}
        </span>
      ) : null}
    </span>
  );
}
