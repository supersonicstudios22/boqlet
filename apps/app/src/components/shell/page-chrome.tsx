"use client";

import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { cn } from "@/lib/utils";

/*
 * Pages declare their chrome (P64, design.md "The app shell"): the shell draws the bars and leaves an empty slot for
 * each part; a page (or a layout) portals its part into the slot. A portal keeps the page's contexts (the project,
 * the BoQ's presence, the sheet's state), which the top bar's own tree doesn't have.
 *
 * Several owners may offer the same slot: a layout's project tabs and, inside a BoQ, the BoQ's tabs. The one with the
 * highest priority shows (the latest on a tie); the others render nothing until it goes.
 */

export type ChromeSlotName =
  /** Breadcrumb segments above the page: 1 the project or the org section, 2 a project section, 3 a sub-object. */
  | "crumb-1"
  | "crumb-2"
  | "crumb-3"
  /** The page's own title, the last segment: the page's `h1`. */
  | "title"
  /** The state chip after the title. */
  | "chip"
  /** The page's actions at the right of the top bar: one primary at most, the rest secondary or in ⋯. */
  | "actions"
  /** The tab row's tabs (the object you are in). */
  | "tabs"
  /** One short notice at the right end of the tab row. */
  | "tabs-end"
  /** The page's one-line notices, full width under the tab row (a run's result, edits not applied yet). */
  | "notices"
  /** The status bar: counts on the left, the selection on the right. */
  | "status-start"
  | "status-end";

class SlotStore {
  private readonly owners = new Map<ChromeSlotName, Map<string, { priority: number; seq: number }>>();
  private readonly listeners = new Set<() => void>();
  private seq = 0;

  add(slot: ChromeSlotName, id: string, priority: number) {
    let owners = this.owners.get(slot);
    if (!owners) this.owners.set(slot, (owners = new Map()));
    owners.set(id, { priority, seq: ++this.seq });
    this.emit();
  }

  remove(slot: ChromeSlotName, id: string) {
    if (this.owners.get(slot)?.delete(id)) this.emit();
  }

  winner(slot: ChromeSlotName): string | undefined {
    let best: { id: string; priority: number; seq: number } | undefined;
    for (const [id, o] of this.owners.get(slot) ?? []) {
      if (!best || o.priority > best.priority || (o.priority === best.priority && o.seq > best.seq)) best = { id, ...o };
    }
    return best?.id;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

interface ChromeContext {
  store: SlotStore;
  nodes: Partial<Record<ChromeSlotName, HTMLElement>>;
  /** A ref callback for the shell's element that holds `slot`. */
  slotRef: (slot: ChromeSlotName) => (node: HTMLElement | null) => void;
}

const Chrome = createContext<ChromeContext | null>(null);

/** The shell's side: holds the slots' elements and who owns each. */
export function PageChromeProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => new SlotStore());
  const [nodes, setNodes] = useState<Partial<Record<ChromeSlotName, HTMLElement>>>({});
  const [refs] = useState(() => new Map<ChromeSlotName, (node: HTMLElement | null) => void>());
  const slotRef = useCallback(
    (slot: ChromeSlotName) => {
      let ref = refs.get(slot);
      if (!ref) {
        ref = (node: HTMLElement | null) =>
          setNodes((current) => (current[slot] === (node ?? undefined) ? current : { ...current, [slot]: node ?? undefined }));
        refs.set(slot, ref);
      }
      return ref;
    },
    [refs],
  );
  const value = useMemo(() => ({ store, nodes, slotRef }), [store, nodes, slotRef]);
  return <Chrome.Provider value={value}>{children}</Chrome.Provider>;
}

/** The shell's element for a slot. Empty while nobody fills it (`:empty`, so bars can hide). */
export function SlotOutlet({ name, className, as: As = "div" }: { name: ChromeSlotName; className?: string; as?: "div" | "span" }) {
  const chrome = useContext(Chrome);
  return <As ref={chrome?.slotRef(name)} data-chrome={name} className={className} />;
}

const noSubscribe = () => () => {};

/**
 * A page's part of the chrome, portalled into the shell's slot. Outside the shell (a unit test, the public share page)
 * it renders in place, so a component that fills the chrome still shows its content.
 */
export function ChromeSlot({ name, priority = 0, children }: { name: ChromeSlotName; priority?: number; children: ReactNode }) {
  const chrome = useContext(Chrome);
  const id = useId();
  const store = chrome?.store;
  useLayoutEffect(() => {
    if (!store) return;
    store.add(name, id, priority);
    return () => store.remove(name, id);
  }, [store, name, id, priority]);
  const winner = useSyncExternalStore(
    store?.subscribe ?? noSubscribe,
    () => store?.winner(name),
    () => undefined,
  );
  if (!chrome) return <>{children}</>;
  const node = chrome.nodes[name];
  if (winner !== id || !node) return null;
  return createPortal(children, node);
}

/** Whether the page is inside the shell (and its chrome slots exist). */
export function useInShell() {
  return useContext(Chrome) !== null;
}

/** A breadcrumb segment: a link, then the separator the next segment needs. */
export function Crumb({ level, href, children, priority, "data-testid": testId }: { level: 1 | 2 | 3; href?: string; children: ReactNode; priority?: number; "data-testid"?: string }) {
  const label = <span className="max-w-56 truncate">{children}</span>;
  return (
    <ChromeSlot name={`crumb-${level}`} priority={priority}>
      {/* Below 768 px the title alone: the crumbs give way (the rail's drawer and the tabs go back). */}
      <div role="listitem" className="flex min-w-0 shrink items-center gap-1.5 max-md:hidden">
        {href ? (
          <Link href={href} className="flex min-w-0 text-muted-foreground hover:text-foreground" data-testid={testId}>
            {label}
          </Link>
        ) : (
          <span className="flex min-w-0 text-muted-foreground" data-testid={testId}>
            {label}
          </span>
        )}
        <span aria-hidden className="text-faint">
          /
        </span>
      </div>
    </ChromeSlot>
  );
}

/**
 * The page's title in the top bar (the last breadcrumb segment, 13 px), as the page's `h1`; its state chip after it.
 * Outside the shell, a plain `h1`.
 */
export function PageTitle({
  children,
  chip,
  priority,
  className,
  "data-testid": testId,
}: {
  children: ReactNode;
  chip?: ReactNode;
  /** A layout's default title (the project's section) is below 0, so the page's own wins. */
  priority?: number;
  className?: string;
  "data-testid"?: string;
}) {
  const inShell = useInShell();
  return (
    <>
      <ChromeSlot name="title" priority={priority}>
        <h1 className={cn(inShell ? "min-w-0 truncate text-bar font-semibold text-foreground-strong" : "text-title", className)} data-testid={testId}>
          {children}
        </h1>
      </ChromeSlot>
      {chip && (
        <ChromeSlot name="chip" priority={priority}>
          {chip}
        </ChromeSlot>
      )}
    </>
  );
}

/** The page's actions in the top bar. */
export function PageActions({ children }: { children: ReactNode }) {
  return <ChromeSlot name="actions">{children}</ChromeSlot>;
}

/** The status bar's left (counts of the view) or right (the selection). */
export function StatusStart({ children, priority }: { children: ReactNode; priority?: number }) {
  return <ChromeSlot name="status-start" priority={priority}>{children}</ChromeSlot>;
}
export function StatusEnd({ children, priority }: { children: ReactNode; priority?: number }) {
  return <ChromeSlot name="status-end" priority={priority}>{children}</ChromeSlot>;
}

/** The page's notices, one line each, under the tab row and over the page body (`Notice row`). */
export function PageNotices({ children }: { children: ReactNode }) {
  return <ChromeSlot name="notices">{children}</ChromeSlot>;
}

/** One short notice at the right end of the tab row. */
export function TabNotice({ children, priority }: { children: ReactNode; priority?: number }) {
  return <ChromeSlot name="tabs-end" priority={priority}>{children}</ChromeSlot>;
}

/**
 * The tabs of the object you are in, in the shell's tab row (one row at a time, P64): a project's tabs, or inside a
 * BoQ the BoQ's tabs instead (a higher `priority`). Outside the shell, a row of its own.
 */
export function ShellTabs({ label, priority, children, "data-testid": testId }: { label: string; priority?: number; children: ReactNode; "data-testid"?: string }) {
  const inShell = useInShell();
  return (
    <ChromeSlot name="tabs" priority={priority}>
      <nav aria-label={label} className={cn("flex min-w-0 flex-1 items-stretch", !inShell && "border-b border-border")} data-testid={testId}>
        {children}
      </nav>
    </ChromeSlot>
  );
}
