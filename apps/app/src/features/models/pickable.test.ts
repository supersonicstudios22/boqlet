import { describe, expect, it } from "vitest";
import { pickableVersions } from "./pickable";

describe("review E-26: archived versions in the pickers", () => {
  const versions = [
    { id: "v3", archived: false },
    { id: "v2", archived: true },
    { id: "v1" },
  ];
  it("leaves archived versions out", () => {
    expect(pickableVersions(versions).map((v) => v.id)).toEqual(["v3", "v1"]);
  });
  it("keeps the archived version a BoQ already uses, in its place", () => {
    expect(pickableVersions(versions, "v2").map((v) => v.id)).toEqual(["v3", "v2", "v1"]);
    expect(pickableVersions(versions, null).map((v) => v.id)).toEqual(["v3", "v1"]);
  });
});
