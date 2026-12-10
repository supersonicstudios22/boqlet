import { describe, expect, it } from "vitest";
import { setInviteProjectRole, toggleInviteProject } from "./invite-projects";

/** Review E-38 (N-96): an invitation gives each project it names its own role. */
describe("invitation projects", () => {
  it("a ticked project starts as estimator; unticking drops it; ticking twice keeps one", () => {
    let list = toggleInviteProject([], "north", true);
    list = toggleInviteProject(list, "south", true);
    expect(list).toEqual([
      { projectId: "north", role: "estimator" },
      { projectId: "south", role: "estimator" },
    ]);
    expect(toggleInviteProject(list, "north", true)).toHaveLength(2);
    expect(toggleInviteProject(list, "north", false)).toEqual([{ projectId: "south", role: "estimator" }]);
  });

  it("one project's role changes, the other's stays", () => {
    const list = setInviteProjectRole(toggleInviteProject(toggleInviteProject([], "north", true), "south", true), "south", "approver");
    expect(list).toEqual([
      { projectId: "north", role: "estimator" },
      { projectId: "south", role: "approver" },
    ]);
  });
});
