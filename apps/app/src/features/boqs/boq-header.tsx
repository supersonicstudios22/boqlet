"use client";

import { StatusTag } from "@/components/ui/status-tag";
import { Tooltip } from "@/components/ui/tooltip";
import Link from "next/link";
import { Check, Ellipsis } from "lucide-react";
import { Fragment, useState, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useGenerate, useGenerating, type Boq, type Run } from "@/api/hooks/boqs";
import { useQuestions } from "@/api/hooks/decisions";
import { useJobProgress } from "@/api/hooks/models";
import { DimensionRule } from "@/components/dimension-rule";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { counts } from "@/features/questions/model";
import { useOpenQuestions } from "@/features/questions/use-open-questions";
import { useRevisions } from "@/api/hooks/diffs";
import type { SaveMode } from "@/features/versions/version-dialogs";
import { ReviewStrip } from "@/features/versions/review-strip";
import { NewModelVersions } from "./new-model-versions";
import { NewPresetVersions } from "./new-preset-versions";
import { headerState, nextStep, runFailure, saveBlockedReason, type NextStep } from "./run-state";
import { useManualItems, useOverrides } from "@/api/hooks/edits";
import { SERVER_GROUPED_ABOVE, useLines } from "@/api/hooks/sheet";
import { notAppliedEdits } from "./pending";
import { statusLine } from "./status-line";
import { PendingBanner } from "./pending-banner";
import { useRefocusWhenLost } from "@/lib/focus";
import { useRouter } from "next/navigation";
import { useRegisterCommands } from "@/features/command-palette/commands";
import dynamic from "next/dynamic";

// The header's dialogs load when one opens: the BoQ workspace's first load carries none of them (review E-33).
const SaveVersionDialog = dynamic(() => import("@/features/versions/version-dialogs").then((m) => m.SaveVersionDialog), { ssr: false });
const SubmitDialog = dynamic(() => import("@/features/versions/version-dialogs").then((m) => m.SubmitDialog), { ssr: false });
const BoqDetailsDialog = dynamic(() => import("./boq-details-dialog").then((m) => m.BoqDetailsDialog), { ssr: false });
const ReopenBoqDialog = dynamic(() => import("./reopen-boq-dialog").then((m) => m.ReopenBoqDialog), { ssr: false });
const ShareDialog = dynamic(() => import("@/features/shares/share-dialog").then((m) => m.ShareDialog), { ssr: false });


/**
 * The BoQ workspace header (S12, F04 "States shown in the BoQ workspace header"): name and state,
 * the run's progress or result, Generate / Cancel / Retry, Save version (blocked while inputs are
 * pending, BR-22), "N answers not applied yet" (F05 §3), and archive / restore for the lead.
 *
 * `viewed` is set while the workspace shows a saved version (`?version=`, F09 §3) or an earlier run (`?run=`) read-only:
 * the header then names what is shown and its run's figures, and offers none of the working version's actions,
 * notices or palette commands, which would act on a version that isn't on screen (QA BUG-078). "Back to the working
 * version" is on the page's banner.
 */
export interface ViewedReadOnly {
  /** The saved version shown; absent for an earlier run of the working version. */
  version?: { label: string };
  run: Run | null | undefined;
}

export function BoqHeader({ boq, runs, base, canArchive, approval, viewed }: { boq: Boq; runs: Run[] | undefined; base: string; canArchive: boolean; approval: boolean; viewed?: ViewedReadOnly }) {
  const t = useTranslations("boqs");
  const relative = useRelativeTime();
  const message = useErrorMessage();
  const client = useQueryClient();
  const revision = boq.currentRevision;
  const can = (key: string) => revision.permissions[key] === true;
  const state = headerState(boq, runs);
  const failure = runFailure(state.kind === "failed" ? state.run.error : undefined, (code) => code !== "invalid_formula" && t.has(`run.errors.${code}`));
  // Generate is replaced by Cancel while the run works, and back: focus follows (TF-160).
  const runButton = useRef<HTMLButtonElement>(null);
  useRefocusWhenLost(runButton, [state.kind]);
  const generate = useGenerate(revision.id, boq.id, runs?.[0]?.id);
  // Generate was pressed (here or on the questions tab) and its request is still out: the run is starting (QA BUG-067).
  const starting = useGenerating(revision.id) && state.kind !== "active";
  const activeJobId = state.kind === "active" ? state.run.jobId : undefined;
  const progress = useJobProgress(activeJobId);
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: keys.boq(boq.id) }), client.invalidateQueries({ queryKey: keys.runs(revision.id) })]);

  const cancel = useMutation({
    mutationFn: async () => api.POST("/jobs/{jobId}/cancel", { params: { path: { jobId: activeJobId! } } }),
    onSuccess: refresh,
    onError: () => {},
  });
  const archive = useMutation({
    mutationFn: async (archived: boolean) =>
      archived ? api.POST("/boqs/{boqId}/archive", { params: { path: { boqId: boq.id } } }) : api.PATCH("/boqs/{boqId}", { params: { path: { boqId: boq.id } }, body: { archived: false } }),
    onSuccess: () => Promise.all([refresh(), client.invalidateQueries({ queryKey: keys.boqs(boq.projectId) })]),
    onError: () => {},
  });
  // F09: save version (approval off), submit for review / save the approved version (on), confirm, reopen.
  const [dialog, setDialog] = useState<SaveMode | "submit" | "reopen" | "share" | "details" | null>(null);
  // QA BUG-022: whoever may edit the BoQ renames it and changes its description (not while archived: it is read-only).
  const canRename = can("editBoqs") && !boq.archived;
  const revisions = useRevisions(boq.id);
  const lastSaved = boq.latestIssuedRevisionId && boq.latestIssuedRevisionId !== revision.id ? revisions.data?.find((r) => r.id === boq.latestIssuedRevisionId)?.label : undefined;

  const blocked = saveBlockedReason(boq);
  const error = generate.error ?? cancel.error ?? archive.error;
  const stage = progress.data?.stage;
  // F05 §3: answers wait for a regenerate; the count comes from the current run's questions.
  const answersPending = revision.pendingChanges.includes("decisions");
  const questions = useQuestions(answersPending ? revision.currentRun?.id : undefined);
  const notApplied = answersPending ? counts(questions.data ?? []).notApplied : 0;
  // review C-17: the banner names who answered (a cleared answer has no author left to name)
  const answeredBy = answersPending ? [...new Set((questions.data ?? []).filter((q) => q.answeredAfterRun).flatMap((q) => (q.decision?.decidedBy?.name ? [q.decision.decidedBy.name] : [])))] : [];
  // Review C-08: the line edits and manual lines the run doesn't have, counted from the run's lines (the same cached
  // query as the sheet's; not for a server-grouped BoQ, which never loads every line: then they are named, not counted).
  const editsChanged = revision.pendingChanges.includes("adjustments");
  const countable = editsChanged && (revision.currentRun?.stats?.lines ?? 0) <= SERVER_GROUPED_ABOVE;
  const runLines = useLines(countable ? revision.currentRun?.id : undefined);
  const overrides = useOverrides(boq.id);
  const manualItems = useManualItems(boq.id);
  const pendingEdits = countable && runLines.data && overrides.data && manualItems.data ? notAppliedEdits(runLines.data, overrides.data, manualItems.data) : null;
  const otherPending = revision.pendingChanges.filter((k) => k !== "decisions" && k !== "adjustments");
  // P55: one primary, on the BoQ's next step; every other action is secondary.
  const { blocking } = useOpenQuestions(revision.currentRun?.id);
  const next = nextStep(boq, state, can, blocking);
  const variant = (step: NextStep) => (next === step ? "default" : "outline");
  // The command palette's actions in a BoQ (review C-09): generate, and the questions.
  const router = useRouter();
  useRegisterCommands("boq-header", [
    ...(!viewed && can("editBoqs") && state.kind !== "active" && state.kind !== "failed"
      ? [{ id: "generate", label: state.kind === "none" ? t("actions.generate") : t("actions.regenerate"), run: () => generate.mutate() }]
      : []),
    ...(!viewed && state.kind === "failed" && can("editBoqs") ? [{ id: "retry", label: t("actions.retry"), run: () => generate.mutate() }] : []),
    { id: "questions", label: t("palette.goQuestions"), run: () => router.push(`${base}?tab=questions`) },
  ]);
  const saveStep = can("submit") ? "submit" : "save";
  // The header's actions in their usual order; the primary is moved to the front when rendered.
  const actions: { key: string; step: NextStep; node: React.ReactNode }[] = [];
  if (state.kind === "active" && activeJobId && can("editBoqs"))
    actions.push({
      key: "cancel",
      step: null,
      node: (
        <Button ref={runButton} variant="outline" onClick={() => cancel.mutate()} disabled={cancel.isPending} data-testid="cancel-run">
          {t("actions.cancel")}
        </Button>
      ),
    });
  if (state.kind === "failed" && can("editBoqs"))
    actions.push({
      key: "retry",
      step: "retry",
      node: (
        <Button ref={runButton} variant={variant("retry")} onClick={() => generate.mutate()} disabled={generate.isPending} data-testid="retry-run">
          {t("actions.retry")}
        </Button>
      ),
    });
  if (state.kind !== "active" && state.kind !== "failed" && can("editBoqs"))
    actions.push({
      key: "generate",
      step: "generate",
      node: (
        <Button ref={runButton} variant={variant("generate")} onClick={() => generate.mutate()} disabled={generate.isPending} data-testid="generate">
          {state.kind === "none" ? t("actions.generate") : t("actions.regenerate")}
        </Button>
      ),
    });
  if (next === "answer")
    actions.push({
      key: "answer",
      step: "answer",
      node: (
        <Link href={`${base}?tab=questions`} className={buttonVariants()} data-testid="answer-questions">
          {t("actions.answerQuestions", { n: blocking })}
        </Link>
      ),
    });
  if (can("saveVersion") || can("submit"))
    actions.push({
      key: "save",
      step: saveStep,
      node: (
        // The reason is the button's hint at every level: beside a primary it would crowd the header's actions (D318).
        <Button
          variant={variant(saveStep)}
          onClick={() => setDialog(saveStep)}
          disabled={blocked !== null}
          reason={blocked === "pending" ? t("actions.saveBlockedPending") : blocked === "noRun" ? t("actions.saveBlockedNoRun") : null}
          reasonAs="hint"
          data-testid={saveStep === "submit" ? "submit-for-review" : "save-version"}
        >
          {saveStep === "submit" ? t("actions.submit") : t("actions.saveVersion")}
        </Button>
      ),
    });
  if (can("saveApproved"))
    actions.push({
      key: "saveApproved",
      step: "saveApproved",
      node: (
        <Button variant={variant("saveApproved")} onClick={() => setDialog("saveApproved")} data-testid="save-approved">
          {t("actions.saveApproved")}
        </Button>
      ),
    });
  if (boq.status === "confirmed" && can("reopen"))
    actions.push({
      key: "reopen",
      step: null,
      node: (
        <Button variant="outline" onClick={() => setDialog("reopen")} data-testid="reopen-boq">
          {t("actions.reopen")}
        </Button>
      ),
    });
  // `share` is false on an archived BoQ: the API decides (review A-39).
  if (can("share"))
    actions.push({
      key: "share",
      step: "share",
      node: (
        <Button variant={variant("share")} onClick={() => setDialog("share")} data-testid="share-boq">
          {t("actions.share")}
        </Button>
      ),
    });
  if (next === "confirm")
    actions.push({
      key: "confirm",
      step: "confirm",
      node: (
        <Button onClick={() => setDialog("confirm")} data-testid="confirm-boq">
          {t("actions.confirm")}
        </Button>
      ),
    });

  const actionNodes = viewed ? null : (
    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 xl:shrink-0">
      {/* The primary comes first in the markup too, so the focus order matches what is seen. */}
      {[...actions.filter((a) => a.step === next), ...actions.filter((a) => a.step !== next)].map((a) => (
        <Fragment key={a.key}>{a.node}</Fragment>
      ))}
      {(canArchive || canRename || (can("confirm") && next !== "confirm")) && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" aria-label={t("actions.more")} data-testid="boq-menu" />}>
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canRename && (
              <DropdownMenuItem onClick={() => setDialog("details")} data-testid="rename-boq">
                {t("actions.rename")}
              </DropdownMenuItem>
            )}
            {can("confirm") && next !== "confirm" && (
              <DropdownMenuItem onClick={() => setDialog("confirm")} data-testid="confirm-boq">
                {t("actions.confirm")}
              </DropdownMenuItem>
            )}
            {!canArchive ? null : boq.archived ? (
              <DropdownMenuItem onClick={() => archive.mutate(false)} data-testid="restore-boq">
                {t("actions.restore")}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => archive.mutate(true)} data-testid="archive-boq">
                {t("actions.archive")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-2" data-testid="boq-header" data-state={starting ? "active" : state.kind}>
      {/* One line when it fits (review C-01): name · state · the run's figures · actions. Nothing is drawn over anything
          else (QA BUG-034): the figures take the room that is left and wrap inside it; when even that is under 16rem the
          actions go to the next line. Notices follow only when there are any. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-title shrink-0" data-testid="boq-title">
          {boq.name}
        </h2>
        {viewed?.version ? (
          <StatusTag kind="quiet" className="shrink-0" data-testid="revision-status">
            {viewed.version.label} · {t("status.issued")}
          </StatusTag>
        ) : (
          <StatusTag kind="working" className="shrink-0" data-testid="revision-status">
            {revision.label} · {t(`status.${revision.status}`)}
            {lastSaved ? ` · ${t("versions.lastSaved", { label: lastSaved })}` : ""}
          </StatusTag>
        )}
        {boq.status === "confirmed" && <StatusTag kind="confirmed">{t("status.confirmed")}</StatusTag>}
        {boq.archived && <StatusTag kind="quiet">{t("status.archived")}</StatusTag>}
        <div aria-live="polite" className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 xl:flex-1 xl:basis-64" data-testid="run-state">
          {viewed?.run && <CurrentRunSummary run={viewed.run} base={base} relative={relative} figuresOnly />}
          {!viewed && state.kind === "none" && !starting && <p className="text-muted-foreground">{t("run.notGenerated")}</p>}
          {!viewed && (state.kind === "active" || starting) && (
            <DimensionRule progress={(progress.data?.pct ?? 0) / 100} label={stage && t.has(`run.stages.${stage}`) ? t(`run.stages.${stage}`) : t("run.waiting")} className="w-72 max-w-full" />
          )}
          {!viewed && (state.kind === "complete" || state.kind === "needs_input" || ((state.kind === "active" || state.kind === "failed") && state.current)) && (
            <CurrentRunSummary run={state.kind === "complete" || state.kind === "needs_input" ? state.current : state.current!} base={base} relative={relative} />
          )}
        </div>
        {actionNodes}
      </div>

      {boq.archived && (
        <p className="rounded-[var(--radius)] border border-border bg-muted px-3 py-2" role="status">
          {t("actions.archivedBanner")}
        </p>
      )}

      {!viewed && <div aria-live="polite" className="flex flex-col gap-2 empty:hidden" data-testid="run-notices">
        {state.kind === "failed" && (
          <div className="flex flex-col gap-1 border-l-2 border-[var(--status-error)] pl-3">
            <p role="alert" className="text-error" data-testid="run-error">
              {t("run.failed", { message: failure.kind === "formula" ? t(`run.formula.${failure.where}`, failure.values) : failure.kind === "code" ? t(`run.errors.${failure.code}`) : failure.message })}
            </p>
            {failure.kind === "formula" && failure.where !== "unknown" && (
              <Link href={`${base}?tab=setup`} className="self-start text-link hover:underline" data-testid="run-error-open">
                {t(`run.formula.${failure.where === "scope" ? "openScope" : "openRuleSet"}`)}
              </Link>
            )}
            {state.current && <p className="text-muted-foreground">{t("run.lastGood")}</p>}
          </div>
        )}
        {revision.currentRun && revision.status !== "issued" && (
          <PendingBanner
            edits={pendingEdits}
            answers={notApplied}
            answeredBy={answeredBy}
            inputs={otherPending}
            editsChanged={editsChanged}
            canApply={can("editBoqs") && state.kind !== "active" && !boq.archived}
            applying={generate.isPending}
            onApply={() => generate.mutate()}
            saveWaits={blocked === "pending" && (can("saveVersion") || can("submit"))}
          />
        )}
        <ReviewStrip boq={boq} base={base} compact />
        <NewModelVersions boq={boq} base={base} />
        <NewPresetVersions boq={boq} />
        {error ? (
          <p role="alert" className="text-error">
            {message(error)}
          </p>
        ) : null}
      </div>}
      {(dialog === "save" || dialog === "saveApproved" || dialog === "confirm") && (
        <SaveVersionDialog boq={boq} mode={dialog} open onOpenChange={(v) => !v && setDialog(null)} base={base} approval={approval} />
      )}
      {dialog === "submit" && <SubmitDialog boq={boq} open onOpenChange={(v) => !v && setDialog(null)} base={base} />}
      {dialog === "details" && <BoqDetailsDialog boq={boq} open onOpenChange={(v) => !v && setDialog(null)} />}
      {dialog === "reopen" && <ReopenBoqDialog boq={boq} open onOpenChange={(v) => !v && setDialog(null)} />}
      {dialog === "share" && <ShareDialog boq={boq} open onOpenChange={(v) => !v && setDialog(null)} />}
    </div>
  );
}

/** `figuresOnly`: the line count and when, without the run's open questions (a run shown read-only, QA BUG-078). */
function CurrentRunSummary({ run, base, relative, figuresOnly = false }: { run: Run; base: string; relative: (iso: string) => string; figuresOnly?: boolean }) {
  const t = useTranslations("boqs.run");
  const stats = run.stats;
  const questions = useQuestions(figuresOnly ? undefined : run.id);
  // review C-20: one line — complete or not, then what is left to look at
  const status = statusLine(run, questions.data ? counts(questions.data) : undefined);
  const lines = stats?.lines ?? 0;
  const when = relative(run.finishedAt ?? run.createdAt);
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-baseline gap-x-4 gap-y-1" data-testid="current-run" data-status={run.status} data-run={run.id}>
      {/* "generated …" gives way first, in full on hover; the line count never does (G-041): the summary can't get
          narrower than its count, and what doesn't fit beside it wraps to the next line (QA BUG-034). */}
      <Tooltip content={t("summary", { lines, when })}>
        <span className="flex max-w-full items-baseline gap-x-1 tabular-nums" data-testid="run-summary">
          <span className="shrink-0 whitespace-nowrap" data-testid="run-line-count">
            {t("lineCount", { lines })}
          </span>
          <span className="min-w-0 truncate" data-testid="run-generated">
            {t("generatedWhen", { when })}
          </span>
        </span>
      </Tooltip>
      {figuresOnly ? null : status.complete ? (
        <span className="label-caps shrink-0" data-testid="run-complete">
          <Check aria-hidden className="mr-1 inline size-3" />
          {t("status.complete")}
        </span>
      ) : (
        // A figure cut to the room left reads in full in a tooltip, not a native title (C-52: under 20 of those).
        <Tooltip content={t("needsInput", { count: status.blocking })}>
          <Link href={`${base}?tab=questions`} className="max-w-full truncate text-link hover:underline" data-testid="needs-input">
            {t("needsInput", { count: status.blocking })}
          </Link>
        </Tooltip>
      )}
      {!figuresOnly && status.toConfirm > 0 && (
        <Tooltip content={t("toConfirm", { count: status.toConfirm })}>
          <span className="max-w-full truncate tabular-nums text-muted-foreground" data-testid="run-to-confirm">
            {t("toConfirm", { count: status.toConfirm })}
          </span>
        </Tooltip>
      )}
      {!figuresOnly && status.optional > 0 && (
        <Tooltip content={t("optional", { count: status.optional, models: status.aboutModels })}>
          <Link href={`${base}?tab=questions`} className="max-w-full truncate text-link hover:underline" data-testid="models-to-check" data-optional={status.optional} data-models={status.aboutModels}>
            {t("optional", { count: status.optional, models: status.aboutModels })}
          </Link>
        </Tooltip>
      )}
    </div>
  );
}
