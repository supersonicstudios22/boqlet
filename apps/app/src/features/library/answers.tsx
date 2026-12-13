"use client";

import { Textarea } from "@/components/ui/textarea";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useDecideProposal, useOrgAnswers, useOrgTerms, useProposals, type Answer, type DecisionProposal, type OrgAnswerGroup } from "@/api/hooks/decisions";
import { useLibraryPresets } from "@/api/hooks/library";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusTag } from "@/components/ui/status-tag";
import { EmptyState, Panel } from "@/components/ui/panel";
import { PageTitle } from "@/components/shell/page-chrome";
import { useOrg } from "@/features/orgs/org-context";
import { PromoteDialog } from "@/features/questions/promote-dialog";
import { decisionMessage, describeAnswer } from "@/features/questions/model";
import { useEngineMessage } from "@/i18n/engine-message";
import { LIMITS } from "@/lib/limits";
import { promotesDirectly } from "@/features/decisions/decision-actions";
import { rawNameOf, useFirmNames } from "@/features/decisions/firm-names";
import { libraryHref } from "@/features/library/links";

/**
 * Review D-24/D-26 (LEAD-003, LEAD-005): the Library's "Answers across projects". The open proposals ("Suggested for the
 * firm") from the projects, to accept ("Use in all projects…": a name answer into the firm's Names; "Make it the
 * firm's answer…": any other) or decline; and every question the firm's active projects answered, conflicts first,
 * with who answered what where. Owners, admins and library editors; name answers can be promoted from here without
 * being on the project, and a name opens the firm's Names on it to make a new meaning (DEC-418).
 */
export function AnswersAcrossProjects() {
  const t = useTranslations("library.answers");
  const tq = useTranslations("questions");
  const { org, can } = useOrg();
  const allowed = can("promoteDecisions");
  const [conflicts, setConflicts] = useState(true);
  const answers = useOrgAnswers(org.id, conflicts, allowed);
  const proposals = useProposals(org.id, "open", allowed);
  const terms = useOrgTerms(org.id);
  const locale = useLocale();
  const byId = useMemo(() => new Map((terms.data ?? []).map((x) => [x.id, x])), [terms.data]);
  const text = (answer: Answer, type: OrgAnswerGroup["answerType"]) => {
    const shown = describeAnswer(answer, type, { terms: byId, locale });
    return "text" in shown ? shown.text : tq(`special.${shown.special}`);
  };
  const [promoting, setPromoting] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{ proposal: DecisionProposal; accept: boolean } | null>(null);
  const firmNames = useFirmNames(org.id);
  // DEC-418: "Make a new meaning in the firm's Names" for a name answer, opening the firm's Names on its raw name
  const newMeaning = (d: Parameters<typeof rawNameOf>[0]) => {
    const raw = rawNameOf(d);
    return raw && firmNames && can("viewLibrary") ? libraryHref(org.slug, "dictionary", firmNames.id, { name: raw }) : undefined;
  };

  // P64: the title in the top bar ("Library / Answers across projects"), the two lists as panels.
  const title = <PageTitle>{t("title")}</PageTitle>;
  if (!allowed)
    return (
      <>
        {title}
        <p className="text-muted-foreground">{t("notAllowed")}</p>
      </>
    );
  return (
    <div className="flex flex-col gap-3" data-testid="answers-across-projects">
      {title}
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>

      <Panel title={t("proposals")} flush>
        {proposals.isError ? (
          <div className="p-3">
            <InlineError error={proposals.error} onRetry={() => proposals.refetch()} />
          </div>
        ) : !proposals.data ? (
          <div className="p-3">
            <LoadingLines />
          </div>
        ) : proposals.data.length === 0 ? (
          <EmptyState data-testid="proposals-empty">{t("noProposals")}</EmptyState>
        ) : (
          <ul className="flex flex-col" data-testid="proposals">
            {proposals.data.map((p) => (
              <ProposalRow key={p.id} proposal={p} answer={text(p.answer as Answer, p.answerType)} newMeaning={newMeaning(p)} onDecide={(accept) => setDeciding({ proposal: p, accept })} />
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title={t("answers")}
        flush
        end={
          // The list's filter, at its heading's end.
          <label className="flex items-center gap-2 font-normal text-foreground">
            <input type="checkbox" checked={conflicts} onChange={(e) => setConflicts(e.target.checked)} data-testid="answers-conflicts-only" />
            {t("conflictsOnly")}
          </label>
        }
      >
        {answers.isError ? (
          <div className="p-3">
            <InlineError error={answers.error} onRetry={() => answers.refetch()} />
          </div>
        ) : !answers.data ? (
          <div className="p-3">
            <LoadingLines />
          </div>
        ) : answers.data.items.length === 0 ? (
          <EmptyState data-testid="answers-empty">{conflicts ? t("emptyConflicts") : t("empty")}</EmptyState>
        ) : (
          <>
            <ul className="flex flex-col" data-testid="answer-groups">
              {answers.data.items.map((g) => (
                <GroupRow key={g.questionId} group={g} orgSlug={org.slug} newMeaning={newMeaning(g)} text={(a) => text(a, g.answerType)} onPromote={promotesDirectly(allowed, org) ? setPromoting : undefined} />
              ))}
            </ul>
            {answers.data.truncated && <p className="px-3 py-2 text-muted-foreground">{t("truncated")}</p>}
          </>
        )}
      </Panel>
      {promoting && <PromoteDialog orgId={org.id} decisionIds={[promoting]} open onOpenChange={(open) => !open && setPromoting(null)} />}
      {deciding && <DecideDialog proposal={deciding.proposal} accept={deciding.accept} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function ProposalRow({ proposal: p, answer, newMeaning, onDecide }: { proposal: DecisionProposal; answer: string; newMeaning?: string; onDecide: (accept: boolean) => void }) {
  const t = useTranslations("library.answers");
  const tq = useTranslations("questions");
  const format = useFormatter();
  const sentence = useEngineMessage();
  return (
    <li className="flex flex-wrap items-start gap-3 border-b border-divider px-3 py-2 last:border-b-0" data-testid="proposal-row" data-question-id={p.questionId}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span>{sentence(decisionMessage(p)).text}</span>
        <span>
          <StatusTag kind="quiet" className="mr-2">{tq.has(`kinds.${p.kind}`) ? tq(`kinds.${p.kind}`) : p.kind}</StatusTag>
          <span data-testid="proposal-answer">{tq("answeredWith", { answer })}</span>
        </span>
        <span className="text-muted-foreground">
          {t("proposedBy", { name: p.proposedBy?.name ?? "", project: p.projectName ?? "", when: format.dateTime(new Date(p.proposedAt), { dateStyle: "medium" }) })}
        </span>
        {p.note && <span className="text-muted-foreground">{t("proposedNote", { note: p.note })}</span>}
        {newMeaning && <NewMeaningLink href={newMeaning} testId="proposal-new-meaning" />}
      </div>
      <span className="flex gap-1">
        <Button variant="outline" size="sm" onClick={() => onDecide(true)} data-testid="proposal-accept">
          {p.kind === "unknown_name" ? t("useInAll") : t("makeFirm")}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onDecide(false)} data-testid="proposal-decline">
          {t("decline")}
        </Button>
      </span>
    </li>
  );
}

function GroupRow({ group: g, orgSlug, newMeaning, text, onPromote }: { group: OrgAnswerGroup; orgSlug: string; newMeaning?: string; text: (answer: Answer) => string; onPromote?: (decisionId: string) => void }) {
  const t = useTranslations("library.answers");
  const tq = useTranslations("questions");
  const sentence = useEngineMessage();
  const name = g.kind === "unknown_name";
  return (
    <li className="flex flex-col gap-1 border-b border-divider px-3 py-2 last:border-b-0" data-testid="answer-group" data-question-id={g.questionId} data-conflict={g.conflict ? "true" : "false"}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusTag kind="quiet">{tq.has(`kinds.${g.kind}`) ? tq(`kinds.${g.kind}`) : g.kind}</StatusTag>
        <span>{sentence(decisionMessage(g)).text}</span>
        {g.conflict && <StatusTag kind="attention" data-testid="answer-conflict">{t("conflict")}</StatusTag>}
        {g.openProposals > 0 && <StatusTag kind="working">{t("openProposals", { count: g.openProposals })}</StatusTag>}
      </div>
      {g.firmAnswer && <p className="text-muted-foreground" data-testid="group-firm-answer">{t("firm", { answer: text(g.firmAnswer.answer as Answer) })}</p>}
      <ul className="flex flex-col gap-0.5 pl-4">
        {g.answers.map((a, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-2" data-testid="group-answer">
            <span className="font-medium">{text(a.answer as Answer)}</span>
            <span className="text-muted-foreground">·</span>
            {a.decisions.map((d) => (
              <span key={d.decisionId} className="flex items-center gap-1">
                <Link href={`/${orgSlug}/projects/${d.projectId}/decisions`} className="text-link underline underline-offset-2" data-testid="group-answer-project">
                  {d.projectName}
                </Link>
                {d.decidedBy && <span className="text-muted-foreground">({d.decidedBy.name})</span>}
                {/* Not while library changes need a second person: suggested from the project's Answers (QA BUG-023). */}
                {onPromote && name && typeof a.answer === "string" && !d.promoted && (
                  <Button variant="ghost" size="sm" onClick={() => onPromote(d.decisionId)} data-testid="group-promote">
                    {t("promote")}
                  </Button>
                )}
              </span>
            ))}
          </li>
        ))}
      </ul>
      {newMeaning && <NewMeaningLink href={newMeaning} testId="group-new-meaning" />}
    </li>
  );
}

function NewMeaningLink({ href, testId }: { href: string; testId: string }) {
  const t = useTranslations("library.answers");
  return (
    <Link href={href} className="self-start text-link underline underline-offset-2" data-testid={testId}>
      {t("newMeaning")}
    </Link>
  );
}

function DecideDialog({ proposal, accept, onClose }: { proposal: DecisionProposal; accept: boolean; onClose: () => void }) {
  const t = useTranslations("library.answers");
  const message = useErrorMessage();
  const { org } = useOrg();
  const decide = useDecideProposal();
  const name = proposal.kind === "unknown_name";
  const presets = useLibraryPresets(org.id, undefined, { kind: "dictionary", layer: "org" });
  const dictionaries = (presets.data ?? []).filter((p) => !p.archived && p.permissions?.edit && p.latestPublishedVersion);
  const [chosen, setChosen] = useState("");
  const [reason, setReason] = useState("");
  const target = chosen || dictionaries[0]?.id || "";
  const blocked = accept && name && !target;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="proposal-dialog">
        <DialogHeader>
          <DialogTitle>{accept ? (name ? t("acceptNameTitle") : t("acceptOtherTitle")) : t("declineTitle")}</DialogTitle>
          {accept && <DialogDescription>{name ? t("acceptName") : t("acceptOther")}</DialogDescription>}
        </DialogHeader>
        {accept && name && (presets.isSuccess && dictionaries.length === 0 ? (
          <p className="text-muted-foreground">{t("noDictionary")}</p>
        ) : (
          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">{t("dictionary")}</span>
            <NativeSelect value={target} onChange={(e) => setChosen(e.target.value)} data-testid="proposal-dictionary">
              {dictionaries.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </label>
        ))}
        {!accept && (
          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">{t("reason")}</span>
            <Textarea value={reason} maxLength={LIMITS.text} onChange={(e) => setReason(e.target.value)} rows={2} className="rounded-[var(--radius)] border border-input bg-transparent px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="proposal-reason" />
          </label>
        )}
        {decide.error ? (
          <p role="alert" className="text-error">
            {message(decide.error)}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            disabled={blocked}
            loading={decide.isPending}
            onClick={() =>
              decide.mutate(
                accept ? { proposalId: proposal.id, accept: true, ...(name ? { dictionaryPresetId: target } : {}) } : { proposalId: proposal.id, accept: false, ...(reason.trim() ? { reason: reason.trim() } : {}) },
                { onSuccess: onClose },
              )
            }
            data-testid="proposal-confirm"
          >
            {accept ? (name ? t("confirmName") : t("confirmOther")) : t("confirmDecline")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
