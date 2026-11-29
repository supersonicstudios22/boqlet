import { describe, expect, it } from "vitest";
import { questionSubject } from "./activity-list";

/** Review C-51: an answered question is named by its subject, not "Answered a question" alone. */
describe("questionSubject", () => {
  it("names a name question by the name and a contradiction by its element and what disagrees", () => {
    expect(questionSubject("name:material:Beton MB30")).toBe("Beton MB30");
    expect(questionSubject("contradiction:thickness:IfcWall:Party Wall - CMU Residential Unit Dimising Wall")).toBe("Party Wall - CMU Residential Unit Dimising Wall — thickness");
    expect(questionSubject("unmatched:IfcFurniture:Chair")).toBe("Chair");
    expect(questionSubject("plain")).toBe("plain");
  });
});
