"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useProjectScope } from "./project-context";
import { usePageTitle } from "@/lib/page-title";
import { tabClass } from "@/components/nav-styles";
import { Crumb, PageTitle, ShellTabs, TabNotice } from "@/components/shell/page-chrome";
import { Notice } from "@/components/ui/notice";

/**
 * The project's sections (screens.md), in the shell's tab row. The keys stay; the labels say "Answers" (decisions)
 * and "Project changes" (the project's own Library presets), ease-of-use plan §5.1 and §6.
 */
const SECTIONS = [
  { key: "overview", path: "" },
  { key: "models", path: "/models" },
  { key: "boqs", path: "/boqs" },
  { key: "decisions", path: "/decisions" },
  { key: "library", path: "/library" },
  { key: "activity", path: "/activity", needs: "seeAudit" as const },
  { key: "settings", path: "/settings" },
];

/**
 * The project's chrome (P64): its name as the first breadcrumb segment, the section as the default title (a page
 * deeper in, a BoQ or a model, puts its own), the project's tabs in the tab row (a BoQ shows its own tabs there
 * instead), and the read-only notice when archived.
 */
export function ProjectHeader({ org }: { org: string }) {
  const t = useTranslations("projects.header");
  const { project, can } = useProjectScope();
  const pathname = usePathname();
  const base = `/${org}/projects/${project.id}`;
  const current = SECTIONS.find((s) => (s.path === "" ? pathname === base : pathname.startsWith(base + s.path)));
  usePageTitle(2, current ? t(`sections.${current.key}`) : null, project.name);
  return (
    <>
      <Crumb level={1} href={base} data-testid="project-title">
        {project.name}
        {project.code && <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">{project.code}</span>}
      </Crumb>
      {current && <PageTitle priority={-1}>{t(`sections.${current.key}`)}</PageTitle>}
      <ShellTabs label={t("nav")}>
        {SECTIONS.filter((s) => !s.needs || can(s.needs)).map((s) => {
          const href = base + s.path;
          const active = s.path === "" ? pathname === base : pathname.startsWith(href);
          return (
            <Link key={s.key} href={href} aria-current={active ? "page" : undefined} className={tabClass(active)}>
              {t(`sections.${s.key}`)}
            </Link>
          );
        })}
      </ShellTabs>
      {project.status === "archived" && (
        <TabNotice priority={10}>
          <Notice tone="warning" data-testid="archived-banner">
            {/* Review D-17: read-only because the org has more active projects than its plan allows. */}
            {project.lockedByPlan ? t("lockedByPlan") : t("archived")}
          </Notice>
        </TabNotice>
      )}
    </>
  );
}
