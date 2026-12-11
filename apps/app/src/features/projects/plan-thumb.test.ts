import { describe, expect, it } from "vitest";
import { planFor } from "./plan-thumb";

/** P69: a project card's plan is the same for the same id, stays inside its plate, and differs between projects. */
describe("planFor", () => {
  it("draws the same plan for the same seed", () => {
    expect(planFor(123456789)).toEqual(planFor(123456789));
  });

  it("keeps every room inside the plate, wide enough for its door, the stair apart from the picked room", () => {
    for (let seed = 1; seed < 2000; seed += 7) {
      const plan = planFor(seed * 2654435761);
      expect(plan.rooms.length).toBeGreaterThanOrEqual(2);
      expect(plan.stair).not.toBe(plan.picked);
      for (const room of plan.rooms) {
        expect(room.x0).toBeGreaterThanOrEqual(plan.inner.x0);
        expect(room.x1).toBeLessThanOrEqual(plan.inner.x1);
        expect(room.x1 - room.x0).toBeGreaterThanOrEqual(14);
        expect(room.hinge).toBeGreaterThanOrEqual(room.x0);
        expect(room.hinge + 5).toBeLessThanOrEqual(room.x1);
      }
    }
  });

  it("varies between projects", () => {
    const shapes = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(planFor(i * 7919 + 1).rooms.map((r) => r.x0))));
    expect(shapes.size).toBeGreaterThan(20);
  });
});
