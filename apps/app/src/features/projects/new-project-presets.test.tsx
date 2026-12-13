// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import projects from "../../../messages/en/projects.json";
import boqs from "../../../messages/en/boqs.json";
import library from "../../../messages/en/library.json";
import common from "../../../messages/en/common.json";

/**
 * QA BUG-141: until the presets request returned, the new-project form read "Rule set: None" and listed a dictionary
 * by its raw version id (the firm's rule set and names appeared 3 s later). While the presets load, the pickers say so.
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { projects, boqs, library, common } as never, namespace: namespace as never }) };
});
vi.mock("@tanstack/react-query", () => ({ useQueries: () => [] }));
vi.mock("@/api/client", () => ({ api: {} }));
vi.mock("@/features/orgs/org-context", () => ({ useOrgScope: () => null }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children?: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled }: { children?: ReactNode; onClick?: () => void; disabled?: boolean }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
// lucide sits in the workspace root with its own React (rule-set-editor.test.tsx); the icons aren't under test.
vi.mock("lucide-react", () => ({ ArrowUp: () => null, ArrowDown: () => null }));

type Version = { id: string; number: number; status: "published" };
const v = (id: string, number: number): Version => ({ id, number, status: "published" });
const preset = (id: string, kind: string, name: string, latest: Version) => ({ id, kind, name, slug: id, layer: "org", latestPublishedVersion: latest });
const all = [preset("rs", "rule_set", "Firm rules", v("rs-v2", 2)), preset("cl", "classification", "Firm codes", v("cl-v1", 1)), preset("dc", "dictionary", "Firm names", v("dc-v1", 1))];
const state = vi.hoisted(() => ({ loaded: false }));
const catalogue = () => {
  const list = state.loaded ? all : [];
  const byVersion = new Map(list.map((p) => [p.latestPublishedVersion.id, { preset: p, version: p.latestPublishedVersion }]));
  return { presets: { isPending: !state.loaded }, list, byVersion, versionsOf: () => [], showExamples: false, setShowExamples: vi.fn() };
};
vi.mock("@/api/hooks/boqs", () => ({ usePresetCatalogue: () => catalogue() }));

const { NewProjectPresets } = await import("./new-project-presets");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});
function render() {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<NewProjectPresets orgId="o1" presets={{ ruleSetVersionId: "rs-v2", classificationVersionIds: ["cl-v1"], dictionaryVersionIds: ["dc-v1"] } as never} onChange={() => {}} />));
  return host;
}
/** The pickers, after "Change…" (ease-of-use plan §6: folded into one line until then). */
function renderOpen() {
  const host = render();
  const change = [...host.querySelectorAll("button")].find((b) => b.textContent === projects.new.presetsChange)!;
  act(() => change.click());
  return host;
}

describe("the new-project form's presets", () => {
  it("say they are loading, not \"None\" or a raw version id, until the presets are known", () => {
    state.loaded = false;
    const host = renderOpen();
    const text = host.textContent ?? "";
    expect(text).not.toContain("None");
    expect(text).not.toContain("dc-v1");
    expect(text).not.toContain("cl-v1");
    expect(text).toContain(common.loading);
    expect(host.querySelector<HTMLSelectElement>("[data-testid=rule-set-select]")!.disabled).toBe(true);
  });

  it("fold into one line that names them", () => {
    state.loaded = true;
    const host = render();
    expect(host.querySelector("[data-testid=rule-set-select]")).toBeNull();
    const summary = host.querySelector("[data-testid=new-project-presets-summary]")!.textContent ?? "";
    expect(summary).toContain("Measured with Firm rules");
    expect(summary).toContain("Items: Firm codes");
    expect(summary).toContain("Names: 1 list");
  });

  it("name the firm's presets once they are known", () => {
    state.loaded = true;
    const host = renderOpen();
    const text = host.textContent ?? "";
    expect(text).toContain("Firm rules");
    expect(text).toContain("Firm names");
    expect(text).not.toContain(common.loading);
    expect(host.querySelector<HTMLSelectElement>("[data-testid=rule-set-select]")!.value).toBe("rs");
  });
});
