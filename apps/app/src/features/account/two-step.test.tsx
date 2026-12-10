// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import account from "../../../messages/en/account.json";

/** QA BUG-101: the account page says whether two-step sign-in is on only once it knows. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { account } as never, namespace: namespace as never }) };
});
vi.mock("@/api/client", () => ({ api: {} }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/components/ui/button", () => ({ Button: ({ children, ...rest }: { children?: ReactNode; "data-testid"?: string }) => <button data-testid={rest["data-testid"]}>{children}</button> }));
vi.mock("@/components/ui/input", () => ({ Input: () => <input /> }));
vi.mock("@/components/errors/inline-error", () => ({ InlineError: () => <div data-testid="inline-error" /> }));
const status = vi.hoisted(() => ({ now: {} as { data?: { enabled: boolean; recoveryCodesLeft?: number }; isPending?: boolean; isError?: boolean } }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined, isPending: false, isError: false, error: null, refetch: vi.fn(), ...status.now }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const { TwoStepSignIn } = await import("./two-step");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});
function render(now: typeof status.now) {
  status.now = now;
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<TwoStepSignIn />));
  return host;
}
const OFF = account.twoStep.off;

describe("BUG-101 two-step sign-in while its status loads", () => {
  it("shows a busy region, not Off and not the button that turns it on", () => {
    const host = render({ isPending: true });
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(host.textContent).not.toContain(OFF);
    expect(host.querySelector('[data-testid="two-step-start"]')).toBeNull();
  });
  it("shows the error with a retry when the status can't be read, not Off", () => {
    const host = render({ isError: true });
    expect(host.querySelector('[data-testid="inline-error"]')).not.toBeNull();
    expect(host.textContent).not.toContain(OFF);
  });
  it("says Off and offers to turn it on once the answer is off", () => {
    const host = render({ data: { enabled: false } });
    expect(host.textContent).toContain(OFF);
    expect(host.querySelector('[data-testid="two-step-start"]')).not.toBeNull();
    expect(host.querySelector('[aria-busy="true"]')).toBeNull();
  });
});
