// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const sent: string[] = [];
vi.mock("@/api/client", () => ({
  setAccessTokenSource: () => {},
  currentAccessToken: () => null,
  api: {
    POST: async (_route: string, options: { headers: { "Idempotency-Key": string } }) => {
      sent.push(options.headers["Idempotency-Key"]);
      return { data: { run: { id: "run" } } };
    },
    GET: () => new Promise(() => {}),
  },
}));

const { useGenerate } = await import("./boqs");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  sent.length = 0;
});

/** The header's run button: Generate, or Retry once `after` (the newest run it knows) has failed. */
async function button() {
  let press = () => {};
  function Header({ after }: { after?: string }) {
    const run = useGenerate("r1", "b1", after);
    press = () => run.mutate();
    return null;
  }
  root = createRoot(document.createElement("div"));
  const client = new QueryClient();
  const draw = (after?: string) =>
    act(async () =>
      root!.render(
        <QueryClientProvider client={client}>
          <Header after={after} />
        </QueryClientProvider>,
      ),
    );
  await draw();
  return {
    draw,
    press: async () => {
      await act(async () => press());
      for (let i = 0; i < 5; i++) await act(() => new Promise<void>((r) => setTimeout(r, 0)));
    },
  };
}

/**
 * QA BUG-130: Generate, the run fails at once, Retry within 3 s: the request carried Generate's key and the API
 * answered with the failed run again. The key names the run the new one follows, so a Retry is another action;
 * the same button pressed twice (a double click) is still one (TF-073, QA BUG-184).
 */
describe("useGenerate's Idempotency-Key", () => {
  it("is a new key for a Retry of the run that just failed, at once", async () => {
    const header = await button();
    await header.press();
    await header.draw("run-1"); // the run failed: the button is Retry now
    await header.press();
    expect(sent).toHaveLength(2);
    expect(sent[1]).not.toBe(sent[0]);
  });

  it("is one key for a double click, on Generate and on Retry", async () => {
    const header = await button();
    await header.press();
    await header.press();
    await header.draw("run-1");
    await header.press();
    await header.press();
    expect(sent[1]).toBe(sent[0]);
    expect(sent[3]).toBe(sent[2]);
    expect(sent[2]).not.toBe(sent[0]);
  });
});
