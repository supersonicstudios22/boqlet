"use client";

import { ExternalLink } from "lucide-react";
import { useTranslations } from "next-intl";
import { useNameProposals, type NameField, type NameProposal, type NameProposals, type Term } from "@/api/hooks/decisions";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useOrg } from "@/features/orgs/org-context";
import { termPath } from "./model";

const FIELDS: readonly NameField[] = ["type_name", "material", "layer_material", "space_name"];
const isNameField = (field: string | undefined): field is NameField => FIELDS.includes(field as NameField);

/**
 * Reviews D-06b, D-07: "Suggest terms" on an unanswered name question, where the org opted in to bSDD or the
 * platform's name suggester. The proposals are one-click answers like the candidates: nothing is applied until a
 * person picks one, and a proposal whose term the project doesn't have is not shown.
 */
export function NameProposalsControl({
  projectId,
  field,
  raw,
  terms,
  locale,
  busy,
  onAnswer,
}: {
  projectId: string;
  field: string | undefined;
  raw: string | undefined;
  terms: ReadonlyMap<string, Term>;
  locale: string;
  busy: boolean;
  onAnswer: (term: string) => void;
}) {
  const t = useTranslations("questions.proposals");
  const message = useErrorMessage();
  const { org } = useOrg();
  const propose = useNameProposals(projectId);
  // Review E-29 (D210): a source counts only where the platform admin allows it too.
  const enabled = (org.settings?.bsddLookup === true && org.platformAllows?.bsddLookup !== false)
    || (org.settings?.aiNameSuggestions === true && org.platformAllows?.aiNameSuggestions !== false);
  if (!enabled || !isNameField(field) || !raw) return null;

  const data = propose.data;
  const shown = (data?.proposals ?? []).filter((p, i, all) => terms.has(p.term) && all.findIndex((x) => x.term === p.term && x.source === p.source) === i);
  return (
    <span className="flex flex-wrap items-center gap-1" data-testid="question-proposals">
      {shown.length === 0 && (
        <Button variant="outline" size="sm" disabled={busy} loading={propose.isPending} onClick={() => propose.mutate({ field, raw })} data-testid="question-suggest">
          {propose.isPending ? t("looking") : t("suggest")}
        </Button>
      )}
      {shown.length > 0 && (
        <span className="flex flex-wrap items-center gap-1" role="group" aria-label={t("label")}>
          {shown.map((p) => (
            <span key={`${p.source}:${p.term}`} className="inline-flex items-center gap-0.5">
              <Tooltip content={<Evidence proposal={p} path={termPath(p.term, terms, locale).join(" › ")} />}>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => onAnswer(p.term)} data-testid="question-proposal" data-term={p.term} data-source={p.source}>
                  {termPath(p.term, terms, locale).at(-1)}
                  <span className="text-muted-foreground" data-testid="question-proposal-source">
                    {t(`source.${p.source}`)}
                  </span>
                </Button>
              </Tooltip>
              {p.source === "bsdd" && p.evidence && /^https?:\/\//.test(p.evidence.uri) && (
                <a href={p.evidence.uri} target="_blank" rel="noopener noreferrer" aria-label={t("openBsdd")} className="inline-flex size-6 items-center justify-center text-link" data-testid="question-proposal-link">
                  <ExternalLink className="size-3" aria-hidden />
                </a>
              )}
            </span>
          ))}
        </span>
      )}
      {data && shown.length === 0 && <Nothing data={data} />}
      {propose.error ? (
        <span role="alert" className="basis-full text-error">
          {message(propose.error)}
        </span>
      ) : null}
    </span>
  );
}

/** The tooltip: the term's path, then the bSDD class it was mapped from or the suggester's reason and confidence. */
function Evidence({ proposal: p, path }: { proposal: NameProposal; path: string }) {
  const t = useTranslations("questions.proposals");
  let why: string | undefined;
  if (p.source === "bsdd" && p.evidence) why = t("evidence.bsdd", { name: p.evidence.name, code: p.evidence.code || "none", dictionary: p.evidence.dictionary || "none" });
  else if (p.source === "ai") {
    if (p.confidence !== undefined) why = p.reason ? t("evidence.aiWithReason", { confidence: p.confidence, reason: p.reason }) : t("evidence.aiConfidence", { confidence: p.confidence });
    else if (p.reason) why = t("evidence.aiReason", { reason: p.reason });
  }
  return (
    <span className="flex flex-col">
      <span>{path}</span>
      {why && <span>{why}</span>}
    </span>
  );
}

/** No proposal to show: one line, with why from each source the org opted in to. */
function Nothing({ data }: { data: NameProposals }) {
  const t = useTranslations("questions.proposals");
  const bsdd = { used: "bsddNothing", cached: "bsddNothing", unavailable: "bsddUnavailable", unconfigured: "bsddUnconfigured", not_allowed: "bsddNotAllowed", off: undefined }[data.sources.bsdd];
  const ai = { used: "aiNothing", cached: "aiNothing", unavailable: "aiUnavailable", unconfigured: "aiUnconfigured", not_allowed: "aiNotAllowed", off: undefined }[data.sources.ai];
  // proposals came back but none is a term of this project; else each opted-in source's reason
  const reasons = data.proposals.length > 0 ? ["notInTerms"] : [bsdd, ai].filter((x) => x !== undefined);
  return (
    <span className="flex basis-full flex-wrap gap-x-1 text-muted-foreground" data-testid="question-proposals-none">
      {(reasons.length ? reasons : ["none"]).map((why) => (
        <span key={why} data-why={why}>
          {t(`why.${why}`)}
        </span>
      ))}
    </span>
  );
}
