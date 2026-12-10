import { describe, expect, it } from "vitest";
import { isUnknownVersion } from "./requested-version";

/** QA BUG-102: `?version=<an id the BoQ doesn't have>` opened the working version without a word. */
describe("the version a BoQ's URL asks for", () => {
  const revisions = [{ id: "0190a1b2-0000-7000-8000-00000000000a" }, { id: "0190a1b2-0000-7000-8000-00000000000b" }];

  it("an id that is none of the BoQ's versions is unknown", () => {
    expect(isUnknownVersion("00000000-0000-7000-8000-000000000000", revisions)).toBe(true);
    expect(isUnknownVersion("not-an-id", revisions)).toBe(true);
    expect(isUnknownVersion("0190a1b2-0000-7000-8000-00000000000a", [])).toBe(true);
  });

  it("one of the BoQ's versions, or no version asked for, is not", () => {
    expect(isUnknownVersion("0190a1b2-0000-7000-8000-00000000000b", revisions)).toBe(false);
    expect(isUnknownVersion(null, revisions)).toBe(false);
    expect(isUnknownVersion("", revisions)).toBe(false);
  });

  it("nothing is unknown while the versions load", () => {
    expect(isUnknownVersion("00000000-0000-7000-8000-000000000000", undefined)).toBe(false);
  });
});
