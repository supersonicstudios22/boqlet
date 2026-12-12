"use client";

import { Textarea } from "@/components/ui/textarea";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useBoqFormat } from "@/i18n/boq-format";
import type { Boq, Run } from "@/api/hooks/boqs";
import { useManualItems, useOverrides, type LineOverride } from "@/api/hooks/edits";
import { useLines } from "@/api/hooks/sheet";
import { useReviewComment } from "@/api/hooks/versions";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeading } from "@/components/ui/panel";
import { ChangesTab } from "@/features/changes/changes-tab";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { LIMITS } from "@/lib/limits";
import { useSubmitOnce } from "@/lib/submit-once";

/**
 * The review screen (F09 §4), under the header's review strip (the actions): the comments (overall or on a line), what the version
 * carries (open questions, line edits with their reasons, manual lines, warnings), then the change
 * report against the last saved version, as the reviewer reads it first.
 */
export function ReviewTab({ boq, runs, base }: { boq: Boq; runs: Run[] | undefined; base: string }) {
  const t = useTranslations("boqs.review");
  const boqFormat = useBoqFormat();
  const relative = useRelativeTime();
  const message = useErrorMessage();
  const revision = boq.currentRevision;
  const run = revision.currentRun;
  const lines = useLines(run?.id);
  const overrides = useOverrides(boq.id);
  const manual = useManualItems(boq.id);
  const comment = useReviewComment(revision.id, boq.id, boq.projectId);
  // A double click is one comment: the button's `disabled` comes a render later (QA BUG-090).
  const once = useSubmitOnce();
  const [text, setText] = useState("");
  const [lineKey, setLineKey] = useState("");
  const describe = useMemo(() => new Map((lines.data ?? []).map((l) => [l.key, l.description])), [lines.data]);
  const comments = revision.reviewComments ?? [];
  const edited = overrides.data ?? [];

  return (
    // P64: the summary as one muted line, then comments, edits and the changes as panels.
    <div className="flex flex-col gap-3" data-testid="review-tab">
      <p className="max-w-prose text-muted-foreground" data-testid="review-summary">
        {t("summary", { questions: run?.stats?.blockingQuestions ?? 0, edits: edited.length, manual: manual.data?.length ?? 0, warnings: run?.stats?.warnings ?? 0 })}
      </p>

      <Panel title={t("comments")} bodyClassName="flex flex-col gap-3" data-testid="review-comments">
        {comments.length === 0 && <p className="text-muted-foreground">{t("noComments")}</p>}
        <ul className="flex flex-col gap-2">
          {comments.map((c) => (
            <li key={c.id} className="flex flex-col pl-3 shadow-[inset_2px_0_0_var(--border-strong)]" data-testid="review-comment" data-line={c.lineKey ?? ""} data-outcome={c.outcome ?? ""}>
              <span className="text-muted-foreground">
                {c.by.name} · {relative(c.at)}
                {c.outcome ? ` · ${t(`outcome.${c.outcome}`)}` : ""}
                {c.lineKey ? ` · ${describe.get(c.lineKey) ?? c.lineKey}` : ""}
              </span>
              {c.text && <span>{c.text}</span>}
            </li>
          ))}
        </ul>
        {revision.permissions.comment && (
          <form
            className="flex max-w-2xl flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim() || !once.begin()) return;
              comment.mutate({ text: text.trim(), ...(lineKey ? { lineKey } : {}) }, { onSuccess: () => setText(""), onSettled: once.end });
            }}
          >
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">{t("line")}</span>
              <NativeSelect value={lineKey} onChange={(e) => setLineKey(e.target.value)} data-testid="review-comment-line">
                <option value="">{t("overall")}</option>
                {(lines.data ?? []).map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.description}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <Textarea
              aria-label={t("addComment")}
              maxLength={LIMITS.text}
              placeholder={t("addComment")}
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="rounded-[var(--radius)] border border-input bg-control px-2 py-1 text-ui outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="review-comment-text"
            />
            {/* Secondary: the screen's one primary is the review's next step (P55, C-53; QA BUG-104). */}
            <Button type="submit" variant="outline" className="self-start" disabled={!text.trim()} loading={comment.isPending} reason={!text.trim() && t("commentNeeded")} data-testid="review-comment-post">
              {t("post")}
            </Button>
            {comment.error ? (
              <p role="alert" className="text-error">
                {message(comment.error)}
              </p>
            ) : null}
          </form>
        )}
      </Panel>

      <Panel title={t("edits")} data-testid="review-edits">
        {edited.length === 0 ? (
          <p className="text-muted-foreground">{t("noEdits")}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {edited.map((o) => (
              <EditEntry
                key={o.lineKey}
                edit={o}
                description={describe.get(o.lineKey) ?? o.lineKey}
                quantity={o.quantity !== undefined && o.quantity !== null ? boqFormat.quantity(o.quantity) : null}
                when={relative(o.createdAt)}
              />
            ))}
          </ul>
        )}
      </Panel>

      <section className="flex flex-col gap-2" aria-labelledby="review-changes-heading">
        <PanelHeading id="review-changes-heading" className="border border-border bg-panel">
          {t("changes")}
        </PanelHeading>
        <ChangesTab boq={boq} runs={runs} base={base} />
      </section>
    </div>
  );
}

/** One line edit as the reviewer reads it (F09 §4, review C-13): the line, the new quantity, the reason, who edited it and when. */
export function EditEntry({ edit, description, quantity, when }: { edit: LineOverride; description: string; quantity: string | null; when: string }) {
  const t = useTranslations("boqs.review");
  return (
    <li data-testid="review-edit" data-line={edit.lineKey}>
      {description}
      {quantity !== null ? ` → ${quantity}` : ""}
      {edit.reason ? <span className="text-muted-foreground"> · {edit.reason}</span> : null}
      <span className="text-muted-foreground" data-testid="review-edit-by">
        {" · "}
        {t("editedBy", { name: edit.createdBy?.name ?? "none", when })}
      </span>
    </li>
  );
}
