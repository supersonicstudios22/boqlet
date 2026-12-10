"use client";

import { useTranslations } from "next-intl";
import { useOrgShareLinks } from "@/api/hooks/shares";
import { useOrg } from "@/features/orgs/org-context";
import { LinkRow } from "@/features/shares/share-dialog";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { EmptyState, Panel } from "@/components/ui/panel";

/** F18 §3: every share link of the org's BoQs (owners and admins), each revocable; a list in a panel (P64). */
export default function ShareLinksSettingsPage() {
  const t = useTranslations("shares");
  const { org, can } = useOrg();
  const links = useOrgShareLinks(org.id);
  if (!can("manageShareLinks")) return <p className="text-muted-foreground">{t("notAllowed")}</p>;
  return (
    <section className="flex max-w-4xl flex-col gap-3" data-testid="org-share-links">
      <p className="max-w-prose text-muted-foreground">{t("orgIntro")}</p>
      <Panel flush>
        {links.isError && (
          <div className="p-3">
            <InlineError error={links.error} onRetry={() => links.refetch()} />
          </div>
        )}
        {links.isPending && (
          <div className="p-3">
            <LoadingLines />
          </div>
        )}
        {links.data && links.data.length === 0 && <EmptyState>{t("noOrgLinks")}</EmptyState>}
        {(links.data ?? []).map((l) => (
          <LinkRow key={l.id} link={l} showBoq className="border-divider px-3 last:border-b-0" />
        ))}
      </Panel>
    </section>
  );
}
