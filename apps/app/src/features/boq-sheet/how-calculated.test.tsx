// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createTranslator } from "use-intl/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LineDetail } from "@/api/hooks/sheet";
import boqs from "../../../messages/en/boqs.json";
import library from "../../../messages/en/library.json";
import units from "../../../messages/en/units.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, library, units } as never, namespace: namespace as never }),
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/i18n/boq-format", () => ({
  useBoqFormat: () => ({ number: (v: number) => String(v), quantity: (v: number) => String(v), dateTime: (d: Date) => d.toISOString().slice(0, 10) }),
}));

vi.mock("lucide-react", () => ({ ChevronDown: () => null, ChevronRight: () => null }));

const { HowCalculated } = await import("./how-calculated");
const { lexicon } = await import("@/features/library/lib/readable");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const SETTINGS = "contradiction:volume:IfcWall:Party Wall";
const PROJECT = "contradiction:thickness:IfcWall:Party Wall";

/** A party wall line: two elements the firm's settings answered for, one a person in the project answered. */
const line = {
  key: "walls|party",
  unit: "m3",
  trace: {
    formula: "volume",
    params: {},
    elements: [
      { guid: "g1", quantity: 1, decisions: [{ questionId: SETTINGS, answer: "geometry", source: "settings" }] },
      { guid: "g2", quantity: 2, decisions: [{ questionId: SETTINGS, answer: "geometry", source: "settings" }, { questionId: PROJECT, answer: "reported", by: "Ana", at: "2026-12-01T10:00:00Z" }] },
    ],
    steps: [
      { kind: "start", code: "trace.start.volume", params: { count: 2 }, value: 3, unit: "m3", elements: ["g1", "g2"] },
      { kind: "result", code: "trace.result", params: {}, value: 3, unit: "m3" },
    ],
  },
} as unknown as LineDetail;

function render(questionHref: ((id: string) => string) | null) {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() =>
    root!.render(
      <HowCalculated line={line} slots={{}} lex={lexicon({}, (n) => n)} libraryHref={null} questionHref={questionHref} modelNames={new Map()} describe={() => undefined} onSelect={() => {}} />,
    ),
  );
  return host;
}

/** Review G-012 (E-46): an answer the firm's resolution settings gave links to its question, where the project changes it. */
describe("How it is calculated: answers the firm's settings gave", () => {
  it("links a settings answer to the Questions tab on its question; a project's own answer has no link", () => {
    const host = render((id) => `/acme/projects/p/boqs/b?tab=questions&question=${encodeURIComponent(id)}`);
    const decisions = [...host.querySelectorAll<HTMLElement>("[data-testid=how-decision]")];
    expect(decisions.map((d) => d.dataset.question)).toEqual([SETTINGS, PROJECT]);
    const [settings, project] = decisions;
    expect(settings!.textContent).toContain("Per the firm’s resolution settings: the value measured from the geometry (2 elements).");
    const link = settings!.querySelector<HTMLAnchorElement>("[data-testid=how-decision-question]")!;
    expect(link.textContent).toBe("Change it for this project");
    expect(link.getAttribute("href")).toBe(`/acme/projects/p/boqs/b?tab=questions&question=${encodeURIComponent(SETTINGS)}`);
    expect(project!.textContent).toContain("Ana’s decision");
    expect(project!.querySelector("[data-testid=how-decision-question]")).toBeNull();
  });

  it("has no link where there is no Questions tab (the share page)", () => {
    const host = render(null);
    expect(host.querySelectorAll("[data-testid=how-decision]")).toHaveLength(2);
    expect(host.querySelector("[data-testid=how-decision-question]")).toBeNull();
  });
});
