import { describe, expect, it } from "vitest";
import { pickFirmNames, rawNameOf } from "./firm-names";

describe("rawNameOf: the name a name answer answers (DEC-418 ?name=)", () => {
  it("reads the question's raw param, else the id after its field, keeping colons in the name", () => {
    expect(rawNameOf({ kind: "unknown_name", questionId: "name:material:Alu", questionParams: { field: "material", raw: "Beton C25/30" } })).toBe("Beton C25/30");
    expect(rawNameOf({ kind: "unknown_name", questionId: "name:type_name:Wall: ext 300" })).toBe("Wall: ext 300");
  });

  it("is undefined for any other kind of question, or an id it can't read", () => {
    expect(rawNameOf({ kind: "overlap", questionId: "overlap:a:b", questionParams: { raw: "x" } })).toBeUndefined();
    expect(rawNameOf({ kind: "unknown_name", questionId: "odd" })).toBeUndefined();
  });
});

describe("pickFirmNames: the firm's own Names a new meaning goes into", () => {
  const p = (id: string, layer: "system" | "org" | "project", more: { archived?: boolean; defaultForNewProjects?: boolean } = {}) => ({ id, layer, archived: false, ...more });

  it("prefers the firm's Names new projects get, else the first of the firm's; never built-in, project or archived ones", () => {
    expect(pickFirmNames([p("sys", "system"), p("a", "org"), p("b", "org", { defaultForNewProjects: true })])?.id).toBe("b");
    expect(pickFirmNames([p("sys", "system"), p("old", "org", { archived: true }), p("a", "org")])?.id).toBe("a");
  });

  it("is undefined when the firm has no Names of its own, or while loading", () => {
    expect(pickFirmNames([p("sys", "system"), p("proj", "project"), p("old", "org", { archived: true, defaultForNewProjects: true })])).toBeUndefined();
    expect(pickFirmNames(undefined)).toBeUndefined();
  });
});
