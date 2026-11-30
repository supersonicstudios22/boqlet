"use client";

import { useLocale, useTranslations } from "next-intl";
import type { Answer, AnswerElsewhere, AnswerType, FirmAnswer, Term } from "@/api/hooks/decisions";
import { Button } from "@/components/ui/button";
import { describeAnswer } from "./model";

type Lookups = { terms: ReadonlyMap<string, Term>; rules?: ReadonlyMap<string, string>; codes?: ReadonlyMap<string, string> };

/** An answer in words, as the Questions tab writes it. */
export function useAnswerText(type: AnswerType | undefined, lookups: Lookups) {
  const t = useTranslations("questions");
  const locale = useLocale();
  return (answer: Answer) => {
    const shown = describeAnswer(answer, type, { ...lookups, locale });
    return "text" in shown ? shown.text : t(`special.${shown.special}`);
  };
}

/**
 * Review D-24 (LEAD-003): the same question answered in the org's other projects, where it differs from this
 * project's answer (all of them while it is unanswered here), and the firm's answer with "Use it". Only the projects
 * the reader can see are named.
 */
export function AnswersElsewhere({ others, firm, current, answered, type, lookups, busy, onUse }: {
  others?: AnswerElsewhere[];
  firm?: FirmAnswer;
  current?: Answer;
  answered: boolean;
  type: AnswerType | undefined;
  lookups: Lookups;
  busy?: boolean;
  /** Answer with the firm's answer; absent for a reader who can't answer. */
  onUse?: (answer: Answer) => void;
}) {
  const t = useTranslations("questions");
  const text = useAnswerText(type, lookups);
  const list = (others ?? []).map((o) => t("elsewhere.item", { answer: text(o.answer as Answer), project: o.projectName ?? t("elsewhere.anotherProject") })).join("; ");
  const firmAnswer = firm ? (firm.answer as Answer) : undefined;
  const firmDiffers = firm !== undefined && (!answered || JSON.stringify(firmAnswer) !== JSON.stringify(current));
  if (!list && !firmDiffers) return null;
  return (
    <div className="flex flex-col gap-1 text-muted-foreground" data-testid="answers-elsewhere">
      {list && <p data-testid="other-answers">{t(answered ? "elsewhere.differs" : "elsewhere.answered", { list })}</p>}
      {firmDiffers && (
        <p className="flex flex-wrap items-center gap-2" data-testid="firm-answer">
          {t("firm.answer", { answer: text(firmAnswer as Answer) })}
          {onUse && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => onUse(firmAnswer as Answer)} data-testid="use-firm-answer">
              {t("firm.use")}
            </Button>
          )}
        </p>
      )}
    </div>
  );
}
