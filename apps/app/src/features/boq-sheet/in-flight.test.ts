import { describe, expect, it } from "vitest";
import { inFlightEdits, landedAfterMine } from "./in-flight";

/**
 * QA BUG-033 (QA-S-114 at 400 ms): two people save one line within half a second. The other person's event reached
 * the earlier editor before their own request had resolved, when the edit was not on the undo stack yet, and was
 * dropped: nobody was told. An event for a line in flight is remembered until my request resolves.
 */
const B = { id: "b", name: "Estimator Two" };
const mineA = { lineKey: "walls|brick", description: "QA from A" };

describe("inFlightEdits", () => {
  it("remembers another person's save of a line whose edit is still out, and hands it over when mine resolves", () => {
    const flight = inFlightEdits();
    const batch = flight.start({ overrides: [mineA], removeOverrideLineKeys: ["slabs|c30"] });
    expect(flight.noticed({ lineKeys: ["walls|brick"], by: B })).toBe(true);
    expect(flight.finish(batch)).toEqual(new Map([["walls|brick", { by: B, mine: mineA }]]));
  });

  it("a line I restored is in flight too; a line I didn't send is not", () => {
    const flight = inFlightEdits();
    const batch = flight.start({ overrides: [mineA], removeOverrideLineKeys: ["slabs|c30"] });
    expect(flight.noticed({ lineKeys: ["doors|d1"], by: B })).toBe(false);
    expect(flight.noticed({ lineKeys: ["slabs|c30", "doors|d1"], by: B })).toBe(true);
    expect(flight.finish(batch)).toEqual(new Map([["slabs|c30", { by: B, mine: null }]]));
  });

  it("nothing in flight, or after mine has resolved: the event is not remembered (the undo stack answers then)", () => {
    const flight = inFlightEdits();
    expect(flight.noticed({ lineKeys: ["walls|brick"], by: B })).toBe(false);
    const batch = flight.start({ overrides: [mineA] });
    expect(flight.finish(batch).size).toBe(0);
    expect(flight.noticed({ lineKeys: ["walls|brick"], by: B })).toBe(false);
  });

  it("two of my batches out for one line each get the event", () => {
    const flight = inFlightEdits();
    const first = flight.start({ overrides: [mineA] });
    const second = flight.start({ overrides: [{ ...mineA, description: "QA from A, again" }] });
    flight.noticed({ lineKeys: ["walls|brick"], by: B });
    expect(flight.finish(first).get("walls|brick")!.mine).toEqual(mineA);
    expect(flight.finish(second).get("walls|brick")!.by).toEqual(B);
  });
});

describe("landedAfterMine (the override's last writer decides)", () => {
  it("theirs: the override is the other person's, or the line was restored though I set it", () => {
    expect(landedAfterMine({ createdBy: B }, mineA, "a")).toBe(true);
    expect(landedAfterMine(undefined, mineA, "a")).toBe(true);
  });
  it("mine: the override is mine, or I restored the line and it is restored", () => {
    expect(landedAfterMine({ createdBy: { id: "a", name: "Estimator One" } }, mineA, "a")).toBe(false);
    expect(landedAfterMine(undefined, null, "a")).toBe(false);
  });
});
