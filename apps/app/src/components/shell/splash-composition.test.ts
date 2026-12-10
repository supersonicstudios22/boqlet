import { describe, expect, it } from "vitest";
import { composeSplash, logoBox, SPLASH_CELL } from "./splash-composition";

/** The splash's shapes: random each sign-in, within the rules that keep the composition calm (splash-composition.ts). */

/** A seeded `Math.random` stand-in (mulberry32), so each case is the same on every run. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SCREENS = [
  [1440, 900],
  [1920, 1080],
  [1280, 720],
  [768, 1024],
  [390, 844],
] as const;

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("splash composition", () => {
  it("keeps every shape on the grid, off the logo and off the others, and mostly on screen", () => {
    for (const [width, height] of SCREENS) {
      for (let seed = 1; seed <= 200; seed++) {
        const { shapes } = composeSplash(seeded(seed), width, height);
        const logo = logoBox(width, height);
        shapes.forEach((s, i) => {
          expect(s.x % SPLASH_CELL === 0).toBe(true);
          expect(s.y % SPLASH_CELL === 0).toBe(true);
          expect(overlaps(s, logo)).toBe(false);
          // At most a third off an edge (snapping may round a cell further).
          expect(s.x).toBeGreaterThanOrEqual(-s.w / 3 - SPLASH_CELL);
          expect(s.y).toBeGreaterThanOrEqual(-s.h / 3 - SPLASH_CELL);
          expect(s.x + s.w).toBeLessThanOrEqual(width + s.w / 3 + SPLASH_CELL);
          expect(s.y + s.h).toBeLessThanOrEqual(height + s.h / 3 + SPLASH_CELL);
          shapes.slice(i + 1).forEach((other) => expect(overlaps(s, other)).toBe(false));
        });
      }
    }
  });

  it("places four to six shapes on a desktop, each kind and data colour once before any repeats, the bar in ink", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { shapes } = composeSplash(seeded(seed), 1440, 900);
      expect(shapes.length).toBeGreaterThanOrEqual(4);
      expect(shapes.length).toBeLessThanOrEqual(6);
      const kinds = shapes.map((s) => s.kind);
      expect(new Set(kinds.slice(0, 5)).size).toBe(Math.min(5, kinds.length));
      for (const s of shapes) expect(s.color === "ink").toBe(s.kind === "bar");
      const colours = shapes.filter((s) => s.kind !== "bar").map((s) => s.color);
      expect(new Set(colours.slice(0, 4)).size).toBe(Math.min(4, colours.length));
    }
  });

  it("is different from one sign-in to the next: entrances, layouts and the measured shape all vary", () => {
    const runs = Array.from({ length: 60 }, (_, seed) => composeSplash(seeded(seed + 1), 1440, 900));
    expect(new Set(runs.map((r) => r.entrance)).size).toBe(4);
    expect(new Set(runs.map((r) => JSON.stringify(r.shapes.map((s) => [s.kind, s.x, s.y])))).size).toBe(60);
    expect(new Set(runs.map((r) => r.measured)).size).toBeGreaterThan(2);
  });

  it("staggers the arrivals while the logo splits, and measures the largest whole shape with room above it", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { shapes, measured } = composeSplash(seeded(seed), 1440, 900);
      const delays = shapes.map((s) => s.delay).sort((a, b) => a - b);
      expect(delays[0]).toBeGreaterThanOrEqual(0.3);
      expect(delays.at(-1)).toBeLessThanOrEqual(1.1);
      if (measured === null) continue;
      const s = shapes[measured]!;
      expect(["square", "circle", "quarter"]).toContain(s.kind);
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x + s.w).toBeLessThanOrEqual(1440);
      expect(s.y).toBeGreaterThanOrEqual(2 * SPLASH_CELL);
      expect(s.y + s.h).toBeLessThanOrEqual(900);
      const others = shapes.filter((o) => o.kind !== "bar" && o.kind !== "triangle" && o.x >= SPLASH_CELL && o.x + o.w <= 1440 - SPLASH_CELL && o.y >= 2 * SPLASH_CELL && o.y + o.h <= 900);
      for (const o of others) expect(o.w).toBeLessThanOrEqual(s.w);
    }
  });

  it("is the same composition for the same random numbers", () => {
    expect(composeSplash(seeded(7), 1440, 900)).toEqual(composeSplash(seeded(7), 1440, 900));
  });
});
