// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { fireEvent } from "@testing-library/dom";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dictionary } from "@ifc-boq/types";
import type { Preset } from "@/api/hooks/library";
import library from "../../../../messages/en/library.json";
import dictionaryEditor from "../../../../messages/en/dictionaryEditor.json";
import common from "../../../../messages/en/common.json";
import ruleSetEditor from "../../../../messages/en/ruleSetEditor.json";
import { DictionaryEditor } from "./dictionary-editor";

/** Review E-23 (N-17): the engine never read a regex's `flags`, so the editor no longer offers the field. */

// As in rule-set-editor.test.tsx: the app's React with use-intl's core translator, plain buttons.
vi.mock("next-intl", async () => {
  const React = await import("react");
  const { createTranslator } = await import("use-intl/core");
  type Config = { locale: string; messages: Record<string, unknown>; onError?: (e: Error) => void };
  const Ctx = React.createContext<Config | null>(null);
  return {
    NextIntlClientProvider: ({ children, ...config }: Config & { children: React.ReactNode }) => React.createElement(Ctx.Provider, { value: config }, children),
    useTranslations: (namespace?: string) => {
      const config = React.useContext(Ctx)!;
      return React.useMemo(() => createTranslator({ locale: config.locale, messages: config.messages as never, namespace: namespace as never, onError: config.onError as never }), [config, namespace]);
    },
  };
});
vi.mock("@/components/ui/button", async () => {
  const React = await import("react");
  const Button = (props: Record<string, unknown>) => React.createElement("button", Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size")));
  return { Button };
});
// The known terms come from the server; the Names tab and the rename dialog are not opened here.
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: [] }) }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "org" } }) }));
vi.mock("@/api/client", () => ({ api: {} }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("./names-tab", () => ({ NamesTab: () => null }));
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => search }));

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  search = new URLSearchParams();
});

/** A stored dictionary that still has `flags` on an entry and an extractor (it validates: the field is deprecated). */
const stored = {
  schemaVersion: "1.0",
  id: "firm-names",
  name: "Firm names",
  version: "1",
  layer: "company",
  terms: [{ id: "concrete", label: "Concrete", category: "material" }],
  entries: [{ id: "z25", field: "material", match: { regex: "^Z-?25\\b", flags: "i" }, term: "concrete", source: "user" }],
  extractors: [{ id: "thickness", field: "type_name", regex: "(?<t>\\d+)\\s?mm", flags: "i", outputs: { t: { target: "thickness", unit: "mm" } } }],
} as unknown as Dictionary;

function mount(start: Dictionary) {
  const seen: Dictionary[] = [];
  function Host() {
    const [doc, setDoc] = useState(start);
    return (
      <DictionaryEditor
        preset={{ projectId: null } as unknown as Preset}
        parent={null}
        doc={doc}
        onChange={(d) => {
          seen.push(d);
          setDoc(d);
        }}
      />
    );
  }
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  act(() =>
    root!.render(
      <NextIntlClientProvider locale="en" messages={{ library, dictionaryEditor, common, ruleSetEditor }} onError={(e) => { throw e; }}>
        <Host />
      </NextIntlClientProvider>,
    ),
  );
  return { el, seen };
}

const labels = (el: HTMLElement) => [...el.querySelectorAll(".label-caps")].map((n) => n.textContent);

describe("dictionary editor without the unused flags field (review E-23)", () => {
  it("an extractor shows its pattern and no Flags field", () => {
    const { el } = mount(stored);
    act(() => fireEvent.click(el.querySelector('[data-testid="dict-tab-advanced"]')!));
    expect(el.querySelector('[data-testid="extractor-sentence"]')).not.toBeNull();
    expect(labels(el)).toContain("Pattern (regular expression)");
    expect(labels(el)).not.toContain("Flags");
    expect(el.textContent).not.toContain("Flags");
  });

  it("a regex entry shows no Flags field, and editing its pattern leaves the ignored flags behind", () => {
    const { el, seen } = mount(stored);
    act(() => fireEvent.click(el.querySelector('[data-testid="dict-tab-entries"]')!));
    expect(el.querySelector('[data-testid="entry-sentence"]')).not.toBeNull();
    expect(el.textContent).not.toContain("Flags");
    const pattern = el.querySelector<HTMLInputElement>(`input[aria-label="${dictionaryEditor.entries.regex}"]`)!;
    expect(pattern.value).toBe("^Z-?25\\b");
    act(() => fireEvent.change(pattern, { target: { value: "^Z-?30\\b" } }));
    expect(seen.at(-1)!.entries[0]!.match).toEqual({ regex: "^Z-?30\\b" });
  });
});

describe("meanings by their labels (plan §5.6, DEC-418)", () => {
  const withTerms = {
    ...stored,
    terms: [
      { id: "mat.concrete_c25", label: "Concrete", category: "material" },
      { id: "door", label: "Door", category: "element_type" },
    ],
  } as Dictionary;

  it("opens Meanings on ?meaning=, showing label and category but no id outside Technical names", () => {
    search = new URLSearchParams("meaning=door");
    const { el } = mount(withTerms);
    expect(el.querySelector('[data-testid="dict-tab-terms"]')!.getAttribute("aria-selected")).toBe("true");
    expect(el.querySelector('[data-testid="term-sentence"]')!.textContent).toContain("Door is a kind of element");
    const visible = [...el.querySelectorAll("*")].filter((n) => !n.closest("details") && n.children.length === 0).map((n) => n.textContent ?? "");
    expect(el.textContent).toContain("Concrete");
    expect(visible.join(" ")).not.toContain("mat.concrete_c25");
  });

  it("a new meaning's id follows its label until someone types an id", () => {
    const { el, seen } = mount(withTerms);
    act(() => fireEvent.click(el.querySelector('[data-testid="dict-tab-terms"]')!));
    act(() => fireEvent.click([...el.querySelectorAll("button")].find((b) => b.textContent === dictionaryEditor.terms.add)!));
    expect(seen.at(-1)!.terms!.at(-1)).toMatchObject({ id: "new_meaning", label: "New meaning", category: "material" });
    const label = el.querySelector<HTMLInputElement>('[data-testid="term-label"]')!;
    act(() => fireEvent.change(label, { target: { value: "Door T2" } }));
    expect(seen.at(-1)!.terms!.at(-1)).toMatchObject({ id: "door_t2", label: "Door T2" });
  });

  it("opens the name rule of ?name=", () => {
    search = new URLSearchParams("name=Z-25");
    const { el } = mount({ ...stored, entries: [...stored.entries, { id: "z", field: "material", match: { exact: "z-25" }, term: "concrete", source: "user" }] } as Dictionary);
    expect(el.querySelector('[data-testid="dict-tab-entries"]')!.getAttribute("aria-selected")).toBe("true");
    expect(el.querySelector<HTMLInputElement>('[data-testid="entry-term"]')!.value).toBe("Concrete · material");
  });
});
