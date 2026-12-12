"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/*
 * The app's keyboard shortcuts (P71): a few letter keys for what people do most, none that a field or the sheet uses.
 * Everywhere in the org's pages: `g` then a letter goes to a page (`g d`, `g p`, `g l`), `?` lists the keys, `[` folds
 * the rail (rail.tsx) and Ctrl+K opens the palette (command-palette.tsx). A screen adds its own `g` keys while it is
 * shown (`useGoKeys`; the BoQ workspace's tabs). Letters never act while the person types or a dialog or menu is open.
 */

/** A `g` waits this long for its second key. */
const CHORD_MS = 1500;

/** The keys that work everywhere, in the order the list shows them (catalogue keys under `shell.shortcuts.keys`). */
const EVERYWHERE = ["palette", "rail", "goDashboard", "goProjects", "goLibrary", "help"] as const;
/** The org pages `g` leads to, by the second key. */
const GO_PAGES: Record<string, string> = { d: "", p: "/projects", l: "/library" };

/** A screen's own keys: what each `g` letter does there, and the catalogue keys of its section in the list. */
interface Scope {
  go: Record<string, () => void>;
  /** The section's heading (under `shell.shortcuts`) and its entries (`{ns}.keys.{key}.key` and `.does`). */
  help?: { ns: string; heading: "workspace"; keys: readonly string[] };
}

let scope: Scope | null = null;
let helpOpen = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Opens the list of shortcuts (the Help menu's item). */
export function openShortcuts() {
  helpOpen = true;
  emit();
}

function setHelp(open: boolean) {
  helpOpen = open;
  emit();
}

/** Typing in a field, or working in a dialog or a menu: the letter keys stay out of the way. */
export function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.closest) return false;
  return el.isContentEditable || !!el.closest("input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=textbox]");
}

/**
 * A screen's `g` keys and its section of the list, while it is mounted (one screen at a time). `go` may change on
 * every render (the latest is used); `help` is a constant of the screen's module.
 */
export function useGoKeys(go: Record<string, () => void>, help?: Scope["help"]) {
  const latest = useRef(go);
  useEffect(() => {
    latest.current = go;
  });
  const letters = Object.keys(go).sort().join("");
  useEffect(() => {
    const own: Scope = { go: Object.fromEntries([...letters].map((k) => [k, () => latest.current[k]?.()])), help };
    scope = own;
    emit();
    return () => {
      if (scope === own) {
        scope = null;
        emit();
      }
    };
  }, [letters, help]);
}

/** The global keys and the list (`?`), in the org's shell. */
export function Shortcuts({ org }: { org: string }) {
  const router = useRouter();
  const pendingG = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typingIn(e.target)) return;
      if (e.key === "?") {
        e.preventDefault();
        setHelp(true);
        return;
      }
      const now = performance.now();
      if (e.key === "g") {
        pendingG.current = now;
        return;
      }
      if (!pendingG.current || now - pendingG.current > CHORD_MS) return;
      pendingG.current = 0;
      const own = scope?.go[e.key];
      if (own) {
        e.preventDefault();
        own();
      } else if (e.key in GO_PAGES) {
        e.preventDefault();
        router.push(`/${org}${GO_PAGES[e.key]}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [org, router]);
  return <ShortcutsDialog />;
}

function ShortcutsDialog() {
  const t = useTranslations("shell.shortcuts");
  const tAll = useTranslations();
  const open = useSyncExternalStore(subscribe, () => helpOpen, () => false);
  const section = useSyncExternalStore(subscribe, () => scope?.help, () => undefined);
  return (
    <Dialog open={open} onOpenChange={setHelp}>
      <DialogContent data-testid="shortcuts-dialog">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("intro")}</DialogDescription>
        </DialogHeader>
        <KeyList heading={t("everywhere")} entries={EVERYWHERE.map((k) => [t(`keys.${k}.key`), t(`keys.${k}.does`)])} />
        {section && (
          <KeyList
            heading={t(section.heading)}
            entries={section.keys.map((k) => [tAll(`${section.ns}.keys.${k}.key` as never), tAll(`${section.ns}.keys.${k}.does` as never)])}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function KeyList({ heading, entries }: { heading: string; entries: [string, string][] }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase">{heading}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        {entries.map(([key, does]) => (
          <div key={key} className="contents">
            <dt className="font-mono whitespace-nowrap">{key}</dt>
            <dd className="text-muted-foreground">{does}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
