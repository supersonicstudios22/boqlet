"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { errorReference, isApiError } from "@/api/errors";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useErrorMessage } from "./use-error-message";

/** Refusals whose way out is the account page's two-step sign-in section (the admin console, an org that requires it). */
const NEEDS_TWO_STEP = new Set(["mfa_enrollment_required", "mfa_required_by_org"]);

/**
 * A query that failed, inline (screens.md "error: message + retry", frontend.md data layer rule 6,
 * TF-017): the translated reason and Try again; a server failure's request id (TF-185). A refusal that asks for
 * two-step sign-in links to where it is turned on (QA BUG-092).
 */
export function InlineError({ error, onRetry, className }: { error: unknown; onRetry?: () => unknown; className?: string }) {
  const t = useTranslations("common");
  const te = useTranslations("errors");
  const message = useErrorMessage();
  const reference = errorReference(error);
  return (
    <div role="alert" className={cn("flex flex-wrap items-center gap-3", className)} data-testid="inline-error">
      <p className="text-error">{message(error)}</p>
      {isApiError(error) && NEEDS_TWO_STEP.has(error.code) && (
        <Link href="/account#two-step" className="text-link underline underline-offset-2" data-testid="error-two-step-link">
          {te("twoStepLink")}
        </Link>
      )}
      {reference && (
        <p className="text-xs text-muted-foreground" data-testid="error-reference">
          {te("reference", { id: reference })}
        </p>
      )}
      {onRetry && (
        <Button variant="outline" size="sm" onClick={() => void onRetry()} data-testid="inline-error-retry">
          {t("retry")}
        </Button>
      )}
    </div>
  );
}
