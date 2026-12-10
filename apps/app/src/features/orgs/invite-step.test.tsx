// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import orgs from "../../../messages/en/orgs.json";
import common from "../../../messages/en/common.json";

/** Review E-35: the invite step says in the UI language that an address isn't one; nothing is sent. */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { orgs, common } as never, namespace: namespace as never }) };
});
const posted = vi.hoisted(() => [] as unknown[]);
vi.mock("@/api/client", () => ({ api: { POST: async (_p: string, o: unknown) => posted.push(o) } }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "error" }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...(props as object)} /> }));
vi.mock("@/components/native-select", () => ({ NativeSelect: (props: Record<string, unknown>) => <select {...(props as object)} /> }));

const { InviteStep } = await import("./invite-step");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  posted.length = 0;
});

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("invite step (E-35)", () => {
  it("an address that isn't one is said on its row and nothing is sent", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const done = vi.fn();
    act(() => root!.render(<InviteStep orgId="o" seatsLeft={3} onDone={done} />));
    const form = host.querySelector("form")!;
    expect(form.noValidate).toBe(true);
    act(() => type(host.querySelector<HTMLInputElement>("[data-testid=invite-step-email-0]")!, "marko"));
    await act(async () => form.requestSubmit());
    expect(host.querySelector("[data-testid=invite-step-error-0]")!.textContent).toBe(orgs.inviteStep.emailInvalid);
    expect(host.querySelector("[data-testid=invite-step-email-0]")!.getAttribute("aria-invalid")).toBe("true");
    expect(posted).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });
});
