// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createTranslator } from "use-intl/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import questions from "../../../messages/en/questions.json";
import errors from "../../../messages/en/errors.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = createTranslator({ locale: "en", messages: { questions, errors }, namespace: namespace as "questions" }) as unknown as ((key: string, values?: object) => string) & { has: (key: string) => boolean };
    const out = (key: string, values?: object) => t(key, values as never);
    out.has = (key: string) => t.has(key as never);
    return out;
  },
}));
vi.mock("lucide-react", () => ({ ExternalLink: () => null }));
vi.mock("@/components/ui/button", () => ({
  // variant and size are styling only
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
// the tip's content rendered beside its trigger, so the test can read it
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ content, children }: { content: ReactNode; children: ReactNode }) => (
    <>
      {children}
      <span data-testid="tip">{content}</span>
    </>
  ),
}));
let settings: Record<string, unknown> = {};
let platformAllows: { bsddLookup: boolean; aiNameSuggestions: boolean } | undefined;
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "org-1", slug: "acme", settings, platformAllows } }) }));
// react-query resolves the workspace root's React in unit tests: a small useMutation on the app's React stands in
vi.mock("@tanstack/react-query", async () => {
  const { useState } = await import("react");
  type State = { data?: unknown; error: unknown; isPending: boolean };
  return {
    useQueryClient: () => ({}),
    useQuery: () => ({}),
    useMutation: ({ mutationFn, onError }: { mutationFn: (v: unknown) => Promise<unknown>; onError?: (e: unknown) => void }) => {
      const [state, setState] = useState<State>({ error: null, isPending: false });
      const mutate = (v: unknown) => {
        setState({ error: null, isPending: true });
        mutationFn(v).then(
          (data) => setState({ data, error: null, isPending: false }),
          (error: unknown) => {
            setState({ error, isPending: false });
            onError?.(error);
          },
        );
      };
      return { ...state, mutate };
    },
  };
});
const post = vi.fn();
vi.mock("@/api/client", () => ({ api: { POST: (...args: unknown[]) => post(...args) } }));

const { NameProposalsControl } = await import("./name-proposals");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement | null = null;
beforeEach(() => {
  post.mockReset();
  settings = {};
  platformAllows = undefined;
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const terms = new Map([
  ["wall", { id: "wall", label: "Wall", category: "type_name" }],
  ["wall.concrete", { id: "wall.concrete", label: "Concrete wall", category: "type_name", parent: "wall" }],
  ["wall.brick", { id: "wall.brick", label: "Brick wall", category: "type_name", parent: "wall" }],
]) as never;

function render() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const onAnswer = vi.fn();
  act(() => root!.render(<NameProposalsControl projectId="p-1" field="type_name" raw="STB-Wand 24" terms={terms} locale="en" busy={false} onAnswer={onAnswer} />));
  return { host, onAnswer };
}
const q = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const qa = (el: HTMLElement, id: string) => [...el.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const settle = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
});

describe("name proposals on a name question (reviews D-06b, D-07)", () => {
  it("offers nothing while the org has both lookups off", () => {
    expect(q(render().host, "question-suggest")).toBeNull();
    settings = { bsddLookup: false, aiNameSuggestions: false };
    act(() => root?.unmount());
    expect(q(render().host, "question-suggest")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("posts the field and the name, shows known proposals with their source, and answers only on a click", async () => {
    settings = { bsddLookup: true };
    post.mockResolvedValue({
      data: {
        proposals: [
          { term: "wall.concrete", source: "bsdd", evidence: { name: "Concrete wall", code: "CW", uri: "https://identifier.buildingsmart.org/uri/x/cw", dictionary: "Example" } },
          { term: "not.a.term", source: "bsdd", evidence: { name: "Nothing", uri: "https://identifier.buildingsmart.org/uri/x/n" } },
          { term: "wall.brick", source: "ai", confidence: 0.82, reason: "Wand means wall" },
        ],
        sources: { bsdd: "used", ai: "off" },
      },
    });
    const { host, onAnswer } = render();
    const suggest = q(host, "question-suggest")!;
    expect(suggest.textContent).toBe("Suggest meanings");
    act(() => suggest.click());
    expect(post).toHaveBeenCalledWith("/projects/{projectId}/name-proposals", { params: { path: { projectId: "p-1" } }, body: { field: "type_name", raw: "STB-Wand 24" } });
    await settle();

    const chips = qa(host, "question-proposal");
    expect(chips.map((c) => [c.dataset.term, c.dataset.source])).toEqual([
      ["wall.concrete", "bsdd"],
      ["wall.brick", "ai"],
    ]);
    expect(chips.map((c) => c.textContent)).toEqual(["Concrete wallbSDD", "Brick wallSuggested"]);
    expect(qa(host, "tip").map((tip) => tip.textContent)).toEqual(["Wall › Concrete wallbSDD class Concrete wall (Example), code CW", "Wall › Brick wall82% confident: Wand means wall"]);
    const link = q(host, "question-proposal-link")!;
    expect(link.getAttribute("href")).toBe("https://identifier.buildingsmart.org/uri/x/cw");
    expect(link.getAttribute("aria-label")).toBe("Open the bSDD class");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(onAnswer).not.toHaveBeenCalled();

    act(() => chips[1]!.click());
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith("wall.brick");
  });

  it("says why there is nothing to pick", async () => {
    settings = { aiNameSuggestions: true, bsddLookup: true };
    post.mockResolvedValue({ data: { proposals: [], sources: { bsdd: "unavailable", ai: "unconfigured" } } });
    const { host } = render();
    act(() => q(host, "question-suggest")!.click());
    await settle();
    expect(qa(host, "question-proposal")).toEqual([]);
    expect(q(host, "question-proposals-none")!.textContent).toBe("bSDD didn't answer; try again later.The suggester isn't set up on this platform.");
    expect(q(host, "question-suggest")).not.toBeNull();
  });

  it("review E-29: offers nothing for a source the platform doesn't allow, and says so if the API answers not_allowed", async () => {
    settings = { bsddLookup: true };
    platformAllows = { bsddLookup: false, aiNameSuggestions: true };
    expect(q(render().host, "question-suggest")).toBeNull();
    act(() => root?.unmount());
    settings = { bsddLookup: true, aiNameSuggestions: true };
    post.mockResolvedValue({ data: { proposals: [], sources: { bsdd: "not_allowed", ai: "used" } } });
    const { host } = render();
    act(() => q(host, "question-suggest")!.click());
    await settle();
    expect(q(host, "question-proposals-none")!.textContent).toBe("bSDD lookup isn't allowed on this platform yet.The suggester proposed no meaning.");
  });

  it("a failed lookup is said through the error catalogue", async () => {
    settings = { aiNameSuggestions: true };
    const { ApiError } = await import("@/api/errors");
    post.mockRejectedValue(new ApiError(429, "rate_limited", "Too many"));
    const { host } = render();
    act(() => q(host, "question-suggest")!.click());
    await settle();
    expect(host.querySelector("[role=alert]")!.textContent).toBe(errors.codes.rate_limited);
  });
});
