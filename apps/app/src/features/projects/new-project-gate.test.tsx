// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import projects from "../../../messages/en/projects.json";

/** QA BUG-056: /projects/new opened by URL in an org where only owners, admins and project leads create projects. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { projects } as never, namespace: namespace as never }) };
});
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
const state = vi.hoisted(() => ({
  projectCreation: undefined as string | undefined,
  permissions: [] as string[],
  projects: undefined as { myRole: string | null; sample: boolean }[] | undefined,
}));
vi.mock("@/features/orgs/org-context", () => ({
  useOrg: () => ({ org: { id: "o1", name: "Acme", slug: "acme", settings: { projectCreation: state.projectCreation } }, can: (p: string) => state.permissions.includes(p) }),
}));
vi.mock("@/api/hooks/projects", () => ({ useProjects: () => ({ data: state.projects, isPending: state.projects === undefined }) }));

const { NewProjectGate } = await import("./new-project-gate");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});
function render(over: Partial<typeof state>) {
  Object.assign(state, { projectCreation: "leads_and_admins", permissions: ["createProjects"], projects: [] }, over);
  const host = document.createElement("div");
  root = createRoot(host);
  act(() =>
    root!.render(
      <NewProjectGate>
        <form data-testid="form" />
      </NewProjectGate>,
    ),
  );
  return host;
}

describe("BUG-056 the new-project page under a restricted org", () => {
  it("a member who leads nothing reads who creates projects and whom to ask, and gets no form", () => {
    const host = render({ projects: [{ myRole: "estimator", sample: false }] });
    expect(host.querySelector('[data-testid="form"]')).toBeNull();
    expect(host.querySelector('[data-testid="new-project-not-allowed"]')!.textContent).toMatch(/In Acme, owners, admins and project leads create projects\. Ask an owner or admin/);
    expect(host.querySelector("a")!.getAttribute("href")).toBe("/acme/projects");
  });
  it("neither the form nor the refusal shows while the projects that could make them a lead load", () => {
    const host = render({ projects: undefined });
    expect(host.querySelector('[data-testid="form"]')).toBeNull();
    expect(host.querySelector('[data-testid="new-project-not-allowed"]')).toBeNull();
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
  it("a project lead, an admin and anyone in an unrestricted org get the form", () => {
    expect(render({ projects: [{ myRole: "lead", sample: false }] }).querySelector('[data-testid="form"]')).not.toBeNull();
    act(() => root?.unmount());
    expect(render({ permissions: ["createProjects", "createProjectsWhenRestricted"], projects: undefined }).querySelector('[data-testid="form"]')).not.toBeNull();
    act(() => root?.unmount());
    expect(render({ projectCreation: undefined, projects: undefined }).querySelector('[data-testid="form"]')).not.toBeNull();
  });
});
