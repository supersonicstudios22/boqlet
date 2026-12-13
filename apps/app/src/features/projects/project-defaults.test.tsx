// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import projects from "../../../messages/en/projects.json";
import boqs from "../../../messages/en/boqs.json";
import library from "../../../messages/en/library.json";

/**
 * Review A-44 (G-015): project settings "Defaults for new BoQs". Every pick sends `PATCH /projects/{id}` with the
 * whole `defaults`, the chosen version id in its slot and the other slots as they were.
 */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { projects, boqs, library } as never, namespace: namespace as never }) };
});
// The mutation runs its request at once; the request itself is the spy below.
vi.mock("@tanstack/react-query", () => ({
  useMutation: (options: { mutationFn: (v: unknown) => unknown }) => ({ mutate: (v: unknown) => options.mutationFn(v), isPending: false, error: null }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQueries: () => [],
}));
const patch = vi.hoisted(() => vi.fn(async () => ({ data: {} })));
vi.mock("@/api/client", () => ({ api: { PATCH: patch } }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled, ...rest }: { children?: ReactNode; onClick?: () => void; disabled?: boolean; "data-testid"?: string }) => (
    <button type="button" onClick={onClick} disabled={disabled} data-testid={rest["data-testid"]}>
      {children}
    </button>
  ),
}));
// lucide sits in the workspace root with its own React (rule-set-editor.test.tsx); the icons aren't under test.
vi.mock("lucide-react", () => ({ ArrowUp: () => null, ArrowDown: () => null }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "o1" } }), useOrgScope: () => null }));
vi.mock("@/features/projects/use-refresh-project", () => ({ useRefreshProject: () => async () => undefined }));

type Version = { id: string; number: number; status: "published" };
const v = (id: string, number: number): Version => ({ id, number, status: "published" });
const preset = (id: string, kind: string, name: string, latest: Version, layer = "org") => ({ id, kind, name, slug: id, layer, latestPublishedVersion: latest });
// Two rule sets (the first with two versions), two classifications, a dictionary.
const presets = [
  preset("rs", "rule_set", "Firm rules", v("rs-v2", 2)),
  preset("rs2", "rule_set", "Other rules", v("rs2-v5", 5)),
  preset("cl", "classification", "Firm codes", v("cl-v2", 2)),
  preset("cl2", "classification", "Client codes", v("cl2-v3", 3)),
  preset("dc", "dictionary", "Firm names", v("dc-v1", 1)),
];
const versions: Record<string, Version[]> = { rs: [v("rs-v1", 1), v("rs-v2", 2)], cl: [v("cl-v1", 1), v("cl-v2", 2)] };
const catalogue = () => {
  const byVersion = new Map<string, { preset: (typeof presets)[number]; version: Version }>();
  for (const p of presets) {
    for (const version of versions[p.id] ?? [p.latestPublishedVersion]) byVersion.set(version.id, { preset: p, version });
  }
  return { presets: {}, list: presets, byVersion, versionsOf: (id: string) => versions[id] ?? [], showExamples: false, setShowExamples: vi.fn() };
};
vi.mock("@/api/hooks/boqs", () => ({ usePresetCatalogue: () => catalogue() }));

const scope = vi.hoisted(() => ({ canEdit: true }));
const project = {
  id: "p1",
  defaults: { ruleSetVersionId: "rs-v2", classificationVersionIds: ["cl-v1"], dictionaryVersionIds: ["dc-v1"], federationVersionId: null },
  // Firm codes v1 is a default; v2 is published since.
  defaultPresets: [{ versionId: "cl-v1", presetId: "cl", kind: "classification", layer: "org", name: "Firm codes", archived: false, number: 1, newerVersionAvailable: 2, latestVersionId: "cl-v2" }],
};
vi.mock("@/features/projects/project-context", () => ({ useProjectScope: () => ({ project, can: () => scope.canEdit }) }));

const { ProjectDefaults } = await import("./project-defaults");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement;
beforeEach(() => {
  patch.mockClear();
  scope.canEdit = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});
function render() {
  host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<ProjectDefaults />));
}
const el = <T extends HTMLElement>(testId: string) => host.querySelector<T>(`[data-testid="${testId}"]`)!;
function pick(testId: string, value: string) {
  const select = el<HTMLSelectElement>(testId);
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const sent = () => {
  expect(patch).toHaveBeenCalledTimes(1);
  const [path, init] = patch.mock.calls[0] as unknown as [string, { params: { path: { projectId: string } }; body: { defaults: unknown } }];
  expect(path).toBe("/projects/{projectId}");
  expect(init.params.path.projectId).toBe("p1");
  return init.body.defaults;
};
const unchanged = { ruleSetVersionId: "rs-v2", classificationVersionIds: ["cl-v1"], dictionaryVersionIds: ["dc-v1"], federationVersionId: null };

describe("review A-44 project default pickers", () => {
  it("an older rule-set version sends that version's id", () => {
    render();
    // The version pin waits under "Details" (ease-of-use plan §5.1).
    act(() => el<HTMLButtonElement>("setup-rule-set-details").click());
    expect(el<HTMLSelectElement>("rule-set-version").value).toBe("rs-v2");
    pick("rule-set-version", "rs-v1");
    expect(sent()).toEqual({ ...unchanged, ruleSetVersionId: "rs-v1" });
  });

  it("another rule set sends its latest published version", () => {
    render();
    pick("rule-set-select", "rs2");
    expect(sent()).toEqual({ ...unchanged, ruleSetVersionId: "rs2-v5" });
  });

  it("an added classification goes after the chosen ones, as its latest version", () => {
    render();
    pick("add-classification", "cl2");
    expect(sent()).toEqual({ ...unchanged, classificationVersionIds: ["cl-v1", "cl2-v3"] });
  });

  it("\"Use version 2\" swaps the one default that is behind", () => {
    render();
    act(() => el<HTMLButtonElement>("project-default-newer-use").click());
    expect(sent()).toEqual({ ...unchanged, classificationVersionIds: ["cl-v2"] });
  });

  it("without the edit right the pickers are read-only and nothing is sent", () => {
    scope.canEdit = false;
    render();
    expect(el<HTMLSelectElement>("rule-set-select").disabled).toBe(true);
    act(() => el<HTMLButtonElement>("setup-rule-set-details").click());
    expect(el<HTMLSelectElement>("rule-set-version").disabled).toBe(true);
    expect(host.querySelector('[data-testid="add-classification"]')).toBeNull();
    expect(host.querySelector('[data-testid="project-default-newer-use"]')).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });
});
