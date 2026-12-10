"use client";

import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { isApiError } from "@/api/errors";
import { useEntitlements } from "@/api/hooks/billing";
import { DimensionRule } from "@/components/dimension-rule";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLeaveWarning } from "@/lib/leave-warning";
import { useOrg } from "@/features/orgs/org-context";
import { checkFile, looksLikeIfc, refusedMb, resumeModelUpload, sameUpload, sendModelUpload, startModelUpload, UploadInterrupted, type UploadSession } from "./upload";

/** What the file picker and the drop targets accept (review C-38: the API and the worker take `.ifczip` too). */
export const IFC_ACCEPT = ".ifc,.ifczip";

/**
 * The checks before anything is sent, in words (F03-AC6): the extension, the size the org may upload (C-40) and
 * the file's first bytes (C-39). `null` when the file may be sent. The size is the org's own limit, as the API
 * checks it (BUG-010): its entitlements, with overrides and the plan version it is on, not the public plan list's.
 * Until they are loaded the size is left to the API (402, the limit dialog).
 */
export function useFileCheck(): (file: File) => Promise<string | null> {
  const t = useTranslations("models.upload");
  const format = useFormatter();
  const { org } = useOrg();
  const maxMb = useEntitlements(org.id).data?.limits.maxModelVersionMb;
  return useCallback(
    async (file: File) => {
      const problem = checkFile(file, maxMb);
      if (problem === "not_ifc") return t("notIfc");
      if (problem) return t("tooLarge", { size: format.number(refusedMb(file.size), { maximumFractionDigits: 1 }), max: format.number(maxMb ?? 0) });
      // C-39: a file that doesn't start like IFC fails here, before a version number is used up.
      if (!(await looksLikeIfc(file))) return t("notIfcContent", { name: file.name });
      return null;
    },
    [t, format, maxMb],
  );
}

/** Refreshes what an upload changes: the models lists, the model and its versions. */
export function useAfterUpload() {
  const client = useQueryClient();
  return useCallback(
    (modelId: string) =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["models"] }),
        client.invalidateQueries({ queryKey: ["modelVersions"] }),
        client.invalidateQueries({ queryKey: ["model", modelId] }),
      ]),
    [client],
  );
}

/**
 * One model's next version: check the file, upload it with progress, resume an upload that stopped part way
 * (F03 §2, A-40). Shared by the upload button and a model row that takes a dropped file (review C-38).
 */
export function useVersionUpload(modelId: string, onUploaded?: (version: Schemas["ModelVersion"]) => void) {
  const t = useTranslations("models.upload");
  const format = useFormatter();
  const message = useErrorMessage();
  const check = useFileCheck();
  const after = useAfterUpload();
  const [share, setShare] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The upload that stopped part way, with the share it reached: "Resume upload" continues it. */
  const [stopped, setStopped] = useState<{ session: UploadSession; share: number } | null>(null);
  // Leaving the page stops the upload: the browser asks first while bytes are on their way (QA BUG-089).
  useLeaveWarning(share !== null);

  async function send(session: UploadSession) {
    setError(null);
    setStopped(null);
    let reached = 0;
    setShare(0);
    try {
      const version = await sendModelUpload(
        session,
        (s) => {
          reached = s;
          setShare(s);
          setRetrying(false);
        },
        { onRetry: () => setRetrying(true) },
      );
      await after(modelId);
      onUploaded?.(version);
    } catch (e) {
      if (e instanceof UploadInterrupted) {
        setStopped({ session: e.session, share: reached });
        setError(message(e.cause));
      } else if (!(isApiError(e) && e.status === 402)) setError(message(e));      // 402: the limit dialog (global handler)
    } finally {
      setShare(null);
      setRetrying(false);
    }
  }

  async function upload(file: File) {
    if (share !== null) return;
    setError(null);
    setStopped(null);
    const refusal = await check(file);
    if (refusal) return setError(refusal);
    let session: UploadSession;
    setShare(0);
    try {
      session = await startModelUpload(modelId, file);
    } catch (e) {
      setShare(null);
      if (!(isApiError(e) && e.status === 402)) setError(message(e));
      return;
    }
    await send(session);
  }

  /**
   * Review E-27: a version still waiting for its file after the page was reloaded (or in another tab): the person
   * chooses the same file again; the parts storage holds and that match it are not sent again.
   */
  async function resumeFrom(version: Schemas["ModelVersion"], file: File) {
    if (share !== null) return;
    setError(null);
    setStopped(null);
    if (!sameUpload(version, file)) {
      return setError(t("resumeMismatch", { name: version.fileName, size: format.number(version.sizeBytes) }));
    }
    setShare(0);
    let session: UploadSession;
    try {
      session = await resumeModelUpload(version, file);
    } catch (e) {
      setShare(null);
      setError(message(e));
      return;
    }
    await send(session);
  }

  return { modelId, upload, resume: () => stopped && send(stopped.session), resumeFrom, share, retrying, error, stopped };
}

export type VersionUpload = ReturnType<typeof useVersionUpload>;

/** Choose an IFC file, check it, upload it with progress; an interrupted upload resumes where it stopped (F03 §2, A-40). */
export function UploadButton({
  modelId,
  label,
  onUploaded,
  variant = "default",
  state,
  className,
  progress = true,
  size,
  testId,
}: {
  modelId: string;
  label: string;
  onUploaded?: (version: Schemas["ModelVersion"]) => void;
  variant?: "default" | "outline";
  /**
   * Whether the progress shows under the button. A button in the top bar (P64) leaves it out: the page shows
   * `UploadProgress` for the same `state` in its content, where a progress line has room.
   */
  progress?: boolean;
  size?: "default" | "sm";
  /** The button's test id, when the page has two buttons for one model (the top bar's and a failure's). */
  testId?: string;
  /** The upload of a row that also takes dropped files (C-38); otherwise the button keeps its own. */
  state?: VersionUpload;
  className?: string;
}) {
  const own = useVersionUpload(modelId, onUploaded);
  const upload = state ?? own;
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={cn(progress ? "flex flex-col gap-2" : "contents", className)}>
      <input
        ref={input}
        type="file"
        accept={IFC_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload.upload(file);
        }}
        data-testid={`upload-input-${modelId}`}
      />
      <Button variant={variant} size={size} onClick={() => input.current?.click()} disabled={upload.share !== null} data-testid={testId ?? `upload-${modelId}`}>
        {label}
      </Button>
      {progress && <UploadProgress upload={upload} />}
    </div>
  );
}

/** An upload's progress, the stop with "Resume upload", or the reason it was refused. */
export function UploadProgress({ upload }: { upload: VersionUpload }) {
  const t = useTranslations("models.upload");
  const { share, retrying, error, stopped } = upload;
  return (
    <>
      {share !== null && (
        <DimensionRule progress={share} label={t(retrying ? "retrying" : "uploading", { pct: Math.round(share * 100) })} className="max-w-64" />
      )}
      {stopped && share === null && (
        <div className="flex flex-col gap-1" data-testid="upload-stopped">
          <p role="alert" className="text-error" data-testid="upload-error">
            {t("stopped", { pct: Math.round(stopped.share * 100), name: stopped.session.file.name })} {error}
          </p>
          <Button variant="outline" size="sm" className="self-start" onClick={() => void upload.resume()} data-testid={`upload-resume-${upload.modelId}`}>
            {t("resume")}
          </Button>
        </div>
      )}
      {error && !stopped && (
        <p role="alert" className="max-w-prose text-error" data-testid="upload-error">
          {error}
        </p>
      )}
    </>
  );
}

/**
 * Review E-27: "Resume upload" on a version still waiting for its file, after the page that started it was closed or
 * reloaded. The person chooses the same file (its name and size are checked); only the parts storage doesn't hold yet
 * are sent, then the version is completed as usual.
 */
export function ResumeUploadButton({ version, onUploaded }: { version: Schemas["ModelVersion"]; onUploaded?: (version: Schemas["ModelVersion"]) => void }) {
  const t = useTranslations("models.upload");
  const upload = useVersionUpload(version.modelId, onUploaded);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2" data-testid="resume-upload">
      <p className="max-w-prose text-muted-foreground">{t("resumeHint", { name: version.fileName })}</p>
      <input
        ref={input}
        type="file"
        accept={IFC_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload.resumeFrom(version, file);
        }}
        data-testid={`resume-input-${version.id}`}
      />
      <Button variant="outline" className="self-start" onClick={() => input.current?.click()} disabled={upload.share !== null} data-testid={`resume-upload-${version.id}`}>
        {t("resumeChoose")}
      </Button>
      <UploadProgress upload={upload} />
    </div>
  );
}
