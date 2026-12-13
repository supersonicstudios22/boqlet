// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createTranslator } from "use-intl/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import common from "../../../messages/en/common.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = createTranslator({ locale: "en", messages: { boqs, common }, namespace: namespace as "boqs" }) as unknown as ((key: string, values?: Record<string, unknown>) => string) & { has: (key: string) => boolean };
    const fn = (key: string, values?: Record<string, unknown>) => t(key, values);
    fn.has = (key: string) => t.has(key);
    return fn;
  },
}));
vi.mock("@/components/ui/dialog", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogDescription: Pass, DialogFooter: Pass };
});
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...(props as object)} /> }));
vi.mock("@/components/ui/button", () => ({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  Button: ({ loading, reason, reasonClassName, reasonAs, nativeButton, render, variant, ...props }: Record<string, unknown>) => <button {...(props as object)} />,
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
const editor = { can: true };
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "o1", slug: "acme", name: "Acme" }, can: () => editor.can }) }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => (e: unknown) => String(e) }));
const firmNames = { id: "d1", kind: "dictionary", layer: "org", archived: false, defaultForNewProjects: true, permissions: { edit: true } };
vi.mock("@/api/hooks/boqs", () => ({
  usePresets: () => ({ data: [firmNames] }),
  useUpdateInputs: () => ({ mutateAsync: vi.fn() }),
  useGenerate: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));
vi.mock("@/api/hooks/library", () => ({ usePreset: () => ({ data: { id: "rs", layer: "system", name: "As modelled", permissions: {} } }) }));
vi.mock("@/features/guide/use-guide", () => ({ useGuide: () => ({ markSeen: vi.fn(), markLineOpened: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@/api/client", () => ({ api: {} }));

const { RenameLineDialog } = await import("./rename-line-dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  editor.can = true;
  document.body.innerHTML = "";
});

const DOORS = 'Door{expr: IF(family_name = NULL, "", " " + family_name)}{expr: IF(type_name = NULL, "", ", " + type_name)}{expr: IF(p.lines_by_storey, ", " + storey, "")}';
const presets = {
  ruleSet: { versionId: "v1", presetId: "rs", doc: { id: "as-modelled", items: [{ id: "doors", label: "Doors", description: DOORS, match: { ifcClass: "IfcDoor" } }] } },
  classifications: new Map(),
  dictionaries: [],
} as never;
const line = { key: "doors|2|Door CI30 double", ruleId: "doors", ruleKind: "item", description: "Door 2, Door CI30 double", keys: { family_name: "2", type_name: "Door CI30 double" }, codes: {}, location: {} } as never;

function render(node: React.ReactNode) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root!.render(node));
  return document.body;
}
const pick = (scope: string) => act(() => (document.querySelector(`[data-testid=rename-scope-${scope}] input`) as HTMLInputElement).click());

describe("Rename… (DEC-415)", () => {
  it("names the type in every BoQ: a preview, and the save is on for a library editor", () => {
    const page = render(<RenameLineDialog line={line} shownText="Door 2, Door CI30 double" origin="rule" codeSystem={null} presets={presets} onRenameHere={() => undefined} onClose={() => {}} />);
    const input = page.querySelector<HTMLInputElement>("[data-testid=rename-input]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Door T2");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    pick("type");
    expect(page.querySelector("[data-testid=rename-preview]")!.textContent).toBe("This line will read “Door T2”.");
    expect(page.querySelector("[data-testid=rename-scope-type]")!.textContent).toContain("“Door CI30 double” means “Door T2”");
    expect(page.querySelector<HTMLButtonElement>("[data-testid=rename-save]")!.disabled).toBe(false);
  });

  it("says why when the text is an item text, or the person can't change the firm's rules", () => {
    let page = render(<RenameLineDialog line={line} shownText="Internal door" origin="itemText" codeSystem={null} presets={presets} onRenameHere={() => undefined} onClose={() => {}} />);
    pick("type");
    expect(page.querySelector("[data-testid=rename-reason]")!.textContent).toBe(boqs.detail.rename.why.notRuleText.replace(/^\{origin.*?itemText \{(.*?)\}.*\}:/, "$1:"));
    act(() => root!.unmount());
    document.body.innerHTML = "";
    editor.can = false;
    page = render(<RenameLineDialog line={line} shownText="Door 2, Door CI30 double" origin="rule" codeSystem={null} presets={presets} onRenameHere={() => undefined} onClose={() => {}} />);
    pick("type");
    expect(page.querySelector("[data-testid=rename-reason]")!.textContent).toBe(boqs.detail.rename.why.notEditor);
    expect(page.querySelector<HTMLButtonElement>("[data-testid=rename-save]")!.disabled).toBe(true);
  });
});
