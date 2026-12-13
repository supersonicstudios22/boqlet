"use client";

import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Menu } from "lucide-react";
import { extensions } from "@/extensions";
import { NotificationBell } from "@/features/notifications/notification-bell";
import { OrgSwitcher } from "@/features/orgs/org-switcher";
import { useOrg } from "@/features/orgs/org-context";
import { CommandPalette } from "@/features/command-palette/command-palette";
import { Shortcuts } from "./shortcuts";
import { HelpMenu } from "@/features/help/help-menu";
import { Announcements } from "@/features/announcements/announcements";
import { useLeadsProjects } from "@/features/team/leads";
import { tabRowClass } from "@/components/nav-styles";
import { cn } from "@/lib/utils";
import { Crumb, PageChromeProvider, SlotOutlet } from "./page-chrome";
import { ModuleIcon, ORG_ITEMS, RailLink, RailProvider, SideRail, useRail } from "./rail";
import { ThemeSwitch } from "./theme-switch";
import { UserMenu } from "./user-menu";

// The first-run tips (DEC-419) load after the page: no route pays for them before it is interactive (FE-045).
const GuideHost = dynamic(() => import("@/features/guide/guide-tips").then((m) => m.GuideHost), { ssr: false });

/**
 * The frame of every signed-in page (P64, design.md "The app shell"): the side rail, and a column of a 40 px top bar,
 * a 32 px tab row, one-line notices, the page body (the one scroll container) and a 24 px status bar. The page fills
 * the bars through the page chrome's slots (`page-chrome.tsx`); a bar nobody fills is not shown.
 */
export function AppFrame({ rail, tools, notices, children }: { rail: ReactNode; tools?: ReactNode; notices?: ReactNode; children: ReactNode }) {
  const t = useTranslations("shell");
  return (
    <PageChromeProvider>
      <RailProvider>
        <div className="flex h-dvh overflow-hidden bg-background">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:absolute focus:top-1 focus:left-2 focus:z-[60] focus:inline-flex focus:min-h-10 focus:items-center focus:border focus:border-border focus:bg-panel focus:px-3 focus:shadow-menu"
          >
            {t("skipToContent")}
          </a>
          {/* More skip links from the page in view, right after the first ("Skip to the sheet", review C-04). */}
          <div id="skip-links" className="contents" />
          {rail}
          <div className="flex min-w-0 flex-1 flex-col">
            <TopBar tools={tools} />
            <div className={cn(tabRowClass, "hidden has-[[data-chrome]:not(:empty)]:flex")} data-testid="tab-row">
              <SlotOutlet name="tabs" className="flex min-w-0 flex-1 items-stretch empty:hidden" />
              <SlotOutlet name="tabs-end" className="ml-auto flex min-w-0 shrink items-center gap-3 px-3 empty:hidden" />
            </div>
            {/* Review D-57, D-17: the platform's announcements and the plan's notice, one line each, over the page. */}
            <div className="empty:hidden">
              <Announcements />
              {notices}
            </div>
            <SlotOutlet name="notices" className="flex shrink-0 flex-col empty:hidden" />
            {/*
              The page body: the one scroll container. A workspace that fills the screen (the BoQ sheet,
              `data-workspace-fill`) takes it whole, without padding, and scrolls inside its own panels.
            */}
            <main
              id="main"
              className="relative min-h-0 flex-1 overflow-auto px-4 py-4 lg:px-6 has-[[data-workspace-fill]]:flex has-[[data-workspace-fill]]:flex-col has-[[data-workspace-fill]]:overflow-hidden has-[[data-workspace-fill]]:p-0"
            >
              {children}
            </main>
            <StatusBar />
          </div>
        </div>
      </RailProvider>
    </PageChromeProvider>
  );
}

/** The 40 px top bar: the drawer's menu button (below 768 px), the breadcrumb and title, search, notifications, actions. */
function TopBar({ tools }: { tools?: ReactNode }) {
  const t = useTranslations("shell");
  const { setDrawer, drawer } = useRail();
  return (
    <header className="flex h-bar-top shrink-0 items-center gap-2 border-b border-border bg-panel px-3" data-testid="top-bar">
      <button
        type="button"
        onClick={() => setDrawer(true)}
        aria-label={t("openNav")}
        aria-expanded={drawer}
        aria-controls="side-rail"
        className="grid size-control shrink-0 place-items-center rounded-[var(--radius)] text-muted-foreground hover:bg-hover hover:text-foreground md:hidden"
        data-testid="nav-menu"
      >
        <Menu aria-hidden className="size-4" />
      </button>
      <nav aria-label={t("breadcrumb")} className="flex min-w-0 flex-1 items-center gap-2 max-md:min-w-24" data-testid="breadcrumb">
        <div role="list" className="flex min-w-0 items-center gap-1.5 text-bar">
          <SlotOutlet as="span" name="crumb-1" className="contents" />
          <SlotOutlet as="span" name="crumb-2" className="contents" />
          <SlotOutlet as="span" name="crumb-3" className="contents" />
          <div role="listitem" aria-current="page" className="flex min-w-0 items-center">
            <SlotOutlet name="title" className="flex min-w-0" />
          </div>
        </div>
        <SlotOutlet name="chip" className="flex shrink-0 items-center empty:hidden max-sm:hidden" />
      </nav>
      {/* P64: on a phone the title keeps 6rem and the page's actions scroll sideways instead of squeezing it to a letter. */}
      <SlotOutlet name="actions" className="peer flex shrink-0 items-center gap-2 empty:hidden max-md:min-w-0 max-md:shrink max-md:overflow-x-auto" />
      {/*
        P69: search and notifications are the shell's, pinned at the right end, so they stay put while a page's actions
        come and go to their left; a hairline divides the two when the page has actions.
      */}
      {tools && (
        <div className="flex shrink-0 items-center gap-1 border-l border-border pl-2 peer-empty:border-l-0 peer-empty:pl-0" data-testid="top-bar-tools">
          {tools}
        </div>
      )}
    </header>
  );
}

/** The 24 px status bar: counts for the view on the left, the selection on the right; hidden while empty. */
function StatusBar() {
  return (
    <div
      className="hidden h-bar-status shrink-0 items-center gap-4 border-t border-border bg-panel px-3 font-mono text-data text-muted-foreground has-[[data-chrome]:not(:empty)]:flex"
      data-testid="status-bar"
    >
      <SlotOutlet name="status-start" className="flex min-w-0 items-center gap-4 truncate" />
      <SlotOutlet name="status-end" className="ml-auto flex shrink-0 items-center gap-3" />
    </div>
  );
}

/** The org's section as the first breadcrumb segment, where the page is below it ("Library / As modelled"). */
function SectionCrumb({ org }: { org: string }) {
  const t = useTranslations("shell");
  const pathname = usePathname();
  const base = `/${org}`;
  const item = ORG_ITEMS.find((i) => i.href && pathname.startsWith(`${base}${i.href}/`));
  if (!item || item.key === "projects") return null;
  return (
    <Crumb level={1} href={`${base}${item.href}`} priority={-1}>
      {t(`nav.${item.key}`)}
    </Crumb>
  );
}

/** The org's navigation (screens.md "Global chrome"): the core's items, then the modules' (`nav.orgItems`) as they allow. */
export function OrgNavItems({ org }: { org: string }) {
  const t = useTranslations("shell");
  const pathname = usePathname();
  const scope = useOrg();
  const base = `/${org}`;
  // Review D-30: the team view is for owners, admins and project leads.
  const team = useLeadsProjects();
  const modules = extensions("nav.orgItems").filter((e) => !e.visible || e.visible(scope));
  const isActive = (href: string) => (href === "" ? pathname === base : pathname === base + href || pathname.startsWith(`${base}${href}/`));
  return (
    <>
      {ORG_ITEMS.filter(({ key }) => key !== "team" || team).map(({ key, href, icon: Icon }) => (
        <RailLink key={key} href={base + href} icon={<Icon aria-hidden />} label={t(`nav.${key}`)} active={isActive(href)} data-testid={`nav-${key}`} />
      ))}
      {modules.map((e) => {
        const Icon = e.Icon ?? ModuleIcon;
        return <RailLink key={e.id} href={base + e.href} icon={<Icon aria-hidden />} label={<e.Label />} active={isActive(e.href)} data-testid={`nav-module:${e.id}`} />;
      })}
    </>
  );
}

/** The org's rail: the org switcher, the navigation, then Help, theme and account. */
export function OrgRail({ org }: { org: string }) {
  return (
    <>
      <SectionCrumb org={org} />
      <SideRail
        home={`/${org}`}
        top={<OrgSwitcher />}
        nav={<OrgNavItems org={org} />}
        bottom={
          <>
            <HelpMenu />
            <ThemeSwitch rail />
            <UserMenu rail />
          </>
        }
      />
    </>
  );
}

/**
 * The chrome of every `/{org}` route, and of the pages outside it that belong to the person (account, notifications,
 * help; review C-48, `LastOrgShell`), in the org last opened.
 */
export function ShellFrame({ org, notices, children }: { org: string; notices?: ReactNode; children: ReactNode }) {
  return (
    <AppFrame
      rail={<OrgRail org={org} />}
      tools={
        <>
          <CommandPalette />
          <Shortcuts org={org} />
          <NotificationBell />
          <GuideHost />
        </>
      }
      notices={notices}
    >
      {children}
    </AppFrame>
  );
}
