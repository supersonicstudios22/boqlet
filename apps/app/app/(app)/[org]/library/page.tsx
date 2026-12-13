"use client";

import Link from "next/link";
import { Ellipsis } from "lucide-react";
import { useTranslations } from "next-intl";
import { PageTitle } from "@/components/shell/page-chrome";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useOrg } from "@/features/orgs/org-context";
import { FirmStandard, LibraryList } from "@/features/library/library-list";
import { usePageTitle } from "@/lib/page-title";

/**
 * S19: the org's Library (F10 §1). Members view and pick; library editors create and edit. P64: the title and the
 * actions in the top bar ("Answers across projects" and "Guided setup" secondary, "New <kind>" the primary), the
 * kinds in the tab row, the intro one muted line, then "Your firm's standard" (plan §5.1) over the table. Below 1024 px
 * the two secondaries fold into ⋯ (as the BoQ's do).
 */
export default function LibraryPage() {
  const t = useTranslations("library.home");
  const ts = useTranslations("setup");
  const { org, can } = useOrg();
  usePageTitle(2, t("title"), org.name);
  const answers = can("promoteDecisions");
  const setup = can("finishSetup");
  const actions = (
    <>
      {/* review D-24: how the firm's projects answered the same questions, and the proposals waiting */}
      {answers && (
        <span className="hidden lg:contents">
          <Button variant="outline" render={<Link href={`/${org.slug}/library/answers`} />} nativeButton={false} data-testid="library-answers">
            {t("answersLink")}
          </Button>
        </span>
      )}
      {setup && (
        <span className="hidden lg:contents">
          <Button variant="outline" render={<Link href={`/${org.slug}/setup`} />} nativeButton={false} data-testid="guided-setup">
            {ts("guided")}
          </Button>
        </span>
      )}
      {(answers || setup) && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("moreActions")} className="lg:hidden" data-testid="library-menu" />}>
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {answers && (
              <DropdownMenuItem render={<Link href={`/${org.slug}/library/answers`} />} data-testid="library-answers-menu-item">
                {t("answersLink")}
              </DropdownMenuItem>
            )}
            {setup && (
              <DropdownMenuItem render={<Link href={`/${org.slug}/setup`} />} data-testid="guided-setup-menu-item">
                {ts("guided")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
  return (
    <div className="flex flex-col gap-3">
      <PageTitle>{t("title")}</PageTitle>
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>
      {/* Plan §5.1: the firm's standard in three rows, each with its next step; the table as before below it. */}
      <FirmStandard canCreate={can("editLibrary")} canSetUp={setup} />
      <LibraryList canCreate={can("editLibrary")} canSetUp={setup} actions={actions} />
    </div>
  );
}
