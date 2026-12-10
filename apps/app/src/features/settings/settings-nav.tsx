"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { extensions } from "@/extensions";
import { useOrg } from "@/features/orgs/org-context";
import type { OrgAction } from "@/lib/permissions";
import { usePageTitle } from "@/lib/page-title";
import { tabClass } from "@/components/nav-styles";

/** Sections and who sees them (billing: owner; usage, sign-in: owner and admin; audit: also library editors, its Library part, F14, S25, D-26, D-51). */
const SECTIONS: { key: string; action?: OrgAction }[] = [{ key: "general" }, { key: "members" }, { key: "billing", action: "manageBilling" }, { key: "usage", action: "seeUsage" }, { key: "shares", action: "manageShareLinks" }, { key: "sso", action: "seeSso" }, { key: "audit", action: "seeLibraryAudit" }];

export function SettingsNav({ org }: { org: string }) {
  const t = useTranslations("settings");
  const pathname = usePathname();
  const scope = useOrg();
  const { can, org: current } = scope;
  const section = pathname.split("/settings/")[1]?.split("/")[0];
  usePageTitle(2, section && t.has(`nav.${section}`) ? t(`nav.${section}`) : null, t("title"), current.name);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-title">{t("title")}</h1>
      {/* The sections wrap at phone width (BUG-095), as the project header's do. */}
      <nav aria-label={t("title")} className="flex flex-wrap gap-x-6 gap-y-2 border-b border-border">
        {[
          ...SECTIONS.filter((s) => !s.action || can(s.action)).map(({ key }) => ({ key, label: t(`nav.${key}`) as ReactNode })),
          // Module sections (`settings.orgSections`) after the core's.
          ...extensions("settings.orgSections")
            .filter((s) => (!s.action || can(s.action)) && (!s.visible || s.visible(scope)))
            .map((s) => ({ key: s.path, label: <s.Label /> })),
        ].map(({ key: s, label }) => {
          const href = `/${org}/settings/${s}`;
          const active = pathname === href;
          return (
            <Link
              key={s}
              href={href}
              aria-current={active ? "page" : undefined}
              data-testid={`settings-${s}`}
              className={tabClass(active)}
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
