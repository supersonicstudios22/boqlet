// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createTranslator } from "use-intl/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = createTranslator({ locale: "en", messages: { boqs }, namespace: namespace as "boqs" }) as unknown as ((key: string, values?: object) => string) & { has: (key: string) => boolean };
    const out = (key: string, values?: object) => t(key, values as never);
    out.has = (key: string) => t.has(key as never);
    return out;
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("next/link", () => ({ default: ({ children, ...rest }: { children: React.ReactNode; href: string }) => <a {...rest}>{children}</a> }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
const idle = { mutate: () => {}, isPending: false, error: null };
vi.mock("@tanstack/react-query", () => ({ useMutation: () => idle, useQueryClient: () => ({ invalidateQueries: async () => {} }) }));
vi.mock("@/api/client", () => ({ api: {} }));
vi.mock("@/api/hooks/boqs", () => ({ useGenerate: () => idle, useGenerating: () => false }));
vi.mock("@/api/hooks/decisions", () => ({ useQuestions: () => ({ data: [] }) }));
vi.mock("@/api/hooks/models", () => ({ useJobProgress: () => ({ data: undefined }) }));
vi.mock("@/api/hooks/diffs", () => ({ useRevisions: () => ({ data: [] }) }));
vi.mock("@/api/hooks/edits", () => ({ useManualItems: () => ({ data: [] }), useOverrides: () => ({ data: [] }) }));
vi.mock("@/api/hooks/sheet", () => ({ SERVER_GROUPED_ABOVE: 5000, useLines: () => ({ data: [] }) }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/i18n/use-relative-time", () => ({ useRelativeTime: () => () => "2 minutes ago" }));
vi.mock("@/features/questions/use-open-questions", () => ({ useOpenQuestions: () => ({ blocking: 0, open: 0 }) }));
vi.mock("@/features/versions/review-strip", () => ({ ReviewStrip: () => <p data-testid="review-strip" /> }));
vi.mock("./new-model-versions", () => ({ NewModelVersions: () => <p data-testid="new-model-versions" /> }));
vi.mock("./new-preset-versions", () => ({ NewPresetVersions: () => <p data-testid="new-preset-versions" /> }));
vi.mock("./pending-banner", () => ({ PendingBanner: () => <p data-testid="pending-banner" /> }));
// styling and popups only
const plain = (props: Record<string, unknown>) => Object.fromEntries(Object.entries(props).filter(([k]) => !["variant", "size", "render", "align"].includes(k)));
vi.mock("@/components/ui/button", () => ({ Button: (props: Record<string, unknown>) => <button {...plain(props)} />, buttonVariants: () => "" }));
vi.mock("@/components/ui/tooltip", () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => children,
  DropdownMenuTrigger: (props: Record<string, unknown>) => <button data-testid="boq-menu" {...plain(props)} />,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => children,
  DropdownMenuItem: (props: Record<string, unknown>) => <button role="menuitem" {...plain(props)} />,
}));
vi.mock("lucide-react", () => ({ Check: () => null, Ellipsis: () => null }));
const registered: { id: string }[] = [];
vi.mock("@/features/command-palette/commands", () => ({
  useRegisterCommands: (_owner: string, commands: { id: string }[]) => {
    registered.splice(0, registered.length, ...commands);
  },
}));

const { BoqHeader } = await import("./boq-header");
type Props = Parameters<typeof BoqHeader>[0];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function render(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

const run = (id: string, lines: number) => ({ id, status: "complete", createdAt: "2026-12-01T10:00:00Z", finishedAt: "2026-12-01T10:01:00Z", stats: { lines } });
const workingRun = run("run-c", 5);
/** The working version C with an edit the run doesn't have; A and B are saved. */
const boq = {
  id: "boq-1",
  projectId: "project-1",
  name: "Structure",
  status: "working",
  archived: false,
  latestIssuedRevisionId: "rev-b",
  currentRevision: {
    id: "rev-c",
    label: "C",
    status: "draft",
    pendingChanges: ["adjustments"],
    currentRun: workingRun,
    permissions: { editBoqs: true, saveVersion: true, share: true, confirm: true },
  },
} as unknown as Props["boq"];
const runs = [workingRun] as unknown as Props["runs"];
const has = (host: HTMLElement, id: string) => host.querySelector(`[data-testid=${id}]`) !== null;

describe("BoqHeader", () => {
  it("offers the working version's actions and notices on the working version", () => {
    const host = render(<BoqHeader boq={boq} runs={runs} base="/acme/projects/p/boqs/b" canArchive approval={false} />);
    expect(["generate", "save-version", "share-boq", "boq-menu", "pending-banner"].filter((id) => !has(host, id))).toEqual([]);
    expect(host.querySelector("[data-testid=revision-status]")!.textContent).toContain("C · Working");
    expect(registered.map((c) => c.id)).toContain("generate");
  });

  // QA BUG-022: nothing in the app renamed a BoQ; an estimator (no archive, no confirm) had no menu at all.
  it("offers Rename in the BoQ's menu to whoever may edit it, and not on an archived BoQ", () => {
    const estimator = { ...boq, currentRevision: { ...boq.currentRevision, permissions: { editBoqs: true } } } as Props["boq"];
    const host = render(<BoqHeader boq={estimator} runs={runs} base="/acme/projects/p/boqs/b" canArchive={false} approval={false} />);
    expect(host.querySelector("[data-testid=rename-boq]")?.textContent).toBe("Rename…");
    act(() => root?.unmount());
    const viewer = { ...boq, currentRevision: { ...boq.currentRevision, permissions: {} } } as Props["boq"];
    expect(has(render(<BoqHeader boq={viewer} runs={runs} base="/acme/projects/p/boqs/b" canArchive={false} approval={false} />), "rename-boq")).toBe(false);
    act(() => root?.unmount());
    expect(has(render(<BoqHeader boq={{ ...estimator, archived: true }} runs={runs} base="/acme/projects/p/boqs/b" canArchive approval={false} />), "rename-boq")).toBe(false);
  });

  // QA BUG-078: over a saved version opened read-only the header kept "Generate again", "Save version", "Share" and
  // "1 edit not applied yet", all of which act on the working version.
  it("names the saved version that is shown and offers none of the working version's actions or notices", () => {
    const host = render(
      <BoqHeader boq={boq} runs={runs} base="/acme/projects/p/boqs/b" canArchive approval={false} viewed={{ version: { label: "A" }, run: run("run-a", 7) as never }} />,
    );
    expect(["generate", "save-version", "share-boq", "boq-menu", "confirm-boq", "pending-banner", "review-strip", "new-model-versions", "new-preset-versions"].filter((id) => has(host, id))).toEqual([]);
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.querySelector("[data-testid=revision-status]")!.textContent).toBe("A · Saved");
    // the figures are the shown version's run's, not the working run's
    expect(host.querySelector("[data-testid=current-run]")!.getAttribute("data-run")).toBe("run-a");
    expect(host.querySelector("[data-testid=run-line-count]")!.textContent).toBe("7 lines");
    expect(registered.map((c) => c.id)).not.toContain("generate");
  });

  it("does the same over an earlier run of the working version, which keeps the working version's label", () => {
    const host = render(<BoqHeader boq={boq} runs={runs} base="/acme/projects/p/boqs/b" canArchive approval={false} viewed={{ run: run("run-old", 3) as never }} />);
    expect(["generate", "save-version", "share-boq", "boq-menu", "pending-banner"].filter((id) => has(host, id))).toEqual([]);
    expect(host.querySelector("[data-testid=revision-status]")!.textContent).toContain("C · Working");
    expect(host.querySelector("[data-testid=current-run]")!.getAttribute("data-run")).toBe("run-old");
  });
});
