import { describe, expect, it } from "vitest";
import { avatarColour, AVATAR_COLOURS, distinctInitials, initialsOf } from "./presence";

/** Review C-59: two people with the same initials render distinguishably. */
describe("presence avatars", () => {
  it("lengthens initials only where two collide", () => {
    expect(initialsOf("Erin Estimator")).toBe("EE");
    expect(distinctInitials(["Erin Estimator", "Ezra Estimator", "Ana Lead"])).toEqual(["ErE", "EzE", "AL"]);
    expect(distinctInitials(["Erin Estimator"])).toEqual(["EE"]);
  });
  it("gives each person a stable colour from the data palette", () => {
    expect(avatarColour("u1")).toBe(avatarColour("u1"));
    expect(AVATAR_COLOURS).toContain(avatarColour("01a226c9-e1e6-7366-b5e3-cc7db4e70de8"));
  });
});
