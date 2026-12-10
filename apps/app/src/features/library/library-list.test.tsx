// @vitest-environment jsdom
import { act, cloneElement, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Preset } from "@/api/hooks/library";
import library from "../../../messages/en/library.json";
import { LIBRARY_KINDS } from "./kinds";
import { LibraryList } from "./library-list";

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
vi.mock("@/api/hooks/library", () => ({ useLibraryPresets: () => ({ data: presets, isPending: false, isError: false }) }));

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
