// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import settings from "../../../messages/en/settings.json";

/** The Paddle checkout page (`/checkout`): Paddle.js with the CSP nonce, the sandbox, and the way back. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { settings } as never, namespace: namespace as never }) };
});
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const { PaddleCheckout } = await import("./paddle-checkout");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  document.head.querySelectorAll("script[src*='paddle']").forEach((s) => s.remove());
  delete (window as { Paddle?: unknown }).Paddle;
});

function render(element: React.ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(element));
  return host;
}

describe("PaddleCheckout", () => {
  it("says so when Paddle isn't configured or the link has no transaction, and loads nothing", () => {
    const page = render(<PaddleCheckout paddle={null} transaction="txn_01" back="/acme/settings/billing" />);
    expect(page.querySelector("[data-testid=checkout-page]")!.getAttribute("data-state")).toBe("notConfigured");
    expect(page.querySelector("[data-testid=checkout-back]")!.getAttribute("href")).toBe("/acme/settings/billing");
    act(() => root!.unmount());
    const second = render(<PaddleCheckout paddle={{ token: "test_abc", environment: "sandbox" }} transaction={null} back="/" />);
    expect(second.querySelector("[data-testid=checkout-page]")!.getAttribute("data-state")).toBe("noTransaction");
    expect(document.head.querySelector("script[src*='paddle']")).toBeNull();
  });

  it("loads Paddle.js with the nonce, sets the sandbox, initialises with the token and goes back with a notice when paid", () => {
    render(<PaddleCheckout paddle={{ token: "test_abc", environment: "sandbox" }} nonce="n0nce" transaction="txn_01" back="/acme/settings/billing" />);
    const script = document.head.querySelector<HTMLScriptElement>("script[src*='paddle']")!;
    expect(script.src).toBe("https://cdn.paddle.com/paddle/v2/paddle.js");
    expect(script.nonce).toBe("n0nce");
    const calls: string[] = [];
    let callback: ((event: { name?: string }) => void) | undefined;
    (window as { Paddle?: unknown }).Paddle = {
      Environment: { set: (environment: string) => calls.push(`env:${environment}`) },
      Initialize: (options: { token: string; eventCallback: (event: { name?: string }) => void }) => {
        calls.push(`init:${options.token}`);
        callback = options.eventCallback;
      },
    };
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    act(() => script.onload!(new Event("load")));
    expect(calls).toEqual(["env:sandbox", "init:test_abc"]);
    callback!({ name: "checkout.loaded" });
    expect(assign).not.toHaveBeenCalled();
    callback!({ name: "checkout.completed" });
    expect(assign).toHaveBeenCalledWith("/acme/settings/billing?checkout=success");
    vi.unstubAllGlobals();
  });
});
