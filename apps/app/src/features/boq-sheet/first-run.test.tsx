// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createTranslator } from "use-intl/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGenerate, type Boq } from "@/api/hooks/boqs";
import boqs from "../../../messages/en/boqs.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = createTranslator({ locale: "en", messages: { boqs }, namespace: namespace as "boqs" }) as unknown as (key: string) => string;
    return (key: string) => t(key);
  },
}));
vi.mock("@/components/dimension-rule", () => ({ DimensionRule: () => null }));

const generate = { answer: (): Promise<unknown> => new Promise(() => {}) };
vi.mock("@/api/client", () => ({ setAccessTokenSource: () => {}, currentAccessToken: () => null, api: { POST: () => generate.answer(), GET: () => new Promise(() => {}) } }));

const { SheetPlaceholder } = await import("./first-run");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function render(generating: boolean) {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<SheetPlaceholder generating={generating} />));
  return host;
}

/** Review C-05: while the first run works the sheet shows a skeleton, not "Generate the BoQ". */
describe("SheetPlaceholder", () => {
  it("shows the skeleton and says lines come when the run finishes while the first run works", () => {
    const host = render(true);
    expect(host.querySelector("[data-testid=sheet-skeleton]")!.getAttribute("aria-busy")).toBe("true");
    expect(host.textContent).toContain("Generating… lines appear as soon as the BoQ is measured.");
    expect(host.textContent).not.toContain(boqs.sheet.empty);
    expect(host.querySelectorAll("[data-slot=skeleton]").length).toBeGreaterThan(10);
  });

  it("says what to do when the BoQ was never generated", () => {
    const host = render(false);
    expect(host.querySelector("[data-testid=sheet-skeleton]")).toBeNull();
    expect(host.textContent).toBe(boqs.sheet.empty);
  });
});

/**
 * QA BUG-067: right after Generate, while its request is still out (the API has the run queued already), the sheet
 * still offered "Generate the BoQ". A Generate that was pressed counts as a run under way.
 */
describe("FirstRunPlaceholder", () => {
  const boq = { id: "b1", currentRevision: { id: "r1" } } as unknown as Boq;

  const settle = async () => {
    for (let i = 0; i < 5; i++) await act(() => new Promise<void>((r) => setTimeout(r, 0)));
  };

  async function open() {
    const { FirstRunPlaceholder } = (await import("./first-run")) as unknown as { FirstRunPlaceholder: (props: { boq: Boq; runs: [] }) => React.ReactNode };
    let press = () => {};
    // The header's Generate button: another component, with its own use of the hook.
    function Header() {
      const run = useGenerate("r1", "b1");
      press = () => run.mutate();
      return null;
    }
    const host = document.createElement("div");
    root = createRoot(host);
    const client = new QueryClient();
    await act(async () =>
      root!.render(
        <QueryClientProvider client={client}>
          <Header />
          <FirstRunPlaceholder boq={boq} runs={[]} />
        </QueryClientProvider>,
      ),
    );
    const shows = (id: string) => host.querySelector(`[data-testid=${id}]`) !== null;
    return {
      shows,
      press: async () => {
        await act(async () => press());
        await settle();
      },
    };
  }

  it("shows the skeleton from the click on Generate, before the request has answered", async () => {
    const sheet = await open();
    expect(sheet.shows("sheet-empty")).toBe(true);
    await sheet.press();
    expect(sheet.shows("sheet-empty")).toBe(false);
    expect(sheet.shows("sheet-skeleton")).toBe(true);
  });

  it("offers Generate again when the request is refused", async () => {
    let refuse: (error: Error) => void = () => {};
    generate.answer = () =>
      new Promise((_, reject) => {
        refuse = reject;
      });
    const sheet = await open();
    await sheet.press();
    expect(sheet.shows("sheet-skeleton")).toBe(true);
    await act(async () => refuse(new Error("refused")));
    await settle();
    expect(sheet.shows("sheet-empty")).toBe(true);
  });
});
