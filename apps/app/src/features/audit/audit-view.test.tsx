// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditEvent } from "@/api/hooks/audit";
import audit from "../../../messages/en/audit.json";
import projects from "../../../messages/en/projects.json";
import { AuditView } from "./audit-view";

// As in rule-set-editor.test.tsx: the app's React with use-intl's core translator; dates in a fixed form.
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
    useFormatter: () => ({ dateTime: (d: Date) => d.toISOString() }),
  };
});

const events: AuditEvent[] = [
  { id: "e1", actorKind: "user", actor: { id: "u1", name: "Ana" } as AuditEvent["actor"], action: "run.completed", entityType: "run", entityId: "r1",
    subject: { name: "Duplex quantities", path: "projects/p1/boqs/b1" }, at: "2026-12-02T10:00:00Z" },
  { id: "e2", actorKind: "user", actor: { id: "u1", name: "Ana" } as AuditEvent["actor"], action: "model_version.created", entityType: "modelVersion", entityId: "v1",
    subject: { name: "Garage v2", path: "projects/p1/models/m1" }, at: "2026-12-02T09:00:00Z" },
  { id: "e3", actorKind: "user", actor: { id: "u1", name: "Ana" } as AuditEvent["actor"], action: "decision.set", entityType: "decision", entityId: "d1",
    subject: { name: "name:material:Beton MB30" }, at: "2026-12-02T08:00:00Z" },
  { id: "e4", actorKind: "system", action: "project.updated", entityType: "project", entityId: "p1", at: "2026-12-02T07:00:00Z" },
];

vi.mock("@/api/hooks/audit", () => ({
  useAuditPages: () => ({ data: { pages: [{ items: events }] }, isPending: false, hasNextPage: false }),
  useAuditActors: () => ({ data: [] }),
  auditCsv: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({ useMutation: () => ({ mutate: vi.fn(), isPending: false }) }));
// Plain controls, as in resolution-editor.test.tsx (the UI kit's copies don't render under jsdom's React).
vi.mock("@/components/ui/button", () => ({ Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} /> }));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
vi.mock("@/components/native-select", () => ({ NativeSelect: (props: Record<string, unknown>) => <select {...props} /> }));
vi.mock("lucide-react", () => ({ Download: () => null }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/features/orgs/org-context", () => ({ useOrgScope: () => ({ org: { slug: "studio" } }) }));
// Every row, without measuring (jsdom has no layout).
vi.mock("@/components/virtual-rows", () => ({
  VirtualRows: <T,>({ items, header, renderRow }: { items: T[]; header?: ReactNode; renderRow: (item: T) => ReactNode }) => (
    <div>
      {header}
      {items.map((item, i) => (
        <div key={i}>{renderRow(item)}</div>
      ))}
    </div>
  ),
}));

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
      <NextIntlClientProvider locale="en" messages={{ audit, projects, common: {} }} onError={(e) => { throw e; }}>
        <AuditView scope={{ kind: "project", projectId: "p1" }} fileName="audit.csv" />
      </NextIntlClientProvider>,
    ),
  );
  return el;
}

describe("the project's Activity tab (review C-51, G-019)", () => {
  it("names each row's subject after its kind, linked to its page when it has one", () => {
    const el = mount();
    const on = [...el.querySelectorAll<HTMLElement>('[data-testid="audit-on"]')];
    expect(on.map((cell) => cell.textContent)).toEqual(["Run “Duplex quantities”", "Model version “Garage v2”", "Answer “Beton MB30”", "Project"]);
    const links = on.map((cell) => cell.querySelector("a")?.getAttribute("href") ?? null);
    expect(links).toEqual(["/studio/projects/p1/boqs/b1", "/studio/projects/p1/models/m1", null, null]);
    // A subject without a page (a decision) is named, not linked; a row without a subject shows its kind alone.
    expect(on[2]!.querySelector('[data-testid="activity-subject"]')?.tagName).toBe("SPAN");
    expect(on[3]!.querySelector('[data-testid="activity-subject"]')).toBeNull();
  });
});
