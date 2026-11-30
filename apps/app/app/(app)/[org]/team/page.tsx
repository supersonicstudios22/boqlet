"use client";

import { useTranslations } from "next-intl";
import { useOrg } from "@/features/orgs/org-context";
import { TeamView } from "@/features/team/team-view";
import { usePageTitle } from "@/lib/page-title";

/** The team view (review D-30, LEAD-010): owners, admins and project leads. */
export default function TeamPage() {
  const t = useTranslations("projects.team");
  const { org } = useOrg();
  usePageTitle(2, t("title"), org.name);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-title">{t("title")}</h1>
      <TeamView />
    </div>
  );
}
