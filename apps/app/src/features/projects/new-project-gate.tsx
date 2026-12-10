"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { LoadingLines } from "@/components/loading";
import { Panel } from "@/components/ui/panel";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectCreation } from "./project-creation";

/**
 * S06 opened by URL (QA BUG-056): someone who may not create projects here reads who does and whom to ask,
 * as on the projects list (review C-32), instead of a form the API refuses.
 */
export function NewProjectGate({ children }: { children: ReactNode }) {
  const t = useTranslations("projects.new");
  const { org } = useOrg();
  const creation = useProjectCreation();
  if (creation.allowed) return <>{children}</>;
  if (creation.pending) return <LoadingLines className="max-w-2xl" />;
  return (
    // The page's title is in the top bar (P64); the reason and the way back in one panel.
    <Panel className="max-w-2xl" bodyClassName="flex flex-col gap-3" data-testid="new-project-not-allowed">
      <p>{creation.restricted ? t("notAllowed", { org: org.name }) : t("notAllowedRole", { org: org.name })}</p>
      <Link href={`/${org.slug}/projects`} className="text-link underline underline-offset-2">
        {t("backToProjects")}
      </Link>
    </Panel>
  );
}
