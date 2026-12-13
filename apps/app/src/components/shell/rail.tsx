"use client";

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Folder, LayoutGrid, Library, Puzzle, Settings, Users, X } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { railItemClass } from "@/components/nav-styles";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

/*
 * The side rail (P64, design.md "The app shell"): 52 px of icons, or 232 px with labels. Open on a first visit (plan
 * §5.1: the labels and their hints teach the places), then as the person left it; the choice is kept per browser; `[`
 * toggles it outside text fields. Below 768 px it is a drawer opened from the top bar's menu button, over the page.
 */

const KEY = "boqlet-rail";
/** The key that toggles the rail (shown beside "Collapse"). */
const RAIL_KEY = "[";
const EVENT = "boqlet-rail";

function readOpen(): boolean {
  try {
    const stored = localStorage.getItem(KEY);
    // No choice made yet: a first visit opens it.
    return stored === null ? true : stored === "open";
  } catch {
    return false;
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

function writeOpen(open: boolean) {
  try {
    localStorage.setItem(KEY, open ? "open" : "closed");
  } catch {
    // Private mode: the choice lasts for the page.
  }
  window.dispatchEvent(new Event(EVENT));
}

interface RailState {
  /** Expanded (labels shown); in the drawer always true. */
  open: boolean;
  toggle: () => void;
  /** Below 768 px: the drawer is shown. */
  drawer: boolean;
  setDrawer: (open: boolean) => void;
  /** The logo's movement after the person toggled the rail (fold on collapse, unfold on expand); none on a load. */
  motion: "fold" | "unfold" | null;
}

const Rail = createContext<RailState>({ open: false, toggle: () => {}, drawer: false, setDrawer: () => {}, motion: null });

export const useRail = () => useContext(Rail);

/** Whether a key press happened in a text field (where `[` is a character, not a shortcut). */
function inTextField(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.getAttribute("role") === "textbox";
}

export function RailProvider({ children }: { children: ReactNode }) {
  const stored = useSyncExternalStore(subscribe, readOpen, () => false);
  const [drawer, setDrawer] = useState(false);
  const [motion, setMotion] = useState<"fold" | "unfold" | null>(null);
  const toggle = useCallback(() => {
    const next = !readOpen();
    setMotion(next ? "unfold" : "fold");
    writeOpen(next);
  }, []);
  const pathname = usePathname();
  // A page change closes the drawer.
  const [at, setAt] = useState(pathname);
  if (at !== pathname) {
    setAt(pathname);
    setDrawer(false);
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === RAIL_KEY && !e.ctrlKey && !e.metaKey && !e.altKey && !inTextField(e.target) && !e.defaultPrevented) {
        e.preventDefault();
        toggle();
      }
      if (e.key === "Escape") setDrawer(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);
  return <Rail.Provider value={{ open: stored || drawer, toggle, drawer, setDrawer, motion }}>{children}</Rail.Provider>;
}

/**
 * An item of the rail as a link: its icon, its label when open, its label as a tooltip when collapsed. A core item
 * (`nav-{key}`) with a hint in `shell.navHints` shows it too (plan §5.1: Library is "Measuring rules, item lists,
 * names"): as a sub-label when open, after the label in the tooltip when collapsed, and always as the link's description.
 */
export function RailLink({ href, icon, label, active, "data-testid": testId }: { href: string; icon: ReactNode; label: ReactNode; active: boolean; "data-testid"?: string }) {
  const { open } = useRail();
  const t = useTranslations("shell");
  const key = testId?.startsWith("nav-") ? testId.slice(4) : null;
  const hint = key && /^[a-z]+$/.test(key) && t.has(`navHints.${key}`) ? t(`navHints.${key}`) : null;
  const tip = open ? null : hint ? (
    <>
      <span className="block font-medium">{label}</span>
      <span className="block">{hint}</span>
    </>
  ) : label;
  return (
    <Tooltip content={tip} side="right" off={open}>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={railItemClass(active, open && hint ? "h-auto min-h-[34px] py-1" : undefined)}
        data-testid={testId}
        aria-label={open ? undefined : typeof label === "string" ? label : undefined}
        aria-description={hint ?? undefined}
      >
        {icon}
        {open && hint ? (
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{label}</span>
            <span aria-hidden className="truncate text-[11px] leading-tight font-normal text-faint">
              {hint}
            </span>
          </span>
        ) : (
          <span className={cn("truncate", !open && "sr-only")}>{label}</span>
        )}
      </Link>
    </Tooltip>
  );
}

/**
 * The look of a rail item that opens a menu (the org switcher, Help, the theme, the account): pass it as a menu
 * trigger's `render`, with the icon and label as children.
 */
export function RailButton({ className, children, ...props }: React.ComponentProps<"button">) {
  return (
    <button type="button" className={cn(railItemClass(false), "w-full text-left", className)} {...props}>
      {children}
    </button>
  );
}

/** A rail item's label: shown when the rail is open, read by screen readers always. */
export function RailLabel({ children, className, "data-testid": testId }: { children: ReactNode; className?: string; "data-testid"?: string }) {
  const { open } = useRail();
  return (
    <span className={cn("min-w-0 flex-1 truncate", !open && "sr-only", className)} data-testid={testId}>
      {children}
    </span>
  );
}

/** The core's org navigation items (screens.md "Global chrome") and their icons. */
export const ORG_ITEMS = [
  { key: "dashboard", href: "", icon: LayoutGrid },
  { key: "projects", href: "/projects", icon: Folder },
  { key: "library", href: "/library", icon: Library },
  { key: "team", href: "/team", icon: Users },
  { key: "settings", href: "/settings", icon: Settings },
] as const;

/** The fallback icon of a module's nav item that brings none. */
export const ModuleIcon = Puzzle;

/**
 * The rail itself: the logo, `top` (the org switcher), the nav, and `bottom` (Help, theme, account), then the collapse
 * toggle. A landmark (`nav`); the collapse toggle exposes `aria-expanded`.
 */
export function SideRail({ home, top, nav, bottom }: { home: string; top?: ReactNode; nav: ReactNode; bottom: ReactNode }) {
  const t = useTranslations("shell");
  const { open, toggle, drawer, setDrawer, motion } = useRail();
  // The full logo when open, the mark when collapsed (the drawer is always open). Expanding plays the unfold, as the rail
  // is wide at once; collapsing shows the mark at once, since the fold holds the wordmark for its first 300 ms and the
  // 52 px rail is narrower than it (P69).
  const logo = drawer ? "wordmark" : open ? (motion === "unfold" ? "unfold" : "wordmark") : "mark";
  return (
    <>
      {drawer && <div className="fixed inset-0 z-40 bg-black/40 md:hidden" aria-hidden onClick={() => setDrawer(false)} />}
      <aside
        id="side-rail"
        aria-label={t("rail.label")}
        data-open={open ? "true" : "false"}
        data-testid="side-rail"
        className={cn(
          "z-50 flex h-dvh shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-border bg-panel transition-[width] duration-150 ease-out motion-reduce:transition-none",
          open ? "w-rail-open" : "w-rail",
          drawer ? "fixed inset-y-0 left-0 flex w-rail-open shadow-menu md:static md:shadow-none" : "hidden md:flex",
        )}
      >
        <div className="flex h-bar-top shrink-0 items-center gap-2 px-[9px]">
          <Link href={home} aria-label={t("home", { appName: "boqlet" })} className="flex h-[34px] min-w-[34px] items-center justify-center rounded-[var(--radius)] px-1.5 hover:bg-hover" data-testid="wordmark">
            <Logo state={logo} frame="fit" decorative className="text-[20px]" />
          </Link>
          {drawer && (
            <button type="button" onClick={() => setDrawer(false)} aria-label={t("closeNav")} className="ml-auto grid size-control place-items-center rounded-[var(--radius)] text-faint hover:bg-hover hover:text-foreground md:hidden">
              <X aria-hidden className="size-4" />
            </button>
          )}
        </div>
        {top && <div className="px-[9px] pb-2">{top}</div>}
        <nav aria-label={t("mainNav")} className="flex flex-col gap-0.5 px-[9px] py-1">
          {nav}
        </nav>
        <div className="mt-auto flex flex-col gap-0.5 px-[9px] pt-2 pb-1">{bottom}</div>
        <div className="hidden border-t border-border px-[9px] py-2 md:block">
          <Tooltip content={open ? null : t("rail.expand")} side="right" off={open}>
            <button
              type="button"
              onClick={toggle}
              aria-expanded={open}
              aria-controls="side-rail"
              aria-label={open ? undefined : t("rail.expand")}
              className={cn(railItemClass(false), "w-full")}
              data-testid="rail-toggle"
            >
              {open ? <ChevronLeft aria-hidden /> : <ChevronRight aria-hidden />}
              <span className={cn("flex-1 truncate text-left", !open && "sr-only")}>{t("rail.collapse")}</span>
              {open && <kbd className="rounded-[var(--radius)] border border-border px-1 font-mono text-[11px] text-muted-foreground">{RAIL_KEY}</kbd>}
            </button>
          </Tooltip>
        </div>
      </aside>
    </>
  );
}
