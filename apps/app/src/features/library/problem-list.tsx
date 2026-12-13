"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useOrg } from "@/features/orgs/org-context";
import { libraryHref } from "./links";
import { describeProblem, linkKind, withDetails, type PresetProblem, type ProblemSource } from "./problems";

/**
 * A draft's problems in words (DEC-420), each with a link to the question, item, code, name or meaning it concerns.
 * `details` are the problems with their codes (same order as `problems`); without them the engine's English is shown.
 */
export function ProblemItems({
  problems,
  details,
  presetId,
  source,
}: {
  problems: string[];
  details?: PresetProblem[] | null;
  presetId: string;
  source: ProblemSource;
}) {
  const t = useTranslations("library.problems");
  const { org } = useOrg();
  const kind = linkKind(source.kind);
  return (
    <>
      {withDetails(problems, details).map((problem, i) => {
        const shown = describeProblem(problem, source, t);
        return (
          <li key={i} data-code={problem.code ?? undefined}>
            {shown.text}
            {shown.focus && kind && (
              <>
                {" "}
                <Link href={libraryHref(org.slug, kind, presetId, shown.focus)} className="text-link underline underline-offset-2" data-testid="problem-link">
                  {t("show")}
                </Link>
              </>
            )}
          </li>
        );
      })}
    </>
  );
}
