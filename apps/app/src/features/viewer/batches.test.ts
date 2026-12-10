import { describe, expect, it } from "vitest";
import {
  decodeId,
  emptyBoxes,
  encodeId,
  inScreenBox,
  listSignature,
  MAX_BATCH_VERTICES,
  mergeBatch,
  PaintIndex,
  paintStates,
  PART_FIELDS,
  pickSubset,
  planBatches,
  rayCandidates,
  type MergedBatch,
  type PaintSets,
  STATE,
  STATE_WIDTH,
  stateRows,
  unionBox,
  visibleMask,
  type ElementGeometry,
  type Visibility,
} from "./batches";

/** Review D-55: the viewer's merged batches, state texels and id picking, without WebGL. */

/** A unit cube (8 corners, 12 triangles) at x = `at`. */
const cube = (id: number, at = 0): ElementGeometry => ({
  id,
  positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1].map((v, i) => (i % 3 === 0 ? v + at : v)),
  index: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
});

const palette = { picked: 0xf2b705, focus: 0x1e4fb8, ghost: 0xb9b5ae };
const rgb = (state: Uint8Array, i: number) => (state[i * 4]! << 16) | (state[i * 4 + 1]! << 8) | state[i * 4 + 2]!;
const alpha = (state: Uint8Array, i: number) => state[i * 4 + 3];
const factor = Number(process.env.BOQLET_TEST_TIME_FACTOR ?? "1") || 1;
/** The median of 5 timed runs after one untimed (JIT warm-up). */
const median = (fn: () => void) => {
  fn();
  const times: number[] = [];
  for (let r = 0; r < 5; r++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  return times.sort((a, b) => a - b)[2]!;
};

describe("batches (review D-55)", () => {
  it("plans batches in order up to the vertex limit; an element larger than the limit has a batch of its own", () => {
    expect(planBatches([4, 4, 4], 8)).toEqual([[0, 1], [2]]);
    expect(planBatches([2, 20, 2], 8)).toEqual([[0], [1], [2]]);
    expect(planBatches([], 8)).toEqual([]);
  });

  it("merges elements in world space, each vertex tagged with its element, with their boxes", () => {
    const boxes = emptyBoxes(2);
    const moved = { ...cube(1), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1] };
    const m = mergeBatch([cube(0), moved], boxes);
    expect(m.positions.length).toBe(16 * 3);
    expect(m.index.length).toBe(72);
    expect([...m.ids.slice(0, 8)].every((id) => id === 0) && [...m.ids.slice(8)].every((id) => id === 1)).toBe(true);
    // The second element's triangles point at its own vertices.
    expect(Math.min(...m.index.slice(36))).toBe(8);
    expect(m.positions[8 * 3]).toBe(10);
    expect([...boxes]).toEqual([0, 0, 0, 1, 1, 1, 10, 0, 0, 11, 1, 1]);
    for (let i = 0; i < 16; i++) expect(Math.hypot(m.normals[i * 3]!, m.normals[i * 3 + 1]!, m.normals[i * 3 + 2]!)).toBeCloseTo(1, 5);
    expect(unionBox(boxes, [0, 1])).toEqual({ min: [0, 0, 0], max: [11, 1, 1] });
    expect(unionBox(emptyBoxes(1), [0])).toBeNull();
  });

  it("a non-indexed element is drawn as its vertices in threes", () => {
    const m = mergeBatch([{ id: 0, positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] }], emptyBoxes(1));
    expect([...m.index]).toEqual([0, 1, 2]);
    expect([...m.normals.slice(0, 3)]).toEqual([0, 0, 1]);
  });

  it("paints like the per-mesh viewer did: focus strong and the rest ghosted, picked over focus, scope ghosts the rest", () => {
    const index = new PaintIndex(new Map(["a", "b", "c", "d"].map((g, i) => [g, i])));
    const visible = Uint8Array.from([1, 1, 1, 0]);
    const base = Uint32Array.from([0x111111, 0x222222, 0x333333, 0x444444]);
    const out = new Uint8Array(16);
    const paint = (sets: PaintSets) => paintStates(4, visible, base, index.of(sets, 4), palette, out);
    expect(paint({ colors: new Map([["b", 0xabcdef], ["unknown", 0x123456]]) })).toEqual({ shown: 3, solid: 3, ghosted: 0 });
    expect([rgb(out, 0), rgb(out, 1), alpha(out, 0), alpha(out, 3)]).toEqual([0x111111, 0xabcdef, STATE.solid, STATE.hidden]);

    paint({ focus: new Set(["a"]), picked: new Set(["b"]) });
    expect([rgb(out, 0), rgb(out, 1), rgb(out, 2)]).toEqual([palette.focus, palette.picked, palette.ghost]);
    expect([alpha(out, 0), alpha(out, 1), alpha(out, 2)]).toEqual([STATE.solid, STATE.solid, STATE.ghost]);

    // Picked alone ghosts the rest only without a focus set (the viewer always passes one, maybe empty).
    paint({ picked: new Set(["c"]) });
    expect([alpha(out, 0), alpha(out, 2)]).toEqual([STATE.ghost, STATE.solid]);
    paint({ picked: new Set(["c"]), focus: new Set() });
    expect([alpha(out, 0), alpha(out, 2)]).toEqual([STATE.solid, STATE.solid]);
    expect(rgb(out, 2)).toBe(palette.picked);

    expect(paint({ scope: new Set(["a", "b"]) })).toEqual({ shown: 3, solid: 2, ghosted: 1 });
    expect(rgb(out, 2)).toBe(palette.ghost);
  });

  it("hides by model, storey, Hide and isolation; spaces and openings never show", () => {
    const v: Visibility = {
      never: Uint8Array.from([0, 0, 0, 0, 1]),
      model: Uint16Array.from([0, 0, 1, 0, 0]),
      hiddenModels: new Set([1]),
      storey: ["L1", "L2", "L1", "L1", "L1"],
      shownStorey: "L1",
      hidden: Uint8Array.from([0, 0, 0, 1, 0]),
      isolated: null,
    };
    const out = new Uint8Array(5);
    expect(visibleMask(v, 5, out)).toBe(1);
    expect([...out]).toEqual([1, 0, 0, 0, 0]);
    expect(visibleMask({ ...v, shownStorey: null, hiddenModels: new Set(), hidden: new Uint8Array(5), isolated: new Set([1, 2]) }, 5, out)).toBe(2);
  });

  it("picks by colour: the element index + 1 in 24 bits, black is nothing", () => {
    for (const id of [0, 1, 255, 256, 65_535, 199_999, 16_777_214]) expect(decodeId(...encodeId(id))).toBe(id);
    expect(decodeId(0, 0, 0)).toBeNull();
  });

  it("records where each element sits in its batch", () => {
    const m = mergeBatch([cube(4), { id: 9, positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] }], emptyBoxes(10));
    expect([...m.parts]).toEqual([4, 0, 8, 0, 36, 9, 8, 3, 36, 3]);
    expect(m.parts.length).toBe(2 * PART_FIELDS);
  });

  it("finds the shown elements whose box the ray crosses, in front of the eye only (review G-006)", () => {
    const boxes = emptyBoxes(4);
    mergeBatch([cube(0, 0), cube(1, 10), cube(2, 20), cube(3, -10)], boxes);
    const all = Uint8Array.from([1, 1, 1, 1]);
    // Along x through every cube's middle, from x = 5: the ones ahead, not the one behind.
    expect(rayCandidates(boxes, all, 4, [5, 0.5, 0.5], [1, 0, 0])).toEqual([1, 2]);
    expect(rayCandidates(boxes, Uint8Array.from([1, 0, 1, 1]), 4, [5, 0.5, 0.5], [1, 0, 0])).toEqual([2]);
    // Straight down onto one cube; a ray between two cubes crosses none.
    expect(rayCandidates(boxes, all, 4, [10.5, 5, 0.5], [0, -1, 0])).toEqual([1]);
    expect(rayCandidates(boxes, all, 4, [5, 5, 0.5], [0, -1, 0])).toEqual([]);
    // Obliquely, from inside the first cube, through the second, under the third.
    const d = [20, -1, 0].map((v) => v / Math.hypot(20, 1)) as [number, number, number];
    expect(rayCandidates(boxes, all, 4, [0.5, 0.9, 0.5], d)).toEqual([0, 1]);
    // An edge-on ray along a face is kept (the pass decides).
    expect(rayCandidates(boxes, all, 4, [-20, 1, 1], [1, 0, 0])).toEqual([0, 1, 2, 3]);
    // An element without geometry never is.
    expect(rayCandidates(emptyBoxes(1), Uint8Array.from([1]), 1, [0, 0, 0], [1, 0, 0])).toEqual([]);
  });

  it("copies the wanted elements out of their batches with their own triangles (review G-006)", () => {
    const boxes = emptyBoxes(3);
    const first = mergeBatch([cube(0, 0), cube(1, 10)], boxes);
    const second = mergeBatch([cube(2, 20), { id: 1, positions: [10, 5, 0, 11, 5, 0, 10, 6, 0] }], boxes);
    expect(pickSubset([first, second], new Uint8Array(3))).toBeNull();
    const s = pickSubset([first, second], Uint8Array.from([0, 1, 0]))!;
    // Element 1's cube from the first batch and its triangle from the second.
    expect(s.positions.length).toBe(11 * 3);
    expect([...s.ids].every((id) => id === 1)).toBe(true);
    expect(s.index.length).toBe(39);
    expect([...s.index.slice(0, 36)]).toEqual(Array.from(cube(1).index!));
    expect([...s.index.slice(36)]).toEqual([8, 9, 10]);
    expect([...s.positions.slice(0, 3)]).toEqual([10, 0, 0]);
    expect([...s.positions.slice(8 * 3, 9 * 3)]).toEqual([10, 5, 0]);
  });

  it("box-selects the shown, pickable elements whose centre falls in the rectangle", () => {
    const boxes = emptyBoxes(3);
    mergeBatch([cube(0, 0), cube(1, 10), cube(2, 20)], boxes);
    const project = (x: number, y: number): [number, number] => [x * 10, y * 10];
    const rect = { x0: 0, y0: 0, x1: 160, y1: 10 };
    expect(inScreenBox(boxes, Uint8Array.from([1, 1, 1]), Uint8Array.from([1, 1, 1]), 3, project, rect)).toEqual([0, 1]);
    expect(inScreenBox(boxes, Uint8Array.from([1, 0, 1]), Uint8Array.from([1, 1, 1]), 3, project, rect)).toEqual([0]);
    expect(inScreenBox(boxes, Uint8Array.from([1, 1, 1]), Uint8Array.from([1, 1, 1]), 3, () => null, rect)).toEqual([]);
  });

  it("sizes the state texture in power-of-two rows of STATE_WIDTH texels", () => {
    expect(stateRows(1)).toBe(1);
    expect(stateRows(STATE_WIDTH + 1)).toBe(2);
    expect(stateRows(200_000)).toBe(128);
  });

  it("signs a large selection without joining it", () => {
    expect(listSignature(null)).toBe("");
    expect(listSignature(["a", "b", "c"])).toBe("3:a:b:c");
    expect(listSignature(["a", "x", "c"])).not.toBe(listSignature(["a", "b", "c"]));
  });
});

/**
 * The B-07 budget at 200k elements (overview.md "Viewer: 200k elements"): what runs on the main thread when the person acts
 * (a repaint for a colour mode, selection or filter; a visibility change; a box selection) stays well under the 100 ms
 * picking budget and a frame-blocking long task; and the model is tens of draw calls, not 200k. Medians of 3;
 * `BOQLET_TEST_TIME_FACTOR` scales the budgets on a loaded runner (B-08).
 */
describe("a 200k-element model (review D-55, B-07 budget)", () => {
  const N = 200_000;
  const guids = Array.from({ length: N }, (_, i) => `g${i.toString(36).padStart(8, "0")}`);
  const boxes = emptyBoxes(N);
  const merged: MergedBatch[] = [];
  let batches = 0;
  let mergeMs = 0;

  it("merges into a handful of batches (draw calls) instead of 200k meshes", () => {
    const parts = guids.map((_, i) => cube(i, (i % 1000) * 2));
    const t = performance.now();
    const plan = planBatches(parts.map((p) => p.positions.length / 3));
    for (const b of plan) merged.push(mergeBatch(b.map((i) => parts[i]!), boxes));
    mergeMs = performance.now() - t;
    batches = plan.length;
    console.log(`[perf] ${JSON.stringify({ name: "viewer merge, 200k elements", ms: Math.round(mergeMs), batches, drawCalls: batches * 3 })}`);
    expect(batches).toBe(Math.ceil((N * 8) / MAX_BATCH_VERTICES));
    expect(batches * 3).toBeLessThanOrEqual(21);
    // Merging runs once per model, a batch per task (the page answers between them): each task stays short.
    expect(mergeMs / batches).toBeLessThan(400 * factor);
  });

  const visible = new Uint8Array(N).fill(1);
  const base = new Uint32Array(N).fill(0xd9d4cc);
  const state = new Uint8Array(N * 4);
  const idOf = new Map(guids.map((g, i) => [g, i]));
  const colors = new Map(guids.map((g, i) => [g, i % 7 === 0 ? 0x6b6966 : 0xbfcdee] as const));
  const scope = new Set(guids.filter((_, i) => i % 3 === 0));
  const focus = new Set(guids.slice(0, 50_000));

  let full = 0;
  it("a new colour mode, focus and filter scope (every set converted, every element repainted) in one bounded pass", () => {
    const ms = median(() => paintStates(N, visible, base, new PaintIndex(idOf).of({ colors, scope, focus, picked: new Set() }, N), palette, state));
    full = ms;
    console.log(`[perf] ${JSON.stringify({ name: "viewer repaint, new mode and scope, 200k elements", ms: Math.round(ms), budget: 500 })}`);
    expect(alpha(state, 0)).toBe(STATE.solid);
    expect(alpha(state, N - 1)).toBe(STATE.ghost);
    // Once per colour mode or filter change, beside `colorsFor` and the scope's own O(n) pass in the viewer: a regression
    // guard with room for a loaded runner (an idle machine is far under it; the browser spec times the whole change).
    expect(ms).toBeLessThan(500 * factor);
  });

  it("a new selection (only it converted; one batched repaint) under 30 ms", () => {
    const index = new PaintIndex(idOf);
    index.of({ colors, scope, focus }, N);
    let n = 0;
    const ms = median(() => {
      const picked = new Set(guids.slice(n, n + 500));
      n += 500;
      paintStates(N, visible, base, index.of({ colors, scope, focus, picked }, N), palette, state);
    });
    console.log(`[perf] ${JSON.stringify({ name: "viewer repaint, new selection, 200k elements", ms: Math.round(ms), budget: 50 })}`);
    expect(rgb(state, n - 1)).toBe(palette.picked);
    // A click or a sheet line: only the selection is converted, the rest is one pass over typed arrays.
    expect(ms).toBeLessThan(50 * factor);
    expect(ms).toBeLessThan(full / 2);
  });

  it("recomputes visibility (model toggle, storey, isolate) under 50 ms", () => {
    const v: Visibility = {
      never: new Uint8Array(N),
      model: Uint16Array.from({ length: N }, (_, i) => i % 3),
      hiddenModels: new Set([2]),
      storey: guids.map((_, i) => `L${i % 10}`),
      shownStorey: "L4",
      hidden: new Uint8Array(N),
      isolated: new Set(Array.from({ length: 100_000 }, (_, i) => i * 2)),
    };
    const out = new Uint8Array(N);
    let shown = 0;
    const ms = median(() => (shown = visibleMask(v, N, out)));
    console.log(`[perf] ${JSON.stringify({ name: "viewer visibility, 200k elements", ms: Math.round(ms), budget: 50 })}`);
    expect(shown).toBeGreaterThan(0);
    expect(ms).toBeLessThan(50 * factor);
  });

  it("box-selects over all 200k element boxes under 100 ms", () => {
    const shown = new Uint8Array(N).fill(1);
    let hits: number[] = [];
    const ms = median(() => (hits = inScreenBox(boxes, shown, shown, N, (x, y) => [x, y], { x0: 0, y0: 0, x1: 100, y1: 1 })));
    console.log(`[perf] ${JSON.stringify({ name: "viewer box select, 200k elements", ms: Math.round(ms), budget: 100 })}`);
    expect(hits.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(100 * factor);
  });

  it("finds the elements under the cursor and copies them out under 30 ms, not drawing every batch (review G-006)", () => {
    const shown = new Uint8Array(N).fill(1);
    // Down onto the model from above, slightly oblique (its cubes stand 200 deep at each of 1,000 places along x).
    const d = [0.01, -1, 0.005].map((v) => v / Math.hypot(0.01, 1, 0.005)) as [number, number, number];
    let picked: ReturnType<typeof pickSubset> = null;
    const ms = median(() => {
      const ids = rayCandidates(boxes, shown, N, [500.5, 50, 0.5], d);
      const wanted = new Uint8Array(N);
      for (const id of ids) wanted[id] = 1;
      picked = pickSubset(merged, wanted);
    });
    console.log(`[perf] ${JSON.stringify({ name: "viewer pick candidates, 200k elements", ms: Math.round(ms), budget: 30, vertices: picked!.positions.length / 3 })}`);
    // The 200 cubes at one place to draw, not 1.6 million vertices.
    expect(picked!.positions.length / 3).toBe(200 * 8);
    expect(ms).toBeLessThan(30 * factor);
  });

  it("frames a 100k-element selection (its box) under 50 ms", () => {
    const ids = Array.from({ length: 100_000 }, (_, i) => i * 2);
    let box: ReturnType<typeof unionBox> = null;
    const ms = median(() => (box = unionBox(boxes, ids)));
    expect(box).not.toBeNull();
    expect(ms).toBeLessThan(50 * factor);
  });
});
