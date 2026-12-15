// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import contact from "../../../messages/en/contact.json";
import common from "../../../messages/en/common.json";

/**
 * The public contact form: checks its fields as the API does, sends them with the form token, the page's language and
 * path and its own utm_* / ref (no cookies), shows the human check's widget when configured and sends its answer, and
 * says what happened.
 */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { contact, common } as never, namespace: namespace as never }),
  };
});
const setup = vi.hoisted(() => ({ config: null as null | { provider: string; siteKey: string; apiEndpoint: string } }));
vi.mock("@/features/human-check/human-check-context", () => ({ useHumanCheck: () => ({ config: setup.config }) }));
vi.mock("@/features/human-check/human-check-widget", async () => {
  const React = await import("react");
  return {
    HumanCheckWidget: ({ onToken }: { onToken: (token: string) => void }) =>
      React.createElement("button", { type: "button", "data-testid": "fake-check", onClick: () => onToken("the-answer") }),
  };
});
vi.mock("@/components/hydration", () => ({ useHydrated: () => true }));
vi.mock("@/components/ui/button", async () => {
  const React = await import("react");
  const Button = ({ loading, ...props }: Record<string, unknown>) =>
    React.createElement("button", { ...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size")), "data-loading": loading ? "" : undefined });
  return { Button };
});
vi.mock("@/components/ui/input", async () => {
  const React = await import("react");
  return { Input: (props: Record<string, unknown>) => React.createElement("input", props) };
});

const { ContactForm, contactProblems } = await import("./contact-form");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement;
const posted: unknown[] = [];
let answer: { status: number; body?: unknown } = { status: 202 };

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  window.history.replaceState(null, "", "/de/contact?utm_source=newsletter&utm_campaign=winter&ref=partner-7");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method) return new Response(JSON.stringify({ formToken: "signed-token" }), { status: 200 });
      posted.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status });
    }),
  );
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  posted.length = 0;
  answer = { status: 202 };
  setup.config = null;
  vi.unstubAllGlobals();
});

const q = <T extends Element>(id: string) => host.querySelector<T>(`[data-testid=${id}]`)!;

function type(element: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, text);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function render(props: Parameters<typeof ContactForm>[0]) {
  root = createRoot(host);
  await act(async () => root!.render(<ContactForm {...props} />));
}

function fill() {
  type(q("contact-name"), " Ana Example ");
  type(q("contact-email"), "ana@example.com");
  type(q("contact-company"), "Example Engineering");
  type(q("contact-message"), "We would like to see boqlet on one of our models.");
  act(() => q<HTMLInputElement>("contact-consent").click());
}

describe("the public contact form", () => {
  it("checks the fields as the API does", () => {
    const empty = { name: "", email: "", company: "", country: "", topic: "demo" as const, message: "", consent: false };
    expect(contactProblems(empty)).toEqual({ name: "required", email: "required", message: "required", consent: "consentRequired" });
    expect(contactProblems({ ...empty, name: "A", email: "a@b", message: "x".repeat(5001), consent: true, country: "x".repeat(101) })).toEqual({
      email: "emailInvalid",
      message: "tooLong",
      country: "tooLong",
    });
    expect(contactProblems({ ...empty, name: "A", email: "a@example.com", message: "Hi", consent: true })).toEqual({});
  });

  it("says what to correct, then sends the message with its token, page, language and attribution", async () => {
    await render({ locale: "de", defaultTopic: "pricing" });
    expect(q<HTMLSelectElement>("contact-topic").value).toBe("pricing");
    expect(host.querySelector("a[href='/de/privacy']")).not.toBeNull();

    await act(async () => q<HTMLButtonElement>("contact-send").click());
    expect(posted).toEqual([]);
    expect(host.querySelector("#contact-name-error")?.textContent).toBe("Fill in this field.");
    expect(host.querySelector("#contact-consent-error")?.textContent).toBe("Tick the box so we may answer you.");
    expect(q<HTMLInputElement>("contact-name").getAttribute("aria-invalid")).toBe("true");

    fill();
    await act(async () => q<HTMLButtonElement>("contact-send").click());
    expect(posted).toEqual([
      {
        url: "/api/v1/contact",
        body: {
          name: "Ana Example",
          email: "ana@example.com",
          topic: "pricing",
          message: "We would like to see boqlet on one of our models.",
          consent: true,
          locale: "de",
          page: "/de/contact",
          website: "",
          formToken: "signed-token",
          company: "Example Engineering",
          attribution: { utmSource: "newsletter", utmCampaign: "winter", ref: "partner-7" },
        },
      },
    ]);
    expect(q("contact-sent").textContent).toContain("We will answer by email at ana@example.com.");
  });

  it("shows the human check when configured, sends its answer, and says when the server refused it or a field", async () => {
    setup.config = { provider: "turnstile", siteKey: "0x4AAA", apiEndpoint: "global" };
    await render({ locale: "en" });
    fill();
    await act(async () => q<HTMLButtonElement>("contact-send").click());
    expect(posted).toEqual([]);
    expect(q("contact-error").textContent).toBe(contact.errors.humanCheckNeeded);

    act(() => q<HTMLButtonElement>("fake-check").click());
    answer = { status: 400, body: { code: "human_check_failed", message: "" } };
    await act(async () => q<HTMLButtonElement>("contact-send").click());
    expect((posted[0] as { body: { challengeResponse: string } }).body.challengeResponse).toBe("the-answer");
    expect(q("contact-error").textContent).toBe(contact.errors.humanCheckFailed);

    act(() => q<HTMLButtonElement>("fake-check").click());
    answer = { status: 400, body: { code: "invalid_body", details: { field: "email" } } };
    await act(async () => q<HTMLButtonElement>("contact-send").click());
    expect(host.querySelector("#contact-email-error")?.textContent).toBe("Check this field.");

    act(() => q<HTMLButtonElement>("fake-check").click());
    answer = { status: 429, body: { code: "rate_limited" } };
    await act(async () => q<HTMLButtonElement>("contact-send").click());
    expect(q("contact-error").textContent).toBe(contact.errors.rateLimited);
  });
});
