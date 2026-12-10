// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session, SessionNeed } from "../AuthAdapter";

/**
 * QA BUG-053: every signed-out visit to a public page (the landing page, sign-in, sign-up, an invitation)
 * asked `GET /sessions/current`, and the browser logged its 401 as an error. Without the signed-in hint
 * such a page doesn't ask; a page that must know (the app's) always does.
 */

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/shell/splash", () => ({ requestSplash: () => {} }));
vi.mock("@/features/legal/terms-checkbox", () => ({ TermsCheckbox: () => null, useTermsVersion: () => ({}) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
const HINT = "boqlet-signed-in";
const clearHint = () => (document.cookie = `${HINT}=; Path=/; Max-Age=0`);
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  clearHint();
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** Mounts a page that reads the session as `need` says; `also` a second reader on the same page. */
async function page(need: SessionNeed | undefined, respond: (path: string) => Response, also?: SessionNeed) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    asked.push(String(url).replace(/^.*\/api\/v1/, ""));
    return respond(String(url));
  }));
  const { nativeAuthAdapter } = await import("./native");
  const seen: Record<string, Session> = {};
  function Reader({ name, as }: { name: string; as?: SessionNeed }) {
    const session = nativeAuthAdapter.useSession(as);
    return <output data-name={name} data-status={session.status} ref={() => void (seen[name] = session)} />;
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<><Reader name="first" as={need} />{also && <Reader name="second" as={also} />}</>));
  await act(() => new Promise<void>((r) => setTimeout(r, 0)));
  const status = (name: string) => host.querySelector<HTMLElement>(`[data-name=${name}]`)!.dataset.status;
  return { asked, status };
}
// Contract C127 (QA BUG-117): "nobody is signed in" is a 200, not a 401 the browser logs.
const nobody = () => Response.json({ signedIn: false });
const ada = (url: string) => (url.endsWith("/auth/session") ? Response.json({ signedIn: true, session: { id: "s1" } }) : Response.json({ user: { name: "Ada", email: "ada@example.test" } }));

describe("the session on a page for signed-out visitors (hinted)", () => {
  it("without the signed-in hint nobody is asked: signed out, and no request the browser would log", async () => {
    const { asked, status } = await page("hinted", nobody);
    expect(status("first")).toBe("anonymous");
    expect(asked).toEqual([]);
  });

  it("with the hint the session is asked for and restored", async () => {
    document.cookie = `${HINT}=1; Path=/`;
    const { asked, status } = await page("hinted", ada);
    expect(asked).toEqual(["/auth/session", "/me"]);
    expect(status("first")).toBe("authenticated");
  });

  it("a stale hint is cleared by the answer, so the next visit doesn't ask", async () => {
    document.cookie = `${HINT}=1; Path=/`;
    const { asked, status } = await page("hinted", nobody);
    expect(asked).toEqual(["/auth/session"]);
    expect(status("first")).toBe("anonymous");
    expect(document.cookie).not.toContain(HINT);
  });
});

describe("the session on a page that must know (the app's pages, the default)", () => {
  it("is asked for without the hint too: a session opened elsewhere than this app's sign-in is found", async () => {
    const { asked, status } = await page(undefined, ada);
    expect(asked).toEqual(["/auth/session", "/me"]);
    expect(status("first")).toBe("authenticated");
    expect(document.cookie).toContain(`${HINT}=1`);
  });

  it("never takes the missing hint for an answer: beside a hinted reader it waits for the API's", async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
    const { nativeAuthAdapter } = await import("./native");
    function Reader({ as }: { as: SessionNeed }) {
      return <output data-need={as} data-status={nativeAuthAdapter.useSession(as).status} />;
    }
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    // The hinted reader first (the sign-in form), then one that must know on the same page.
    await act(async () => root!.render(<Reader as="hinted" />));
    await act(async () => root!.render(<><Reader as="hinted" /><Reader as="known" /></>));
    const status = (need: string) => host.querySelector<HTMLElement>(`[data-need=${need}]`)!.dataset.status;
    expect(status("hinted")).toBe("anonymous");
    expect(status("known")).toBe("loading");
    await act(async () => answer(Response.json({ signedIn: false })));
    await act(() => new Promise<void>((r) => setTimeout(r, 0)));
    expect(status("known")).toBe("anonymous");
  });
});

describe("a sign-in in this browser", () => {
  it("sets the hint, so the page it opens asks for the session", async () => {
    const { signedIn } = await import("./native");
    expect(document.cookie).not.toContain(HINT);
    signedIn();
    expect(document.cookie).toContain(`${HINT}=1`);
  });
});
