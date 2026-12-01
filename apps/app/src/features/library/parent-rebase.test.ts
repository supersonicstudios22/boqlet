import { describe, expect, it } from "vitest";
import { conflictParts } from "./parent-rebase";

/** Review D-35b: a rebase conflict key names what it is about, for the dialog. */
describe("parent rebase conflict keys", () => {
  it("splits the kind from the id, which may hold colons", () => {
    expect(conflictParts("items:walls")).toEqual({ kind: "items", id: "walls" });
    expect(conflictParts("params:excavation")).toEqual({ kind: "params", id: "excavation" });
    expect(conflictParts("field:scope")).toEqual({ kind: "field", id: "scope" });
    expect(conflictParts("remove:a:b")).toEqual({ kind: "remove", id: "a:b" });
  });

  it("an unknown kind reads as a part of the rule set", () => {
    expect(conflictParts("other:x")).toEqual({ kind: "field", id: "x" });
  });
});
