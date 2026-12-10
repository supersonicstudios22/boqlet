"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMe } from "@/api/hooks/me";
import { NotFoundView } from "@/components/errors/not-found-view";
import { NavMenu } from "@/components/shell/nav-menu";
import { ThemeSwitch } from "@/components/shell/theme-switch";
import { UserMenu } from "@/components/shell/user-menu";
import { Wordmark } from "@/components/shell/wordmark";
import { usePageTitle } from "@/lib/page-title";
import { navItemClass } from "@/components/nav-styles";
import { extensions } from "@/extensions";

const SECTIONS = ["overview", "funnel", "orgs", "users", "support", "announcements", "plans", "settings", "health"] as const;
const href = (s: (typeof SECTIONS)[number]) => (s === "overview" ? "/admin" : `/admin/${s}`);

/** The console's section a path is in: `/admin` is the overview; a path of no core section (a module's) has none. */
export const adminSectionOf = (pathname: string): (typeof SECTIONS)[number] | null =>
  pathname === "/admin" ? "overview" : (SECTIONS.find((s) => s !== "overview" && (pathname === `/admin/${s}` || pathname.startsWith(`/admin/${s}/`))) ?? null);

/**
 * S36's own layout (F19), outside any org: a top bar and the console's sections. Only platform
 * admins see it; for anyone else it is the not-found page, as the API answers 404 (BR-57).
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations("admin");
  const me = useMe();
  const pathname = usePathname();
  // BUG-103: each section names itself ("Organisations · Platform admin · boqlet"); a module's section keeps the console's title.
  usePageTitle(1, adminSectionOf(pathname) ? t(`nav.${adminSectionOf(pathname)!}`) : null, t("title"));
  if (me.isPending) return <div className="min-h-dvh" aria-busy="true" />;
  if (me.data?.user.platformRole !== "admin")
    return (
      <main className="mx-auto max-w-3xl px-8">
        <NotFoundView />
      </main>
    );
  const nav = (
    <nav aria-label={t("nav.label")} className="flex flex-col gap-px py-3">
      {SECTIONS.map((s) => {
        const target = href(s);
        const active = s === "overview" ? pathname === "/admin" : pathname.startsWith(target);
        return (
          <Link
            key={s}
            href={target}
            aria-current={active ? "page" : undefined}
            data-testid={`admin-nav-${s}`}
            className={navItemClass(active)}
          >
            {t(`nav.${s}`)}
          </Link>
        );
      })}
      {/* Modules' sections (`admin.sections`, P36), after the core's. */}
      {extensions("admin.sections").map((section) => {
        const target = `/admin/${section.path}`;
        return (
          <Link key={section.path} href={target} aria-current={pathname.startsWith(target) ? "page" : undefined}
            data-testid={`admin-nav-module:${section.path}`} className={navItemClass(pathname.startsWith(target))}>
            <section.Label />
          </Link>
        );
      })}
    </nav>
  );
  // BUG-098: below 1024 px the sections fold into the top bar's menu, as the org's navigation does.
  return (
    <div className="grid min-h-dvh grid-cols-1 grid-rows-[48px_1fr] lg:grid-cols-[208px_1fr]" data-testid="admin-shell">
      <header className="flex min-w-0 items-center gap-2 border-b border-border px-4 sm:gap-4 lg:col-span-2">
        <NavMenu>{nav}</NavMenu>
        <Link href="/admin">
          <Wordmark />
        </Link>
        <span className="h-5 w-px bg-border" aria-hidden />
        <span className="label-caps min-w-0 truncate text-muted-foreground">{t("title")}</span>
        <div className="flex-1" />
        <ThemeSwitch />
        <UserMenu />
      </header>
      <aside className="hidden border-r border-border lg:block">{nav}</aside>
      <main id="main" className="min-w-0 px-4 py-6 lg:px-8">
        {children}
      </main>
    </div>
  );
}
