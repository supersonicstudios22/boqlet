// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import errors from "../../../messages/en/errors.json";
import common from "../../../messages/en/common.json";
import { ApiError } from "@/api/errors";

/**
 * QA BUG-049: when the sheet's first request (`/lines?limit=1`, the run's line count) failed, the sheet stayed on
 * "Loading lines…" for ever. It shows the reason with Try again, and Try again loads the sheet.
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { boqs, errors, common } as never, namespace: namespace as never }),
    useLocale: () => "en",
  };
});
vi.mock("next/link", () => ({ default: (props: Record<string, unknown>) => <a {...props} /> }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));

const lines = { fn: (): Promise<{ data: { total: number } }> => Promise.resolve({ data: { total: 3 } }) };
vi.mock("@/api/client", () => ({
  setAccessTokenSource: () => {},
  currentAccessToken: () => null,
  api: { GET: () => lines.fn() },
}));

const { LineTotalGate } = await import("./line-total-gate");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

async function settle() {
  for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 0)));
}

async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root!.render(
      <QueryClientProvider client={client}>
        <LineTotalGate runId="run">{(total) => <p data-testid="sheet">{total}</p>}</LineTotalGate>
      </QueryClientProvider>,
    ),
  );
  await settle();
  return host;
}

describe("the sheet's first request", () => {
  it("that fails shows the reason with Try again, not \"Loading lines…\"; Try again loads the sheet", async () => {
    lines.fn = () => Promise.reject(new ApiError(500, "internal", "boom"));
    const host = await mount();
    expect(host.querySelector('[aria-busy="true"]')).toBeNull();
    expect(host.querySelector('[data-testid="inline-error"]')).not.toBeNull();
    const retry = host.querySelector<HTMLButtonElement>('[data-testid="inline-error-retry"]');
    expect(retry).not.toBeNull();

    lines.fn = () => Promise.resolve({ data: { total: 7 } });
    await act(async () => retry!.click());
    await settle();
    expect(host.querySelector('[data-testid="inline-error"]')).toBeNull();
    expect(host.querySelector('[data-testid="sheet"]')?.textContent).toBe("7");
  });

  it("shows \"Loading lines…\" while it is under way", async () => {
    lines.fn = () => new Promise(() => {});
    const host = await mount();
    expect(host.querySelector('[aria-busy="true"]')?.textContent).toBe(boqs.sheet.loading);
  });
});
