// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";

/**
 * QA BUG-050: the Exports tab exported a BoQ without a classification with no grouping (one "Unclassified"
 * section), while the sheet and the share page of the same BoQ read by storey; the tab offered no grouping.
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs } as never, namespace: namespace as never }), useLocale: () => "en" };
});
vi.mock("@/features/guide/use-guide", () => ({ useGuide: () => ({ markSeen: vi.fn(), markLineOpened: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({ useMutation: () => ({ mutate: () => {}, isPending: false, error: null }), useQueries: ({ queries }: { queries: unknown[] }) => queries.map(() => ({ data: [] })) }));
vi.mock("lucide-react", () => ({ Download: () => <span /> }));
vi.mock("sonner", () => ({ toast: { loading: () => 1, success: () => {}, error: () => {} } }));
vi.mock("@/i18n/boq-format", () => ({ useBoqFormat: () => ({ dateTime: () => "" }) }));
vi.mock("@/api/client", () => ({ api: {} }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => (e: unknown) => String(e) }));
vi.mock("@/components/errors/inline-error", () => ({ InlineError: () => null }));
vi.mock("@/components/loading", () => ({ LoadingLines: () => null }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("./edits-import", () => ({ EditsImport: () => null }));
const data = vi.hoisted(() => ({ revisions: [] as unknown[], sent: [] as Record<string, unknown>[] }));
vi.mock("@/api/hooks/diffs", () => ({ useRevisions: () => ({ data: data.revisions, isError: false, isPending: false }) }));
vi.mock("@/api/hooks/exports", () => ({
  EXPORT_FORMATS: ["xlsx", "pdf"],
  saveFile: () => {},
  useExportRun: () => ({ mutate: (body: Record<string, unknown>) => data.sent.push(body), isPending: false }),
}));

const { ExportsTab } = await import("./exports-tab");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  data.revisions = [];
  data.sent.length = 0;
});

const boq = (classifications: { id: string; name: string }[]) =>
  ({ id: "b1", status: "working", currentRevision: { id: "r2", label: "B", status: "working", permissions: { editLines: false }, currentRun: { id: "run2", classifications } } }) as never;

async function tab(classifications: { id: string; name: string }[]) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<ExportsTab boq={boq(classifications)} />));
  return host;
}
const click = (el: Element) => act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const grouping = (host: HTMLElement) => host.querySelector<HTMLSelectElement>("[data-testid=exports-group-by]")!;

describe("the Exports tab's grouping", () => {
  it("exports a BoQ without a classification by storey, as its sheet reads, and offers storey and 'measured as'", async () => {
    const host = await tab([]);
    expect([...grouping(host).options].map((o) => [o.value, o.text])).toEqual([
      ["~storey", "Storey"],
      ["~rule", "By BoQ item"],
      ["", "No grouping"],
    ]);
    expect(grouping(host).value).toBe("~storey");
    await click(host.querySelector("[data-testid=exports-new]")!);
    expect(data.sent).toEqual([{ groupBy: "~storey", choice: "working", format: "xlsx" }]);
  });

  it("starts on the first classification and offers the built-in groupings after them", async () => {
    const host = await tab([{ id: "c1", name: "Trades" }]);
    expect([...grouping(host).options].map((o) => o.value)).toEqual(["c1", "~storey", "~rule", ""]);
    await click(host.querySelector("[data-testid=exports-new]")!);
    expect(data.sent[0]?.groupBy).toBe("c1");
  });

  it("writes a saved version's working workbook by storey when its run has no classification", async () => {
    data.revisions = [{ id: "r1", label: "A", status: "issued", currentRun: { id: "run1", classifications: [] } }];
    const host = await tab([]);
    await click(host.querySelector("[data-testid=exports-saved-working]")!);
    expect(data.sent).toEqual([{ run: "run1", revision: "r1", groupBy: "~storey", choice: "working" }]);
  });

  it("names the saved version whose working workbook it asks for, also when the working version shares its run (QA BUG-108)", async () => {
    data.revisions = [
      { id: "r2", label: "B", status: "draft", currentRun: { id: "run2", classifications: [] } },
      { id: "r1", label: "A", status: "issued", currentRun: { id: "run2", classifications: [] } },
    ];
    const host = await tab([]);
    await click(host.querySelector("[data-label=A] [data-testid=exports-saved-working]")!);
    expect(data.sent).toEqual([{ run: "run2", revision: "r1", groupBy: "~storey", choice: "working" }]);
  });
});
