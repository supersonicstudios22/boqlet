import { describe, expect, it, vi } from "vitest";

/**
 * Who sees "New project" (review C-32). QA BUG-006: under `projectCreation: leads_and_admins` the lead of the
 * sample project (anyone may make one) was taken for a project lead, so the buttons showed.
 */
const state = vi.hoisted(() => ({
  projectCreation: undefined as string | undefined,
  permissions: [] as string[],
  projects: [] as { myRole: string | null; sample: boolean }[],
}));
vi.mock("@/features/orgs/org-context", () => ({
  useOrg: () => ({ org: { id: "o1", settings: { projectCreation: state.projectCreation } }, can: (p: string) => state.permissions.includes(p) }),
}));
vi.mock("@/api/hooks/projects", () => ({ useProjects: () => ({ data: state.projects }) }));

const { useCanCreateProjects } = await import("./project-creation");

function useCan(over: Partial<typeof state>) {
  Object.assign(state, { projectCreation: "leads_and_admins", permissions: ["createProjects"], projects: [] }, over);
  return useCanCreateProjects();
}

describe("useCanCreateProjects", () => {
  it("in a restricted org, leading only the sample project does not count", () => {
    expect(useCan({ projects: [{ myRole: "lead", sample: true }] })).toBe(false);
  });
  it("in a restricted org, a lead of a project of the org may", () => {
    expect(useCan({ projects: [{ myRole: "lead", sample: true }, { myRole: "lead", sample: false }] })).toBe(true);
    expect(useCan({ projects: [{ myRole: "estimator", sample: false }] })).toBe(false);
  });
  it("owners and admins may whatever they lead; an unrestricted org lets every member", () => {
    expect(useCan({ permissions: ["createProjects", "createProjectsWhenRestricted"] })).toBe(true);
    expect(useCan({ projectCreation: undefined })).toBe(true);
    expect(useCan({ permissions: [] })).toBe(false);
  });
});
