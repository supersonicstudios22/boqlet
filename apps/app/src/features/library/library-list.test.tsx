// @vitest-environment jsdom
import { act, cloneElement, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Preset } from "@/api/hooks/library";
import library from "../../../messages/en/library.json";
import { LIBRARY_KINDS } from "./kinds";
import { LibraryList, standardState } from "./library-list";

// As in rule-set-editor.test.tsx: the app's React with use-intl's core translator, plain controls.
vi.mock("next-intl", async () => {
  const React = await import("react");
  const { createTranslator } = await import("use-intl/core");
  type Config = { locale: string; messages: Record<string, unknown>; onError?: (e: Error) => void };
  const Ctx = React.createContext<Config | null>(null);
  return {
    NextIntlClientProvider: ({ children, ...config }: Config & { children: ReactNode }) => React.createElement(Ctx.Provider, { value: config }, children),
    useTranslations: (namespace?: string) => {
      const config = React.useContext(Ctx)!;
      return React.useMemo(() => createTranslator({ locale: config.locale, messages: config.messages as never, namespace: namespace as never, onError: config.onError as never }), [config, namespace]);
    },
  };
});
// The tooltip's content as an attribute on its trigger, so the test reads which hint each trigger passes (the global
// unit-test mock renders the trigger alone; the browser suite tests the tooltip itself, DEC-177).
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ content, children }: { content: ReactNode; children: ReactElement<Record<string, unknown>> }) =>
    content === undefined || content === null || content === "" ? children : cloneElement(children, { "data-tip": String(content) }),
  TooltipProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/components/native-select", () => ({ NativeSelect: (props: Record<string, unknown>) => <select {...props} /> }));
vi.mock("@/components/ui/table", () => ({
  Table: (props: Record<string, unknown>) => <table {...props} />,
  TableHeader: (props: Record<string, unknown>) => <thead {...props} />,
  TableBody: (props: Record<string, unknown>) => <tbody {...props} />,
  TableRow: (props: Record<string, unknown>) => <tr {...props} />,
  TableHead: (props: Record<string, unknown>) => <th {...props} />,
  TableCell: (props: Record<string, unknown>) => <td {...props} />,
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ usePathname: () => "/studio/library", useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "o1", slug: "studio" } }) }));
vi.mock("@/i18n/use-relative-time", () => ({ useRelativeTime: () => () => "today" }));
const presets: Partial<Preset>[] = [
  { id: "p1", kind: "rule_set", layer: "org", name: "House rules", starred: true, defaultForNewProjects: true, usedByCount: 2 },
  { id: "p2", kind: "rule_set", layer: "org", name: "Plain rules", usedByCount: 0 },
];
vi.mock("@/api/hooks/library", () => ({ useLibraryPresets: () => ({ data: presets, isPending: false, isError: false }), useParentRebase: () => ({ data: undefined }) }));
vi.mock("@/components/ui/dropdown-menu", () => ({ DropdownMenu: () => null, DropdownMenuContent: () => null, DropdownMenuItem: () => null, DropdownMenuTrigger: () => null }));

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function mount() {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  act(() =>
    root!.render(
      <NextIntlClientProvider locale="en" messages={{ library }} onError={(e) => { throw e; }}>
        <LibraryList canCreate={false} />
      </NextIntlClientProvider>,
    ),
  );
  return el;
}

describe("the Library's hints (review C-52, C-58b, G-018)", () => {
  it("each kind tab passes its glossary hint to the tooltip", () => {
    const el = mount();
    for (const kind of LIBRARY_KINDS) {
      const tab = el.querySelector<HTMLElement>(`[data-testid="library-kind-${kind}"]`)!;
      expect(tab.dataset.tip, kind).toBe(library.hints[kind as keyof typeof library.hints]);
      expect(tab.tagName).toBe("BUTTON");
    }
  });

  it("the starred and default tags explain themselves on a focusable mark, not a native title", () => {
    const el = mount();
    const row = el.querySelector<HTMLElement>('[data-preset="p1"]')!;
    const marks = [...row.querySelectorAll<HTMLButtonElement>("button[data-tip]")];
    expect(marks.map((b) => [b.textContent, b.dataset.tip])).toEqual([
      [library.preset.starred, library.preset.starredHint],
      [library.preset.default, library.preset.defaultHint],
    ]);
    // The hint is each mark's accessible description too.
    for (const mark of marks) expect(document.getElementById(mark.getAttribute("aria-describedby")!)?.textContent).toBe(mark.dataset.tip);
    expect(row.querySelector("[title]")).toBeNull();
  });
});

describe("Your firm's standard (plan §5.1)", () => {
  const p = (over: Partial<Preset>): Preset => ({ id: "x", kind: "rule_set", layer: "org", slug: "x", name: "X", archived: false, ...over }) as Preset;

  it("is none yet without a firm preset of the kind; built-in, archived and example ones don't count", () => {
    expect(standardState([p({ layer: "system" }), p({ archived: true }), p({ example: true })], "rule_set")).toEqual({ state: "none" });
    expect(standardState([p({ kind: "dictionary" })], "classification")).toEqual({ state: "none" });
  });

  it("speaks for the default for new projects, then a starred one, then the last edited", () => {
    const old = p({ id: "old", updatedAt: "2026-01-01T00:00:00Z", latestPublishedVersion: { id: "v", status: "published", number: 2 } });
    const recent = p({ id: "recent", updatedAt: "2026-06-01T00:00:00Z", latestPublishedVersion: { id: "v", status: "published", number: 1 } });
    const starred = p({ id: "starred", starred: true, latestPublishedVersion: { id: "v", status: "published", number: 1 } });
    const fallback = standardState([old, recent], "rule_set");
    expect(fallback.state !== "none" && fallback.preset.id).toBe("recent");
    const star = standardState([old, recent, starred], "rule_set");
    expect(star.state !== "none" && star.preset.id).toBe("starred");
    expect(standardState([old, starred, p({ id: "d", defaultForNewProjects: true, latestPublishedVersion: { id: "v", status: "published", number: 4 } })], "rule_set")).toMatchObject({ state: "published", number: 4, isDefault: true });
  });

  it("a draft's problems come before publishing it, and publishing names the next version", () => {
    const published = { id: "v", status: "published" as const, number: 3 };
    expect(standardState([p({ latestPublishedVersion: published, draft: { id: "d", status: "draft", problemCount: 2 } })], "rule_set")).toMatchObject({ state: "problems", problems: 2 });
    expect(standardState([p({ latestPublishedVersion: published, draft: { id: "d", status: "draft", problemCount: 0 } })], "rule_set")).toMatchObject({ state: "draft", next: 4 });
    expect(standardState([p({ draft: { id: "d", status: "draft" } })], "rule_set")).toMatchObject({ state: "draft", next: 1 });
  });
});
