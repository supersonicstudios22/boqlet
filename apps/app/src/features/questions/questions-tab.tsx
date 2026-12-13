"use client";

import { Tooltip } from "@/components/ui/tooltip";
import { HelpLink } from "@/features/help/support";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Ellipsis } from "lucide-react";
import { useBoqFormat } from "@/i18n/boq-format";
import { useGenerate, usePresetCatalogue, useUpdateInputs, type Boq } from "@/api/hooks/boqs";
import { useProject } from "@/api/hooks/projects";
import { missingSeeds, SeedHint } from "@/features/library/seed-hint";
import { useQuestions, type Answer, type Question } from "@/api/hooks/decisions";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState, Panel, PanelHeading } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { useOrg } from "@/features/orgs/org-context";
import { showIn3dHref } from "@/features/viewer/viewer-tab";
import { useEngineMessage, type EngineMessage, type RenderedMessage } from "@/i18n/engine-message";
import { useUnit } from "@/i18n/units";
import { cn } from "@/lib/utils";
import { AnswerControl, type AnswerContext, type DescribeOption } from "./answer-control";
import { useAnswerFlow } from "./answer-flow";
import { affectsShown, counts, describeAnswer, elementCount, filterQuestions, groupAlike, groupByModel, initialValue, kindsOf, NOT_RELEVANT, selectable, splitByEffect, termPath, type AnswerState } from "./model";
import { AnswersElsewhere } from "./elsewhere";
import { elementKindName, withElementKinds } from "./element-kind";
import { optionText, questionLead, type LeadHelpers } from "./lead";
import { NameProposalsControl } from "./name-proposals";
import { PromoteDialog } from "./promote-dialog";
import { useAnswerContext } from "./use-answer-context";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { promotesDirectly } from "@/features/decisions/decision-actions";

/**
 * S12b Questions (F05 §1–6): the current run's questions joined with the project's decisions,
 * answered one at a time or many at once (one kind and one control), dismissed, promoted. Answers
 * apply on the next run: the toolbar and the header say how many wait (F05 §3). `?question=<id>` opens
 * the tab on one question ("How it is calculated" links a firm's settings answer here, review G-012).
 */
export function QuestionsTab({ boq }: { boq: Boq }) {
  const t = useTranslations("questions");
  const message = useErrorMessage();
  const { org, can: orgCan } = useOrg();
  const revision = boq.currentRevision;
  const run = revision.currentRun;
  const questions = useQuestions(run?.id);
  const context = useAnswerContext(org.id, boq.projectId, run);
  const flow = useAnswerFlow(boq.projectId);
  const generate = useGenerate(revision.id, boq.id, run?.id);
  // Review E-36: on name questions, the language seeds the BoQ's dictionaries leave out.
  const catalogue = usePresetCatalogue(org.id, boq.projectId);
  const projectLocale = useProject(boq.projectId).data?.locale;
  const updateInputs = useUpdateInputs(revision.id, boq.id);
  const canAnswer = revision.permissions.answerQuestions === true;
  // Not while library changes need a second person: the answer is proposed, from the Decisions page (QA BUG-023).
  const canPromote = promotesDirectly(orgCan("promoteDecisions"), org);

  const [kind, setKind] = useState("");
  // review C-19: a federated run's questions by model
  const [model, setModel] = useState("");
  const [byModel, setByModel] = useState(false);
  const models = run?.models ?? [];
  const federated = models.length > 1;
  const modelName = (id: string) => {
    if (id === "several") return t("filters.severalModels");
    if (id === "none") return t("filters.noModel");
    const m = models.find((x) => x.id === id);
    return m ? `${m.discipline} · ${m.fileName}` : id;
  };
  const [state, setState] = useState<AnswerState>("unanswered");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [toDictionary, setToDictionary] = useState(true);
  const [promoting, setPromoting] = useState<string[] | null>(null);

  const focus = useSearchParams().get("question");
  const boqHref = `/${org.slug}/projects/${boq.projectId}/boqs/${boq.id}`;
  const say = useQuestionText();
  const list = useMemo(() => questions.data ?? [], [questions.data]);
  const shown = useMemo(() => filterQuestions(list, { state, focus, ...(kind ? { kind } : {}), ...(model ? { model } : {}) }), [list, state, focus, kind, model]);
  // review C-15: questions whose answer changes nothing come last, collapsed ("For information")
  const groups = useMemo(() => splitByEffect(shown), [shown]);
  const selection = useMemo(() => list.filter((q) => selected.has(q.id)), [list, selected]);
  const n = counts(list);
  // The opened question, brought into view once its row is there.
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || scrolledTo.current === focus || !questions.data) return;
    const row = document.querySelector(`[data-testid="question-row"][data-question-id="${CSS.escape(focus)}"]`);
    if (!row) return;
    scrolledTo.current = focus;
    row.scrollIntoView({ block: "center" });
  }, [focus, questions.data]);

  if (!run)
    return (
      <Panel flush>
        <EmptyState>{t("noRun")}</EmptyState>
      </Panel>
    );
  if (questions.isError) return <InlineError error={questions.error} onRetry={() => questions.refetch()} />;
  if (!questions.data) return <LoadingLines />;

  const toggle = (q: Question) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(q.id)) next.delete(q.id);
      else next.add(q.id);
      return next;
    });
  const selectAllLike = () => {
    const like = selection[0] ?? shown.find((q) => !q.decision) ?? shown[0];
    if (like) setSelected(new Set(shown.filter((q) => selectable([like], q)).map((q) => q.id)));
  };
  const save = (qs: Question[], answer: Answer, done?: () => void) =>
    flow.submit({ decisions: qs.map((q) => ({ questionId: q.id, kind: q.kind, answer })), addToProjectDictionary: toDictionary }, done, qs.map((q) => q.decision));

  const row = (q: Question) => (
    <QuestionRow
      key={`${q.id}:${q.decision?.id ?? "open"}`}
      question={q}
      projectId={boq.projectId}
      context={context}
      canAnswer={canAnswer}
      checked={selected.has(q.id)}
      focused={q.id === focus}
      selectable={selectable(selection, q)}
      onToggle={() => toggle(q)}
      text={say(q)}
      showIn3d={q.guids?.length && boq.currentRevision.currentRun ? showIn3dHref(boqHref, { guids: q.guids, question: q.id }) : undefined}
      busy={flow.busy}
      answering={(answer) => flow.answering(q.id, answer)}
      clearing={flow.clearing(q.id)}
      onAnswer={(answer) => save([q], answer)}
      onClear={() => q.decision && flow.remove(q.decision)}
      onPromote={canPromote && q.kind === "unknown_name" && typeof q.decision?.answer === "string" ? () => setPromoting([q.decision!.id]) : undefined}
    />
  );
  // review E-08: alike open questions (one class, type and the same differences) as one group, answered at once
  const rows = (qs: readonly Question[]) =>
    groupAlike(qs).map((g) =>
      g.length === 1 ? (
        row(g[0]!)
      ) : (
        <AlikeGroup key={`alike:${g[0]!.id}`} questions={g} text={say(g[0]!)} open={g.some((q) => q.id === focus)} context={context} canAnswer={canAnswer} busy={flow.busy} answering={(answer) => flow.answering(g[0]!.id, answer)} onAnswerAll={(answer) => save(g, answer)}>
          {g.map(row)}
        </AlikeGroup>
      ),
    );
  const nameQuestions = list.some((q) => q.kind === "unknown_name");
  const promotable = selection.filter((q) => q.kind === "unknown_name" && typeof q.decision?.answer === "string");

  // P64: one toolbar row (the summary, the filters, "add to the project dictionary", Generate again on the right), then
  // the questions as a list panel; a selection's bulk bar takes the toolbar's place, not a row of its own.
  const filterLabel = "text-muted-foreground";
  // In the toolbar, and in the bulk bar while it takes the toolbar's place: a bulk answer to names honours it too.
  const dictionaryToggle = (
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={toDictionary} onChange={(e) => setToDictionary(e.target.checked)} data-testid="to-project-dictionary" />
      <span>{t("toProjectDictionary")}</span>
    </label>
  );
  return (
    <section className="flex flex-col gap-3" data-testid="questions-tab">
      {canAnswer && selection.length > 0 ? (
        <BulkBar
          selection={selection}
          context={context}
          busy={flow.busy}
          describe={say(selection[0]!).describe}
          answering={(answer) => !!selection[0] && flow.answering(selection[0].id, answer)}
          onApply={(answer) => save(selection, answer, () => setSelected(new Set()))}
          onClear={() => setSelected(new Set())}
          onPromote={canPromote && promotable.length === selection.length ? () => setPromoting(promotable.map((q) => q.decision!.id)) : undefined}
        >
          {nameQuestions && dictionaryToggle}
        </BulkBar>
      ) : (
        <div className="flex min-h-control flex-wrap items-center gap-x-4 gap-y-2" role="toolbar" aria-label={t("toolbar")} data-testid="questions-toolbar">
          <p className="font-medium text-foreground-strong" data-testid="questions-summary">
            {list.length ? t("summary", { unanswered: n.unanswered, blocking: n.blocking }) : run.status === "complete" ? t("complete") : t("none")}
          </p>
          <HelpLink section="questions" />
          {list.length > 0 && (
            <>
              <label className="flex items-center gap-2">
                <span className={filterLabel}>{t("filters.kind")}</span>
                <NativeSelect value={kind} onChange={(e) => setKind(e.target.value)} data-testid="questions-kind">
                  <option value="">{t("filters.allKinds")}</option>
                  {kindsOf(list).map((k) => (
                    <option key={k} value={k}>
                      {t.has(`kinds.${k}`) ? t(`kinds.${k}`) : k}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              {federated && (
                <>
                  <label className="flex items-center gap-2">
                    <span className={filterLabel}>{t("filters.model")}</span>
                    <NativeSelect value={model} onChange={(e) => setModel(e.target.value)} data-testid="questions-model">
                      <option value="">{t("filters.allModels")}</option>
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {modelName(m.id)}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={byModel} onChange={(e) => setByModel(e.target.checked)} data-testid="questions-by-model" />
                    <span>{t("filters.groupByModel")}</span>
                  </label>
                </>
              )}
              <label className="flex items-center gap-2">
                <span className={filterLabel}>{t("filters.show")}</span>
                <NativeSelect value={state} onChange={(e) => setState(e.target.value as AnswerState)} data-testid="questions-state">
                  <option value="unanswered">{t("filters.unanswered")}</option>
                  <option value="answered">{t("filters.answered")}</option>
                  <option value="all">{t("filters.all")}</option>
                </NativeSelect>
              </label>
            </>
          )}
          {canAnswer && nameQuestions && dictionaryToggle}
        </div>
      )}

      {nameQuestions && (
        <SeedHint
          seeds={missingSeeds(catalogue.list, revision.inputs.dictionaryVersionIds, catalogue.byVersion, projectLocale)}
          onAdd={revision.permissions.editBoqs ? (id) => updateInputs.mutate({ dictionaryVersionIds: [...revision.inputs.dictionaryVersionIds, id] }) : undefined}
          testId="questions-seed-hint"
        />
      )}

      {flow.error && (
        <p role="alert" className="text-error">
          {flow.error}
        </p>
      )}
      {generate.error ? (
        <p role="alert" className="text-error">
          {message(generate.error)}
        </p>
      ) : null}

      {shown.length === 0 ? (
        list.length > 0 ? (
          <Panel flush>
            <EmptyState>{t("nothingShown")}</EmptyState>
          </Panel>
        ) : (
          run.status === "complete" && (
            // plan §6: no questions means the BoQ is complete; say what comes next
            <Panel flush>
              <EmptyState
                data-testid="questions-complete"
                action={
                  <span className="flex flex-wrap gap-x-4">
                    <Link href={boqHref} className="text-link underline underline-offset-2">
                      {t("openSheet")}
                    </Link>
                    <Link href={`${boqHref}?tab=exports`} className="text-link underline underline-offset-2">
                      {t("openExports")}
                    </Link>
                  </span>
                }
              >
                {t("completeNext")}
              </EmptyState>
            </Panel>
          )
        )
      ) : (
        <Panel
          flush
          title={t("listHeading", { count: shown.length })}
          end={
            canAnswer && (
              <Button variant="ghost" size="sm" onClick={selectAllLike} data-testid="select-all-like">
                {t("selectAllLike")}
              </Button>
            )
          }
        >
          {federated && byModel ? (
            groupByModel(groups.main, models.map((m) => m.id)).map((g) => (
              <section key={g.model} aria-label={modelName(g.model)} data-testid="questions-model-group" data-model={g.model}>
                <PanelHeading as="h3" className="bg-background">
                  {modelName(g.model)} · {g.questions.length}
                </PanelHeading>
                <ul className="flex flex-col" data-testid="questions-list">
                  {rows(g.questions)}
                </ul>
              </section>
            ))
          ) : (
            <ul className="flex flex-col" data-testid="questions-list">
              {rows(groups.main)}
            </ul>
          )}
          {groups.settings.length > 0 && (
            // review E-46: answered by the firm's resolution settings; answering one here replaces it for this project
            <details className="border-t border-border" open={groups.main.length === 0 || groups.settings.some((q) => q.id === focus)} data-testid="questions-settings">
              <summary className="cursor-pointer px-3 py-1.5 text-muted-foreground hover:text-foreground">{t("settingsGroup", { count: groups.settings.length })}</summary>
              <ul className="flex flex-col">{rows(groups.settings)}</ul>
            </details>
          )}
          {groups.info.length > 0 && (
            // collapsed below the questions that matter; open when there are none, so the tab never looks empty
            <details className="border-t border-border" open={groups.main.length === 0 || groups.info.some((q) => q.id === focus)} data-testid="questions-info">
              <summary className="cursor-pointer px-3 py-1.5 text-muted-foreground hover:text-foreground">{t("infoGroup", { count: groups.info.length })}</summary>
              <ul className="flex flex-col">{rows(groups.info)}</ul>
            </details>
          )}
        </Panel>
      )}
      {n.notApplied > 0 && revision.permissions.editBoqs && (
        // plan §6: once answers wait, applying them stays in view while the list scrolls
        <div className="sticky bottom-3 z-20 flex justify-end">
          <Button className="shadow-md" onClick={() => generate.mutate()} loading={generate.isPending} data-testid="questions-regenerate">
            {t("applyAnswers", { count: n.notApplied })}
          </Button>
        </div>
      )}
      {flow.dialog}
      {promoting && <PromoteDialog orgId={org.id} projectId={boq.projectId} decisionIds={promoting} open onOpenChange={(open) => !open && setPromoting(null)} />}
    </section>
  );
}

/**
 * Review E-08 (N-15): alike questions (F01's eight pile copies) under one heading with one answer for all of them;
 * each question keeps its own row (and id, rule 9) inside, collapsed.
 */
function AlikeGroup({ questions, text, open, context, canAnswer, busy, answering, onAnswerAll, children }: { questions: Question[]; text: QuestionText; open: boolean; context: AnswerContext; canAnswer: boolean; busy: boolean; answering: (answer: Answer | undefined) => boolean; onAnswerAll: (answer: Answer) => void; children: ReactNode }) {
  const t = useTranslations("questions.alike");
  const first = questions[0]!;
  const [value, setValue] = useState<Answer | undefined>(initialValue(first).value);
  return (
    <li className="flex flex-col gap-2 border-b border-divider px-3 py-2" data-testid="question-group" data-count={questions.length}>
      <p className="text-foreground">
        <StatusTag kind={first.blocking ? "blocking" : "quiet"} className="mr-2">
          {t("count", { count: questions.length })}
        </StatusTag>
        {text.text}
      </p>
      {canAnswer && (
        <div className="flex flex-wrap items-center gap-2">
          <AnswerControl type={first.answer} value={value} context={context} disabled={busy} label={t("answer", { count: questions.length })} testId="group-answer" describe={text.describe} onChange={(v) => setValue(v)} />
          <Button disabled={busy || value === undefined} loading={answering(value)} onClick={() => value !== undefined && onAnswerAll(value)} data-testid="group-apply">
            {t("apply", { count: questions.length })}
          </Button>
        </div>
      )}
      <details open={open || undefined} data-testid="question-group-items">
        <summary className="cursor-pointer text-muted-foreground">{t("show", { count: questions.length })}</summary>
        <ul className="-mx-3 flex flex-col border-t border-divider pl-6">{children}</ul>
      </details>
    </li>
  );
}

/** Affected lines named in a row; the rest are counted (review C-15). */
const SHOWN_LINES = 3;

function QuestionRow({
  question: q,
  text,
  projectId,
  context,
  canAnswer,
  checked,
  focused,
  selectable: canSelect,
  onToggle,
  showIn3d,
  busy,
  answering,
  clearing,
  onAnswer,
  onClear,
  onPromote,
}: {
  question: Question;
  /** What the row says: the lead, the engine's full text, the options in words. */
  text: QuestionText;
  projectId: string;
  context: AnswerContext;
  canAnswer: boolean;
  checked: boolean;
  /** Opened by its id (`?question=`, review G-012): marked. */
  focused: boolean;
  selectable: boolean;
  onToggle: () => void;
  /** "Show in 3D" (F07 §7): the Viewer tab on the question's elements. */
  showIn3d?: string;
  busy: boolean;
  /** The request in flight gives this question this answer: its button shows the loading mark. */
  answering: (answer: Answer) => boolean;
  clearing: boolean;
  onAnswer: (answer: Answer) => void;
  onClear: () => void;
  onPromote?: () => void;
}) {
  const t = useTranslations("questions");
  const boqFormat = useBoqFormat();
  const message = text.full;
  const unitLabel = useUnit();
  const count = elementCount(q);
  const initial = initialValue(q);
  const affected = q.affectedLines ?? [];
  const affects = affectsShown(q);
  const more = (q.affectedLineCount ?? affected.length) - Math.min(affected.length, SHOWN_LINES);
  const source = typeof q.params?.source === "string" ? q.params.source : undefined;
  const [value, setValue] = useState<Answer | undefined>(initial.value);
  const locale = useLocale();
  const answered = q.decision;
  const byId = new Map(context.terms.map((x) => [x.id, x]));
  const shownAnswer = answered ? describeAnswer(answered.answer, q.answer, { terms: byId, locale }) : null;
  // review C-16: terms that fit the name, one click each; "Not relevant" for any name question
  const offered = !answered && q.kind === "unknown_name" ? (q.candidates ?? []).filter((id) => byId.has(id)) : [];
  return (
    <li className={cn("grid grid-cols-[auto_auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5 border-b border-divider px-3 py-2 lg:grid-cols-[auto_auto_minmax(0,1fr)_minmax(14rem,28rem)]", answered && "text-muted-foreground", focused && "bg-accent-tint shadow-[inset_2px_0_0_var(--selection-bar)]")} data-testid="question-row" data-question-id={q.id} data-answered={answered ? "true" : "false"} data-focused={focused ? "true" : undefined}>
      <input
        type="checkbox"
        aria-label={t("select", { question: text.text })}
        checked={checked}
        disabled={!canAnswer || (!checked && !canSelect)}
        onChange={onToggle}
        className="mt-1.5"
        data-testid="question-select"
      />
      {/* Review C-54: blocking is the attention fill, never the filled ink of "confirmed". */}
      <StatusTag kind={q.blocking && !answered ? "blocking" : q.blocking ? "working" : "quiet"} className="mt-0.5 self-start">
        {q.blocking ? t("blocking") : t("info")}
      </StatusTag>
      <div className="flex min-w-0 flex-col gap-1">
        {/* plan F9: the decision in plain words first; the engine's full text (percentages, priorities) under Details */}
        <p className="text-foreground" data-testid="question-message" data-message={text.leads ? "lead" : message.source}>
          {text.text}
          {count ? <span className="text-muted-foreground"> — {t("elements", { count })}</span> : null}
          {showIn3d && (
            <Link href={showIn3d} className="ml-2 text-link underline underline-offset-2" data-testid="question-show-in-3d">
              {t("showIn3d")}
            </Link>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {answered && shownAnswer && (
            <span data-testid="question-answer">
              {t("answeredWith", { answer: "text" in shownAnswer ? shownAnswer.text : t(`special.${shownAnswer.special}`) })}
            </span>
          )}
          {q.answeredAfterRun && (
            <StatusTag kind="attention" data-testid="answered-after-run">
              {answered ? t("changedAfterRun") : t("clearedAfterRun")}
            </StatusTag>
          )}
          {/* a choice marks its suggested option itself: one label, not two (review C-15) */}
          {!answered && initial.suggested && q.answer.kind !== "choice" && <StatusTag kind="quiet">{t("suggested")}</StatusTag>}
        </div>
        {/* review D-24: how the firm's other projects answered, and the firm's answer */}
        <AnswersElsewhere others={q.otherAnswers} firm={q.firmAnswer} current={answered?.answer} answered={!!answered} type={q.answer} lookups={{ terms: byId }} busy={busy} onUse={canAnswer ? onAnswer : undefined} />
        {affects && (
          <p className="text-muted-foreground" data-testid="question-affects">
            {affects === "none"
              ? t("affectsNone")
              : t("affects", {
                  lines: affected
                    .slice(0, SHOWN_LINES)
                    .map((l) => ({ ...l, ...(l.display ?? {}) }))   // the project's display unit when there is one (E-07)
                    .map((l) => (l.quantity === null || l.quantity === undefined ? l.description : `${l.description} (${boqFormat.quantity(l.quantity)} ${unitLabel(l.unit)})`))
                    .join("; "),
                  more,
                })}
          </p>
        )}
        {(source || text.leads) && (
          <details className="text-muted-foreground" data-testid="question-details">
            <summary className="cursor-pointer">{t("details")}</summary>
            {text.leads && <p data-testid="question-full-message">{message.text}</p>}
            {source && <p>{t("statedIn", { source })}</p>}
          </details>
        )}
      </div>
      {canAnswer && (
        <div className="col-span-3 flex flex-wrap items-center gap-2 lg:col-span-1 lg:justify-end">
          <AnswerControl
            type={q.answer}
            value={value}
            context={context}
            disabled={busy}
            label={t("answerFor", { question: text.text })}
            testId="answer-control"
            describe={text.describe}
            onChange={(v, commit) => {
              setValue(v);
              // Choosing the answer already saved changes nothing; choosing the preselected suggestion saves it.
              if (commit && !(answered && JSON.stringify(answered.answer) === JSON.stringify(v))) onAnswer(v);
            }}
          />
          {offered.length > 0 && (
            <span className="flex max-w-full min-w-0 flex-wrap items-center gap-1" role="group" aria-label={t("candidates")} data-testid="question-candidates">
              {offered.map((id) => (
                // BUG-099: a long term wraps inside its button instead of running past the page's edge.
                <Tooltip key={id} content={termPath(id, byId, locale).join(" › ")}><Button variant="outline" size="sm" className="h-auto min-h-6 max-w-full shrink text-left whitespace-normal" disabled={busy} loading={answering(id)} onClick={() => onAnswer(id)} data-testid="question-candidate" data-term={id}>
                  {termPath(id, byId, locale).at(-1)}
                </Button></Tooltip>
              ))}
            </span>
          )}
          {/* reviews D-06b, D-07: bSDD and the name suggester, where the org opted in; a proposal is a click like a candidate */}
          {!answered && q.kind === "unknown_name" && <NameProposalsControl projectId={projectId} field={q.field} raw={q.raw} terms={byId} locale={locale} busy={busy} onAnswer={onAnswer} />}
          {/* plan §6: the answer plus one other action; Dismiss and "Use in all projects…" in the row's menu */}
          {answered ? (
            <Button variant="ghost" disabled={busy} loading={clearing} onClick={onClear} data-testid="clear-answer">
              {t("clear")}
            </Button>
          ) : (
            q.kind === "unknown_name" &&
            q.suggestion !== NOT_RELEVANT && (
              <Button variant="ghost" disabled={busy} loading={answering(NOT_RELEVANT)} onClick={() => onAnswer(NOT_RELEVANT)} data-testid="not-relevant">
                {t("notRelevant")}
              </Button>
            )
          )}
          {((!answered && !q.blocking) || onPromote) && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("rowMenu")} disabled={busy && !onPromote} data-testid="question-more" />}>
                <Ellipsis aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!answered && !q.blocking && (
                  <DropdownMenuItem disabled={busy} onClick={() => onAnswer(null)} data-testid="dismiss">
                    {t("dismiss")}
                  </DropdownMenuItem>
                )}
                {onPromote && (
                  <DropdownMenuItem onClick={onPromote} data-testid="promote">
                    {answered?.promotedToPresetVersionId ? t("promoteAgain") : t("promoteAction")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!answered && q.answer.kind !== "choice" && t.has(`result.${q.kind}`) && (
            <p className="basis-full text-muted-foreground lg:text-right" data-testid="answer-result">
              {t(`result.${q.kind}`)}
            </p>
          )}
        </div>
      )}
      {!canAnswer && answered === undefined && q.suggestion !== undefined && (
        <span className="col-span-3 text-muted-foreground">{t("suggestion", { value: typeof q.suggestion === "number" ? boqFormat.number(q.suggestion) : String(q.suggestion) })}</span>
      )}
    </li>
  );
}

function BulkBar({ selection, context, describe, busy, answering, onApply, onClear, onPromote, children }: { selection: Question[]; context: AnswerContext; describe?: DescribeOption; busy: boolean; answering: (answer: Answer | undefined) => boolean; onApply: (answer: Answer) => void; onClear: () => void; onPromote?: () => void; children?: ReactNode }) {
  const t = useTranslations("questions.bulk");
  const [value, setValue] = useState<Answer | undefined>(undefined);
  const first = selection[0]!;
  return (
    <div className="flex min-h-control flex-wrap items-center gap-3 border border-border bg-accent-tint px-3 py-1" role="region" aria-label={t("label")} data-testid="bulk-bar">
      <span className="font-medium text-accent-text tabular-nums">{t("selected", { count: selection.length })}</span>
      <AnswerControl key={first.answer.kind} type={first.answer} value={value} context={context} disabled={busy} label={t("answer")} testId="bulk-answer" describe={describe} onChange={(v) => setValue(v)} />
      <Button disabled={busy || value === undefined} loading={answering(value)} onClick={() => value !== undefined && onApply(value)} data-testid="bulk-apply">
        {t("apply")}
      </Button>
      {onPromote && (
        <Button variant="outline" onClick={onPromote} data-testid="bulk-promote">
          {t("promote")}
        </Button>
      )}
      {children}
      <Button variant="ghost" className="ml-auto" onClick={onClear}>
        {t("clearSelection")}
      </Button>
    </div>
  );
}

/** What a question's row says (plan F9). */
interface QuestionText {
  /** The lead in plain words, or the engine's text when there is no lead for it. */
  text: string;
  /** The engine's full text (numbers, percentages, priorities): Details when there is a lead. */
  full: RenderedMessage;
  leads: boolean;
  describe: DescribeOption;
}

type Say = { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean };

/** A catalogue text, or nothing when it has none or a value is missing (next-intl then gives the key back). */
function sayOrNothing(t: Say, key: string, values: Record<string, string | number>): string | undefined {
  if (!t.has(key)) return undefined;
  try {
    const text = t(key, values);
    return text.endsWith(key) ? undefined : text;
  } catch {
    return undefined;
  }
}

/**
 * A question in words (plan F9, §6 Questions): element kinds by their friendly names (`models.report.classes`, else the
 * class split into words), the decision first (`questions.lead`), and each choice's option with its result
 * (`questions.options`). The engine's full text stays available for Details.
 */
function useQuestionText(): (q: EngineMessage) => QuestionText {
  const classes = useTranslations("models.report.classes") as unknown as Say;
  const leads = useTranslations("questions.lead") as unknown as Say;
  const options = useTranslations("questions.options") as unknown as Say;
  const engine = useEngineMessage();
  const format = useFormatter();
  const unit = useUnit();
  const helpers: LeadHelpers = { list: (items) => format.list(items, { type: "conjunction" }), unit };
  const kind = (cls: string) => elementKindName(cls, (c) => (classes.has(c) ? classes(c) : undefined));
  return (q) => {
    const m = withElementKinds(q, kind);
    const full = engine(m);
    const lead = questionLead(m, helpers);
    const text = lead && sayOrNothing(leads, lead.key, lead.values);
    return {
      text: text ?? full.text,
      full,
      leads: !!text,
      describe: (o, i) => {
        const option = optionText(m, o.value, i, helpers);
        if (!option) return { label: o.label };
        const result = sayOrNothing(options, `${option.key}.result`, option.values);
        return { label: sayOrNothing(options, `${option.key}.label`, option.values) ?? o.label, ...(result ? { result } : {}) };
      },
    };
  };
}
