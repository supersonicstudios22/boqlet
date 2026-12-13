"use client";

import { Textarea } from "@/components/ui/textarea";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Ellipsis, Eraser, History, Pencil } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { api } from "@/api/client";
import { useDecisionHistory, useDecisions, useTerms, type Answer, type Decision } from "@/api/hooks/decisions";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState, Panel } from "@/components/ui/panel";
import { PageActions } from "@/components/shell/page-chrome";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusTag } from "@/components/ui/status-tag";
import { VirtualRows } from "@/components/virtual-rows";
import { cn } from "@/lib/utils";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { AnswerControl } from "@/features/questions/answer-control";
import { useAnswerFlow } from "@/features/questions/answer-flow";
import { decisionMessage, describeAnswer } from "@/features/questions/model";
import { useEngineMessage } from "@/i18n/engine-message";
import { PromoteDialog } from "@/features/questions/promote-dialog";
import { ProposeDialog } from "@/features/questions/propose-dialog";
import { LIMITS } from "@/lib/limits";
import { firmActions } from "./decision-actions";
import { rawNameOf, useFirmNames } from "./firm-names";
import { libraryHref } from "@/features/library/links";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { safeFileName } from "@/lib/file-name";

/**
 * S13 Decisions, on screen "Answers" (F05 §7, DEC-414): every answer of the project, who gave it and when, whether the
 * latest runs used it; edit, clear, "Use in all projects…" (promote, library editors), "Suggest for the firm…"
 * (propose) and the CSV export. A name answer whose term is in none of the project's dictionaries any more is marked
 * (F05 edge cases); one can open the firm's Names on its raw name to make a new meaning (DEC-418).
 */
/**
 * Kind · question · answer · decided · note · used · actions. Every track's size is fixed or a share of the width, never
 * `auto` (G-049): the header and each row are separate grids (C-57's virtual rows), so a track sized by its content
 * gave them different columns. From `xl` the actions are the last column, their buttons wrapping inside it; below, they
 * take a line of their own under the row.
 */
const DECISION_GRID =
  "grid grid-cols-[7rem_minmax(0,1.6fr)_minmax(0,1fr)_9rem_minmax(0,1fr)_4rem] xl:grid-cols-[8rem_minmax(0,1.6fr)_minmax(0,1fr)_10rem_minmax(0,1fr)_4rem_7.5rem] items-start gap-x-3 gap-y-1 px-1";
const ACTIONS_CELL = "col-span-full flex flex-wrap items-center justify-end gap-0.5 xl:col-span-1";

export function DecisionsTable() {
  const t = useTranslations("questions.decisions");
  const tq = useTranslations("questions");
  const more = useTranslations("boqs.actions")("more");
  const format = useFormatter();
  const message = useErrorMessage();
  const { org, can: orgCan } = useOrg();
  const { project, can } = useProjectScope();
  const decisions = useDecisions(project.id);
  const terms = useTerms(org.id, project.id);
  const flow = useAnswerFlow(project.id);
  const firmNames = useFirmNames(org.id);
  const canOpenLibrary = orgCan("viewLibrary");
  const locale = useLocale();
  // review C-18: the question as the Questions tab writes it, not its id or the engine's English
  const sentence = useEngineMessage();
  const [kind, setKind] = useState("");
  const [editing, setEditing] = useState<Decision | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [proposing, setProposing] = useState<Decision | null>(null);
  const [history, setHistory] = useState<Decision | null>(null);
  const [exportError, setExportError] = useState<unknown>(null);
  const byId = useMemo(() => new Map((terms.data ?? []).map((x) => [x.id, x])), [terms.data]);
  const answerText = (type: Decision["answerType"]) => (answer: Answer) => {
    const shown = describeAnswer(answer, type, { terms: byId, locale });
    return "text" in shown ? shown.text : tq(`special.${shown.special}`);
  };
  const canAnswer = can("answerQuestions");
  const list = decisions.data ?? [];
  const kinds = [...new Set(list.map((d) => d.kind))];
  const shown = list.filter((d) => !kind || d.kind === kind);

  async function exportCsv() {
    setExportError(null);
    try {
      const { data } = await api.GET("/projects/{projectId}/decisions.csv", { params: { path: { projectId: project.id } }, parseAs: "blob" });
      const url = URL.createObjectURL(data as Blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `decisions-${safeFileName(project.code ?? project.name)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(e);
    }
  }

  if (decisions.isError) return <InlineError error={decisions.error} onRetry={() => decisions.refetch()} />;
  if (!decisions.data) return <LoadingLines />;

  return (
    <section className="flex flex-col gap-3" data-testid="decisions-page">
      {/* P64: the page's title is the project's section in the top bar; the CSV export is in its ⋯ (plan §6). */}
      <PageActions>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={more} data-testid="decisions-menu" />}>
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={exportCsv} disabled={list.length === 0} data-testid="decisions-export">
              <Download aria-hidden />
              {t("export")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PageActions>
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>
      {list.length > 0 && (
        // The filter is the list's, not an action: one toolbar row over it.
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">{tq("filters.kind")}</span>
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value)} data-testid="decisions-kind">
              <option value="">{tq("filters.allKinds")}</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {tq.has(`kinds.${k}`) ? tq(`kinds.${k}`) : k}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
      )}
      {(flow.error || exportError !== null) && (
        <p role="alert" className="text-error">
          {flow.error ?? message(exportError)}
        </p>
      )}
      {list.length === 0 ? (
        <Panel flush>
          <EmptyState data-testid="decisions-empty">{t("empty")}</EmptyState>
        </Panel>
      ) : (
        // Review C-57: a virtual list as tall as the window, with a sticky header.
        <VirtualRows
          testId="decisions-table"
          items={shown}
          rowKey={(d) => d.id}
          estimate={56}
          header={
            <div className={cn(DECISION_GRID, "label-caps py-1 text-muted-foreground")}>
              <span role="columnheader">{t("kind")}</span>
              <span role="columnheader">{t("question")}</span>
              <span role="columnheader">{t("answer")}</span>
              <span role="columnheader">{t("decided")}</span>
              <span role="columnheader">{t("note")}</span>
              <span role="columnheader">{t("used")}</span>
              <span role="columnheader" className={ACTIONS_CELL}><span className="sr-only">{t("actions")}</span></span>
            </div>
          }
          renderRow={(d) => {
              const shownAnswer = describeAnswer(d.answer, d.answerType, { terms: byId, locale });
              const termGone = d.kind === "unknown_name" && typeof d.answer === "string" && terms.isSuccess && !byId.has(d.answer);
              // review D-24: anyone who answers here may propose an answer for the firm; a library editor promotes a name
              // directly, unless the org asks for a second person on library changes: then it is proposed too (QA BUG-023)
              const { promote: promotable, propose: proposable } = firmActions(d, { canAnswer, canPromote: orgCan("promoteDecisions"), libraryApproval: org.settings?.libraryApproval === true });
              const others = d.otherAnswers ?? [];
              const raw = rawNameOf(d);
              const newMeaning = raw && firmNames && canOpenLibrary && typeof d.answer === "string" ? libraryHref(org.slug, "dictionary", firmNames.id, { name: raw }) : undefined;
              return (
                <div className={cn(DECISION_GRID, "border-b border-border py-1.5")} data-testid="decision-row" data-question-id={d.questionId}>
                  <span role="cell" className="break-words">{tq.has(`kinds.${d.kind}`) ? tq(`kinds.${d.kind}`) : d.kind}</span>
                  <span role="cell" className="max-w-md break-words" data-testid="decision-question">
                    {sentence(decisionMessage(d)).text}
                  </span>
                  <span role="cell" className="break-words">
                    <span data-testid="decision-answer">{"text" in shownAnswer ? shownAnswer.text : tq(`special.${shownAnswer.special}`)}</span>
                    {termGone && (
                      <StatusTag kind="error" className="ml-2" data-testid="term-gone">
                        {t("termGone")}
                      </StatusTag>
                    )}
                    {d.promotedToPresetVersionId && <StatusTag kind="quiet" className="ml-2">{t("promoted")}</StatusTag>}
                    {d.proposal && !d.promotedToPresetVersionId && (
                      <StatusTag kind={d.proposal.status === "declined" ? "quiet" : "working"} className="ml-2" data-testid="decision-proposal">
                        {t(`proposal.${d.proposal.status}`)}
                      </StatusTag>
                    )}
                    {others.length > 0 && (
                      <>
                        <StatusTag kind="attention" className="ml-2" data-testid="decision-differs">
                          {t("differs", { count: others.length })}
                        </StatusTag>
                        <span className="block text-muted-foreground" data-testid="decision-other-answers">
                          {tq("elsewhere.differs", { list: others.map((o) => tq("elsewhere.item", { answer: answerText(d.answerType)(o.answer as Answer), project: o.projectName ?? tq("elsewhere.anotherProject") })).join("; ") })}
                        </span>
                      </>
                    )}
                    {d.firmAnswer && JSON.stringify(d.firmAnswer.answer) !== JSON.stringify(d.answer) && (
                      <span className="block text-muted-foreground" data-testid="decision-firm-differs">
                        {t("firmDiffers", { answer: answerText(d.answerType)(d.firmAnswer.answer as Answer) })}
                      </span>
                    )}
                  </span>
                  {/* G-049: wraps in its column (name, then date) instead of running over the note */}
                  <span role="cell" className="break-words text-muted-foreground" data-testid="decision-decided">
                    {t("decidedBy", { name: d.decidedBy?.name ?? "", when: format.dateTime(new Date(d.decidedAt), { dateStyle: "medium", timeStyle: "short" }) })}
                  </span>
                  <span role="cell" className="max-w-xs break-words text-muted-foreground">{d.note ?? ""}</span>
                  <span role="cell" data-testid="decision-used">{d.usedByLatestRuns ? t("yes") : t("no")}</span>
                  <span role="cell" className={ACTIONS_CELL}>
                    {/*
                      P69: the frequent actions as icon buttons with their names as tooltips (four text buttons wrapped
                      into a stack in the 13rem column); promote and propose, rarer and longer, in a ⋯ menu,
                      with the link to a new meaning in the firm's Names (DEC-418).
                      Review D-25: History shows the answers this one replaced, and who gave them.
                    */}
                    <IconButton label={t("history.open")} icon={<History aria-hidden />} onClick={() => setHistory(d)} data-testid="decision-history" />
                    {canAnswer && (
                      <>
                        <IconButton label={t("edit")} icon={<Pencil aria-hidden />} onClick={() => setEditing(d)} data-testid="decision-edit" />
                        <IconButton label={tq("clear")} icon={<Eraser aria-hidden />} disabled={flow.busy} loading={flow.clearing(d.questionId)} onClick={() => flow.remove(d)} data-testid="decision-clear" />
                      </>
                    )}
                    {(promotable || proposable || newMeaning) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("more")} data-testid="decision-more" />}>
                          <Ellipsis aria-hidden />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {promotable && (
                            <DropdownMenuItem onClick={() => setPromoting(d.id)} data-testid="decision-promote">
                              {t("promote")}
                            </DropdownMenuItem>
                          )}
                          {proposable && (
                            <DropdownMenuItem onClick={() => setProposing(d)} data-testid="decision-propose">
                              {t("propose")}
                            </DropdownMenuItem>
                          )}
                          {newMeaning && (
                            <DropdownMenuItem render={<Link href={newMeaning} />} data-testid="decision-new-meaning">
                              {t("newMeaning")}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </span>
                </div>
              )
          }}
        />
      )}
      {editing && <EditDialog decision={editing} terms={terms.data ?? []} busy={flow.busy} onSave={(answer, note) => flow.submit({ decisions: [{ questionId: editing.questionId, kind: editing.kind, answer, ...(note ? { note } : {}) }] }, () => setEditing(null), [editing])} onClose={() => setEditing(null)} />}
      {history && <HistoryDialog projectId={project.id} decision={history} answerText={answerText(history.answerType)} onClose={() => setHistory(null)} />}
      {proposing && <ProposeDialog projectId={project.id} decision={proposing} onClose={() => setProposing(null)} />}
      {promoting && <PromoteDialog orgId={org.id} projectId={project.id} decisionIds={[promoting]} open onOpenChange={(open) => !open && setPromoting(null)} />}
      {flow.dialog}
    </section>
  );
}

/** Review D-25 (LEAD-006): every answer given to the question here, newest first, with who replaced or cleared it. */
function HistoryDialog({ projectId, decision, answerText, onClose }: { projectId: string; decision: Decision; answerText: (answer: Answer) => string; onClose: () => void }) {
  const t = useTranslations("questions.decisions");
  const format = useFormatter();
  const rows = useDecisionHistory(projectId, decision.questionId);
  const when = (at: string) => format.dateTime(new Date(at), { dateStyle: "medium", timeStyle: "short" });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="decision-history-dialog">
        <DialogHeader>
          <DialogTitle>{t("history.title")}</DialogTitle>
          <DialogDescription>{decision.summary ?? decision.questionId}</DialogDescription>
        </DialogHeader>
        {rows.isError ? (
          <InlineError error={rows.error} onRetry={() => rows.refetch()} />
        ) : !rows.data ? (
          <LoadingLines />
        ) : (
          <ol className="flex flex-col gap-2" data-testid="decision-history-rows">
            {rows.data.map((r) => (
              <li key={r.id} className="flex flex-col border-b border-border pb-2" data-testid="decision-history-row" data-current={r.supersededAt ? "false" : "true"}>
                <span>
                  <span className="font-medium">{answerText(r.answer as Answer)}</span>
                  {!r.supersededAt && <StatusTag kind="quiet" className="ml-2">{t("history.current")}</StatusTag>}
                  {r.promotedToPresetVersionId && <StatusTag kind="quiet" className="ml-2">{t("promoted")}</StatusTag>}
                </span>
                <span className="text-muted-foreground">{t("decidedBy", { name: r.decidedBy?.name ?? "", when: when(r.decidedAt) })}</span>
                {r.note && <span className="text-muted-foreground">{r.note}</span>}
                {r.supersededAt && (
                  <span className="text-muted-foreground">
                    {t(r.cleared ? "history.cleared" : "history.replaced", { name: r.supersededBy?.name ?? "", when: when(r.supersededAt) })}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("history.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({ decision, terms, busy, onSave, onClose }: { decision: Decision; terms: Parameters<typeof AnswerControl>[0]["context"]["terms"]; busy: boolean; onSave: (answer: Answer, note: string) => void; onClose: () => void }) {
  const t = useTranslations("questions.decisions");
  const [value, setValue] = useState<Answer | undefined>(decision.answer);
  const [note, setNote] = useState(decision.note ?? "");
  // Without the question's control (it was never asked by a run here), the answer is typed.
  const type = decision.answerType ?? (decision.kind === "unknown_name" ? { kind: "term" as const } : { kind: "rule" as const });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="decision-edit-dialog">
        <DialogHeader>
          <DialogTitle>{t("editTitle")}</DialogTitle>
          <DialogDescription>{decision.summary ?? decision.questionId}</DialogDescription>
        </DialogHeader>
        <AnswerControl type={type} value={value} context={{ terms }} label={t("answer")} testId="decision-edit-answer" onChange={(v) => setValue(v)} />
        <label className="flex flex-col gap-1">
          <span className="label-caps text-muted-foreground">{t("note")}</span>
          <Textarea value={note} maxLength={LIMITS.text} onChange={(e) => setNote(e.target.value)} rows={2} className="rounded-[var(--radius)] border border-input bg-control px-2 py-1 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button disabled={value === undefined} loading={busy} onClick={() => value !== undefined && onSave(value, note.trim())} data-testid="decision-save">
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
