// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/errors";
import { forgetNotFound } from "@/api/not-found";
import { makeQueryClient } from "@/api/query-client";

/**
 * QA BUG-054: a page whose resource is not found showed the not-found page by throwing the 404 to the route's
 * error boundary, which React logs as an error (with a stack) on every such page. QA BUG-102: an id in the URL
 * that isn't an id (the API's 400 `invalid_parameter`) showed "The request wasn't valid" with a useless retry.
 */

const route = vi.hoisted(() => ({ pathname: "/acme/projects/p1", params: {} as Record<string, string> }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname, useParams: () => route.params }));
vi.mock("./not-found-view", () => ({ NotFoundView: () => <div data-testid="not-found" /> }));

const { NotFoundGate } = await import("./not-found-gate");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
const logged = vi.spyOn(console, "error");
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = host = null;
  forgetNotFound();
  logged.mockClear();
  route.pathname = "/acme/projects/p1";
  route.params = {};
});

/** A page that reads its resource; like the app's pages it shows the error inline when it isn't a 404. */
function Page({ error, options = {}, asked }: { error: ApiError | null; options?: object; asked?: () => void }) {
  const q = useQuery({
    queryKey: ["resource", error?.code ?? "ok"],
    queryFn: async () => {
      asked?.();
      if (error) throw error;
      return "the resource";
    },
    ...options,
  });
  return <p data-testid="page">{q.isError ? "inline error" : (q.data ?? "loading")}</p>;
}

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
async function show(page: ReactNode | (() => ReactNode)) {
  const node = () => (typeof page === "function" ? page() : page);
  window.history.replaceState(null, "", route.pathname);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const client = makeQueryClient();
  const tree = () => <QueryClientProvider client={client}>{node()}</QueryClientProvider>;
  await act(async () => root!.render(tree()));
  await settle();
  const go = async (pathname: string) => {
    route.pathname = pathname;
    window.history.replaceState(null, "", pathname);
    await act(async () => root!.render(tree()));
    await settle();
  };
  return { page: host, go };
}
const has = (page: HTMLElement, testid: string) => page.querySelector(`[data-testid=${testid}]`) !== null;

describe("a page whose resource the API doesn't have", () => {
  it("shows the not-found page for a 404, in place of the page, and logs nothing", async () => {
    const { page } = await show(
      <NotFoundGate>
        <Page error={new ApiError(404, "not_found", "The resource was not found.")} />
      </NotFoundGate>,
    );
    expect(has(page, "not-found")).toBe(true);
    expect(has(page, "page")).toBe(false);
    expect(logged).not.toHaveBeenCalled();
  });

  it("shows the page when the resource is there, and an error that isn't 'not found' stays the page's own", async () => {
    const ok = await show(<NotFoundGate><Page error={null} /></NotFoundGate>);
    expect(ok.page.textContent).toBe("the resource");
    act(() => root?.unmount());
    const failed = await show(<NotFoundGate><Page error={new ApiError(403, "forbidden", "no")} /></NotFoundGate>);
    expect(failed.page.textContent).toBe("inline error");
  });

  it("an id in the URL that isn't an id is not found, not 'the request wasn't valid'", async () => {
    route.pathname = "/acme/projects/not-a-uuid";
    route.params = { org: "acme", projectId: "not-a-uuid" };
    const { page } = await show(<NotFoundGate><Page error={new ApiError(400, "invalid_parameter", "Invalid request parameter.")} /></NotFoundGate>);
    expect(has(page, "not-found")).toBe(true);
  });

  it("the same 400 on a page whose ids are well formed stays the page's own error", async () => {
    route.params = { org: "acme", projectId: "0190a1b2-0000-7000-8000-000000000001" };
    const { page } = await show(<NotFoundGate><Page error={new ApiError(400, "invalid_parameter", "Invalid request parameter.")} /></NotFoundGate>);
    expect(has(page, "not-found")).toBe(false);
    expect(page.textContent).toBe("inline error");
  });

  it("a panel that reads a part of the page (throwOnError: false) keeps its 404 to itself", async () => {
    const { page } = await show(<NotFoundGate><Page error={new ApiError(404, "not_found", "")} options={{ throwOnError: false }} /></NotFoundGate>);
    expect(has(page, "not-found")).toBe(false);
    expect(page.textContent).toBe("inline error");
  });

  it("of nested gates the innermost shows it, so the shell around it stays", async () => {
    const { page } = await show(
      <NotFoundGate framed>
        <nav data-testid="shell" />
        <NotFoundGate>
          <Page error={new ApiError(404, "not_found", "")} />
        </NotFoundGate>
      </NotFoundGate>,
    );
    expect(has(page, "shell")).toBe(true);
    expect(page.querySelectorAll("[data-testid=not-found]")).toHaveLength(1);
    expect(page.querySelector("main")).toBeNull();
  });

  it("ends with the page: another URL shows its own page", async () => {
    // The route's page: the missing project's under its URL, the list's under the other.
    const asked = vi.fn();
    const missing = <Page error={new ApiError(404, "not_found", "")} asked={asked} />;
    const { page, go } = await show(() => <NotFoundGate>{route.pathname === "/acme/projects" ? <Page error={null} /> : missing}</NotFoundGate>);
    expect(has(page, "not-found")).toBe(true);
    await go("/acme/projects");
    expect(page.textContent).toBe("the resource");
    // Back on the first URL the page asks again (and is answered "not found" again) instead of remembering it.
    expect(asked).toHaveBeenCalledTimes(1);
    await go("/acme/projects/p1");
    expect(asked).toHaveBeenCalledTimes(2);
    expect(has(page, "not-found")).toBe(true);
  });
});
