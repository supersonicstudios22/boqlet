import { describe, expect, it } from "vitest";
import { contactTopic } from "./topics";

describe("the contact page's topic from the URL", () => {
  it("preselects a topic the form knows, and nothing for anything else", () => {
    expect(contactTopic("pricing")).toBe("pricing");
    expect(contactTopic(["pilot", "demo"])).toBe("pilot");
    expect(contactTopic("PRICING")).toBeUndefined();
    expect(contactTopic("__proto__")).toBeUndefined();
    expect(contactTopic(undefined)).toBeUndefined();
  });
});
