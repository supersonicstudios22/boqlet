"use client";

import { useTranslations } from "next-intl";
import { PageTitle } from "@/components/shell/page-chrome";
import { useOrg } from "@/features/orgs/org-context";
import { TeamView } from "@/features/team/team-view";
import { usePageTitle } from "@/lib/page-title";

/** The team view (review D-30, LEAD-010): owners, admins and project leads. The title is in the top bar (P64). */
export default function TeamPage() {
  const t = useTranslations("projects.team");
  const { org } = useOrg();
  usePageTitle(2, t("title"), org.name);
  return (
    <>
      <PageTitle>{t("title")}</PageTitle>
      <TeamView />
    </>
  );
}
