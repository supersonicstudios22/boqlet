"use client";

import { useTranslations } from "next-intl";
import { errorReference, isApiError } from "@/api/errors";
import { NotFoundView } from "@/components/errors/not-found-view";
import { PageTitle } from "@/components/shell/page-chrome";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";

/**
 * An org page that failed, inside the org's shell (P64 "Not found / errors"): the title in the top bar, one line and
 * Try again in a panel, and a server failure's request id. API 404s are the not-found page, as `ErrorView` does.
 */
export default function OrgError({ error, reset }: { error: Error; reset: () => void }) {
  if (isApiError(error) && error.status === 404) return <NotFoundView />;
  return <ShellError error={error} reset={reset} />;
}

function ShellError({ error, reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("common");
  const te = useTranslations("errors");
  const reference = errorReference(error);
  return (
    <>
      <PageTitle>{t("error.title")}</PageTitle>
      <Panel className="max-w-2xl" data-testid="error-view">
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-foreground">{t("error.body")}</p>
          {reference && (
            <p className="font-mono text-data text-muted-foreground" data-testid="error-reference">
              {te("reference", { id: reference })}
            </p>
          )}
          <Button onClick={reset}>{t("retry")}</Button>
        </div>
      </Panel>
    </>
  );
}
