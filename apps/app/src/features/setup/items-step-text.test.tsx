// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import setup from "../../../messages/en/setup.json";
import classificationEditor from "../../../messages/en/classificationEditor.json";

/**
 * Review C-36b (G-043): under a row's chosen code, step 2 shows that code's item text. While the preview reruns after
 * a new choice, its line still carries the previous code and that code's text: the row must not show it.
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { setup, classificationEditor } as never, namespace: namespace as never }),
    useFormatter: () => ({ number: (n: number) => String(n) }),
    useLocale: () => "en",
  };
});
vi.mock("next/link", () => ({ default: (props: Record<string, unknown>) => <a {...props} /> }));
vi.mock("@/components/ui/button", () => ({
  // variant, size and render are styling only here
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => !["variant", "size", "render", "nativeButton"].includes(k)))} />,
}));
const ruleSet = { items: [{ id: "walls", label: "Walls" }], derived: [], manual: [], params: {} };
vi.mock("@/api/hooks/library", () => ({ usePresetVersion: () => ({ data: { doc: ruleSet } }) }));
// The engine fills a template (`item-text-sample`); here the template is shown as it is, to tell which code's it is.
vi.mock("@/features/library/classification/item-text-box", () => ({ ItemTextWords: ({ template }: { template: string }) => <span>{template}</span> }));

const { ItemsStep } = await import("./items-step");
const { PreviewResultContext } = await import("@/features/library/preview/preview-context");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const codeList = {
  id: "acme",
  name: "ACME",
  codes: [
    { code: "C", title: "Foundations", description: "Foundations: {type}" },
    { code: "D", title: "Walls", description: "Walls: {material}" },
  ],
};
const docWith = (code: string) => ({ codeList, map: { rules: [{ id: "t-walls", match: { ruleId: "walls" }, code, priority: 5 }] } });
const previewWith = (code: string, text: string) => ({ lines: [{ ruleId: "walls", quantity: 10, unit: "m2", keys: {}, codes: { acme: { system: "acme", code, title: code, path: [], text } } }] });

function render(code: string, preview: ReturnType<typeof previewWith>) {
  const draft = { doc: docWith(code), setDoc: vi.fn(), flush: vi.fn() };
  const rules = { id: "rs", draft: { id: "rs-d", etag: "1" } };
  act(() =>
    root!.render(
      <PreviewResultContext.Provider value={preview as never}>
        <ItemsStep draft={draft as never} rules={rules as never} href="/lib" onNext={() => {}} />
      </PreviewResultContext.Provider>,
    ),
  );
}

describe("ItemsStep: the item text under a chosen code (G-043)", () => {
  it("shows the preview's filled text when its line has the chosen code", () => {
    const host = document.createElement("div");
    root = createRoot(host);
    render("C", previewWith("C", "Foundations: Wall, Foundation - Concrete"));
    expect(host.querySelector("[data-testid=setup-item-text]")?.textContent).toBe("Foundations: Wall, Foundation - Concrete");
    expect(host.querySelector("[data-testid=setup-item-text-pending]")).toBeNull();
  });

  it("never shows another code's text while the preview reruns after a new choice", () => {
    const host = document.createElement("div");
    root = createRoot(host);
    // "Walls" → D, the preview still the one of C.
    render("D", previewWith("C", "Foundations: Wall, Foundation - Concrete"));
    expect(host.textContent).not.toContain("Foundations: Wall");
    expect(host.querySelector("[data-testid=setup-item-text]")).toBeNull();
    expect(host.querySelector("[data-testid=setup-item-text-pending]")?.textContent).toBe("Walls: {material}");
    // The preview catches up: its filled text for D.
    render("D", previewWith("D", "Walls: Concrete"));
    expect(host.querySelector("[data-testid=setup-item-text]")?.textContent).toBe("Walls: Concrete");
    expect(host.querySelector("[data-testid=setup-item-text-pending]")).toBeNull();
  });
});
