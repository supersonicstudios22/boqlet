"use client";

import { useRef, useState, type ReactNode } from "react";
import { Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { isApiError } from "@/api/errors";
import { DimensionRule } from "@/components/dimension-rule";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { PageActions } from "@/components/shell/page-chrome";
import { LIMITS } from "@/lib/limits";
import { cn } from "@/lib/utils";
import { sendModelUpload, startModelUpload, UploadInterrupted, type UploadSession } from "./upload";
import { useLeaveWarning } from "@/lib/leave-warning";
import { IFC_ACCEPT, useAfterUpload, useFileCheck } from "./upload-button";

/** A model's name from its file: the name without `.ifc` / `.ifczip` (review C-38). */
export function modelNameOf(fileName: string): string {
  const name = fileName.replace(/\.ifc(zip)?$/i, "").trim();
  return (name || fileName).slice(0, LIMITS.name);
}

/** The files of a drop or a pick; each is checked on its own, so a wrong one is named and the others go up. */
export function filesOf(list: FileList | File[] | null | undefined): File[] {
  return [...(list ?? [])];
}

interface Entry {
  key: string;
  name: string;
  share: number | null;
  error: string | null;
  /** An upload that stopped part way: "Resume upload" continues it (A-40). */
  session?: UploadSession;
  modelId?: string;
  done?: boolean;
}

/**
 * The project's drop zone (review C-38, FM-17): every IFC file dropped or chosen becomes a model named after
 * the file (discipline detected from its first version) with that file as its first version, several at once
 * for a federated set. One file opens its version, as an upload from a model does.
 */
export function ModelDropZone({
  projectId,
  onOne,
  more,
  children,
}: {
  projectId: string;
  onOne?: (modelId: string, version: Schemas["ModelVersion"]) => void;
  /** The page's other actions, before "Upload IFC" in the top bar (its ⋯ menu). */
  more?: ReactNode;
  /** The page's content, inside the drop target. */
  children?: ReactNode;
}) {
  const t = useTranslations("models.drop");
  const tl = useTranslations("models.list");
  const message = useErrorMessage();
  const check = useFileCheck();
  const after = useAfterUpload();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const busy = entries.some((e) => e.share !== null);
  // Leaving the page stops the uploads: the browser asks first while one runs (QA BUG-089).
  useLeaveWarning(busy);
  const set = (key: string, change: Partial<Entry>) => setEntries((all) => all.map((e) => (e.key === key ? { ...e, ...change } : e)));

  async function send(key: string, modelId: string, session: UploadSession) {
    set(key, { share: 0, error: null, session: undefined });
    let reached = 0;
    try {
      const version = await sendModelUpload(session, (s) => {
        reached = s;
        set(key, { share: s });
      });
      set(key, { share: null, done: true });
      return version;
    } catch (e) {
      if (e instanceof UploadInterrupted) set(key, { share: null, session: e.session, error: t("stopped", { pct: Math.round(reached * 100) }) + " " + message(e.cause) });
      else set(key, { share: null, error: isApiError(e) && e.status === 402 ? null : message(e) });
      return null;
    } finally {
      await after(modelId);
    }
  }

  async function one(file: File, key: string): Promise<{ modelId: string; version: Schemas["ModelVersion"] } | null> {
    const refusal = await check(file);
    if (refusal) {
      set(key, { share: null, error: refusal });
      return null;
    }
    let modelId: string | null = null;
    try {
      const model = (await api.POST("/projects/{projectId}/models", { params: { path: { projectId } }, body: { name: modelNameOf(file.name), discipline: "detect" } })).data!;
      modelId = model.id;
      set(key, { modelId });
      const session = await startModelUpload(model.id, file);
      const version = await send(key, model.id, session);
      return version ? { modelId: model.id, version } : null;
    } catch (e) {
      // 402 (the plan's size or minutes): the limit dialog says it (global handler). A model made before the
      // refusal stays, empty: the list shows it, and a file dropped on its row becomes its first version.
      set(key, { share: null, error: isApiError(e) && e.status === 402 ? null : message(e) });
      if (modelId) await after(modelId);
      return null;
    }
  }

  async function take(files: File[]) {
    if (!files.length || busy) return;
    const batch = files.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, share: 0, error: null }) satisfies Entry);
    setEntries(batch);
    const results = await Promise.all(files.map((f, i) => one(f, batch[i]!.key)));
    const only = results.length === 1 ? results[0] : null;
    if (only) onOne?.(only.modelId, only.version);
  }

  return (
    // P64: the whole page is the drop target (the rows inside take a file as their model's next version); the zone
    // itself is one line at the top, and "Upload IFC" is the top bar's primary.
    <div
      className="flex min-h-full flex-1 flex-col gap-4"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void take(filesOf(e.dataTransfer.files));
      }}
      data-testid="model-drop-zone"
    >
      <PageActions>
        {more}
        <Button onClick={() => input.current?.click()} loading={busy} data-testid="model-drop-choose">
          {tl("upload")}
        </Button>
      </PageActions>
      {/* Plan §6: the line, then the hint as two short lines (a new model; a new version), never truncated. */}
      <div
        className={cn(
          "flex min-w-0 flex-col gap-0.5 border border-dashed px-3 py-1.5 text-ui",
          over ? "border-link bg-accent-tint text-accent-text" : "border-border-strong bg-panel text-muted-foreground",
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Upload aria-hidden className="size-4 shrink-0 text-faint" />
          <span className="shrink-0">{t("line")}</span>
          <Button variant="link" size="sm" className="h-auto shrink-0 px-0" onClick={() => input.current?.click()} disabled={busy}>
            {t("chooseInline")}
          </Button>
        </div>
        <p className="pl-6 text-muted-foreground" data-testid="model-drop-hint">
          {t("hintModels")}
          <br />
          {t("hintVersion")}
        </p>
        <input
          ref={input}
          type="file"
          multiple
          accept={IFC_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const files = filesOf(e.target.files);
            e.target.value = "";
            void take(files);
          }}
          data-testid="model-drop-input"
        />
      </div>
      {entries.length > 0 && (
        <ul className="flex flex-col border border-border bg-panel" aria-live="polite" data-testid="model-drop-files">
          {entries.map((e) => (
            <li key={e.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-divider px-3 py-1.5 last:border-b-0" data-testid="model-drop-file">
              <span className="data min-w-0 truncate">{e.name}</span>
              {e.share !== null && <DimensionRule progress={e.share} label={t("uploading", { pct: Math.round(e.share * 100) })} className="w-64 max-w-full" />}
              {e.done && <span className="text-muted-foreground">{t("uploaded")}</span>}
              {e.error && (
                <p role="alert" className="basis-full max-w-prose text-error">
                  {e.error}
                </p>
              )}
              {e.session && (
                <Button variant="outline" size="sm" onClick={() => void send(e.key, e.modelId!, e.session!)}>
                  {t("resume")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}
