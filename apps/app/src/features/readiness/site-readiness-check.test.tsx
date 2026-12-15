// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { HumanCheckProvider } from "@/features/human-check/human-check-context";
import type { ReadinessCheckProps } from "./readiness-check";

const seen: { props?: ReadinessCheckProps; widget?: { onToken: (token: string) => void; resetSignal?: number } } = {};
vi.mock("./readiness-check", () => ({
  ReadinessCheck: (props: ReadinessCheckProps) => {
    seen.props = props;
    return null;
  },
}));
vi.mock("@/features/human-check/human-check-widget", () => ({
  HumanCheckWidget: (props: { onToken: (token: string) => void; resetSignal?: number }) => {
    seen.widget = props;
    return null;
  },
}));

const { SiteReadinessCheck } = await import("./site-readiness-check");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(element: ReactElement) {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(element));
  return root;
}

describe("the readiness check on the public site", () => {
  it("links guides to the blog in the page's language, and passes the limit and the sign-up link", () => {
    render(<SiteReadinessCheck lang="de" maxMb={40} signUpHref="/sign-up?ref=readiness" />);
    expect(seen.props?.maxMb).toBe(40);
    expect(seen.props?.signUpHref).toBe("/sign-up?ref=readiness");
    expect(seen.props?.guideHref?.("ifc-base-quantities-explained")).toBe("/de/blog/ifc-base-quantities-explained");
  });

  it("asks for no human check when no provider is configured, so the check doesn't wait for an answer", () => {
    render(<SiteReadinessCheck lang="en" maxMb={50} signUpHref="/sign-up?ref=readiness" />);
    expect(seen.props?.humanCheck).toBeUndefined();
  });

  it("renders the provider's widget in the slot, an empty answer reading as none", () => {
    render(
      <HumanCheckProvider config={{ provider: "turnstile", siteKey: "k" } as never}>
        <SiteReadinessCheck lang="en" maxMb={50} signUpHref="/sign-up?ref=readiness" />
      </HumanCheckProvider>,
    );
    const onChange = vi.fn();
    render(<>{seen.props?.humanCheck?.({ onChange, resetKey: 3 })}</>);
    expect(seen.widget?.resetSignal).toBe(3);
    seen.widget?.onToken("token");
    seen.widget?.onToken("");
    expect(onChange.mock.calls).toEqual([["token"], [null]]);
  });
});
