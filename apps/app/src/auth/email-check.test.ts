import { describe, expect, it } from "vitest";
import { emailProblem } from "./email-check";

describe("emailProblem (review E-35)", () => {
  it("an empty address is missing", () => {
    expect(emailProblem("")).toBe("emailMissing");
    expect(emailProblem("   ")).toBe("emailMissing");
  });
  it("an address not shaped like name@domain is invalid", () => {
    for (const bad of ["olivia", "olivia@", "@example.com", "olivia @example.com", "olivia@example..com", "a@b@c"]) expect(emailProblem(bad), bad).toBe("emailInvalid");
  });
  it("a usual address passes, spaces around it too", () => {
    for (const good of ["olivia@example.com", " o.owner+boq@studio.co.uk ", "a@localhost"]) expect(emailProblem(good), good).toBeNull();
  });
});
