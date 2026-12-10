// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import account from "../../../messages/en/account.json";

/** QA BUG-057: a name over 120 characters on /account is refused with a message, not cut to 120 and saved. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { account } as never, namespace: namespace as never }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/api/client", () => ({ api: {} }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/components/native-select", () => ({ NativeSelect: ({ children }: { children?: ReactNode }) => <select>{children}</select> }));
vi.mock("@/components/ui/button", () => ({ Button: ({ children, disabled }: { children?: ReactNode; disabled?: boolean }) => <button type="submit" disabled={disabled}>{children}</button> }));
vi.mock("@/components/ui/label", () => ({ Label: ({ children }: { children?: ReactNode }) => <label>{children}</label> }));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...props} /> }));
const save = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useMutation: () => ({ mutate: save.mutate, isPending: false, error: null }), useQueryClient: () => ({}) }));

const { ProfileForm } = await import("./profile-form");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  save.mutate.mockClear();
});
function formWithName(name: string) {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<ProfileForm user={{ name, email: "a@example.com", locale: "en" }} />));
  return host;
}
const submit = (host: HTMLElement) => act(() => void host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

describe("BUG-057 the name's length on the account page", () => {
  it("121 characters stay in the field, with a message, and are not saved", () => {
    const host = formWithName("Đ".repeat(121));
    const input = host.querySelector<HTMLInputElement>('[data-testid="account-name"]')!;
    expect(input.value.length).toBe(121);
    expect(input.hasAttribute("maxlength")).toBe(false);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("A name is at most 120 characters. Shorten it to save.");
    submit(host);
    expect(save.mutate).not.toHaveBeenCalled();
  });
  it("120 characters are saved, with no message", () => {
    const host = formWithName("Đ".repeat(120));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    submit(host);
    expect(save.mutate).toHaveBeenCalledTimes(1);
  });
});
