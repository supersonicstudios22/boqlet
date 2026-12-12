"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Activity, Building2, Filter, Gauge, Inbox, Megaphone, Settings, Tags, Users } from "lucide-react";
import { useMe } from "@/api/hooks/me";
import { NotFoundView } from "@/components/errors/not-found-view";
import { AppFrame } from "@/components/shell/shell-frame";
import { Crumb } from "@/components/shell/page-chrome";
import { ModuleIcon, RailLink, SideRail } from "@/components/shell/rail";
import { ThemeSwitch } from "@/components/shell/theme-switch";
import { UserMenu } from "@/components/shell/user-menu";
import { usePageTitle } from "@/lib/page-title";
import { extensions } from "@/extensions";
import { PageLoading } from "@/components/page-loading";

const SECTIONS = ["overview", "funnel", "orgs", "users", "support", "announcements", "plans", "settings", "health"] as const;
const ICONS = { overview: Gauge, funnel: Filter, orgs: Building2, users: Users, support: Inbox, announcements: Megaphone, plans: Tags, settings: Settings, health: Activity } as const;
const href = (s: (typeof SECTIONS)[number]) => (s === "overview" ? "/admin" : `/admin/${s}`);

/** The console's section a path is in: `/admin` is the overview; a path of no core section (a module's) has none. */
export const adminSectionOf = (pathname: string): (typeof SECTIONS)[number] | null =>
  pathname === "/admin" ? "overview" : (SECTIONS.find((s) => s !== "overview" && (pathname === `/admin/${s}` || pathname.startsWith(`/admin/${s}/`))) ?? null);

/**
 * S36's own layout (F19), outside any org: the app's frame (P64) with the console's sections in the rail and
 * "Platform admin" as the first breadcrumb segment. Only platform admins see it; for anyone else it is the not-found
 * page, as the API answers 404 (BR-57).
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations("admin");
  const me = useMe();
  const pathname = usePathname();
  // BUG-103: each section names itself ("Organisations · Platform admin · boqlet"); a module's section keeps the console's title.
  usePageTitle(1, adminSectionOf(pathname) ? t(`nav.${adminSectionOf(pathname)!}`) : null, t("title"));
  if (me.isPending) return <PageLoading />;
  if (me.data?.user.platformRole !== "admin")
    return (
      <main className="mx-auto max-w-3xl px-8">
        <NotFoundView />
      </main>
    );
  const rail = (
    <SideRail
      home="/admin"
      nav={
        <>
          {SECTIONS.map((s) => {
            const target = href(s);
            const Icon = ICONS[s];
            const active = s === "overview" ? pathname === "/admin" : pathname.startsWith(target);
            return <RailLink key={s} href={target} icon={<Icon aria-hidden />} label={t(`nav.${s}`)} active={active} data-testid={`admin-nav-${s}`} />;
          })}
          {/* Modules' sections (`admin.sections`, P36), after the core's. */}
          {extensions("admin.sections").map((section) => {
            const target = `/admin/${section.path}`;
            return (
              <RailLink key={section.path} href={target} icon={<ModuleIcon aria-hidden />} label={<section.Label />} active={pathname.startsWith(target)} data-testid={`admin-nav-module:${section.path}`} />
            );
          })}
        </>
      }
      bottom={
        <>
          <ThemeSwitch rail />
          <UserMenu rail />
        </>
      }
    />
  );
  return (
    <div data-testid="admin-shell" className="contents">
      <AppFrame rail={rail}>
        <Crumb level={1} href="/admin" priority={-1}>
          {t("title")}
        </Crumb>
        {children}
      </AppFrame>
    </div>
  );
}
