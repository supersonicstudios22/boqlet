"use client";

import { useTranslations } from "next-intl";
import { AnswersAcrossProjects } from "@/features/library/answers";
import { useOrg } from "@/features/orgs/org-context";
import { usePageTitle } from "@/lib/page-title";

/** The Library's answers across projects (review D-24, D-26): conflicts and proposals; owners, admins, library editors. */
export default function LibraryAnswersPage() {
  const t = useTranslations("library.answers");
  const { org } = useOrg();
  usePageTitle(2, t("title"), org.name);
  return <AnswersAcrossProjects />;
}
