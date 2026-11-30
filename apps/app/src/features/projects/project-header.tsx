"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useProjectScope } from "./project-context";
import { usePageTitle } from "@/lib/page-title";
import { tabClass } from "@/components/nav-styles";

/** The project's name, the read-only banner when archived, and the project sub-navigation (screens.md). */
const SECTIONS = [
  { key: "overview", path: "" },
  { key: "models", path: "/models" },
  { key: "boqs", path: "/boqs" },
  { key: "decisions", path: "/decisions" },
  { key: "library", path: "/library" },
  { key: "activity", path: "/activity", needs: "seeAudit" as const },
  { key: "settings", path: "/settings" },
];

export function ProjectHeader({ org }: { org: string }) {
  const t = useTranslations("projects.header");
  const { project, can } = useProjectScope();
  const pathname = usePathname();
  const base = `/${org}/projects/${project.id}`;
  const current = SECTIONS.find((s) => (s.path === "" ? pathname === base : pathname.startsWith(base + s.path)));
  usePageTitle(2, current ? t(`sections.${current.key}`) : null, project.name);
  return (
    <div className="flex flex-col gap-3">
      {/* One line: the project's name, then its sections over one rule (review C-01). */}
      <div className="flex flex-wrap items-end gap-x-8 gap-y-2 border-b border-border">
        <div className="flex items-baseline gap-3 pb-1.5">
          <h1 className="text-title" data-testid="project-title">
            {project.name}
          </h1>
          {project.code && <span className="label-caps text-muted-foreground">{project.code}</span>}
        </div>
        <nav aria-label={t("nav")} className="flex flex-wrap gap-x-6 gap-y-2">
        {SECTIONS.filter((s) => !s.needs || can(s.needs)).map((s) => {
          const href = base + s.path;
          const active = s.path === "" ? pathname === base : pathname.startsWith(href);
          return (
            <Link
              key={s.key}
              href={href}
              aria-current={active ? "page" : undefined}
              className={tabClass(active)}
            >
              {t(`sections.${s.key}`)}
            </Link>
          );
        })}
        </nav>
      </div>
      {project.status === "archived" && (
        <p className="rounded-[var(--radius)] border border-border bg-muted px-3 py-2" role="status" data-testid="archived-banner">
          {/* Review D-17: read-only because the org has more active projects than its plan allows. */}
          {project.lockedByPlan ? t("lockedByPlan") : t("archived")}
        </p>
      )}
    </div>
  );
}
